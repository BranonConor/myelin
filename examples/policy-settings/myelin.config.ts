import type { MyelinConfig } from "../../src/config.js";

export default {
  languageVersion: "0.6",
  entries: ["examples/policy-settings/proposed.myl"],
  targets: [{ id: "web", type: "vanilla", outDir: "examples/policy-settings/dist" }],
  resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
} satisfies MyelinConfig;
