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
import { validateProject } from "../src/component-checker.js";
import type { CapabilityBindingConfig, CapabilityGrantConfig, MyelinConfig } from "../src/config.js";
import { loadProject } from "../src/project.js";
import { validateDocument } from "../src/validate.js";

const source = `app "Browser capabilities"
  capability ProfileForm: form
    permissions
      form "profile"
      field "displayName"
      field "email"
      validation "native"
    effect submit(input: record {})
      success record { displayName: string, email: string }
      failure invalid record { fields: list<record { field: string, message: string }> }
      failure denied

  capability AppNavigation: navigation
    permissions
      route "profile"
      history "push"
      history "replace"
    effect go(input: record { route: string, params: record { name: string }, history: string })
      success record {}
      failure invalid
      failure denied

  capability Preferences: storage
    permissions
      namespace "prefs"
      key "profile"
      operation "write"
      persistence "local"
      sensitivity "private"
      quota 256
    effect write(input: record { namespace: string, key: string, value: record { name: string } })
      success record {}
      failure quota
      failure denied
      failure unavailable

  capability Directory: network
    permissions
      origin "https://api.example.test"
      method "GET"
      path "/profile"
      operation "load"
      credential "omit"
      requestBytes 0
      responseBytes 128
    effect load(input: record {})
      success record { message: string }
      failure offline retryable
      failure http
      failure schema
      failure size
      failure denied
      idempotent

  capabilities
    use profile: ProfileForm
    use navigation: AppNavigation
    use preferences: Preferences
    use directory: Directory

  state
    formStatus: string = "idle"
    navigationStatus: string = "idle"
    storageStatus: string = "idle"
    networkStatus: string = "idle"

  structure
    form profileForm form "profile" action submitProfile
      input displayName label "Display name" field "displayName" required true
      input email label "Email" field "email" type "email" required true
      button save "Save" submit true
    heading profileHeading "Profile" level 1

  behavior
    action submitProfile
      await submission = profile.submit({})
        policy latest
        outcome
          success value
            set formStatus = value.displayName
          failure
            case invalid errors
              set formStatus = "invalid"
            case denied
              set formStatus = "denied"
          cancelled
            set formStatus = "cancelled"

    action navigateProfile
      await navigationResult = navigation.go({ route: "profile", params: { name: "Ada" }, history: "push" })
        policy latest
        outcome
          success value
            set navigationStatus = "profile"
          failure
            case invalid
              set navigationStatus = "invalid"
            case denied
              set navigationStatus = "denied"
          cancelled
            set navigationStatus = "cancelled"

    action navigateDenied
      await navigationResult = navigation.go({ route: "admin", params: { name: "Ada" }, history: "push" })
        policy latest
        outcome
          success value
            set navigationStatus = "unexpected"
          failure
            case invalid
              set navigationStatus = "invalid"
            case denied
              set navigationStatus = "denied"
          cancelled
            set navigationStatus = "cancelled"

    action navigateReplace
      await navigationResult = navigation.go({ route: "profile", params: { name: "Grace" }, history: "replace" })
        policy latest
        outcome
          success value
            set navigationStatus = "replaced"
          failure
            case invalid
              set navigationStatus = "invalid"
            case denied
              set navigationStatus = "denied"
          cancelled
            set navigationStatus = "cancelled"

    action savePreference
      await saved = preferences.write({ namespace: "prefs", key: "profile", value: { name: "Ada" } })
        policy latest
        outcome
          success value
            set storageStatus = "saved"
          failure
            case quota
              set storageStatus = "quota"
            case denied
              set storageStatus = "denied"
            case unavailable
              set storageStatus = "unavailable"
          cancelled
            set storageStatus = "cancelled"

    action saveDenied
      await saved = preferences.write({ namespace: "prefs", key: "other", value: { name: "Ada" } })
        policy latest
        outcome
          success value
            set storageStatus = "unexpected"
          failure
            case quota
              set storageStatus = "quota"
            case denied
              set storageStatus = "denied"
            case unavailable
              set storageStatus = "unavailable"
          cancelled
            set storageStatus = "cancelled"

    action saveTooLarge
      await saved = preferences.write({ namespace: "prefs", key: "profile", value: { name: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" } })
        policy latest
        outcome
          success value
            set storageStatus = "unexpected"
          failure
            case quota
              set storageStatus = "quota"
            case denied
              set storageStatus = "denied"
            case unavailable
              set storageStatus = "unavailable"
          cancelled
            set storageStatus = "cancelled"

    action loadDirectory
      await loaded = directory.load({})
        policy latest
        timeout 1s
        retry max 2 backoff 1ms on [offline]
        outcome
          success value
            set networkStatus = value.message
          failure
            case offline
              set networkStatus = "offline"
            case http
              set networkStatus = "http"
            case schema
              set networkStatus = "schema"
            case size
              set networkStatus = "size"
            case denied
              set networkStatus = "denied"
          cancelled
            set networkStatus = "cancelled"
`;

interface RuntimeApi {
  invoke(name: string): void;
  getState(): Record<string, unknown>;
  getTrace(): Array<Record<string, unknown>>;
  getTasks(): Array<Record<string, unknown>>;
}

async function buildBrowserFixture(): Promise<{ root: string; script: string }> {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "myelin-browser-capabilities-")));
  await writeFile(path.join(root, "app.myl"), source, "utf8");
  const project = await loadProject("app.myl", root, "0.4");
  assert.deepEqual(project.diagnostics, []);
  const bindings: Record<string, CapabilityBindingConfig> = {};
  const grants: Record<string, CapabilityGrantConfig> = {};
  const aliases = [
    ["profile", "ProfileForm", "form"],
    ["navigation", "AppNavigation", "navigation"],
    ["preferences", "Preferences", "storage"],
    ["directory", "Directory", "network"],
  ] as const;
  for (const [alias, name, effectClass] of aliases) {
    const declaration = project.entry.capabilities.find((capability) => capability.name === name)!;
    bindings[alias] = {
      contract: {
        module: "app.myl",
        name,
        digest: capabilityContractDigest("app.myl", declaration),
      },
      adapter: BUILT_IN_BROWSER_ADAPTERS[effectClass].identity,
      publicOptions: effectClass === "navigation"
        ? { routes: { profile: { path: "/profiles/:name", title: "Profile: Ada", heading: "profileHeading" } } }
        : effectClass === "storage"
          ? { schemaVersion: 1 }
          : effectClass === "network"
            ? {
                operations: {
                  load: {
                    origin: "https://api.example.test",
                    method: "GET",
                    path: "/profile",
                  },
                },
              }
            : {},
    };
    grants[alias] = {
      operations: declaration.effects.map((effect) => effect.name),
      permissions: Object.fromEntries(declaration.permissions.map((permission) => [
        permission.name,
        declaration.permissions.filter((candidate) => candidate.name === permission.name).map((candidate) => candidate.value ?? true),
      ])),
    };
  }
  const config: MyelinConfig = {
    languageVersion: "0.4",
    entries: ["app.myl"],
    targets: [{ id: "web", type: "vanilla", outDir: "dist", styling: "css-files", script: "module" }],
    capabilities: { bindings, grants },
    resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
  };
  assert.deepEqual(validateCapabilityBindings(project, config, config.targets![0]!).diagnostics, []);
  assert.deepEqual(validateDocument(project.entry, { allowUnresolved: true, languageVersion: "0.4" }).diagnostics, []);
  assert.deepEqual(validateProject(project).diagnostics, []);
  await buildDocument(project.entry, undefined, config, root, true, project);
  return { root, script: await readFile(path.join(root, "dist/app.js"), "utf8") };
}

function runBrowser(
  script: string,
  fetchImplementation: typeof fetch,
): { window: Window; api: RuntimeApi; operations: Array<Record<string, unknown>> } {
  const window = new Window({ url: "https://myelin.test/" });
  const root = window.document.createElement("div");
  root.dataset.myelinRoot = "";
  root.dataset.myelinUnprerendered = "";
  root.tabIndex = -1;
  window.document.body.append(root);
  const operations: Array<Record<string, unknown>> = [];
  root.addEventListener("myelin:capability-operation", (event) => {
    if ("detail" in event && event.detail && typeof event.detail === "object") {
      operations.push({ ...(event.detail as Record<string, unknown>) });
    }
  });
  const context = vm.createContext({
    document: window.document,
    history: window.history,
    location: window.location,
    localStorage: window.localStorage,
    sessionStorage: window.sessionStorage,
    CustomEvent: window.CustomEvent,
    URL,
    TextEncoder,
    AbortController,
    fetch: fetchImplementation,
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
  }) as vm.Context & { myelin: RuntimeApi };
  vm.runInContext(script, context);
  return { window, api: context.myelin, operations };
}

test("built-in browser adapters enforce authority and observable browser semantics deterministically", async () => {
  const first = await buildBrowserFixture();
  const second = await buildBrowserFixture();
  let fetchCalls = 0;
  const browser = runBrowser(first.script, (async () => {
    fetchCalls += 1;
    if (fetchCalls === 1) throw new TypeError("synthetic offline details must be redacted");
    return new Response(JSON.stringify({ message: "loaded" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch);
  try {
    for (const file of [
      "app.js",
      "myelin.manifest.json",
      "myelin.sources.json",
      "myelin.capabilities.json",
      "myelin.authority.json",
      "myelin.csp.json",
    ]) {
      assert.equal(
        await readFile(path.join(first.root, "dist", file), "utf8"),
        await readFile(path.join(second.root, "dist", file), "utf8"),
      );
    }

    const form = browser.window.document.querySelector("form")!;
    form.dispatchEvent(new browser.window.Event("submit", { bubbles: true, cancelable: true }));
    assert.equal(browser.api.getState().formStatus, "invalid");
    assert.equal(browser.window.document.activeElement?.getAttribute("name"), "displayName");
    assert.equal(browser.window.document.querySelectorAll("[data-myelin-error-for]").length, 2);

    const displayName = form.querySelector('input[name="displayName"]');
    const email = form.querySelector('input[name="email"]');
    assert.ok(displayName && "value" in displayName && typeof displayName.value === "string");
    assert.ok(email && "value" in email && typeof email.value === "string");
    displayName.value = "Ada";
    email.value = "ada@example.test";
    form.dispatchEvent(new browser.window.Event("submit", { bubbles: true, cancelable: true }));
    assert.equal(browser.api.getState().formStatus, "Ada");
    assert.equal(browser.window.document.querySelectorAll("[data-myelin-error-for]").length, 0);

    browser.api.invoke("navigateProfile");
    assert.equal(browser.window.location.pathname, "/profiles/Ada");
    assert.equal(browser.window.document.title, "Profile: Ada");
    assert.equal(browser.api.getState().navigationStatus, "profile");
    browser.api.invoke("navigateDenied");
    assert.equal(browser.window.location.pathname, "/profiles/Ada");
    assert.equal(browser.api.getState().navigationStatus, "denied");
    browser.api.invoke("navigateReplace");
    assert.equal(browser.window.location.pathname, "/profiles/Grace");
    assert.equal(browser.api.getState().navigationStatus, "replaced");

    browser.api.invoke("savePreference");
    assert.equal(browser.api.getState().storageStatus, "saved");
    assert.equal(
      browser.window.localStorage.getItem("myelin:prefs:profile"),
      '{"value":{"name":"Ada"},"version":1}',
    );
    browser.api.invoke("saveDenied");
    assert.equal(browser.api.getState().storageStatus, "denied");
    browser.api.invoke("saveTooLarge");
    assert.equal(browser.api.getState().storageStatus, "quota");

    browser.api.invoke("loadDirectory");
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(fetchCalls, 2);
    assert.equal(browser.api.getState().networkStatus, "loaded");
    assert.ok(browser.api.getTrace().some((entry) => entry.type === "task-retry"));
    assert.ok(
      browser.operations.some((entry) => entry.capability === "network" && entry.status === "completed"),
      JSON.stringify(browser.operations),
    );
    assert.doesNotMatch(JSON.stringify(browser.api.getTrace()), /synthetic offline details/u);
    assert.ok(browser.api.getTasks().every((task) => !("input" in task) && !("value" in task)));

    const capabilityManifest = await readFile(path.join(first.root, "dist/myelin.capabilities.json"), "utf8");
    assert.doesNotMatch(capabilityManifest, /authorization|cookie|password|token/u);
    const csp = JSON.parse(await readFile(path.join(first.root, "dist/myelin.csp.json"), "utf8"));
    assert.deepEqual(csp.directives["connect-src"], ["'self'", "https://api.example.test"]);
    const sourceMap = JSON.parse(await readFile(path.join(first.root, "dist/myelin.sources.json"), "utf8"));
    assert.equal(sourceMap.effectiveAuthority.length, 4);
    assert.ok(sourceMap.effectiveAuthority.every((entry: { adapter: { registrationEntityId: string } }) =>
      entry.adapter.registrationEntityId.length === 64));
  } finally {
    browser.window.close();
    await rm(first.root, { recursive: true, force: true });
    await rm(second.root, { recursive: true, force: true });
  }
});

test("network failures stay typed and navigation revokes suspended browser work", async () => {
  const built = await buildBrowserFixture();
  const schema = runBrowser(built.script, (async () =>
    new Response(JSON.stringify({ unexpected: true }), { status: 200 })) as typeof fetch);
  const size = runBrowser(built.script, (async () =>
    new Response(JSON.stringify({ message: "x".repeat(256) }), { status: 200 })) as typeof fetch);
  const http = runBrowser(built.script, (async () =>
    new Response("unavailable", { status: 503 })) as typeof fetch);
  const cancelled = runBrowser(built.script, ((_: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("provider detail", "AbortError")));
    })) as typeof fetch);
  try {
    schema.api.invoke("loadDirectory");
    size.api.invoke("loadDirectory");
    http.api.invoke("loadDirectory");
    cancelled.api.invoke("loadDirectory");
    cancelled.api.invoke("navigateProfile");
    await new Promise((resolve) => setTimeout(resolve, 20));

    assert.equal(schema.api.getState().networkStatus, "schema");
    assert.equal(size.api.getState().networkStatus, "size");
    assert.equal(http.api.getState().networkStatus, "http");
    assert.equal(cancelled.api.getState().networkStatus, "idle");
    assert.equal(cancelled.api.getState().navigationStatus, "profile");
    assert.ok(cancelled.api.getTasks().some((task) =>
      task.capability === "directory"
      && task.status === "cancelled"
      && task.cancellationReason === "navigation"));
    assert.doesNotMatch(JSON.stringify(cancelled.api.getTrace()), /provider detail|AbortError/u);
  } finally {
    schema.window.close();
    size.window.close();
    http.window.close();
    cancelled.window.close();
    await rm(built.root, { recursive: true, force: true });
  }
});
