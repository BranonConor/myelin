import type { MyelinConfig } from "../../src/config.js";

export default {
  languageVersion: "0.3",
  entries: ["examples/keyed-task-list/app.myl"],
  targets: [
    {
      id: "keyed-web",
      type: "vanilla",
      outDir: "examples/keyed-task-list/dist",
      styling: "css-files",
      script: "module",
    },
  ],
  resolution: {
    provider: {
      adapter: "mock",
    },
    harness: {
      mode: "cli",
    },
  },
} satisfies MyelinConfig;
