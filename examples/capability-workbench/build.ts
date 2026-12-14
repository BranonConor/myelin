import path from "node:path";
import {
  BUILT_IN_BROWSER_ADAPTERS,
  buildDocument,
  capabilityContractDigest,
  loadProject,
  type CapabilityAdapterIdentity,
  type CapabilityBindingConfig,
  type CapabilityGrantConfig,
  type MyelinConfig,
} from "../../src/index.js";

const root = import.meta.dirname;
const customIdentity: CapabilityAdapterIdentity = {
  id: "example.catalog.mock",
  version: "1.0.0",
  integrity: "sha256-IL3fNesWjhSCpho4qLA1qMSv0oingniA6/Elux29EEQ=",
  targets: ["vanilla"],
};

await buildExample("browser.myl", "dist/browser", {
  ProfileForm: ["profile", "form"],
  AppNavigation: ["navigation", "navigation"],
  Preferences: ["preferences", "storage"],
  Directory: ["directory", "network"],
});
await buildExample("high-risk.myl", "dist/high-risk", {
  ProductAnalytics: ["analytics", "analytics"],
  Identity: ["identity", "authentication"],
  Checkout: ["checkout", "payments"],
  Documents: ["documents", "files"],
  Catalog: ["catalog", "custom"],
});

async function buildExample(
  entry: string,
  outDir: string,
  aliases: Record<string, [string, keyof typeof BUILT_IN_BROWSER_ADAPTERS | "custom"]>,
): Promise<void> {
  const project = await loadProject(entry, root, "0.4");
  const bindings: Record<string, CapabilityBindingConfig> = {};
  const grants: Record<string, CapabilityGrantConfig> = {};
  for (const declaration of project.entry.capabilities) {
    const [alias, effectClass] = aliases[declaration.name]!;
    const adapter = effectClass === "custom" ? customIdentity : BUILT_IN_BROWSER_ADAPTERS[effectClass].identity;
    bindings[alias] = {
      contract: {
        module: entry,
        name: declaration.name,
        digest: capabilityContractDigest(entry, declaration),
      },
      adapter,
      ...(effectClass === "custom" ? {
        source: {
          module: "./local-catalog-adapter.mjs",
          export: "catalogAdapter",
          integrity: adapter.integrity,
        },
      } : {}),
      publicOptions: effectClass === "navigation"
        ? { routes: { profile: { path: "/profiles/:name", title: "Profile", heading: "title" } } }
        : effectClass === "storage"
          ? { schemaVersion: 1 }
          : effectClass === "network"
            ? { operations: { load: { origin: "https://api.example.test", method: "GET", path: "/profile" } } }
            : effectClass === "authentication" || effectClass === "payments"
              ? { providers: { local: { integrity: "sha256-provider" } } }
              : {},
    };
    grants[alias] = {
      operations: declaration.effects.map((effect) => effect.name),
      permissions: Object.fromEntries([...new Set(declaration.permissions.map(({ name }) => name))].map((name) => [
        name,
        declaration.permissions.filter((permission) => permission.name === name).map((permission) => permission.value ?? true),
      ])),
    };
  }
  const config: MyelinConfig = {
    languageVersion: "0.4",
    entries: [entry],
    targets: [{ id: "web", type: "vanilla", outDir, styling: "css-files", script: "module" }],
    capabilities: {
      bindings,
      grants,
      policy: {
        customClasses: entry === "high-risk.myl" ? {
          "com.example.catalog": {
            operations: ["read"],
            resources: ["products"],
            redaction: "opaque",
            targets: ["vanilla"],
            enforcement: "runtime",
            adapters: [customIdentity],
          },
        } : {},
      },
    },
    resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
  };
  await buildDocument(project.entry, undefined, config, root, true, project);
  console.log(`Built ${path.relative(process.cwd(), path.join(root, outDir))}`);
}
