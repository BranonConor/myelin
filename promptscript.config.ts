import type { PromptScriptConfig } from "./src/config.js";

export default {
  entries: ["examples/calm-journal.ps"],
  targets: [
    {
      id: "web",
      type: "vanilla",
      outDir: "generated/calm-journal",
      styling: "css-files",
      script: "module",
    },
  ],
  resolution: {
    lockDirectory: ".promptscript",
    provider: {
      adapter: "mock",
    },
    harness: {
      mode: "cli",
    },
  },
} satisfies PromptScriptConfig;
