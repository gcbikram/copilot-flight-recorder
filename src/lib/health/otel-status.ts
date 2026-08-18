import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { discoverEditorRoots } from "@/lib/discovery/paths";
import { stripBom } from "@/lib/discovery/paths";
import type { Surface } from "@/lib/types";

export type OtelState = "off" | "misconfigured" | "on-no-data" | "on" | "remote-only";

export type OtelStatus = {
  surface: Surface;
  label: string;
  state: OtelState;
  reasons: string[];
  settingsPath?: string;
  outfilePath?: string;
  outfileSize?: number;
  lastSignalAt?: string;
  captureContent: boolean;
};

const KEYS = {
  enabled: "github.copilot.chat.otel.enabled",
  exporter: "github.copilot.chat.otel.exporterType",
  outfile: "github.copilot.chat.otel.outfile",
  capture: "github.copilot.chat.otel.captureContent",
} as const;

/** VS Code settings are JSONC: comments and trailing commas are legal. */
export function parseJsonc(text: string): Record<string, unknown> {
  const noComments = stripBom(text)
    // strip block comments
    .replace(/\/\*[\s\S]*?\*\//g, "")
    // strip line comments that are not inside a string
    .replace(/(^|[^:"'\\])\/\/[^\n\r]*/g, "$1")
    // strip trailing commas
    .replace(/,\s*([}\]])/g, "$1");
  try {
    return JSON.parse(noComments) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function statSafe(p: string) {
  try {
    return fs.statSync(p);
  } catch {
    return null;
  }
}

const SURFACE_LABEL: Record<Surface, string> = {
  vscode: "VS Code",
  "vscode-insiders": "VS Code Insiders",
  vscodium: "VSCodium",
  cursor: "Cursor",
  cli: "Copilot CLI",
};

function editorStatus(
  surface: Surface,
  settingsPath: string,
): OtelStatus {
  const reasons: string[] = [];
  const st = statSafe(settingsPath);
  const settings = st ? parseJsonc(fs.readFileSync(settingsPath, "utf8")) : {};

  const enabled = settings[KEYS.enabled] === true;
  const exporter = typeof settings[KEYS.exporter] === "string" ? (settings[KEYS.exporter] as string) : undefined;
  const outfile = typeof settings[KEYS.outfile] === "string" ? (settings[KEYS.outfile] as string) : undefined;
  const captureContent = settings[KEYS.capture] === true;

  if (!enabled) {
    reasons.push("OTel telemetry is not enabled in settings.json.");
    return {
      surface,
      label: SURFACE_LABEL[surface],
      state: "off",
      reasons,
      settingsPath,
      captureContent,
    };
  }

  if (exporter && exporter !== "file") {
    reasons.push(`Exporter is "${exporter}", so signals do not land in a local file.`);
    return {
      surface,
      label: SURFACE_LABEL[surface],
      state: exporter === "otlp" ? "remote-only" : "misconfigured",
      reasons,
      settingsPath,
      captureContent,
    };
  }

  if (!outfile) {
    reasons.push("OTel is on but no output file is configured.");
    return {
      surface,
      label: SURFACE_LABEL[surface],
      state: "misconfigured",
      reasons,
      settingsPath,
      captureContent,
    };
  }

  const out = statSafe(outfile);
  if (!out || out.size === 0) {
    reasons.push(
      out
        ? "The output file exists but is empty."
        : "The configured output file has not been created yet.",
    );
    reasons.push("Reload the editor window, then send one chat message.");
    return {
      surface,
      label: SURFACE_LABEL[surface],
      state: "on-no-data",
      reasons,
      settingsPath,
      outfilePath: outfile,
      outfileSize: out?.size ?? 0,
      captureContent,
    };
  }

  if (!captureContent) {
    reasons.push("Content capture is off: token counts work, prompt text and tool schemas do not.");
  }

  return {
    surface,
    label: SURFACE_LABEL[surface],
    state: "on",
    reasons,
    settingsPath,
    outfilePath: outfile,
    outfileSize: out.size,
    lastSignalAt: new Date(out.mtimeMs).toISOString(),
    captureContent,
  };
}

function cliStatus(): OtelStatus {
  const reasons: string[] = [];
  const env = process.env;
  const enabled = env.COPILOT_OTEL_ENABLED === "true";
  const exporter = env.COPILOT_OTEL_EXPORTER_TYPE;
  const filePath = env.COPILOT_OTEL_FILE_EXPORTER_PATH;
  const endpoint = env.OTEL_EXPORTER_OTLP_ENDPOINT;
  const captureContent = env.OTEL_INSTRUMENTATION_GENAI_CAPTURE_MESSAGE_CONTENT === "true";

  if (endpoint) {
    reasons.push(`Telemetry is sent to ${endpoint}; this dashboard only reads local files.`);
    return { surface: "cli", label: SURFACE_LABEL.cli, state: "remote-only", reasons, captureContent };
  }

  // Even without env vars, a previous run may have left files behind.
  const otelDir = path.join(os.homedir(), ".copilot", "otel");
  let newest: { file: string; mtimeMs: number; size: number } | null = null;
  try {
    for (const f of fs.readdirSync(otelDir)) {
      if (!f.endsWith(".jsonl")) continue;
      const full = path.join(otelDir, f);
      const st = statSafe(full);
      if (st && (!newest || st.mtimeMs > newest.mtimeMs)) {
        newest = { file: full, mtimeMs: st.mtimeMs, size: st.size };
      }
    }
  } catch {
    /* directory absent — handled below */
  }

  if (newest && newest.size > 0) {
    return {
      surface: "cli",
      label: SURFACE_LABEL.cli,
      state: "on",
      reasons,
      outfilePath: newest.file,
      outfileSize: newest.size,
      lastSignalAt: new Date(newest.mtimeMs).toISOString(),
      captureContent,
    };
  }

  if (!enabled) {
    reasons.push("COPILOT_OTEL_ENABLED is not set in this process environment.");
    return { surface: "cli", label: SURFACE_LABEL.cli, state: "off", reasons, captureContent };
  }
  if (exporter && exporter !== "file") {
    reasons.push(`COPILOT_OTEL_EXPORTER_TYPE is "${exporter}", not "file".`);
    return { surface: "cli", label: SURFACE_LABEL.cli, state: "misconfigured", reasons, captureContent };
  }
  reasons.push("OTel is enabled but no .jsonl output has been written yet.");
  return {
    surface: "cli",
    label: SURFACE_LABEL.cli,
    state: "on-no-data",
    reasons,
    outfilePath: filePath,
    captureContent,
  };
}

export function getOtelStatuses(): OtelStatus[] {
  const out = discoverEditorRoots().map((r) => editorStatus(r.surface, r.settingsPath));
  out.push(cliStatus());
  return out;
}

export const VSCODE_SETTINGS_SNIPPET = `{
  "github.copilot.chat.otel.enabled": true,
  "github.copilot.chat.otel.exporterType": "file",
  "github.copilot.chat.otel.outfile": "${process.platform === "win32" ? "C:\\\\copilot-otel\\\\copilot-otel.jsonl" : "/tmp/copilot-otel.jsonl"}",
  "github.copilot.chat.otel.captureContent": true,
  "github.copilot.chat.otel.maxAttributeSizeChars": 0
}`;
