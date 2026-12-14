import type { MyelinConfig } from "./src/config.js";

export default {
  entries: ["examples/calm-journal.myl"],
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
    lockDirectory: ".myelin",
    provider: {
      adapter: "mock",
    },
    harness: {
      mode: "cli",
    },
  },
} satisfies MyelinConfig;
