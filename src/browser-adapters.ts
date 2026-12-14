import type { CapabilityAdapterIdentity, PublicConfigValue } from "./config.js";

export type CoreBrowserCapabilityClass = "form" | "navigation" | "storage" | "network";

export interface BuiltInBrowserAdapter {
  effectClass: CoreBrowserCapabilityClass;
  identity: CapabilityAdapterIdentity;
}

export const BUILT_IN_BROWSER_ADAPTERS: Record<CoreBrowserCapabilityClass, BuiltInBrowserAdapter> = {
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
};

export function builtInBrowserAdapterForId(id: string): BuiltInBrowserAdapter | undefined {
  return Object.values(BUILT_IN_BROWSER_ADAPTERS).find((adapter) => adapter.identity.id === id);
}

export function isPublicAdapterOptions(
  value: Record<string, PublicConfigValue> | undefined,
): value is Record<string, PublicConfigValue> {
  return value !== undefined;
}
