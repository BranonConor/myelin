import assert from "node:assert/strict";
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { Window } from "happy-dom";
import { BUILT_IN_BROWSER_ADAPTERS } from "../src/browser-adapters.js";
import { buildDocument } from "../src/build.js";
import { capabilityContractDigest, validateCapabilityBindings } from "../src/capability-checker.js";
import type { CapabilityBindingConfig, CapabilityGrantConfig, MyelinConfig } from "../src/config.js";
import { loadProject } from "../src/project.js";

const source = `app "High risk capabilities"
  capability ProductAnalytics: analytics
    permissions
      operation "record"
      event "opened"
      property "source"
      purpose "product"
      consent "required"
    effect record(input: record { event: string, purpose: string, consent: string, properties: record { source: string } })
      success record { recorded: boolean }
      failure consent
      failure denied
      sensitive input
      sensitive success
      sensitive failure

  capability Identity: authentication
    permissions
      operation "sign-in"
      provider "local"
      providerIntegrity "sha256-provider"
      redirectOrigin "https://myelin.test"
      scope "profile"
    effect sign-in(input: record { provider: string, redirectOrigin: string, scopes: list<string> })
      success record { authenticated: boolean, provider: string, subject: string, scopes: list<string> }
      failure denied
      failure invalid
      failure provider
      sensitive input
      sensitive success
      sensitive failure

  capability Checkout: payments
    permissions
      operation "confirm"
      currency "USD"
      amount 1250
      provider "local"
      providerIntegrity "sha256-provider"
      confirmation true
    effect confirm(input: record { provider: string, currency: string, amount: number, intent: string })
      success record { confirmed: boolean, intent: string }
      failure denied
      failure invalid
      failure provider
      sensitive input
      sensitive success
      sensitive failure

  capability Documents: files
    permissions
      operation "open"
      accept "text/plain"
      accept ".txt"
      count 1
      size 8
    effect open(input: record {})
      success record { files: list<record { handle: string, mediaType: string, size: number, lastModified: number }> }
      failure denied
      failure invalid
      failure size
      failure type
      sensitive input
      sensitive success
      sensitive failure

  capability Catalog: custom
    permissions
      class "com.example.catalog"
      operation "read"
      resource "products"
      redaction "opaque"
    effect read(input: record { id: string })
      success record { found: boolean }
      failure denied

  capabilities
    use analytics: ProductAnalytics
    use identity: Identity
    use checkout: Checkout
    use documents: Documents
    use catalog: Catalog

  state
    analyticsStatus: string = "idle"
    authStatus: string = "idle"
    paymentStatus: string = "idle"
    fileStatus: string = "idle"
    customStatus: string = "idle"

  structure
    screen home

  behavior
    action recordAllowed
      await result = analytics.record({ event: "opened", purpose: "product", consent: "granted", properties: { source: "home" } })
        policy latest
        outcome
          success value
            set analyticsStatus = "recorded"
          failure
            case consent
              set analyticsStatus = "consent"
            case denied
              set analyticsStatus = "denied"
          cancelled
            set analyticsStatus = "cancelled"

    action recordDenied
      await result = analytics.record({ event: "opened", purpose: "product", consent: "denied", properties: { source: "home" } })
        policy latest
        outcome
          success value
            set analyticsStatus = "unexpected"
          failure
            case consent
              set analyticsStatus = "consent"
            case denied
              set analyticsStatus = "denied"
          cancelled
            set analyticsStatus = "cancelled"

    action signIn
      await result = identity.sign-in({ provider: "local", redirectOrigin: "https://myelin.test", scopes: ["profile"] })
        policy latest
        outcome
          success value
            set authStatus = value.subject
          failure
            otherwise
              set authStatus = "denied"
          cancelled
            set authStatus = "cancelled"

    action signInDenied
      await result = identity.sign-in({ provider: "local", redirectOrigin: "https://evil.example", scopes: ["profile"] })
        policy latest
        outcome
          success value
            set authStatus = "unexpected"
          failure
            otherwise
              set authStatus = "denied"
          cancelled
            set authStatus = "cancelled"

    action confirmPayment
      await result = checkout.confirm({ provider: "local", currency: "USD", amount: 1250, intent: "opaque-intent" })
        policy latest
        outcome
          success value
            set paymentStatus = "confirmed"
          failure
            otherwise
              set paymentStatus = "denied"
          cancelled
            set paymentStatus = "cancelled"

    action openFile
      await result = documents.open({})
        policy latest
        outcome
          success value
            set fileStatus = "opened"
          failure
            case denied
              set fileStatus = "denied"
            case invalid
              set fileStatus = "invalid"
            case size
              set fileStatus = "size"
            case type
              set fileStatus = "type"
          cancelled
            set fileStatus = "cancelled"

    action readCatalog
      await result = catalog.read({ id: "product-1" })
        policy latest
        outcome
          success value
            set customStatus = "found"
          failure
            case denied
              set customStatus = "denied"
          cancelled
            set customStatus = "cancelled"
`;

const customIdentity = {
  id: "example.catalog",
  version: "1.0.0",
  integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
  targets: ["vanilla"],
};

interface RuntimeApi {
  invoke(name: string): void;
  installAdapter(alias: string, adapter: Record<string, unknown>): boolean;
  getState(): Record<string, unknown>;
  getTrace(): Array<Record<string, unknown>>;
}

async function buildFixture(): Promise<{ root: string; script: string }> {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "myelin-high-risk-")));
  await writeFile(path.join(root, "app.myl"), source, "utf8");
  const project = await loadProject("app.myl", root, "0.4");
  assert.deepEqual(project.diagnostics, []);
  const bindings: Record<string, CapabilityBindingConfig> = {};
  const grants: Record<string, CapabilityGrantConfig> = {};
  const classes = {
    analytics: "analytics",
    identity: "authentication",
    checkout: "payments",
    documents: "files",
    catalog: "custom",
  } as const;
  for (const [alias, effectClass] of Object.entries(classes)) {
    const declaration = project.entry.capabilities.find((capability) => capability.effectClass === effectClass)!;
    bindings[alias] = {
      contract: {
        module: "app.myl",
        name: declaration.name,
        digest: capabilityContractDigest("app.myl", declaration),
      },
      adapter: effectClass === "custom" ? customIdentity : BUILT_IN_BROWSER_ADAPTERS[effectClass].identity,
      publicOptions: effectClass === "authentication" || effectClass === "payments"
        ? {
            providers: { local: { integrity: "sha256-provider" } },
          }
        : {},
    };
    grants[alias] = {
      operations: declaration.effects.map((effect) => effect.name),
      permissions: Object.fromEntries([...new Set(declaration.permissions.map((permission) => permission.name))].map((name) => [
        name,
        declaration.permissions.filter((permission) => permission.name === name).map((permission) => permission.value ?? true),
      ])),
    };
  }
  const config: MyelinConfig = {
    languageVersion: "0.4",
    entries: ["app.myl"],
    targets: [{ id: "web", type: "vanilla", outDir: "dist", styling: "css-files", script: "module" }],
    capabilities: {
      bindings,
      grants,
      policy: {
        customClasses: {
          "com.example.catalog": {
            operations: ["read"],
            resources: ["products"],
            redaction: "opaque",
            targets: ["vanilla"],
            enforcement: "runtime",
            adapters: [customIdentity],
          },
        },
      },
    },
    resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
  };
  const preflight = validateCapabilityBindings(project, config, config.targets![0]!);
  assert.deepEqual(preflight.diagnostics, []);
  assert.equal(preflight.manifest?.capabilities.find((entry) => entry.alias === "catalog")?.sensitivity.redaction, "opaque");
  await buildDocument(project.entry, undefined, config, root, true, project);
  return { root, script: await readFile(path.join(root, "dist/app.js"), "utf8") };
}

function runBrowser(script: string): { window: Window; api: RuntimeApi; events: string[] } {
  const window = new Window({ url: "https://myelin.test/" });
  const root = window.document.createElement("div");
  root.dataset.myelinRoot = "";
  root.dataset.myelinUnprerendered = "";
  window.document.body.append(root);
  const events: string[] = [];
  root.addEventListener("myelin:analytics", () => events.push("analytics"));
  root.addEventListener("myelin:authentication-navigation", () => events.push("authentication"));
  root.addEventListener("myelin:payment-confirmation", () => events.push("payment"));
  const context = vm.createContext({
    document: window.document,
    history: window.history,
    location: window.location,
    localStorage: window.localStorage,
    sessionStorage: window.sessionStorage,
    CustomEvent: window.CustomEvent,
    URL,
    Blob,
    File: window.File,
    TextEncoder,
    AbortController,
    Error,
    JSON,
    Math,
    Number,
    Object,
    Array,
    String,
    Boolean,
    Set,
    Map,
    BigInt,
    Promise,
    setTimeout,
    clearTimeout,
    confirm: () => true,
  }) as vm.Context & { myelin: RuntimeApi };
  vm.runInContext(script, context);
  return { window, api: context.myelin, events };
}

test("high-risk built-ins and registered custom adapters enforce authority with redacted deterministic artifacts", async () => {
  const first = await buildFixture();
  const second = await buildFixture();
  const browser = runBrowser(first.script);
  try {
    for (const file of ["app.js", "myelin.manifest.json", "myelin.sources.json", "myelin.capabilities.json", "myelin.authority.json", "myelin.csp.json"]) {
      assert.equal(
        await readFile(path.join(first.root, "dist", file), "utf8"),
        await readFile(path.join(second.root, "dist", file), "utf8"),
      );
    }
    assert.equal(browser.api.installAdapter("catalog", {
      ...customIdentity,
      invoke(_request: unknown, complete: (outcome: unknown) => void) {
        complete({ kind: "success", value: { found: true } });
      },
    }), true);

    browser.api.invoke("recordAllowed");
    assert.equal(browser.api.getState().analyticsStatus, "recorded");
    browser.api.invoke("recordDenied");
    assert.equal(browser.api.getState().analyticsStatus, "consent");

    browser.api.invoke("signIn");
    assert.equal(browser.api.getState().authStatus, "");
    browser.api.invoke("signInDenied");
    assert.equal(browser.api.getState().authStatus, "denied");

    browser.api.invoke("confirmPayment");
    assert.equal(browser.api.getState().paymentStatus, "confirmed");
    browser.api.invoke("readCatalog");
    assert.equal(browser.api.getState().customStatus, "found");

    browser.api.invoke("openFile");
    const input = browser.window.document.querySelector('input[type="file"]')!;
    const oversized = new browser.window.File(["too-large"], "private.txt", { type: "text/plain", lastModified: 1 });
    Object.defineProperty(input, "files", { configurable: true, value: [oversized] });
    input.dispatchEvent(new browser.window.Event("change"));
    assert.equal(browser.api.getState().fileStatus, "size");

    assert.deepEqual(browser.events, ["analytics", "authentication", "payment"]);
    const serialized = [
      await readFile(path.join(first.root, "dist/myelin.manifest.json"), "utf8"),
      await readFile(path.join(first.root, "dist/myelin.capabilities.json"), "utf8"),
      JSON.stringify(browser.api.getTrace()),
    ].join("\n");
    for (const forbidden of ["private.txt", "opaque-intent", "user-1", "too-large", "provider message", "card-number"]) {
      assert.doesNotMatch(serialized, new RegExp(forbidden, "u"));
    }
  } finally {
    await rm(first.root, { recursive: true, force: true });
    await rm(second.root, { recursive: true, force: true });
  }
});

test("high-risk checker rejects secret fields, missing consent, unsafe retries, paths, and unregistered custom adapters", async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "myelin-high-risk-invalid-")));
  try {
    await writeFile(path.join(root, "app.myl"), source
      .replace('      consent "required"\n', "")
      .replace("success record { authenticated: boolean, provider: string, subject: string, scopes: list<string> }", "success record { token: string }")
      .replace("effect confirm(input:", "effect confirm(input:")
      .replace("      sensitive input\n      sensitive success\n      sensitive failure\n\n  capability Documents", "      idempotent\n      sensitive input\n      sensitive success\n      sensitive failure\n\n  capability Documents")
      .replace("effect open(input: record {})", "effect open(input: record { path: string })"), "utf8");
    const project = await loadProject("app.myl", root, "0.4");
    const config: MyelinConfig = {
      languageVersion: "0.4",
      entries: ["app.myl"],
      capabilities: { bindings: {}, grants: {} },
      resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
    };
    const diagnostics = validateCapabilityBindings(project, config, { id: "web", type: "vanilla", outDir: "dist" }).diagnostics;
    for (const code of ["MYL5006", "MYL5012", "MYL5017", "MYL5018"]) {
      assert.ok(diagnostics.some((diagnostic) => diagnostic.code === code), `missing ${code}`);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
