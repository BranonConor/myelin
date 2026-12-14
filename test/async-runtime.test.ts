import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import {
  Window,
  type CustomEvent as HappyCustomEvent,
} from "happy-dom";
import { buildDocument } from "../src/build.js";
import { loadConfig } from "../src/config-loader.js";
import { loadProject } from "../src/project.js";

const fixtureRoot = path.resolve(import.meta.dirname, "fixtures/async-runtime");

interface RuntimeTask {
  id: string;
  owner: string;
  action: string;
  site: string;
  capability: string;
  operation: string;
  phase: string;
  status: string;
  outcome: string | null;
  cancellationReason: string | null;
  sensitivity: { input: boolean; success: boolean; failure: boolean };
  redaction: string;
}

interface RuntimeTrace {
  order: number;
  turn: number;
  type: string;
  action?: string;
  event?: string;
  phase?: string;
  task?: string;
  outcome?: string;
  reason?: string;
}

interface RuntimeApi {
  invoke(name: string, ownerId?: string, payload?: unknown): void;
  installAdapter(alias: string, adapter: {
    id: string;
    version: string;
    integrity: string;
    invoke(request: unknown, complete: (outcome: unknown) => void): void;
  }): boolean;
  installMockAdapter(alias: string, script: unknown[]): boolean;
  advanceMockScheduler(turns?: number): void;
  getState(): Record<string, unknown>;
  getRenderCount(): number;
  getHtml(): string;
  getTrace(): RuntimeTrace[];
  getTasks(): RuntimeTask[];
}

interface RuntimeHarness {
  api: RuntimeApi;
  root: HTMLElement;
  failures: Array<Record<string, unknown>>;
  close(): void;
}

async function buildFixture(): Promise<{ root: string; script: string }> {
  const project = await loadProject("app.myl", fixtureRoot, "0.4");
  assert.deepEqual(project.diagnostics, []);
  const config = await loadConfig(path.join(fixtureRoot, "myelin.config.json"));
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-async-runtime-"));
  await buildDocument(project.entry, undefined, config, root, true, project);
  return { root, script: await readFile(path.join(root, "dist/app.js"), "utf8") };
}

function runRuntime(script: string): RuntimeHarness {
  const window = new Window({ url: "https://myelin.test/" });
  const root = window.document.createElement("div");
  root.id = "myelin-app";
  root.dataset.myelinRoot = "";
  root.tabIndex = -1;
  window.document.body.append(root);
  const failures: Array<Record<string, unknown>> = [];
  root.addEventListener("myelin:capability-failure", (event) => {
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
    Promise,
  }) as vm.Context & { myelin: RuntimeApi };
  vm.runInContext(script, context);
  return {
    api: context.myelin,
    root: root as unknown as HTMLElement,
    failures,
    close: () => window.close(),
  };
}

test("builds byte-identical async artifacts with runtime and capability metadata", async () => {
  const first = await buildFixture();
  const second = await buildFixture();
  try {
    for (const file of [
      "index.html",
      "styles.css",
      "app.js",
      "myelin.manifest.json",
      "myelin.sources.json",
      "myelin.capabilities.json",
    ]) {
      assert.equal(
        await readFile(path.join(first.root, "dist", file), "utf8"),
        await readFile(path.join(second.root, "dist", file), "utf8"),
        `${file} must be byte-identical`,
      );
    }
    const manifest = JSON.parse(await readFile(path.join(first.root, "dist/myelin.manifest.json"), "utf8"));
    const script = await readFile(path.join(first.root, "dist/app.js"), "utf8");
    assert.equal(manifest.semanticSupport, "async-phase-runtime-mock-adapters");
    assert.equal(manifest.semantics.transactions, "queued-atomic-async-phases-one-render");
    assert.equal(manifest.semantics.structuredConcurrency.latest, "single-holder-fail-closed-on-overlap");
    assert.equal(manifest.semantics.structuredConcurrency.timeout, "unsupported-fail-closed");
    assert.equal(manifest.capabilityManifest.capabilities[0].adapter.id, "test.service");
    assert.doesNotMatch(script, /\bfetch\s*\(/u);
    assert.doesNotMatch(script, /\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b/u);
    const sourceMap = JSON.parse(await readFile(path.join(first.root, "dist/myelin.sources.json"), "utf8"));
    const app = sourceMap.modules.find((module: { path: string }) => module.path === "app.myl");
    const awaitSite = app.actions.find((action: { name: string }) => action.name === "load").awaits[0];
    assert.ok(awaitSite.operationEntityId);
    assert.ok(awaitSite.taskEntityId);
    assert.deepEqual(Object.keys(awaitSite.phaseEntityIds), ["start", "success", "failure", "cancelled"]);
  } finally {
    await rm(first.root, { recursive: true, force: true });
    await rm(second.root, { recursive: true, force: true });
  }
});

test("commits the start phase before dispatch and resumes later from fresh state", async () => {
  const built = await buildFixture();
  const runtime = runRuntime(built.script);
  try {
    const adapterObservations: Array<Record<string, unknown>> = [];
    assert.equal(runtime.api.installAdapter("service", {
      id: "test.service",
      version: "1.0.0",
      integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
      invoke(requestValue, complete) {
        const request = JSON.parse(JSON.stringify(requestValue)) as {
          contract: { module: string; name: string };
          operation: string;
          input: unknown;
          grant: Record<string, unknown>;
          signature: { input: { kind: string }; success: { kind: string }; failures: Array<{ name: string }> };
          signal: { aborted: boolean; reason: null };
          policy: { timeout: null; retry: null };
        };
        assert.deepEqual(request.contract, {
          module: "service.myl",
          name: "Service",
          digest: "d4eab0439a81499f0281b83ed4c35bbfbedd0897c146a64dd41139c4c8b78bac",
          effectClass: "custom",
        });
        assert.equal(request.operation, "read");
        assert.deepEqual(request.input, { request: "app" });
        assert.deepEqual(request.grant, {
          class: ["com.example.runtime-test"],
          operation: ["read"],
          redaction: ["metadata-only"],
          resource: ["fixture"],
        });
        assert.equal(request.signature.input.kind, "record");
        assert.equal(request.signature.success.kind, "record");
        assert.deepEqual(request.signature.failures.map(({ name }) => name), ["offline", "rejected"]);
        assert.deepEqual(request.signal, { aborted: false, reason: null });
        assert.deepEqual(request.policy, { timeout: null, retry: null });
        adapterObservations.push({
          state: runtime.api.getState(),
          renders: runtime.api.getRenderCount(),
        });
        complete({ kind: "success", value: { message: "completed" } });
        adapterObservations.push({ afterComplete: runtime.api.getState() });
      },
    }), true);

    runtime.api.invoke("load");
    assert.deepEqual(adapterObservations, [
      {
        state: {
          counter: 0,
          observed: 0,
          phase: "pending",
          workerEvents: 0,
          showWorker: true,
        },
        renders: 2,
      },
      {
        afterComplete: {
          counter: 0,
          observed: 0,
          phase: "pending",
          workerEvents: 0,
          showWorker: true,
        },
      },
    ]);
    assert.equal(runtime.api.getState().phase, "completed");
    assert.equal(runtime.api.getRenderCount(), 3);

    assert.equal(runtime.api.installMockAdapter("service", [{
      operation: "read",
      input: { request: "app" },
      afterTurns: 1,
      outcome: { kind: "success", value: { message: "fresh" } },
    }]), true);
    runtime.api.invoke("load");
    runtime.api.invoke("bump");
    assert.equal(runtime.api.getState().phase, "pending");
    assert.equal(runtime.api.getState().counter, 1);
    runtime.api.advanceMockScheduler();
    assert.equal(runtime.api.getState().phase, "fresh");
    assert.equal(runtime.api.getState().observed, 1, "continuation reads current committed state");
    assert.equal(runtime.api.getTasks().at(-1)?.phase, "request.success");
    assert.equal(runtime.api.getTasks().at(-1)?.status, "succeeded");
  } finally {
    runtime.close();
    await rm(built.root, { recursive: true, force: true });
  }
});

test("routes failure and cancellation exhaustively without exposing payloads", async () => {
  const built = await buildFixture();
  const runtime = runRuntime(built.script);
  try {
    assert.equal(runtime.api.installMockAdapter("service", [
      {
        operation: "read",
        outcome: { kind: "failure", failure: "rejected", payload: { message: "safe failure" } },
      },
      {
        operation: "read",
        outcome: { kind: "failure", failure: "offline" },
      },
      {
        operation: "read",
        outcome: { kind: "cancelled", reason: "adapter" },
      },
    ]), true);

    runtime.api.invoke("load");
    runtime.api.advanceMockScheduler();
    assert.equal(runtime.api.getState().phase, "safe failure");
    runtime.api.invoke("load");
    runtime.api.advanceMockScheduler();
    assert.equal(runtime.api.getState().phase, "offline");
    runtime.api.invoke("load");
    runtime.api.advanceMockScheduler();
    assert.equal(runtime.api.getState().phase, "cancelled");
    assert.deepEqual(runtime.api.getTasks().map(({ status, outcome, cancellationReason }) => ({
      status,
      outcome,
      cancellationReason,
    })), [
      { status: "failed", outcome: "failure", cancellationReason: null },
      { status: "failed", outcome: "failure", cancellationReason: null },
      { status: "cancelled", outcome: "cancelled", cancellationReason: "adapter" },
    ]);
    const publicRuntimeData = JSON.stringify({
      tasks: runtime.api.getTasks(),
      trace: runtime.api.getTrace(),
    });
    assert.doesNotMatch(publicRuntimeData, /safe failure/u);
    assert.doesNotMatch(publicRuntimeData, /request":"app/u);
    assert.ok(runtime.api.getTasks().every((task) =>
      task.redaction === "metadata-only"
      && task.sensitivity.input
      && task.sensitivity.success
      && task.sensitivity.failure));
  } finally {
    runtime.close();
    await rm(built.root, { recursive: true, force: true });
  }
});

test("rejects protocol violations and rolls back invalid continuation phases", async () => {
  const built = await buildFixture();
  const runtime = runRuntime(built.script);
  try {
    assert.equal(runtime.api.installAdapter("service", {
      id: "test.service",
      version: "1.0.0",
      integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
      invoke() {
        throw new Error("provider details must be redacted");
      },
    }), true);
    runtime.api.invoke("load");
    assert.equal(runtime.api.getTasks().at(-1)?.status, "protocol-failure");
    assert.equal(runtime.failures.at(-1)?.code, "MYLR5001");
    assert.doesNotMatch(JSON.stringify(runtime.failures), /provider details/u);

    assert.equal(runtime.api.installMockAdapter("service", [
      {
        operation: "read",
        outcome: { kind: "success", value: { message: 42 } },
      },
      {
        operation: "read",
        outcome: { kind: "success", value: { message: "invalid continuation" } },
      },
    ]), true);

    runtime.api.invoke("load");
    const beforeViolation = runtime.api.getRenderCount();
    runtime.api.advanceMockScheduler();
    assert.equal(runtime.api.getRenderCount(), beforeViolation);
    assert.equal(runtime.api.getState().phase, "pending");
    assert.equal(runtime.api.getTasks().at(-1)?.status, "protocol-failure");
    assert.deepEqual(runtime.failures.at(-1), {
      code: "MYLR5004",
      capability: "service",
      operation: "read",
      action: "load",
      site: "request",
      phase: "request.start",
      reason: "invalid-terminal-payload",
    });

    runtime.api.invoke("failInvariant");
    const beforeRollback = runtime.api.getRenderCount();
    runtime.api.advanceMockScheduler();
    assert.equal(runtime.api.getRenderCount(), beforeRollback, "invalid continuation renders nothing");
    assert.equal(runtime.api.getState().counter, 0);
    assert.equal(runtime.api.getState().phase, "pending-invalid");
    assert.equal(runtime.api.getTasks().at(-1)?.status, "runtime-failure");
    assert.equal(runtime.api.getTrace().at(-2)?.type, "phase-rollback");

    assert.equal(runtime.api.installAdapter("service", {
      id: "test.service",
      version: "1.0.0",
      integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
      invoke(_request, complete) {
        complete({ kind: "success", value: { message: "first" } });
        complete({ kind: "success", value: { message: "second" } });
      },
    }), true);
    runtime.api.invoke("load");
    assert.equal(runtime.api.getState().phase, "pending");
    assert.equal(runtime.api.getTasks().at(-1)?.status, "protocol-failure");
    assert.equal(runtime.failures.at(-1)?.reason, "duplicate-settlement");
  } finally {
    runtime.close();
    await rm(built.root, { recursive: true, force: true });
  }
});

test("preserves FIFO component-event ordering and fails closed on overlap and teardown", async () => {
  const built = await buildFixture();
  const runtime = runRuntime(built.script);
  try {
    assert.equal(runtime.api.installMockAdapter("service", [
      {
        operation: "read",
        outcome: { kind: "success", value: { message: "worker complete" } },
      },
      {
        operation: "read",
        outcome: { kind: "cancelled", reason: "adapter" },
      },
    ]), true);
    const worker = runtime.root.querySelector("[data-action='run']")?.getAttribute("data-myelin-instance");
    assert.ok(worker?.startsWith("i-"));

    runtime.api.invoke("run", worker!);
    assert.equal(runtime.api.getState().workerEvents, 1);
    const task = runtime.api.getTasks()[0]!;
    assert.equal(task.owner, worker);
    const trace = runtime.api.getTrace();
    const eventCommit = trace.findIndex((entry) =>
      entry.type === "transaction-commit" && entry.action === "workerStarted");
    const adapterStart = trace.findIndex((entry) => entry.type === "adapter-start" && entry.task === task.id);
    assert.ok(eventCommit >= 0 && adapterStart > eventCommit, "buffered events drain before adapter dispatch");

    const beforeHide = runtime.api.getRenderCount();
    runtime.api.invoke("hideWorker");
    assert.equal(runtime.api.getRenderCount(), beforeHide);
    assert.equal(runtime.api.getState().showWorker, true);
    assert.equal(runtime.failures.at(-1)?.reason, "owner-teardown-cancellation-unsupported");

    runtime.api.advanceMockScheduler();
    assert.equal(runtime.api.getState().phase, "worker complete");
    assert.equal(runtime.api.getTasks()[0]?.status, "succeeded");

    runtime.api.invoke("load");
    const beforeOverlap = runtime.api.getRenderCount();
    runtime.api.invoke("load");
    assert.equal(runtime.api.getRenderCount(), beforeOverlap);
    assert.equal(runtime.api.getTasks().length, 2);
    assert.equal(runtime.failures.at(-1)?.reason, "latest-supersession-unsupported");
    runtime.api.advanceMockScheduler();
    assert.equal(runtime.api.getTasks().at(-1)?.status, "cancelled");

    const beforeStartRollback = runtime.api.getRenderCount();
    const tasksBeforeStartRollback = runtime.api.getTasks().length;
    runtime.api.invoke("failStart");
    assert.equal(runtime.api.getRenderCount(), beforeStartRollback);
    assert.equal(runtime.api.getState().counter, 0);
    assert.equal(runtime.api.getTasks().length, tasksBeforeStartRollback, "pre-await rollback starts no adapter task");
  } finally {
    runtime.close();
    await rm(built.root, { recursive: true, force: true });
  }
});
