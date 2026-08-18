/**
 * Exercises the debug-log reader against whatever is on this machine.
 *
 * `npm run smoke:debug` — finds every session that has a real log (more than
 * the unconditional `session_start` stub) and prints what the reader made of
 * it. Shapes and counts only; the logs hold source code and prompts.
 */
import { dispatch } from "@/host/rpc";
import { isLogged } from "@/lib/protocol";

const { sessions } = dispatch("sessions.list", undefined);
console.log(`${sessions.length} sessions on disk\n`);

let logged = 0;
let stubs = 0;

for (const s of sessions) {
  const log = dispatch("sessions.debugLog", { id: s.id });
  if (!log) continue;
  if (!isLogged(log)) {
    stubs++;
    continue;
  }
  logged++;

  const t = log.totals;
  console.log(`${s.id}  ${s.workspaceName ?? "-"}`);
  console.log(
    `  ${t.records} records · ${log.turns.length} exchanges · ${t.requests} requests · ` +
      `${t.toolCalls} tools · ${t.hooks} hooks · ${(t.wallMs / 1000).toFixed(1)}s wall`,
  );
  console.log(
    `  tokens in=${t.inputTokens} cached=${t.cachedTokens} out=${t.outputTokens} · ` +
      `nanoAiu=${t.nanoAiu.toLocaleString()}`,
  );
  if (log.systemPrompt) {
    console.log(
      `  system prompt: ${log.systemPrompt.blocks.length} block(s), ` +
        `${log.systemPrompt.totalChars.toLocaleString()} chars`,
    );
  }
  if (log.tools) {
    const top = log.tools.definitions.slice(0, 3).map((d) => `${d.name}(${d.totalChars})`);
    console.log(
      `  tools: ${log.tools.definitions.length} definitions, ` +
        `${log.tools.totalChars.toLocaleString()} chars · heaviest ${top.join(", ")}`,
    );
  }
  for (const turn of log.turns) {
    console.log(
      `    exchange ${turn.ordinal}: ${(turn.durationMs / 1000).toFixed(1)}s · ` +
        `${turn.iterations} iteration(s) · ${turn.requests} req · ` +
        `${turn.toolCalls} tools · ${turn.children.length} children`,
    );
  }
  if (log.issues) console.log(`  ${log.issues} unparseable lines`);

  // The drill-down path: full attributes for the first request.
  const first = log.requests[0];
  if (first) {
    const full = dispatch("sessions.debugRecord", { id: s.id, index: first.index });
    const sizes = Object.entries(full ?? {})
      .map(([k, v]) => `${k}=${v.length}`)
      .join(" ");
    console.log(`  record ${first.index} full attrs: ${sizes}`);
  }
  console.log();
}

console.log(`${logged} logged session(s), ${stubs} stub(s) with session_start only`);
if (logged === 0) {
  console.log(
    "\nNo logged sessions. Set github.copilot.chat.agentDebugLog.fileLogging.enabled,\n" +
      "reload the window, then send a message.",
  );
}
