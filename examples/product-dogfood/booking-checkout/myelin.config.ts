import type { MyelinConfig } from "../../../src/config.js";

const networkPermissions = {
  origin: ["https://dogfood.invalid"],
  method: ["GET"],
  path: ["/fixtures"],
  operation: ["read"],
  requestBytes: [4096],
  responseBytes: [32768],
};
const paymentPermissions = {
  operation: ["confirm"],
  currency: ["USD"],
  amount: [500],
  provider: ["dogfood"],
  providerIntegrity: ["sha256-dogfood-provider"],
  confirmation: [true],
};

export default {
  languageVersion: "0.6",
  entries: ["examples/product-dogfood/booking-checkout/app.myl"],
  targets: [{ id: "web", type: "vanilla", outDir: "examples/product-dogfood/booking-checkout/dist" }],
  resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
  integrations: {
    authorityProfiles: {
      workshopCatalogRead: { effectClass: "network", permissions: networkPermissions },
      workshopPayment: { effectClass: "payments", permissions: paymentPermissions },
    },
    bindings: {
      workshopCatalog: {
        contract: {
          module: "examples/product-dogfood/booking-checkout/app.myl",
          name: "workshopCatalog",
          digest: "6e156000c676394beb2c79d71053c409c4cf64dbb95a01f22f1a04e4bb6dd2c3",
        },
        authorityProfile: "workshopCatalogRead",
        adapter: { id: "myelin.dogfood.workshops", version: "1.0.0", integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=", targets: ["vanilla"] },
        implementation: { module: "@myelin/dogfood-workshops", integrity: "sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=" },
        credentialSource: { id: "dogfood-workshops-credential" },
        grant: { operations: ["workshops"], permissions: networkPermissions },
      },
      workshopCheckout: {
        contract: {
          module: "examples/product-dogfood/booking-checkout/app.myl",
          name: "workshopCheckout",
          digest: "8ad71286c48ce26a3a5032341a67818f73965ddeaf18d87617ac7a913423f683",
        },
        authorityProfile: "workshopPayment",
        adapter: { id: "myelin.dogfood.checkout", version: "1.0.0", integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=", targets: ["vanilla"] },
        implementation: { module: "@myelin/dogfood-checkout", integrity: "sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=" },
        credentialSource: { id: "dogfood-checkout-credential" },
        grant: { operations: ["confirm"], permissions: paymentPermissions },
      },
    },
  },
} satisfies MyelinConfig;
