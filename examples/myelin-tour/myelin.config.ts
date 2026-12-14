import type { MyelinConfig } from "../../src/config.js";

export default {
  entries: ["examples/myelin-tour/app.myl"],
  targets: [
    {
      id: "tour-web",
      type: "vanilla",
      outDir: "examples/myelin-tour/dist",
      styling: "css-files",
      script: "module",
    },
  ],
  resolution: {
    lockDirectory: "examples/myelin-tour/.myelin",
    provider: {
      adapter: "mock",
    },
    harness: {
      mode: "cli",
    },
  },
} satisfies MyelinConfig;
