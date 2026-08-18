import pricing from "@/config/model-pricing.json";
import type { Cost, TokenUsage } from "@/lib/types";

type Tier = {
  tier: "default" | "long";
  maxInput?: number;
  input: number;
  cached: number;
  cacheWrite: number;
  output: number;
};
type Entry = { match: string; vendor: string; display: string; tiers: Tier[] };

const MODELS = pricing.models as Entry[];
export const CREDIT_USD = pricing.creditUsd;
export const PRICING_EFFECTIVE_FROM = pricing.effectiveFrom;

/**
 * Copilot model ids arrive namespaced and sometimes decorated with the
 * deployment name, e.g.
 *   copilot/claude-sonnet-4.6
 *   aitk-foundry/Microsoft Foundry/(blab-prof-foundry-proj-eu)gpt-5.4
 *   azure/Azure/gpt-5.6-terra
 *
 * We keep the raw id for display but need a bare family to price against.
 */
export function parseModelId(raw: string | undefined): {
  raw: string;
  provider: string;
  family: string;
  isByok: boolean;
  isLongContext: boolean;
} {
  const rawId = raw ?? "unknown";
  const parts = rawId.split("/");
  const provider = parts.length > 1 ? parts[0] : "copilot";
  let last = parts[parts.length - 1] ?? rawId;

  // Strip a leading "(deployment-name)" decoration.
  last = last.replace(/^\([^)]*\)/, "");
  // Trailing "-2", "-1" are deployment suffixes, not model variants.
  last = last.replace(/-\d+$/, "");

  const isLongContext = /-1m$/.test(last);
  const family = last.replace(/-1m$/, "").toLowerCase().trim();

  // Anything not served through Copilot's own gateway is the user's own key.
  const isByok = provider !== "copilot";

  return { raw: rawId, provider, family, isByok, isLongContext };
}

function findEntry(family: string): Entry | undefined {
  // Longest match wins so "gpt-5.4-mini" beats "gpt-5.4".
  let best: Entry | undefined;
  for (const m of MODELS) {
    if (family === m.match || family.startsWith(m.match)) {
      if (!best || m.match.length > best.match.length) best = m;
    }
  }
  return best;
}

/**
 * Only an exact family match earns the pretty name. A prefix match is enough
 * to pick a rate tier, but calling `gpt-5.4-pro` "GPT-5.4" would misreport
 * which model actually ran.
 */
export function modelDisplayName(raw: string | undefined): string {
  const { family } = parseModelId(raw);
  const entry = findEntry(family);
  if (entry && entry.match === family) return entry.display;
  return family || "unknown";
}

export function modelVendor(raw: string | undefined): string {
  const { family, provider } = parseModelId(raw);
  return findEntry(family)?.vendor ?? (provider === "copilot" ? "unknown" : provider);
}

export function priceMessage(usage: TokenUsage, rawModelId: string | undefined): Cost {
  const { raw, family, isByok } = parseModelId(rawModelId);
  const entry = findEntry(family);

  if (!entry) {
    return {
      usd: 0,
      credits: 0,
      modelId: raw,
      tier: "unknown",
      estimated: true,
      billable: !isByok,
    };
  }

  // Tier is chosen by the input size of THIS call, not the session total.
  const totalInput = usage.input + usage.cachedInput;
  const tier =
    entry.tiers.find((t) => t.maxInput != null && totalInput <= t.maxInput) ??
    entry.tiers.find((t) => t.tier === "long") ??
    entry.tiers[0];

  const usd =
    (usage.input / 1e6) * tier.input +
    (usage.cachedInput / 1e6) * tier.cached +
    (usage.cacheWrite / 1e6) * (tier.cacheWrite || 0) +
    (usage.output / 1e6) * tier.output;

  return {
    usd,
    credits: usd / CREDIT_USD,
    modelId: raw,
    tier: tier.tier,
    estimated: usage.source === "estimated",
    billable: !isByok,
  };
}

export function formatUsd(usd: number): string {
  if (usd === 0) return "$0.00";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

export function formatCredits(c: number): string {
  return c >= 100 ? Math.round(c).toLocaleString() : c.toFixed(1);
}

export function formatTokens(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}
