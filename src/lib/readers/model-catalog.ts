import fs from "node:fs";
import path from "node:path";
import { discoverEditorRoots } from "@/lib/discovery/paths";
import { arr, num, rec, stripBomText, type AnyRec } from "@/lib/readers/fields";

/**
 * Copilot's own model catalog.
 *
 * The extension writes the list it fetched from the service next to each
 * debug-log session, as `models.json`. It is the authoritative source for rates
 * and context limits — unlike `config/model-pricing.json`, which is maintained
 * by hand here and goes stale whenever the service changes.
 *
 * Prices in the file are hundredths of a US dollar per million tokens: Sonnet
 * 4.6 records `300` for the $3.00/1M rate the config table also carries.
 */

const CENTS_PER_USD = 100;

export type CatalogTier = {
  tier: "default" | "long_context";
  maxPromptTokens: number;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
};

export type CatalogModel = {
  id: string;
  name: string;
  vendor: string;
  family: string;
  preview: boolean;
  /** Plans allowed to use it, as the service reports them. */
  restrictedTo: string[];
  maxContextWindowTokens?: number;
  maxOutputTokens?: number;
  supportsVision: boolean;
  supportsToolCalls: boolean;
  tiers: CatalogTier[];
};

export type ModelCatalog = {
  models: CatalogModel[];
  /** Where it was read from, and when the file was last written. */
  sourceFile?: string;
  capturedAt?: string;
};

const EMPTY: ModelCatalog = { models: [] };

/** The most recently written `models.json` anywhere in workspace storage. */
function newestCatalogFile(): { file: string; mtimeMs: number } | null {
  let best: { file: string; mtimeMs: number } | null = null;

  for (const root of discoverEditorRoots()) {
    let hashes: string[];
    try {
      hashes = fs.readdirSync(root.workspaceStorageDir);
    } catch {
      continue;
    }
    for (const hash of hashes) {
      const dir = path.join(
        root.workspaceStorageDir,
        hash,
        "GitHub.copilot-chat",
        "debug-logs",
      );
      let sessions: string[];
      try {
        sessions = fs.readdirSync(dir);
      } catch {
        continue;
      }
      for (const session of sessions) {
        const file = path.join(dir, session, "models.json");
        try {
          const st = fs.statSync(file);
          if (!best || st.mtimeMs > best.mtimeMs) best = { file, mtimeMs: st.mtimeMs };
        } catch {
          /* no catalog for this session */
        }
      }
    }
  }
  return best;
}

function tierOf(tier: CatalogTier["tier"], prices: AnyRec): CatalogTier | null {
  if (Object.keys(prices).length === 0) return null;
  return {
    tier,
    maxPromptTokens: num(prices.max_prompt_tokens),
    input: num(prices.input_price) / CENTS_PER_USD,
    output: num(prices.output_price) / CENTS_PER_USD,
    cacheRead: num(prices.cache_read_price) / CENTS_PER_USD,
    cacheWrite: num(prices.cache_write_price) / CENTS_PER_USD,
  };
}

function toModel(raw: unknown): CatalogModel | null {
  const m = rec(raw);
  const id = typeof m.id === "string" ? m.id : "";
  if (!id) return null;

  const caps = rec(m.capabilities);
  const limits = rec(caps.limits);
  const supports = rec(caps.supports);
  const prices = rec(rec(m.billing).token_prices);

  const tiers = [
    tierOf("default", rec(prices.default)),
    tierOf("long_context", rec(prices.long_context)),
  ].filter((t): t is CatalogTier => t !== null);

  return {
    id,
    name: typeof m.name === "string" ? m.name : id,
    vendor: typeof m.vendor === "string" ? m.vendor : "unknown",
    family: typeof caps.family === "string" ? caps.family : id,
    preview: m.preview === true,
    restrictedTo: arr(rec(m.billing).restricted_to).filter(
      (x): x is string => typeof x === "string",
    ),
    maxContextWindowTokens: num(limits.max_context_window_tokens) || undefined,
    maxOutputTokens: num(limits.max_output_tokens) || undefined,
    supportsVision: Object.keys(rec(limits.vision)).length > 0,
    supportsToolCalls: supports.tool_calls === true,
    tiers,
  };
}

export function getModelCatalog(): ModelCatalog {
  const found = newestCatalogFile();
  if (!found) return EMPTY;

  let parsed: unknown;
  try {
    parsed = JSON.parse(stripBomText(fs.readFileSync(found.file, "utf8")));
  } catch {
    return EMPTY;
  }

  const models = arr(parsed)
    .map(toModel)
    .filter((m): m is CatalogModel => m !== null)
    .sort((a, b) => a.vendor.localeCompare(b.vendor) || a.name.localeCompare(b.name));

  return {
    models,
    sourceFile: found.file,
    capturedAt: new Date(found.mtimeMs).toISOString(),
  };
}
