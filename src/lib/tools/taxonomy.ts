import type { ToolCategory } from "@/lib/types";

/**
 * Raw Copilot tool id -> friendly name + category.
 *
 * The keys here were taken from the tool ids actually present in the local
 * session files; anything unmatched still resolves through the heuristics
 * below rather than being dropped.
 */
const EXACT: Record<string, { name: string; category: ToolCategory }> = {
  copilot_readFile: { name: "read_file", category: "Read" },
  copilot_createFile: { name: "create_file", category: "Write" },
  copilot_replaceString: { name: "edit_file", category: "Edit" },
  copilot_multiReplaceString: { name: "multi_edit_file", category: "Edit" },
  copilot_applyPatch: { name: "apply_patch", category: "Edit" },
  copilot_createDirectory: { name: "create_directory", category: "Write" },
  copilot_findTextInFiles: { name: "grep", category: "Grep" },
  copilot_findFiles: { name: "glob", category: "Glob" },
  copilot_listDirectory: { name: "list_directory", category: "Glob" },
  copilot_searchCodebase: { name: "search_codebase", category: "Grep" },
  copilot_getErrors: { name: "get_errors", category: "Read" },
  copilot_getChangedFiles: { name: "get_changed_files", category: "Read" },
  copilot_fetchWebPage: { name: "fetch_web_page", category: "Web" },
  vscode_fetchWebPage_internal: { name: "fetch_web_page", category: "Web" },
  open_browser_page: { name: "open_browser_page", category: "Web" },
  copilot_memory: { name: "memory", category: "Other" },
  run_in_terminal: { name: "shell", category: "Bash" },
  send_to_terminal: { name: "shell_input", category: "Bash" },
  get_terminal_output: { name: "shell_output", category: "Bash" },
  kill_terminal: { name: "shell_kill", category: "Bash" },
  manage_todo_list: { name: "todo", category: "Todo" },
  runSubagent: { name: "subagent", category: "Task" },
  task_complete: { name: "task_complete", category: "Task" },
  tool_search: { name: "tool_search", category: "Other" },
  vscode_askQuestions: { name: "ask_questions", category: "Other" },
  selectEnvironment: { name: "select_environment", category: "Other" },
  configure_python_environment: { name: "configure_python_env", category: "Other" },
  install_python_packages: { name: "install_python_packages", category: "Other" },
};

export type NormalisedTool = {
  name: string;
  category: ToolCategory;
  isMcp: boolean;
  mcpServer?: string;
};

export function normaliseTool(rawId: string | undefined): NormalisedTool {
  const raw = rawId ?? "";
  const exact = EXACT[raw];
  if (exact) return { ...exact, isMcp: false };

  // MCP tools arrive as `mcp_<server>_<tool>`, and some extensions register
  // ids like `azure_resources-query_azure_resource_graph`.
  if (raw.startsWith("mcp_")) {
    const parts = raw.slice(4).split("_");
    const server = parts.shift() ?? "unknown";
    return {
      name: parts.join("_") || raw,
      category: "MCP",
      isMcp: true,
      mcpServer: server,
    };
  }

  if (/^[a-z0-9]+_[a-z0-9-]+-/.test(raw)) {
    const server = raw.split("-")[0];
    return { name: raw, category: "MCP", isMcp: true, mcpServer: server };
  }

  // Fall back to shape-based guessing so new built-ins land somewhere sensible.
  const lower = raw.toLowerCase();
  const guess: ToolCategory = /terminal|shell|command|run/.test(lower)
    ? "Bash"
    : /read|get|view|open/.test(lower)
      ? "Read"
      : /replace|edit|patch|apply/.test(lower)
        ? "Edit"
        : /create|write/.test(lower)
          ? "Write"
          : /find|search|grep/.test(lower)
            ? "Grep"
            : /list|glob|dir/.test(lower)
              ? "Glob"
              : /fetch|web|browser|http/.test(lower)
                ? "Web"
                : "Other";

  return { name: raw || "unknown", category: raw ? guess : "Other", isMcp: false };
}

export const CATEGORY_ORDER: ToolCategory[] = [
  "Read",
  "Edit",
  "Write",
  "Bash",
  "Grep",
  "Glob",
  "Task",
  "Todo",
  "Web",
  "MCP",
  "Other",
];
