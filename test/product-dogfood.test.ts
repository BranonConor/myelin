import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { Window } from "happy-dom";
import { buildDocument } from "../src/build.js";
import type { MyelinConfig } from "../src/config.js";
import { loadConfig } from "../src/config-loader.js";
import { analyzeProductMigration } from "../src/migration.js";
import { lowerProductProject } from "../src/product-lowering.js";
import { loadProject } from "../src/project.js";
import { createSemanticReview } from "../src/review/model.js";
import { createProjectSourceMap } from "../src/source-map.js";
import { validateTraceEquivalence } from "../src/trace-equivalence.js";
import { compilerIdentity } from "../src/compiler.js";
import { getResolutionToolchainImplementationIdentities } from "../src/resolution/context.js";

const root = path.resolve(import.meta.dirname, "..");
const examplesRoot = path.join(root, "examples/product-dogfood");
const apps = ["approval-workflow", "support-directory", "booking-checkout"] as const;
const expectations: Record<string, string> = { "0.2.0-next.1": "expected-0.2.0-next.1.json" };

async function outputDigests(directory: string, relative = ""): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const entry of (await readdir(path.join(directory, relative), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const name = path.posix.join(relative, entry.name);
    if (entry.isDirectory()) Object.assign(result, await outputDigests(directory, name));
    else if (entry.isFile()) result[name] = digest(await readFile(path.join(directory, name)));
    else assert.fail(`Unexpected non-file output: ${name}`);
  }
  return result;
}

test("product dogfood builds, reviews, migrates, and preserves trace equivalence", async () => {
  const expectation = expectations[compilerIdentity.version];
  assert.ok(expectation, `No reviewed exact-output fixture for compiler ${compilerIdentity.version}`);
  const buildArtifacts: Record<string, Record<string, string>> = {};
  for (const app of apps) {
    const configPath = path.join(examplesRoot, app, "myelin.config.ts");
    const config = await loadConfig(configPath);
    const entry = config.entries[0]!;
    const project = await loadProject(entry, root, "0.6");
    await buildDocument(project.entry, undefined, config, root, true, project);
    const independentBuilds = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      const isolated = await mkdtemp(path.join(os.tmpdir(), "myelin-dogfood-exact-"));
      try {
        for (const module of project.graph.modules) {
          const destination = path.join(isolated, module.path);
          await mkdir(path.dirname(destination), { recursive: true });
          await writeFile(destination, await readFile(path.join(root, module.path)));
        }
        const isolatedProject = await loadProject(entry, isolated, "0.6");
        await buildDocument(isolatedProject.entry, undefined, config, isolated, true, isolatedProject);
        independentBuilds.push(await outputDigests(path.resolve(isolated, config.targets![0]!.outDir)));
      } finally {
        await rm(isolated, { recursive: true, force: true });
      }
    }
    assert.deepEqual(independentBuilds[0], independentBuilds[1], `${app}: independent clean builds differ`);
    buildArtifacts[app] = independentBuilds[0]!;
    const lowered = lowerProductProject(project, config);
    assert.deepEqual(lowered.diagnostics, [], app);
    assert.deepEqual(
      validateTraceEquivalence(project, lowered.project, createProjectSourceMap(lowered.project)).diagnostics,
      [],
      app,
    );
  }

  const baseFile = "examples/product-dogfood/review/base.myl";
  const proposedFile = "examples/product-dogfood/support-directory/app.myl";
  const [baseSource, proposedSource, baseProject, proposedProject, proposedConfig] = await Promise.all([
    readFile(path.join(root, baseFile), "utf8"),
    readFile(path.join(root, proposedFile), "utf8"),
    loadProject(baseFile, root, "0.6"),
    loadProject(proposedFile, root, "0.6"),
    loadConfig(path.join(examplesRoot, "support-directory/myelin.config.ts")),
  ]);
  const baseConfig: MyelinConfig = {
    languageVersion: "0.6",
    entries: [baseFile],
    resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
  };
  const review = createSemanticReview({
    base: { source: baseSource, sourceFile: baseFile, project: baseProject, config: baseConfig },
    proposed: {
      source: proposedSource,
      sourceFile: proposedFile,
      project: proposedProject,
      config: proposedConfig,
    },
  });
  const migrationProject = await loadProject(
    "examples/product-dogfood/migration/legacy-directory.myl",
    root,
    "0.4",
  );
  const migration = analyzeProductMigration(migrationProject);
  const actual = {
    schemaVersion: 2,
    compiler: compilerIdentity,
    implementations: getResolutionToolchainImplementationIdentities(),
    builds: buildArtifacts,
    review: {
      categories: [...new Set(review.changes.map(({ category }) => category))].sort(),
      basePreview: review.base.preview.status,
      proposedPreview: review.proposed.preview.status,
    },
    migration: {
      mutationsApplied: migration.mutationsApplied,
      summary: migration.summary,
      constructs: migration.candidates.map(({ construct }) => construct).sort(),
    },
  };
  const artifactPath = path.join(examplesRoot, "artifacts", expectation);
  if (process.env.UPDATE_DOGFOOD_ARTIFACTS === "1") {
    await mkdir(path.dirname(artifactPath), { recursive: true });
    await writeFile(artifactPath, `${JSON.stringify(actual, null, 2)}\n`, "utf8");
  }
  assert.deepEqual(actual, JSON.parse(await readFile(artifactPath, "utf8")));
});

test("approval workflow deterministic mocks cover loading, success, failure, and remembered preference", async () => {
  const runtime = await runApp("approval-workflow");
  try {
    const mocks = JSON.parse(await readFile(path.join(examplesRoot, "approval-workflow/mocks.json"), "utf8"));
    installMocks(runtime.api, mocks);
    runtime.api.invoke("refreshQueue");
    assert.equal(runtime.api.getState().queueStatus, "loading");
    runtime.api.advanceMockScheduler();
    assert.equal(runtime.api.getState().queueStatus, "loaded");
    runtime.api.invoke("approveFirstRequest");
    runtime.api.advanceMockScheduler();
    assert.equal(runtime.api.getState().queueStatus, "conflict");
    runtime.api.invoke("chooseCompact");
    runtime.api.advanceMockScheduler();
    assert.equal(runtime.api.getState().density, "compact");
    assert.equal(runtime.api.getState().queueStatus, "saved");
  } finally {
    runtime.close();
  }
});

test("support directory deterministic mocks cover loading, detail success, offline, and cancellation", async () => {
  const runtime = await runApp("support-directory");
  try {
    const mocks = JSON.parse(await readFile(path.join(examplesRoot, "support-directory/mocks.json"), "utf8"));
    installMocks(runtime.api, mocks);
    runtime.api.invoke("search");
    assert.equal(runtime.api.getState().view, "loading");
    runtime.api.advanceMockScheduler();
    assert.equal(runtime.api.getState().view, "results");
    runtime.api.invoke("inspectFirst");
    runtime.api.advanceMockScheduler();
    assert.equal(runtime.api.getState().view, "detailReady");
    runtime.api.invoke("search");
    runtime.api.advanceMockScheduler();
    assert.equal(runtime.api.getState().view, "offline");
    runtime.api.invoke("inspectFirst");
    runtime.api.advanceMockScheduler();
    assert.equal(runtime.api.getState().view, "results");
  } finally {
    runtime.close();
  }
});

test("booking checkout deterministic mocks cover catalog loading, payment success, and cancellation", async () => {
  const runtime = await runApp("booking-checkout");
  try {
    const mocks = JSON.parse(await readFile(path.join(examplesRoot, "booking-checkout/mocks.json"), "utf8"));
    installMocks(runtime.api, mocks);
    runtime.api.invoke("refreshWorkshops");
    runtime.api.advanceMockScheduler();
    assert.equal(runtime.api.getState().bookingStatus, "browsing");
    runtime.api.invoke("chooseFirstWorkshop");
    assert.equal(runtime.api.getState().bookingStatus, "ready");
    runtime.api.invoke("payForWorkshop");
    assert.equal(runtime.api.getState().bookingStatus, "paying");
    runtime.api.advanceMockScheduler();
    assert.equal(runtime.api.getState().bookingStatus, "paid");
    assert.equal(runtime.api.getState().receipt, "receipt-dogfood-001");
    runtime.api.invoke("payForWorkshop");
    runtime.api.advanceMockScheduler();
    assert.equal(runtime.api.getState().bookingStatus, "ready");
  } finally {
    runtime.close();
  }
});

test("dogfood runtime exercises latest ownership, bounded retry, timeout, and late-result suppression", async () => {
  const support = await runApp("support-directory");
  try {
    assert.equal(support.api.installMockAdapter("supportDirectory", [
      {
        operation: "people",
        input: { query: "billing" },
        afterTurns: 3,
        outcome: { kind: "success", value: [{ id: "stale", name: "Stale", team: "Old" }] },
      },
      {
        operation: "people",
        input: { query: "billing" },
        afterTurns: 1,
        outcome: { kind: "success", value: [{ id: "current", name: "Current", team: "New" }] },
      },
    ]), true);
    support.api.invoke("search");
    support.api.invoke("search");
    support.api.advanceMockScheduler();
    assert.deepEqual(support.api.getState().people, [{ id: "current", name: "Current", team: "New" }]);
    support.api.advanceMockScheduler(2);
    assert.deepEqual(support.api.getState().people, [{ id: "current", name: "Current", team: "New" }]);
    assert.ok(support.api.getTrace().some((entry) =>
      entry.type === "task-suppress" && entry.reason === "superseded"));
  } finally {
    support.close();
  }

  const approval = await runApp("approval-workflow");
  try {
    assert.equal(approval.api.installMockAdapter("approvalService", [
      {
        operation: "requests",
        input: {},
        attempt: 1,
        outcome: { kind: "failure", failure: "unavailable" },
      },
      {
        operation: "requests",
        input: {},
        attempt: 2,
        outcome: {
          kind: "success",
          value: [{ id: "req-retried", title: "Retried", requester: "Rae", amount: 900 }],
        },
      },
    ]), true);
    approval.api.invoke("refreshQueue");
    approval.api.advanceMockScheduler(52);
    assert.equal(approval.api.getState().queueStatus, "loaded");
    assert.equal(approval.api.getTasks().at(-1)?.attempt, 2);
  } finally {
    approval.close();
  }

  const timeout = await runApp("approval-workflow");
  try {
    assert.equal(timeout.api.installMockAdapter("approvalService", [{
      operation: "requests",
      input: {},
      afterTurns: 3000,
      outcome: {
        kind: "success",
        value: [{ id: "late", title: "Late", requester: "Lee", amount: 1 }],
      },
    }]), true);
    timeout.api.invoke("refreshQueue");
    timeout.api.advanceMockScheduler(2000);
    assert.equal(timeout.api.getState().queueStatus, "ready");
    assert.equal(timeout.api.getTasks().at(-1)?.cancellationReason, "timeout");
    timeout.api.advanceMockScheduler(1000);
    assert.equal(timeout.api.getState().queueStatus, "ready");
    assert.ok(timeout.api.getTrace().some((entry) =>
      entry.type === "task-suppress" && entry.reason === "timeout"));
  } finally {
    timeout.close();
  }
});

interface RuntimeApi {
  invoke(name: string, payload?: unknown): void;
  installMockAdapter(alias: string, script: unknown[]): boolean;
  advanceMockScheduler(turns?: number): void;
  getState(): Record<string, unknown>;
  getTasks(): Array<Record<string, unknown>>;
  getTrace(): Array<Record<string, unknown>>;
}

async function runApp(app: typeof apps[number]): Promise<{ api: RuntimeApi; close(): void }> {
  const script = await readFile(path.join(examplesRoot, app, "dist/app.js"), "utf8");
  const window = new Window({ url: "https://myelin.test/" });
  const rootElement = window.document.createElement("div");
  rootElement.dataset.myelinRoot = "";
  rootElement.dataset.myelinUnprerendered = "";
  window.document.body.append(rootElement);
  const context = vm.createContext({
    document: window.document,
    CustomEvent: window.CustomEvent,
    Error, JSON, Math, Number, Object, Array, String, Boolean, Set, Map, BigInt, Promise,
    setTimeout, clearTimeout,
  }) as vm.Context & { myelin: RuntimeApi };
  vm.runInContext(script, context);
  return { api: context.myelin, close: () => window.close() };
}

function installMocks(api: RuntimeApi, mocks: Record<string, unknown[]>): void {
  for (const [alias, script] of Object.entries(mocks)) {
    assert.equal(api.installMockAdapter(alias, script), true, alias);
  }
}

function digest(value: Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}
