import type { MyelinConfig } from "../../../src/config.js";

const permissions = {
  origin: ["https://dogfood.invalid"],
  method: ["GET"],
  path: ["/fixtures"],
  operation: ["read"],
  requestBytes: [4096],
  responseBytes: [32768],
};

export default {
  languageVersion: "0.6",
  entries: ["examples/product-dogfood/support-directory/app.myl"],
  targets: [{ id: "web", type: "vanilla", outDir: "examples/product-dogfood/support-directory/dist" }],
  resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
  integrations: {
    authorityProfiles: {
      supportDirectoryRead: { effectClass: "network", permissions },
    },
    bindings: {
      supportDirectory: {
        contract: {
          module: "examples/product-dogfood/support-directory/app.myl",
          name: "supportDirectory",
          digest: "96b27a99c2f89556bfb321a64438cab9d82b62e1636884ffd51b8e932e760cc8",
        },
        authorityProfile: "supportDirectoryRead",
        adapter: { id: "myelin.dogfood.support-directory", version: "1.0.0", integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=", targets: ["vanilla"] },
        implementation: { module: "@myelin/dogfood-support-directory", integrity: "sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=" },
        credentialSource: { id: "dogfood-directory-credential" },
        grant: { operations: ["people", "detail"], permissions },
      },
    },
  },
} satisfies MyelinConfig;
