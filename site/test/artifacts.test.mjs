import assert from "node:assert/strict";
import { test } from "node:test";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { assetFiles, fileDigests, root, selectArtifact, sha } from "../scripts/artifacts.mjs";
import { createCaseLedger, enhancedDispositions } from "../scripts/case-ledger.mjs";

test("artifact selection is closed and defaults only to legacy", () => {
  assert.equal(selectArtifact([]).id, "legacy-parity");
  assert.equal(selectArtifact(["--artifact", "enhanced-local"]).output, "site/local/dist/enhanced");
  for (const args of [["enhanced-local"], ["--artifact", "../compiled"], ["--artifact", "Enhanced-local"],
    ["--artifact", "enhanced-local", "--artifact", "legacy-parity"], ["--outDir", "site/dist"]]) {
    assert.throws(() => selectArtifact(args));
  }
});

test("case ledger preserves incomplete errors and full raw records", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "myelin-case-ledger-test-"));
  try {
    const config = { viewports: [{ width: 390, height: 844 }], modes: [{ id: "css", pixelGate: true }],
      regions: [{ id: "hero" }, { id: "missing" }], focusCases: [{ id: "copy", candidate: "#copy" }],
      thresholds: { maxArtifactBytes: 1_000_000 } };
    const ledger = await createCaseLedger(directory, config, selectArtifact([]));
    await ledger.operation("390x844/css/hero", "oracleCapture", async () => {});
    await ledger.operation("390x844/css/hero", "candidateCapture", async () => {});
    await ledger.operation("390x844/css/hero", "comparison", async () => {});
    await ledger.record("390x844/css/hero", { outcome: "mismatch", comparison: { failures: ["text", "pixels"] } });
    const errors = [{ stage: "candidate-prepare", message: "missing selector", stack: "full stack\n".repeat(200) }];
    await ledger.record("390x844/css/missing", { outcome: "error", errors });
    await ledger.fail(new Error("browser stopped"), "focus-launch");
    const { operations, ...counts } = ledger.counts();
    assert.deepEqual(counts, {
      planned: 3, attempted: 1, completed: 1, passed: 0, mismatched: 1, errored: 1, notAttempted: 2, unresolved: 1,
      rasters: { planned: 2, attempted: 0, completed: 0 },
    });
    assert.equal(operations.oracleCapture.started, 1);
    const record = JSON.parse(await readFile(path.join(directory, "cases/001.json"), "utf8"));
    assert.deepEqual(record.errors, errors);
    const index = JSON.parse(await readFile(path.join(directory, "case-ledger.json"), "utf8"));
    assert.equal(index.cases[2].outcome, "not-attempted");
    assert.match(index.globalErrors[0].message, /browser stopped/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("enhanced dispositions cannot waive asset substitutions or unrelated failures", () => {
  const report = { failures: [
    { id: "1440x1000/css/try", failures: ["text", "assets"], assetEvidence: { mismatches: [{ field: "placement" }] } },
    { id: "1440x1000/css/try", failures: ["assets"], assetEvidence: { mismatches: [{ field: "digest" }] } },
    { id: "1440x1000/css/hero", failures: ["overflow"] },
    { id: "1440x1000/review-tab", failures: ["focus-keyboard-order"], focus: {} },
    { id: "1440x1000/css/language", failures: ["text"] },
  ] };
  const dispositions = enhancedDispositions(report);
  assert.deepEqual(dispositions.map(({ matchesDeclaredChange }) => matchesDeclaredChange), [true, false, false, true, false]);
  assert.ok(dispositions.every(({ humanDisposition, waived }) => humanDisposition === "pending" && waived === false));
  assert.equal(report.failures.length, 5);
});

test("recorded evidence keeps artifact identity, raw failures and human gates separate", async () => {
  const read = async (name) => JSON.parse(await readFile(path.join(root, "site/parity", name), "utf8"));
  const inventory = await read("inventory.json");
  const legacy = await read("visual-report.json");
  const enhanced = await read("enhanced-local/visual-report.json");
  const acceptance = await read("enhanced-local/enhancement-acceptance.json");
  assert.equal(legacy.artifact, "legacy-parity");
  assert.equal(enhanced.artifact, "enhanced-local");
  assert.equal(legacy.provenance.commit, inventory.artifactSeparation.recordedEvidenceSource.commit);
  assert.equal(enhanced.provenance.commit, legacy.provenance.commit);
  assert.equal(enhanced.provenance.package.sha256, legacy.provenance.package.sha256);
  assert.notEqual(enhanced.candidateBuildDigest, legacy.candidateBuildDigest);
  assert.notEqual(enhanced.provenance.artifact.configDigest, legacy.provenance.artifact.configDigest);
  assert.equal(legacy.matrix.completed, 300);
  assert.equal(legacy.matrix.passed, 300);
  assert.equal(enhanced.matrix.completed, 300);
  assert.equal(enhanced.matrix.rasters.completed, 144);
  assert.equal(enhanced.matrix.mismatched, enhanced.failures.length);
  assert.equal(enhanced.summary.replacementReady, false);
  const ledger = await read("enhanced-local/case-ledger.json");
  for (const entry of ledger.cases.filter(({ file }) => file)) {
    assert.equal(sha(await readFile(path.join(root, "site/parity/enhanced-local", entry.file))), entry.sha256);
  }
  assert.ok(enhancedDispositions(enhanced).every(({ matchesDeclaredChange, waived }) => matchesDeclaredChange && !waived));
  assert.equal(acceptance.summary.passed, inventory.artifactSeparation.enhanced.executedPositiveAutomation.passed);
  assert.equal(acceptance.replacementReady, false);
  assert.equal(acceptance.independentAcceptance, "pending");
  assert.equal(acceptance.routeReplacementApproved, false);
  assert.ok(Object.values(acceptance.manual).every(({ status }) => status === "pending"));
  assert.equal(inventory.summary.exact, 31);
  assert.equal(inventory.summary.gap, 2);
});

test("real restricted builds isolate artifact source, outputs, grants and installed compiler", async () => {
  const temporary = await realpath(await mkdtemp(path.join(os.tmpdir(), "myelin-artifact-test-")));
  const fixture = path.join(temporary, "checkout");
  const run = (args = [], env = {}) => spawnSync(process.execPath, ["site/scripts/build-compiled.mjs", ...args], {
    cwd: fixture, encoding: "utf8", env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
  });
  const good = (result) => assert.equal(result.status, 0, result.stderr || result.stdout);
  const bad = (result) => assert.notEqual(result.status, 0, "Invalid artifact build succeeded.");
  try {
    await mkdir(fixture);
    for (const name of ["src", "brand", "package.json", "tsconfig.json",
      "site/compiled", "site/enhanced", "site/scripts/artifacts.mjs", "site/scripts/build-compiled.mjs",
      "node_modules/typescript", "node_modules/@types/node", "node_modules/undici-types"]) {
      await mkdir(path.dirname(path.join(fixture, name)), { recursive: true });
      await cp(path.join(root, name), path.join(fixture, name), { recursive: true });
    }
    await mkdir(path.join(fixture, "site/src"), { recursive: true });
    await writeFile(path.join(fixture, "site/src/index.html"), "fixture oracle, not production input");
    good(run());
    const legacy = await fileDigests(path.join(fixture, "site/dist/myelin-compiled"));
    good(run(["--artifact", "enhanced-local"]));
    const enhanced = await fileDigests(path.join(fixture, "site/local/dist/enhanced"));
    assert.deepEqual(await fileDigests(path.join(fixture, "site/dist/myelin-compiled")), legacy);
    await writeFile(path.join(fixture, "site/src/index.html"), "poisoned disposable fixture");
    good(run(["--artifact", "enhanced-local"], { MYELIN_COMPILED_TEMPLATE: "poisoned" }));
    assert.deepEqual(await fileDigests(path.join(fixture, "site/local/dist/enhanced")), enhanced);
    good(run());
    assert.deepEqual(await fileDigests(path.join(fixture, "site/local/dist/enhanced")), enhanced);
    bad(run(["--artifact", "elsewhere"]));
    bad(run([], { MYELIN_COMPILED_BUILD_POLICY: "1" }));
    const configPath = path.join(fixture, "site/enhanced/myelin.config.json");
    const original = await readFile(configPath);
    for (const mutate of [
      (c) => { c.targets[0].outDir = "../dist/myelin-compiled"; },
      (c) => { c.targets.push(c.targets[0]); },
      (c) => { c.assets.bindings.favicon.source.path = "../../../site/src/index.html"; },
      (c) => { c.presentation.bindings.signalField.implementation.module = "../compiled/presentation/contour.mjs"; },
      (c) => { c.presentation.limits.contourFieldBudget.maxFpsDesktop = 600; },
    ]) {
      const config = JSON.parse(original); mutate(config);
      await writeFile(configPath, JSON.stringify(config));
      bad(run(["--artifact", "enhanced-local"]));
    }
    await writeFile(configPath, original);
    for (const name of ["components.myl", "presentation/contour.mjs"]) {
      const file = path.join(fixture, "site/enhanced", name), bytes = await readFile(file);
      await writeFile(file, Buffer.concat([bytes, Buffer.from("\n")]));
      bad(run(["--artifact", "enhanced-local"]));
      await writeFile(file, bytes);
    }
    const extra = path.join(fixture, "site/enhanced/unlisted.myl");
    await writeFile(extra, "module\n");
    bad(run(["--artifact", "enhanced-local"]));
    await rm(extra);
    const component = path.join(fixture, "site/enhanced/components.myl"), bytes = await readFile(component);
    await rm(component);
    await symlink(path.join(fixture, "site/compiled/components.myl"), component);
    bad(run(["--artifact", "enhanced-local"]));
    await rm(component); await writeFile(component, bytes);
    const app = path.join(fixture, "site/enhanced/app.myl"), source = await readFile(app, "utf8");
    for (const replacement of ["./Components.myl", "../compiled/components.myl", "../src/index.html"]) {
      await writeFile(app, source.replace("./components.myl", replacement));
      bad(run(["--artifact", "enhanced-local"]));
    }
    await writeFile(app, source);
    const outputDirectory = path.join(fixture, "site/local/dist/enhanced");
    await rm(outputDirectory, { recursive: true, force: true });
    await symlink(path.join(fixture, "site/dist/myelin-compiled"), outputDirectory);
    bad(run(["--artifact", "enhanced-local"]));
    await rm(outputDirectory);
    const installed = path.join(temporary, "installed/node_modules/myelin");
    await mkdir(installed, { recursive: true });
    for (const name of ["dist", "brand", "package.json"]) await cp(path.join(fixture, name), path.join(installed, name), { recursive: true });
    await cp(path.join(fixture, "node_modules/typescript"), path.join(temporary, "installed/node_modules/typescript"), { recursive: true });
    good(run(["--artifact", "enhanced-local"], { MYELIN_COMPILER_PACKAGE_ROOT: installed }));
    assert.deepEqual(await fileDigests(outputDirectory), enhanced);
    const reads = ["site/scripts/build-compiled.mjs", "site/scripts/artifacts.mjs", "package.json", "tsconfig.json",
      "site/enhanced", "site/local/dist/enhanced"].map((name) => path.join(fixture, name));
    reads.push(...assetFiles.map((name) => path.join(installed, name)),
      path.join(fixture, "site/compiled/components.myl"), path.join(fixture, "site/compiled/presentation/contour.mjs"),
      path.join(installed, "dist"), path.join(installed, "package.json"), path.join(path.dirname(installed), "typescript"));
    const flags = ["--permission", "--allow-child-process", ...reads.map((name) => `--allow-fs-read=${name}`),
      `--allow-fs-write=${outputDirectory}`];
    const direct = (extra, env = {}) => spawnSync(process.execPath, [...flags, ...extra,
      "site/scripts/build-compiled.mjs", "--artifact", "enhanced-local"], {
      cwd: fixture, encoding: "utf8",
      env: { PATH: process.env.PATH, HOME: process.env.HOME, MYELIN_COMPILED_BUILD_POLICY: "1",
        MYELIN_COMPILER_PACKAGE_ROOT: installed, ...env },
    });
    good(direct([]));
    for (const extra of [
      `--allow-fs-read=${fixture}/site/src/index.html`,
      `--allow-fs-read=${fixture}/site/parity/visual-report.json`,
      `--allow-fs-write=${fixture}/site/dist/myelin-compiled/index.html`,
      `--allow-fs-read=${temporary}/unrelated.txt`,
      `--allow-fs-write=${temporary}/unrelated.txt`,
      `--allow-fs-read=${fixture}`, `--allow-fs-write=${fixture}`,
    ]) {
      const result = direct([extra]);
      bad(result);
      assert.match(result.stderr, /exactly the descriptor grants/);
      assert.deepEqual(await fileDigests(outputDirectory), enhanced);
      assert.deepEqual(await fileDigests(path.join(fixture, "site/dist/myelin-compiled")), legacy);
    }
    const inherited = direct([], { NODE_OPTIONS: `--allow-fs-read=${fixture}/site/src/index.html` });
    bad(inherited);
    assert.match(inherited.stderr, /Inherited Node options/);
    await rm(path.join(installed, "dist/cli.js"));
    bad(run(["--artifact", "enhanced-local"], { MYELIN_COMPILER_PACKAGE_ROOT: installed }));
    assert.deepEqual(await fileDigests(path.join(fixture, "site/dist/myelin-compiled")), legacy);
  } finally { await rm(temporary, { recursive: true, force: true }); }
});
