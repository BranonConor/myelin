import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { MyelinConfig } from "../src/config.js";
import { lowerIntegrationDeclaration } from "../src/integration-lowering.js";
import { lowerProductProject } from "../src/product-lowering.js";
import { loadProject } from "../src/project.js";
import { createSemanticReview } from "../src/review/model.js";
import { createProjectSourceMap } from "../src/source-map.js";
import { validateTraceEquivalence } from "../src/trace-equivalence.js";
import { analyzeProductMigration } from "../src/migration.js";

test("trace equivalence rejects stale, duplicate, and wrong-owner product traces", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-trace-equivalence-"));
  try {
    const source = `app "Trace"
  information
    view: status View = ready | busy
  behavior
    action run
      set view = busy
  rules
    after run
      view = busy
`;
    await writeFile(path.join(root, "app.myl"), source);
    const project = await loadProject("app.myl", root, "0.6");
    const config: MyelinConfig = {
      languageVersion: "0.6",
      entries: ["app.myl"],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
    };
    const lowered = lowerProductProject(project, config).project;
    const generated = createProjectSourceMap(lowered);
    assert.deepEqual(validateTraceEquivalence(project, lowered, generated).diagnostics, []);

    const stale = structuredClone(generated);
    stale.modules[0]!.sourceHash = "stale";
    assert.ok(validateTraceEquivalence(project, lowered, stale).diagnostics.some((entry) => entry.code === "MYL6057"));

    const wrongOwner = structuredClone(generated);
    wrongOwner.modules[0]!.information[0]!.span.start.file = "other.myl";
    assert.ok(validateTraceEquivalence(project, lowered, wrongOwner).diagnostics.some((entry) => entry.code === "MYL6053"));

    const duplicate = structuredClone(generated);
    duplicate.modules.push(structuredClone(duplicate.modules[0]!));
    assert.ok(validateTraceEquivalence(project, lowered, duplicate).diagnostics.some((entry) => entry.code === "MYL6051"));

    const wrongSpan = structuredClone(generated);
    wrongSpan.modules[0]!.information[0]!.span.end.offset = wrongSpan.modules[0]!.root.end.offset + 1;
    assert.ok(validateTraceEquivalence(project, lowered, wrongSpan).diagnostics.some((entry) => entry.code === "MYL6053"));
    assert.ok(validateTraceEquivalence(project, lowered, undefined).diagnostics.some((entry) => entry.code === "MYL6050"));

    const drifted = structuredClone(lowered);
    const status = drifted.entry.information[0]!;
    assert.equal(status.kind, "status");
    if (status.kind !== "status") throw new Error("Expected status fixture.");
    status.cases.push({ ...structuredClone(status.cases[0]!), name: "offline" });
    assert.ok(validateTraceEquivalence(project, drifted, createProjectSourceMap(drifted)).diagnostics
      .some((entry) => entry.code === "MYL6055"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("trace equivalence preserves product verbs whose operation is resolved from the integration", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-trace-implicit-operation-"));
  try {
    const source = `app "Preference"
  information
    density: remembered string = "comfortable"
    view: status View = ready | saved | unavailable
  integration preferences
    class storage
    requires authority preferencesWrite
    remember preference
      accepts string
      returns record {}
      may be unavailable
  behavior
    action compact
      remember density in preferences
        keep only newest
        when remembered
          set view = saved
        when unavailable
          set view = unavailable
        when cancelled
          set view = ready
`;
    await writeFile(path.join(root, "app.myl"), source);
    const project = await loadProject("app.myl", root, "0.6");
    const permissions = {
      namespace: ["preferences"],
      key: ["density"],
      operation: ["write"],
      persistence: ["local"],
      sensitivity: ["public"],
      quota: [1024],
    };
    const config: MyelinConfig = {
      languageVersion: "0.6",
      entries: ["app.myl"],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
      integrations: {
        authorityProfiles: {
          preferencesWrite: { effectClass: "storage", permissions },
        },
        bindings: {},
      },
    };
    const declaration = project.entry.integrations[0]!;
    const loweredDeclaration = lowerIntegrationDeclaration("app.myl", declaration, config);
    config.integrations!.bindings.preferences = {
      contract: { module: "app.myl", name: "preferences", digest: loweredDeclaration.digest! },
      authorityProfile: "preferencesWrite",
      adapter: {
        id: "test.preferences",
        version: "1.0.0",
        integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
        targets: ["vanilla"],
      },
      implementation: {
        module: "@test/preferences",
        integrity: "sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=",
      },
      credentialSource: { id: "test-preferences" },
      grant: { operations: ["preference"], permissions },
    };
    const authoredMap = createProjectSourceMap(project);
    const lowered = lowerProductProject(project, config).project;
    const loweredMap = createProjectSourceMap(lowered);
    assert.equal(authoredMap.modules[0]!.actions[0]!.awaits[0]!.operation, "preference");
    assert.equal(
      authoredMap.modules[0]!.actions[0]!.awaits[0]!.operationEntityId,
      loweredMap.modules[0]!.actions[0]!.awaits[0]!.operationEntityId,
    );
    assert.deepEqual(
      validateTraceEquivalence(project, lowered, loweredMap).diagnostics,
      [],
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("migration analysis is review-only and refuses authority or product-intent inference", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-migration-"));
  try {
    const source = `app "Legacy"
  state
    query: string = ""
  derived
    empty: boolean = true
  capability Search: network
    permissions
      origin "https://api.example.test"
    effect run(input: record {})
      success record {}
      failure unavailable
`;
    await writeFile(path.join(root, "app.myl"), source);
    const project = await loadProject("app.myl", root, "0.4");
    const report = analyzeProductMigration(project);
    assert.equal(report.mutationsApplied, false);
    assert.equal(report.summary.candidates, 2);
    assert.equal(report.summary.unsupported, 1);
    assert.ok(report.candidates.some((entry) =>
      entry.construct === "state query"
      && entry.reason.includes("cannot be inferred")));
    assert.ok(report.candidates.some((entry) =>
      entry.construct === "capability Search"
      && entry.reason.includes("authority profile")));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("migration output refuses to overwrite any loaded source module", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-migration-output-"));
  try {
    const source = `app "Legacy"
  state
    query: string = ""
`;
    await writeFile(path.join(root, "app.myl"), source);
    const cli = path.resolve(import.meta.dirname, "../src/cli.ts");
    const tsx = path.resolve(import.meta.dirname, "../node_modules/tsx/dist/loader.mjs");
    const result = spawnSync(process.execPath, [
      "--import", tsx, cli, "migrate", "app.myl", "--output", "app.myl",
    ], { cwd: root, encoding: "utf8" });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /MYL6063/u);
    assert.equal(await import("node:fs/promises").then(({ readFile }) => readFile(path.join(root, "app.myl"), "utf8")), source);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("semantic review compares product meaning and exposes honest dual-preview state", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-product-review-"));
  try {
    const baseSource = `app "Review"
  information
    view: status View = ready | busy
`;
    const proposedSource = baseSource.replace("ready | busy", "ready | busy | offline");
    await writeFile(path.join(root, "base.myl"), baseSource);
    await writeFile(path.join(root, "proposed.myl"), proposedSource);
    const [baseProject, proposedProject] = await Promise.all([
      loadProject("base.myl", root, "0.6"),
      loadProject("proposed.myl", root, "0.6"),
    ]);
    const baseConfig: MyelinConfig = {
      languageVersion: "0.6",
      entries: ["base.myl"],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
    };
    const proposedConfig = { ...baseConfig, entries: ["proposed.myl"] };
    const review = createSemanticReview({
      base: { source: baseSource, sourceFile: "base.myl", project: baseProject, config: baseConfig },
      proposed: { source: proposedSource, sourceFile: "proposed.myl", project: proposedProject, config: proposedConfig },
    });
    assert.ok(review.changes.some((entry) => entry.category === "product-information" && entry.kind === "modified"));
    assert.equal(review.base.preview.status, "ready");
    assert.equal(review.proposed.preview.status, "ready");
    assert.match(review.proposed.preview.reason, /does not imply approval/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
