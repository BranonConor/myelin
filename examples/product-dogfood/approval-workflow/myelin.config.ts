import type { MyelinConfig } from "../../../src/config.js";

const networkPermissions = {
  origin: ["https://dogfood.invalid"],
  method: ["GET", "POST"],
  path: ["/fixtures"],
  operation: ["read", "write"],
  requestBytes: [4096],
  responseBytes: [32768],
};
const storagePermissions = {
  namespace: ["approval-preferences"],
  key: ["density"],
  operation: ["write"],
  persistence: ["local"],
  sensitivity: ["public"],
  quota: [1024],
};

export default {
  languageVersion: "0.6",
  entries: ["examples/product-dogfood/approval-workflow/app.myl"],
  targets: [{ id: "web", type: "vanilla", outDir: "examples/product-dogfood/approval-workflow/dist" }],
  resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
  integrations: {
    authorityProfiles: {
      approvalWorkflow: { effectClass: "network", permissions: networkPermissions },
      approvalPreferenceWrite: { effectClass: "storage", permissions: storagePermissions },
    },
    bindings: {
      approvalService: {
        contract: {
          module: "examples/product-dogfood/approval-workflow/app.myl",
          name: "approvalService",
          digest: "9dfb16d006f77d79a82d80f0b6b3e1f646e268680d9ee2c5a09602b3c4a5ea78",
        },
        authorityProfile: "approvalWorkflow",
        adapter: { id: "myelin.dogfood.approval", version: "1.0.0", integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=", targets: ["vanilla"] },
        implementation: { module: "@myelin/dogfood-approval", integrity: "sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=" },
        credentialSource: { id: "dogfood-approval-credential" },
        grant: { operations: ["requests", "decision"], permissions: networkPermissions },
      },
      approvalPreferences: {
        contract: {
          module: "examples/product-dogfood/approval-workflow/app.myl",
          name: "approvalPreferences",
          digest: "22817dd68eac4284808769e21e5dde43a5be6e73dd6f39959ee28f976136c4aa",
        },
        authorityProfile: "approvalPreferenceWrite",
        adapter: { id: "myelin.dogfood.preferences", version: "1.0.0", integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=", targets: ["vanilla"] },
        implementation: { module: "@myelin/dogfood-preferences", integrity: "sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=" },
        credentialSource: { id: "dogfood-preferences-credential" },
        grant: { operations: ["density"], permissions: storagePermissions },
      },
    },
  },
} satisfies MyelinConfig;
