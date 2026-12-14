import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { buildDocument } from "../src/build.js";
import { validateProject } from "../src/component-checker.js";
import type { MyelinConfig } from "../src/config.js";
import { MyelinError } from "../src/diagnostics.js";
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
    assert.equal(manifest.semanticSupport, "static-components-slots-events");
    assert.equal(manifest.semantics.events, "committed-fifo-separate-transactions");
    assert.equal(manifest.semantics.keyedLists, "fail-closed");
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

test("fails closed for keyed-list runtime execution", async () => {
  const sourceRoot = path.resolve("test/fixtures/component-checker/valid");
  const outputRoot = await mkdtemp(path.join(os.tmpdir(), "myelin-keyed-boundary-"));
  try {
    const project = await loadProject("app.myl", sourceRoot, "0.3");
    await assert.rejects(
      buildDocument(project.entry, undefined, config, outputRoot, true, project),
      (error: unknown) => error instanceof MyelinError
        && error.diagnostics.some((diagnostic) => diagnostic.code === "MYL4090"
          && diagnostic.message.includes("keyed-list")),
    );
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
