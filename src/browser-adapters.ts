import type { CapabilityAdapterIdentity, PublicConfigValue } from "./config.js";

export type BuiltInBrowserCapabilityClass =
  | "form"
  | "navigation"
  | "storage"
  | "network"
  | "analytics"
  | "authentication"
  | "payments"
  | "files";

export interface BuiltInBrowserAdapter {
  effectClass: BuiltInBrowserCapabilityClass;
  identity: CapabilityAdapterIdentity;
}

export const BUILT_IN_BROWSER_ADAPTERS: Record<BuiltInBrowserCapabilityClass, BuiltInBrowserAdapter> = {
  form: {
    effectClass: "form",
    identity: {
      id: "myelin.browser.form",
      version: "1.0.0",
      integrity: "sha256-M92/oHXP/tJ5f3JBzeOyu05bA5yA6mkF81hwrxeZWo8=",
      targets: ["vanilla"],
    },
  },
  navigation: {
    effectClass: "navigation",
    identity: {
      id: "myelin.browser.navigation",
      version: "1.0.0",
      integrity: "sha256-b8nVmcNVFmkwUXiqp1c8392LW71iGdpVHLXeJEcbYlc=",
      targets: ["vanilla"],
    },
  },
  storage: {
    effectClass: "storage",
    identity: {
      id: "myelin.browser.storage",
      version: "1.0.0",
      integrity: "sha256-oHXGqbGXS33n8sA4JDbryZcRRG0RwtaYoBmo/Ngw8JQ=",
      targets: ["vanilla"],
    },
  },
  network: {
    effectClass: "network",
    identity: {
      id: "myelin.browser.network",
      version: "1.0.0",
      integrity: "sha256-tWC+ur6KRxujsSsQESffdrRi7IHfXPWQnZUA1T4TwhM=",
      targets: ["vanilla"],
    },
  },
  analytics: {
    effectClass: "analytics",
    identity: {
      id: "myelin.browser.analytics",
      version: "1.0.0",
      integrity: "sha256-y82pvVQfPR+5RJkZQ7v6PcU4dH6EMIiwVcojE4/2A6E=",
      targets: ["vanilla"],
    },
  },
  authentication: {
    effectClass: "authentication",
    identity: {
      id: "myelin.browser.authentication",
      version: "1.0.0",
      integrity: "sha256-EiWYXfPSR5oTGnrVN4bw8AW8oPfSqjxSCOe/5pTkbhM=",
      targets: ["vanilla"],
    },
  },
  payments: {
    effectClass: "payments",
    identity: {
      id: "myelin.browser.payments",
      version: "1.0.0",
      integrity: "sha256-zgUfnh7Ij7lI+r8qkoCIa6jhI6A1kCh0yRaKRhv13nA=",
      targets: ["vanilla"],
    },
  },
  files: {
    effectClass: "files",
    identity: {
      id: "myelin.browser.files",
      version: "1.0.0",
      integrity: "sha256-NH1R36UiZqP+QmQdO8tAawtG4lBzoKWGbqxCSBFBhtM=",
      targets: ["vanilla"],
    },
  },
};

export function builtInBrowserAdapterForId(id: string): BuiltInBrowserAdapter | undefined {
  return Object.values(BUILT_IN_BROWSER_ADAPTERS).find((adapter) => adapter.identity.id === id);
}

export function isPublicAdapterOptions(
  value: Record<string, PublicConfigValue> | undefined,
): value is Record<string, PublicConfigValue> {
  return value !== undefined;
}
