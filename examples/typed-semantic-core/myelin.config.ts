import type { MyelinConfig } from "../../src/config.js";

export default {
  languageVersion: "0.2",
  entries: ["examples/typed-semantic-core/app.myl"],
  targets: [
    {
      id: "typed-web",
      type: "vanilla",
      outDir: "examples/typed-semantic-core/dist",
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
