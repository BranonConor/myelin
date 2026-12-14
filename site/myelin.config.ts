import type { MyelinConfig } from "../src/config.js";

export default {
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
