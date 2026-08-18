import js from "@eslint/js";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";
import { defineConfig, globalIgnores } from "eslint/config";

/**
 * Replaces `eslint-config-next`, which brought rules for a framework this no
 * longer uses — its `no-html-link-for-pages` and image rules have nothing to
 * check, and it pulled Next in as a dependency purely to lint.
 *
 * The two halves run in different environments, so their globals differ: the
 * host is Node, the webview is a browser with no Node builtins at all.
 */
export default defineConfig([
  globalIgnores([".next/**", "dist/**", "media/**", "node_modules/**", "*.vsix"]),
  js.configs.recommended,
  ...tseslint.configs.recommended,
  reactHooks.configs["recommended-latest"],
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
    },
  },
  {
    files: ["build.mjs", "scripts/**/*.{ts,mjs}"],
    languageOptions: { globals: globals.node },
  },
]);
