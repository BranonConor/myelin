import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import {
  Window,
  type CustomEvent as HappyCustomEvent,
  type Element as HappyElement,
  type HTMLElement as HappyHTMLElement,
  type HTMLInputElement as HappyInputElement,
} from "happy-dom";
import { buildDocument } from "../src/build.js";
import { validateProject } from "../src/component-checker.js";
import type { MyelinConfig } from "../src/config.js";
import { loadProject } from "../src/project.js";

const fixtureRoot = path.resolve("test/fixtures/component-runtime");
const config: MyelinConfig = {
  languageVersion: "0.3",
  entries: ["app.myl"],
  targets: [{ id: "web", type: "vanilla", outDir: "dist", styling: "css-files", script: "module" }],
  resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
};

test("builds deterministic graph-aware static component artifacts", async () => {
  const project = await loadProject("app.myl", fixtureRoot, "0.3");
  assert.deepEqual(project.diagnostics, []);
  assert.deepEqual(validateProject(project).diagnostics, []);
  const firstRoot = await mkdtemp(path.join(os.tmpdir(), "myelin-components-a-"));
  const secondRoot = await mkdtemp(path.join(os.tmpdir(), "myelin-components-b-"));
  try {
    await buildDocument(project.entry, undefined, config, firstRoot, true, project);
    await buildDocument(project.entry, undefined, config, secondRoot, true, project);
    for (const file of ["index.html", "styles.css", "app.js", "myelin.manifest.json", "myelin.sources.json"]) {
      assert.equal(
        await readFile(path.join(firstRoot, "dist", file), "utf8"),
        await readFile(path.join(secondRoot, "dist", file), "utf8"),
        `${file} must be byte-identical across output directories`,
      );
    }
    const manifest = JSON.parse(await readFile(path.join(firstRoot, "dist/myelin.manifest.json"), "utf8"));
    const sourceMap = JSON.parse(await readFile(path.join(firstRoot, "dist/myelin.sources.json"), "utf8"));
    assert.equal(manifest.semanticSupport, "components-slots-events-keyed-lists");
    assert.equal(manifest.semantics.events, "committed-fifo-separate-transactions");
    assert.equal(manifest.semantics.keyedLists, "stable-source-and-key-identity");
    assert.equal(sourceMap.version, 3);
    assert.deepEqual(sourceMap.modules.map((module: { path: string }) => module.path), [
      "app.myl",
      "counter.myl",
      "panel.myl",
    ]);
    const appModule = sourceMap.modules.find((module: { path: string }) => module.path === "app.myl");
    const uses = appModule.structure[0].children.filter((node: { kind: string }) => node.kind === "use");
    assert.ok(uses.every((node: { generatedEntityId?: string; instancePathTemplate?: string }) =>
      node.generatedEntityId && node.instancePathTemplate?.startsWith("$app/")));
  } finally {
    await rm(firstRoot, { recursive: true, force: true });
    await rm(secondRoot, { recursive: true, force: true });
  }
});

test("prerenders imported components, conditional state, and keyed lists in 0.6 output", async () => {
  const sourceRoot = path.resolve("test/fixtures/keyed-runtime");
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "myelin-keyed-prerender-"));
  try {
    const project = await loadProject("app.myl", sourceRoot, "0.6");
    assert.deepEqual(project.diagnostics, []);
    assert.deepEqual(validateProject(project).diagnostics, []);
    await buildDocument(project.entry, undefined, { ...config, languageVersion: "0.6" }, outputRoot, true, project);
    const [html, script, manifest] = await Promise.all([
      readFile(path.join(outputRoot, "dist/index.html"), "utf8"),
      readFile(path.join(outputRoot, "dist/app.js"), "utf8"),
      readFile(path.join(outputRoot, "dist/myelin.manifest.json"), "utf8").then(JSON.parse),
    ]);
    assert.match(html, />Alpha</);
    assert.match(html, />Beta</);
    assert.match(html, />one</);
    assert.match(html, /<ul [^>]*><li data-myelin-list-item data-myelin-list-identity="k-/);
    assert.equal((html.match(/data-myelin-list-item/g) ?? []).length, 5);
    assert.doesNotMatch(html, /string:&quot;[ab]&quot;/);
    assert.equal(manifest.semantics.prerender.profile, "myelin-prerender/1");
    const window = new Window({ url: "https://myelin.test/" });
    window.document.write(html);
    const root = window.document.querySelector("[data-myelin-root]") as HappyHTMLElement;
    const context = vm.createContext({
      document: window.document,
      CustomEvent: window.CustomEvent,
      Error, JSON, Math, Number, Object, Array, String, Boolean, Set, Map, BigInt,
      setTimeout, clearTimeout,
    }) as vm.Context & { myelin: { getRenderCount(): number; destroy(): void } };
    vm.runInContext(script, context);
    assert.equal(root.dataset.myelinHydration, "validated");
    assert.equal(context.myelin.getRenderCount(), 1);
    context.myelin.destroy();
    window.close();
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("hydrates caller-owned slots and keyed descendants without changing runtime ownership", async () => {
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "myelin-component-prerender-"));
  try {
    const project = await loadProject("app.myl", fixtureRoot, "0.6");
    assert.deepEqual(project.diagnostics, []);
    assert.deepEqual(validateProject(project).diagnostics, []);
    await buildDocument(project.entry, undefined, { ...config, languageVersion: "0.6" }, outputRoot, true, project);
    const [html, script] = await Promise.all([
      readFile(path.join(outputRoot, "dist/index.html"), "utf8"),
      readFile(path.join(outputRoot, "dist/app.js"), "utf8"),
    ]);
    const window = new Window({ url: "https://myelin.test/" });
    window.document.write(html);
    const root = window.document.querySelector("[data-myelin-root]") as HappyHTMLElement;
    const projectedButton = [...root.querySelectorAll("[data-action='toggleVisible']")]
      .find((element) => element.textContent === "Caller action") as HappyHTMLElement;
    assert.equal(projectedButton.dataset.myelinInstance, "$app");
    const projectedBefore = projectedButton;
    const failures: Array<Record<string, unknown>> = [];
    root.addEventListener("myelin:hydration-mismatch", (event) => {
      failures.push({ ...(event as HappyCustomEvent).detail });
    });
    const context = vm.createContext({
      document: window.document,
      CustomEvent: window.CustomEvent,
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
      setTimeout,
      clearTimeout,
    }) as vm.Context & {
      myelin: {
        getRenderCount(): number;
        destroy(): void;
      };
    };
    vm.runInContext(script, context);
    assert.equal(root.dataset.myelinHydration, "validated");
    assert.equal(context.myelin.getRenderCount(), 1);
    assert.equal(failures.length, 0);
    assert.equal(root.querySelector("[data-action='toggleVisible']"), projectedBefore);
    context.myelin.destroy();
    window.close();
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("isolates local state, projects caller-owned slots, delivers events after child commits, and recreates conditional instances", async () => {
  const project = await loadProject("app.myl", fixtureRoot, "0.3");
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "myelin-components-runtime-"));
  try {
    await buildDocument(project.entry, undefined, config, outputRoot, true, project);
    const script = await readFile(path.join(outputRoot, "dist/app.js"), "utf8");
    const events: Array<{ type: string; detail: Record<string, unknown> }> = [];
    const root = {
      dataset: {} as Record<string, string>,
      innerHTML: "",
      focus() {},
      dispatchEvent(event: { type: string; detail: Record<string, unknown> }) {
        events.push(event);
        return true;
      },
    };
    const document = {
      documentElement: root,
      activeElement: null,
      querySelector: () => root,
      addEventListener() {},
      contains: () => true,
      getElementById: () => undefined,
    };
    const context = vm.createContext({
      document,
      CustomEvent: class {
        type: string;
        detail: Record<string, unknown>;
        constructor(type: string, options: { detail: Record<string, unknown> }) {
          this.type = type;
          this.detail = options.detail;
        }
      },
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
    }) as vm.Context & {
      myelin: {
        invoke(name: string, ownerId?: string, payload?: unknown): void;
        getState(): Record<string, unknown>;
        getRenderCount(): number;
        getHtml(): string;
        getTrace(): Array<{ type: string; action?: string; event?: string }>;
      };
    };
    vm.runInContext(script, context);

    const initial = context.myelin.getHtml();
    const first = instanceFor(initial, "First");
    const second = instanceFor(initial, "Second");
    const failingHandler = instanceFor(initial, "Failing handler");
    const nested = instancesFor(initial, "Nested").at(-1)!;
    assert.notEqual(first, second);
    assert.notEqual(first, nested);
    assert.match(initial, new RegExp(`data-action="toggleVisible"[^>]*data-myelin-instance="\\$app"|data-myelin-instance="\\$app"[^>]*data-action="toggleVisible"`));
    assert.match(initial, /Caller-owned content/);
    assert.equal(context.myelin.getRenderCount(), 1);

    context.myelin.invoke("increment", first);
    assert.equal(context.myelin.getState().last, 1);
    assert.equal(context.myelin.getRenderCount(), 3, "child and parent handler commit in separate renders");
    assert.equal(context.myelin.getState().last, 1);
    context.myelin.invoke("increment", second);
    assert.equal(context.myelin.getState().last, 1, "equal-input instances keep isolated local state");
    const beforeCascade = context.myelin.getRenderCount();
    context.myelin.invoke("incrementTwice", first);
    assert.equal(context.myelin.getState().last, 3, "multiple emits are delivered FIFO from working-state payloads");
    assert.equal(context.myelin.getRenderCount(), beforeCascade + 3, "emitter and two handlers each render once");
    assert.deepEqual(
      context.myelin.getTrace().slice(-10).map(({ type, action, event }) => ({ type, action, event })),
      [
        { type: "transaction-begin", action: "incrementTwice", event: undefined },
        { type: "transaction-commit", action: "incrementTwice", event: undefined },
        { type: "event-queued", action: undefined, event: "changed" },
        { type: "event-queued", action: undefined, event: "changed" },
        { type: "event-deliver", action: "remember", event: "changed" },
        { type: "transaction-begin", action: "remember", event: undefined },
        { type: "transaction-commit", action: "remember", event: undefined },
        { type: "event-deliver", action: "remember", event: "changed" },
        { type: "transaction-begin", action: "remember", event: undefined },
        { type: "transaction-commit", action: "remember", event: undefined },
      ],
    );

    const beforeEmitterRollback = context.myelin.getRenderCount();
    context.myelin.invoke("invalid", first);
    assert.equal(context.myelin.getState().last, 3, "emitter rollback discards its complete event buffer");
    assert.equal(context.myelin.getRenderCount(), beforeEmitterRollback);
    assert.deepEqual({ ...events.at(-1)?.detail }, {
      code: "MYLR3001",
      invariant: "invariant-1",
      action: "invalid",
    });

    const beforeParentRollback = context.myelin.getRenderCount();
    context.myelin.invoke("increment", failingHandler);
    assert.equal(context.myelin.getState().last, 3, "parent rollback does not roll back the committed child");
    assert.equal(context.myelin.getRenderCount(), beforeParentRollback + 1);
    assert.deepEqual({ ...events.at(-1)?.detail }, {
      code: "MYLR3001",
      invariant: "invariant-1",
      action: "reject",
    });

    context.myelin.invoke("toggleVisible");
    assert.doesNotMatch(context.myelin.getHtml(), />Second</);
    context.myelin.invoke("toggleVisible");
    const recreated = instanceFor(context.myelin.getHtml(), "Second");
    assert.equal(recreated, second, "static source identity is deterministic after recreation");
    assert.match(context.myelin.getHtml(), />Second</, "teardown recreates the conditional component");

    context.myelin.invoke("increment", nested);
    assert.equal(context.myelin.getState().last, 1, "nested explicit re-emission reaches the application");
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

test("preserves keyed component, DOM, focus, form, local-state, and nested-list identity", async () => {
  const sourceRoot = path.resolve("test/fixtures/keyed-runtime");
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "myelin-keyed-runtime-"));
  const secondOutputRoot = await mkdtemp(path.join(os.tmpdir(), "myelin-keyed-runtime-copy-"));
  try {
    const project = await loadProject("app.myl", sourceRoot, "0.3");
    assert.deepEqual(project.diagnostics, []);
    assert.deepEqual(validateProject(project).diagnostics, []);
    await buildDocument(project.entry, undefined, config, outputRoot, true, project);
    await buildDocument(project.entry, undefined, config, secondOutputRoot, true, project);
    for (const file of ["index.html", "styles.css", "app.js", "myelin.manifest.json", "myelin.sources.json"]) {
      assert.equal(
        await readFile(path.join(outputRoot, "dist", file), "utf8"),
        await readFile(path.join(secondOutputRoot, "dist", file), "utf8"),
        `${file} must be byte-identical for keyed builds`,
      );
    }
    const sourceMap = JSON.parse(await readFile(path.join(outputRoot, "dist/myelin.sources.json"), "utf8"));
    const appModule = sourceMap.modules.find((module: { path: string }) => module.path === "app.myl");
    const loop = appModule.structure[0].children[0].children[0];
    assert.equal(loop.kind, "for");
    assert.match(loop.instancePathTemplate, /\/\{opaque-key\}$/);
    assert.ok(loop.keySpan);
    const script = await readFile(path.join(outputRoot, "dist/app.js"), "utf8");
    const window = new Window({ url: "https://myelin.test/" });
    const root = window.document.createElement("div");
    root.id = "myelin-app";
    root.dataset.myelinRoot = "";
    root.dataset.myelinUnprerendered = "";
    root.tabIndex = -1;
    window.document.body.append(root);
    const failures: Array<Record<string, unknown>> = [];
    root.addEventListener("myelin:evaluation-failure", (event) => {
      failures.push({ ...(event as HappyCustomEvent).detail });
    });
    const context = vm.createContext({
      document: window.document,
      CustomEvent: window.CustomEvent,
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
    }) as vm.Context & {
      myelin: {
        invoke(name: string, ownerId?: string, payload?: unknown): void;
        getState(): { tasks: Array<{ id: string }> };
        getRenderCount(): number;
        getTrace(): Array<{ type: string; identity?: string; code?: string }>;
      };
    };
    vm.runInContext(script, context);

    const alpha = rowFor(root, "Alpha");
    const beta = rowFor(root, "Beta");
    const alphaInput = alpha.querySelector("input") as HappyInputElement;
    const alphaInstance = alpha.dataset.myelinInstance!;
    const originalNested = [...alpha.querySelectorAll("p")].find((node) => node.textContent === "one")!;
    alphaInput.value = "user-edited";
    alphaInput.focus();
    context.myelin.invoke("increment", alphaInstance);
    assert.equal(rowCount(alpha), "1");

    const beforeReorder = context.myelin.getRenderCount();
    context.myelin.invoke("reorder");
    assert.equal(context.myelin.getRenderCount(), beforeReorder + 1);
    assert.equal(rowFor(root, "Alpha"), alpha);
    assert.equal(rowFor(root, "Beta"), beta);
    assert.equal(alpha.querySelector("input"), alphaInput);
    assert.equal(window.document.activeElement, alphaInput);
    assert.equal(alphaInput.value, "user-edited");
    assert.equal(rowCount(alpha), "1");
    assert.equal([...alpha.querySelectorAll("p")].find((node) => node.textContent === "one"), originalNested);
    assert.deepEqual(rowTitles(root), ["Beta", "Alpha"]);

    context.myelin.invoke("prepend");
    const gamma = rowFor(root, "Gamma");
    assert.deepEqual(rowTitles(root), ["Gamma", "Beta", "Alpha"]);
    assert.equal(rowCount(gamma), "0");
    assert.equal(rowFor(root, "Alpha"), alpha);

    context.myelin.invoke("insertMiddle");
    assert.deepEqual(rowTitles(root), ["Gamma", "Delta", "Beta", "Alpha"]);
    context.myelin.invoke("append");
    assert.deepEqual(rowTitles(root), ["Gamma", "Delta", "Beta", "Alpha", "Epsilon"]);

    (beta.querySelector("input") as HappyInputElement).focus();
    context.myelin.invoke("removeBeta");
    assert.equal(beta.isConnected, false);
    assert.equal(window.document.activeElement, root, "removed keyed focus repairs to the application root");
    context.myelin.invoke("restoreBeta");
    const restoredBeta = rowFor(root, "Beta");
    assert.notEqual(restoredBeta, beta, "filter out/in tears down and reinitializes the removed key");
    assert.equal(rowCount(restoredBeta), "0");

    const beforeDuplicate = context.myelin.getRenderCount();
    const stateBeforeDuplicate = context.myelin.getState();
    context.myelin.invoke("duplicate");
    assert.equal(context.myelin.getRenderCount(), beforeDuplicate);
    assert.deepEqual(context.myelin.getState(), stateBeforeDuplicate);
    assert.deepEqual(failures.at(-1), { code: "MYLR4001", action: "duplicate" });
    assert.equal(context.myelin.getTrace().at(-1)?.type, "transaction-rollback");
    assert.equal(context.myelin.getTrace().at(-1)?.code, "MYLR4001");

    const keyedOperations = new Set(context.myelin.getTrace()
      .filter(({ type }) => type.startsWith("keyed-"))
      .map(({ type }) => type));
    assert.deepEqual(keyedOperations, new Set(["keyed-create", "keyed-retain", "keyed-move", "keyed-remove"]));
    assert.ok(context.myelin.getTrace()
      .filter(({ type }) => type.startsWith("keyed-"))
      .every(({ identity }) => identity?.startsWith("k-")), "traces expose only opaque key identities");
    window.close();
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
    await rm(secondOutputRoot, { recursive: true, force: true });
  }
});

test("rejects duplicate dynamic keys during initialization without partial DOM mutation", async () => {
  const sourceRoot = path.resolve("test/fixtures/keyed-runtime");
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "myelin-keyed-initialize-"));
  try {
    const project = await loadProject("duplicate-initialize.myl", sourceRoot, "0.3");
    assert.deepEqual(project.diagnostics, []);
    assert.deepEqual(validateProject(project).diagnostics, []);
    await buildDocument(project.entry, undefined, config, outputRoot, true, project);
    const script = await readFile(path.join(outputRoot, "dist/app.js"), "utf8");
    const events: Array<Record<string, unknown>> = [];
    const root = {
      dataset: {} as Record<string, string>,
      innerHTML: "untouched",
      dispatchEvent(event: { detail: Record<string, unknown> }) {
        events.push(event.detail);
        return true;
      },
    };
    const document = {
      documentElement: root,
      querySelector: () => root,
      addEventListener() {},
    };
    vm.runInContext(script, vm.createContext({
      document,
      CustomEvent: class {
        detail: Record<string, unknown>;
        constructor(_type: string, options: { detail: Record<string, unknown> }) {
          this.detail = options.detail;
        }
      },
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
    }));
    assert.equal(root.innerHTML, "untouched");
    assert.deepEqual({ ...events.at(-1) }, { code: "MYLR4001", action: "initialize" });
  } finally {
    await rm(outputRoot, { recursive: true, force: true });
  }
});

function instanceFor(html: string, label: string): string {
  const matches = instancesFor(html, label);
  assert.equal(matches.length, 1, `expected one component instance for ${label}`);
  return matches[0]!;
}

function instancesFor(html: string, label: string): string[] {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const matches = [...html.matchAll(new RegExp(`data-myelin-instance="([^"]+)"[^>]*>${escaped}<`, "g"))]
    .map((match) => match[1]!);
  assert.ok(matches.length > 0, `missing component instance for ${label}`);
  return matches;
}

function rowFor(root: HappyElement, title: string): HappyHTMLElement {
  const titleNode = [...root.querySelectorAll("section > p")].find((node) => node.textContent === title);
  assert.ok(titleNode, `missing row ${title}`);
  return titleNode.parentElement as HappyHTMLElement;
}

function rowTitles(root: HappyElement): string[] {
  return [...root.querySelectorAll("section > p:first-child")].map((node) => node.textContent ?? "");
}

function rowCount(row: HappyElement): string {
  return row.querySelectorAll(":scope > p")[1]?.textContent ?? "";
}
