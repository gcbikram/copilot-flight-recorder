import { arr, num, rec, type AnyRec } from "@/lib/readers/fields";

/**
 * The metric half of the OTel export.
 *
 * These are the only *measured* figures available. Everything else in this app
 * is reconstructed from the chat session files, where token counts can be
 * missing (and are then estimated) and tool success is never recorded at all.
 * The editor measures these itself.
 *
 * Two properties of the format drive the whole reader:
 *
 *  - **Cumulative temporality.** `FileMetricExporter` declares CUMULATIVE, and
 *    the reader re-exports every 10 seconds, so each record is a full snapshot
 *    of the running totals. Adding them up would multiply every figure by the
 *    number of export cycles; the last snapshot for a given metric and
 *    attribute set is the answer.
 *  - **Inconsistent units.** `copilot_chat.tool.call.duration` is milliseconds,
 *    while `gen_ai.client.operation.duration` and the two time-to-first-token
 *    metrics are seconds — yet all of them share bucket boundaries that only
 *    make sense for milliseconds, so every sub-second timing lands in the first
 *    bucket. The buckets are therefore ignored in favour of count/sum/min/max,
 *    which are exact.
 */

export type Histogram = {
  count: number;
  sum: number;
  min: number;
  max: number;
};

export type ModelMetrics = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  /** Completed model calls, from the operation-duration histogram. */
  calls: number;
  /** Seconds. */
  duration: Histogram | null;
  /** Seconds. */
  ttft: Histogram | null;
};

export type ToolMetrics = {
  name: string;
  calls: number;
  failures: number;
  /** Milliseconds. */
  duration: Histogram | null;
};

export type OtelMetrics = {
  models: ModelMetrics[];
  tools: ToolMetrics[];
  sessions: number;
  /** Seconds. */
  agentInvocation: Histogram | null;
  /** Turns per agent invocation. */
  turnsPerInvocation: Histogram | null;
};

const NAME = {
  operationDuration: "gen_ai.client.operation.duration",
  tokenUsage: "gen_ai.client.token.usage",
  ttft: "copilot_chat.time_to_first_token",
  sessionCount: "copilot_chat.session.count",
  toolCallCount: "copilot_chat.tool.call.count",
  toolCallDuration: "copilot_chat.tool.call.duration",
  agentInvocation: "copilot_chat.agent.invocation.duration",
  agentTurnCount: "copilot_chat.agent.turn.count",
} as const;

/** One cumulative data point, identified by its metric and attribute set. */
type Point = { attrs: AnyRec; value: unknown };

/** Latest snapshot per metric name, keyed by attribute fingerprint. */
export class MetricAccumulator {
  private latest = new Map<string, Map<string, Point>>();

  /** Feed every record; later snapshots overwrite earlier ones. */
  add(record: AnyRec) {
    for (const scope of arr(record.scopeMetrics)) {
      for (const metric of arr(rec(scope).metrics)) {
        const m = rec(metric);
        const name = rec(m.descriptor).name;
        if (typeof name !== "string" || !name) continue;
        const byAttrs = this.latest.get(name) ?? new Map<string, Point>();
        for (const dp of arr(m.dataPoints)) {
          const point = rec(dp);
          const attrs = rec(point.attributes);
          byAttrs.set(fingerprint(attrs), { attrs, value: point.value });
        }
        this.latest.set(name, byAttrs);
      }
    }
  }

  private points(name: string): Point[] {
    return [...(this.latest.get(name)?.values() ?? [])];
  }

  get empty(): boolean {
    return this.latest.size === 0;
  }

  finish(): OtelMetrics {
    const models = new Map<string, ModelMetrics>();
    const model = (id: string) => {
      const key = canonicalModel(id);
      const cur =
        models.get(key) ??
        ({
          // The shortest id seen for this model reads best; a dated snapshot
          // name adds nothing the family name does not already say.
          model: id,
          inputTokens: 0,
          outputTokens: 0,
          calls: 0,
          duration: null,
          ttft: null,
        } satisfies ModelMetrics);
      if (id.length < cur.model.length) cur.model = id;
      models.set(key, cur);
      return cur;
    };

    for (const p of this.points(NAME.operationDuration)) {
      const id = modelOf(p.attrs);
      if (!id) continue;
      const h = histogramOf(p.value);
      const m = model(id);
      m.duration = mergeHistogram(m.duration, h);
      m.calls += h?.count ?? 0;
    }

    for (const p of this.points(NAME.tokenUsage)) {
      const id = modelOf(p.attrs);
      if (!id) continue;
      const h = histogramOf(p.value);
      if (!h) continue;
      const m = model(id);
      // `sum` is the total tokens counted into this histogram.
      if (p.attrs["gen_ai.token.type"] === "output") m.outputTokens += h.sum;
      else m.inputTokens += h.sum;
    }

    for (const p of this.points(NAME.ttft)) {
      const id = modelOf(p.attrs);
      if (!id) continue;
      const m = model(id);
      m.ttft = mergeHistogram(m.ttft, histogramOf(p.value));
    }

    const tools = new Map<string, ToolMetrics>();
    const tool = (name: string) => {
      const cur =
        tools.get(name) ??
        ({ name, calls: 0, failures: 0, duration: null } satisfies ToolMetrics);
      tools.set(name, cur);
      return cur;
    };

    for (const p of this.points(NAME.toolCallCount)) {
      const name = str(p.attrs["gen_ai.tool.name"]);
      if (!name) continue;
      const t = tool(name);
      const n = num(p.value);
      t.calls += n;
      // The counter is split by outcome, so the failing series is the only
      // record of tool failure anywhere — the session files never mark one.
      if (p.attrs.success === false) t.failures += n;
    }

    for (const p of this.points(NAME.toolCallDuration)) {
      const name = str(p.attrs["gen_ai.tool.name"]);
      if (!name) continue;
      const t = tool(name);
      t.duration = mergeHistogram(t.duration, histogramOf(p.value));
    }

    const sessions = this.points(NAME.sessionCount).reduce(
      (n, p) => n + num(p.value),
      0,
    );

    return {
      models: [...models.values()].sort((a, b) => b.calls - a.calls),
      tools: [...tools.values()].sort((a, b) => b.calls - a.calls),
      sessions,
      agentInvocation: this.points(NAME.agentInvocation).reduce<Histogram | null>(
        (acc, p) => mergeHistogram(acc, histogramOf(p.value)),
        null,
      ),
      turnsPerInvocation: this.points(NAME.agentTurnCount).reduce<Histogram | null>(
        (acc, p) => mergeHistogram(acc, histogramOf(p.value)),
        null,
      ),
    };
  }
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v ? v : undefined;
}

/**
 * One key per model, regardless of which id a metric happened to be tagged
 * with.
 *
 * The same call is recorded under `gen_ai.request.model` on the duration
 * histogram and under `gen_ai.response.model` on the token histogram, and those
 * two disagree: a Haiku turn is `claude-haiku-4.5` on one and
 * `claude-haiku-4-5-20251001` on the other. Grouping on the raw value split it
 * into a row with timings and no tokens plus a row with tokens and no timings.
 * Dated snapshot suffixes are dropped and separators unified so both land
 * together.
 */
function canonicalModel(id: string): string {
  return id
    .replace(/-\d{4}-\d{2}-\d{2}$/, "")
    .replace(/-\d{8}$/, "")
    .replace(/\./g, "-")
    .toLowerCase();
}

/** Prefer the model that actually served the call. */
function modelOf(attrs: AnyRec): string | undefined {
  return (
    str(attrs["gen_ai.response.model"]) ?? str(attrs["gen_ai.request.model"])
  );
}

function fingerprint(attrs: AnyRec): string {
  return JSON.stringify(
    Object.keys(attrs)
      .sort()
      .map((k) => [k, attrs[k]]),
  );
}

function histogramOf(value: unknown): Histogram | null {
  const v = rec(value);
  if (typeof v.count !== "number") return null;
  return {
    count: num(v.count),
    sum: num(v.sum),
    min: num(v.min),
    max: num(v.max),
  };
}

/**
 * Combine two cumulative histograms of the same measure.
 *
 * Needed because one model can appear under several attribute sets — the same
 * call is recorded once keyed by request model and once by response model when
 * a deployment name differs from the family.
 */
function mergeHistogram(a: Histogram | null, b: Histogram | null): Histogram | null {
  if (!a) return b;
  if (!b) return a;
  return {
    count: a.count + b.count,
    sum: a.sum + b.sum,
    min: Math.min(a.min, b.min),
    max: Math.max(a.max, b.max),
  };
}

/** Mean of a histogram, or undefined when nothing was recorded. */
export function mean(h: Histogram | null): number | undefined {
  return h && h.count > 0 ? h.sum / h.count : undefined;
}
