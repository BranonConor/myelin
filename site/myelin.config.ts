import type { MyelinConfig } from "../src/config.js";

export default {
  languageVersion: "0.6",
  entries: ["site/app.myl"],
  targets: [
    {
      id: "marketing-semantic-reference",
      type: "vanilla",
      outDir: "site/dist/myelin-reference",
      styling: "css-files",
      script: "module",
    },
  ],
  resolution: {
    provider: { adapter: "mock" },
    harness: { mode: "cli" },
  },
} satisfies MyelinConfig;
