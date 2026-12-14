import type { MyelinConfig } from "../../src/config.js";

export default {
  entries: ["examples/semantic-review/proposed.myl"],
  targets: [{
    id: "review-preview",
    type: "vanilla",
    outDir: "examples/semantic-review/dist",
    styling: "inline",
    script: "module",
  }],
  resolution: {
    lockDirectory: "examples/semantic-review/.myelin",
    provider: { adapter: "mock" },
    harness: { mode: "cli" },
  },
} satisfies MyelinConfig;
