import assert from "node:assert/strict";
import { test } from "node:test";
import { cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { reportFiles, root, selectArtifact, sha } from "../scripts/artifacts.mjs";
import { readCurrentComparison, supersedeReportClaims } from "../scripts/evidence-run.mjs";

const childId = "11111111-1111-4111-8111-111111111111";
const outerId = "22222222-2222-4222-8222-222222222222";
const unrelatedId = "00000000-0000-4000-8000-000000000000";
const json = async (file) => JSON.parse(await readFile(file, "utf8"));
const put = (file, value) => writeFile(file, JSON.stringify(value));
const names = [...reportFiles, "certification.json", "enhancement-acceptance.json"];
async function fixture(kind = "comparison") {
  const directory = await mkdtemp(path.join(os.tmpdir(), "myelin-relationships-test-"));
  for (const name of ["site/scripts", "node_modules/pngjs"]) {
    await mkdir(path.dirname(path.join(directory, name)), { recursive: true });
    await cp(path.join(root, name), path.join(directory, name), { recursive: true });
  }
  const artifact = selectArtifact(["--artifact", "enhanced-local"]);
  const reports = path.join(directory, artifact.reports);
  await mkdir(reports, { recursive: true });
  const provenance = {
    profile: "myelin-visual-build-provenance/1", commit: "a".repeat(40), tree: "b".repeat(40),
    cleanCheckout: true, cleanlinessScope: "controlled fixture", executor: { name: "fixture", role: "author" },
    artifact: { id: artifact.id }, output: { files: {} }, package: { sha256: "c".repeat(64) },
    installed: { files: {} }, harness: {}, contracts: {}, lockfileDigest: "d".repeat(64),
  };
  const report = { profile: "myelin-web-visual-conformance/1", artifact: artifact.id, runId: childId,
    provenance, matrix: { mismatched: 54 }, failures: [] };
  const child = { profile: "myelin-evidence-run/1", artifact: artifact.id, kind: "comparison",
    runId: childId, publication: "complete", reportsCurrent: true, success: false, reports: {} };
  for (const name of names) {
    await put(path.join(reports, name), name === "visual-report.json" ? report : { historical: name });
    child.reports[name] = sha(await readFile(path.join(reports, name)));
  }
  child.reports["certification.json"] = null;
  child.reports["enhancement-acceptance.json"] = null;
  const childPath = `runs/${outerId}/raw/comparison-current-run.json`;
  await mkdir(path.dirname(path.join(reports, childPath)), { recursive: true });
  await put(path.join(reports, childPath), child);
  const certificate = { ...provenance, runId: outerId, completed: true,
    reports: { "visual-report.json": child.reports["visual-report.json"] },
    comparisonIndex: { file: childPath, sha256: sha(await readFile(path.join(reports, childPath))) } };
  await put(path.join(reports, "certification.json"), certificate);
  const outer = { ...child, kind: "certification", runId: outerId, commit: provenance.commit, tree: provenance.tree,
    reports: { ...child.reports, "certification.json": sha(await readFile(path.join(reports, "certification.json"))) } };
  await put(path.join(reports, "current-run.json"), kind === "certification" ? outer : child);
  const saveOuter = async () => {
    await put(path.join(reports, "certification.json"), certificate);
    outer.reports["certification.json"] = sha(await readFile(path.join(reports, "certification.json")));
    await put(path.join(reports, "current-run.json"), outer);
  };
  const saveChild = async () => {
    await put(path.join(reports, childPath), child);
    certificate.comparisonIndex.sha256 = sha(await readFile(path.join(reports, childPath)));
    await saveOuter();
  };
  return { directory, reports, artifact, report, child, outer, certificate, childPath, saveOuter, saveChild };
}

for (const kind of ["comparison", "certification"]) {
  test(`valid ${kind} mismatch binding remains a coherent child context after supersession`, async () => {
    const f = await fixture(kind);
    try {
      const before = await readFile(path.join(f.reports, "current-run.json"));
      const certificateBefore = await readFile(path.join(f.reports, "certification.json"));
      const admitted = await readCurrentComparison(f.reports, f.artifact);
      assert.equal(admitted.indexRunId, kind === "certification" ? outerId : childId);
      assert.equal(admitted.comparisonRunId, childId);
      assert.equal(admitted.indexKind, kind);
      const context = await supersedeReportClaims(f.reports,
        ["certification.json", "enhancement-acceptance.json"], f.artifact, admitted);
      assert.equal(context.runId, childId);
      assert.equal(context.kind, "comparison");
      assert.equal(sha(await readFile(path.join(f.reports, context.priorIndex))), sha(before));
      assert.equal(sha(await readFile(path.join(f.reports, path.dirname(context.priorIndex), "certification.json"))),
        sha(certificateBefore));
      const current = await json(path.join(f.reports, "current-run.json"));
      assert.equal(current.publication, "complete");
      assert.equal(current.reportsCurrent, true);
      assert.equal(current.reports["certification.json"], null);
      assert.equal(current.reports["enhancement-acceptance.json"], null);
      const repeated = await readCurrentComparison(f.reports, f.artifact);
      assert.equal(repeated.indexKind, "comparison");
      assert.equal(repeated.indexRunId, childId);
    } finally { await rm(f.directory, { recursive: true, force: true }); }
  });
}

for (const retained of ["none", "comparison", "certification", "wrong-artifact", "unsupported-kind", "invalid-profile"]) {
  test(`absent comparison with ${retained} index creates fresh selected native-only context`, async () => {
    const f = await fixture(retained === "certification" ? retained : "comparison");
    try {
      await rm(path.join(f.reports, "visual-report.json"));
      if (retained === "none") await rm(path.join(f.reports, "current-run.json"));
      else {
        const index = await json(path.join(f.reports, "current-run.json"));
        if (retained === "wrong-artifact") index.artifact = "legacy-parity";
        if (retained === "unsupported-kind") index.kind = "untrusted-kind";
        if (retained === "invalid-profile") index.profile = "untrusted-profile";
        await put(path.join(f.reports, "current-run.json"), index);
      }
      const oldIndex = retained === "none" ? null : await readFile(path.join(f.reports, "current-run.json"));
      const oldContext = Object.fromEntries(await Promise.all(names.filter((name) => name !== "visual-report.json")
        .map(async (name) => [name, sha(await readFile(path.join(f.reports, name)))])));
      assert.equal(await readCurrentComparison(f.reports, f.artifact), null);
      const context = await supersedeReportClaims(f.reports,
        ["certification.json", "enhancement-acceptance.json"], f.artifact, null);
      const index = await json(path.join(f.reports, "current-run.json"));
      assert.equal(index.kind, "native-only");
      assert.equal(index.artifact, "enhanced-local");
      assert.notEqual(index.runId, childId);
      assert.notEqual(index.runId, outerId);
      assert.equal(index.publication, "superseded");
      assert.equal(index.reportsCurrent, false);
      assert.equal(index.success, false);
      assert.ok(Object.values(index.reports).every((value) => value === null));
      if (oldIndex) assert.equal(sha(await readFile(path.join(f.reports, context.priorIndex))), sha(oldIndex));
      else assert.equal(context.priorIndex, null);
      const previous = index.recovery[0];
      for (const [name, digest] of Object.entries(oldContext)) {
        assert.equal(sha(await readFile(path.join(previous, name))), digest);
        assert.equal((await json(path.join(f.reports, name))).reportsCurrent, false);
      }
      await assert.rejects(readFile(path.join(f.reports, "visual-report.json")), { code: "ENOENT" });
      assert.equal(await readCurrentComparison(f.reports, f.artifact), null);
    } finally { await rm(f.directory, { recursive: true, force: true }); }
  });
}

const invalidRelationships = [
  ["comparison", "wrong-child-run", async (f) => {
    f.child.runId = unrelatedId; await put(path.join(f.reports, "current-run.json"), f.child);
  }, /does not match the report run/],
  ["comparison", "unsupported-kind", async (f) => {
    f.child.kind = "native-only"; await put(path.join(f.reports, "current-run.json"), f.child);
  }, /Unsupported current index kind/],
  ["comparison", "wrong-report-run", async (f) => {
    f.report.runId = unrelatedId; await put(path.join(f.reports, "visual-report.json"), f.report);
    f.child.reports["visual-report.json"] = sha(await readFile(path.join(f.reports, "visual-report.json")));
    await put(path.join(f.reports, "current-run.json"), f.child);
  }, /does not match the report run/],
  ["certification", "wrong-outer-run", async (f) => {
    f.outer.runId = unrelatedId; await put(path.join(f.reports, "current-run.json"), f.outer);
  }, /Certification run does not match/],
  ["certification", "wrong-certificate-run", async (f) => {
    f.certificate.runId = unrelatedId; await f.saveOuter();
  }, /Certification run does not match/],
  ["certification", "wrong-child-run", async (f) => {
    f.child.runId = unrelatedId; await f.saveChild();
  }, /does not match the report run/],
  ["certification", "wrong-child-kind", async (f) => {
    f.child.kind = "certification"; await f.saveChild();
  }, /must bind a child comparison/],
  ["certification", "same-parent-child-run", async (f) => {
    f.outer.runId = childId; f.certificate.runId = childId;
    const file = `runs/${childId}/raw/comparison-current-run.json`;
    await mkdir(path.dirname(path.join(f.reports, file)), { recursive: true });
    await cp(path.join(f.reports, f.childPath), path.join(f.reports, file));
    f.certificate.comparisonIndex.file = file; await f.saveOuter();
  }, /distinct run identities/],
  ["certification", "wrong-child-artifact", async (f) => {
    f.child.artifact = "legacy-parity"; await f.saveChild();
  }, /different artifact/],
  ["certification", "wrong-child-report", async (f) => {
    f.child.reports["visual-report.json"] = "wrong"; await f.saveChild();
  }, /Child index binds a different comparison/],
  ["certification", "wrong-certificate-report", async (f) => {
    f.certificate.reports["visual-report.json"] = "wrong"; await f.saveOuter();
  }, /Certification binds a different comparison/],
  ["certification", "wrong-child-hash", async (f) => {
    f.certificate.comparisonIndex.sha256 = "wrong"; await f.saveOuter();
  }, /child index hash differs/],
  ["certification", "wrong-certificate-hash", async (f) => {
    await writeFile(path.join(f.reports, "certification.json"), "changed");
  }, /Certification changed after publication/],
  ["certification", "wrong-child-path", async (f) => {
    f.certificate.comparisonIndex.file = "../escape.json"; await f.saveOuter();
  }, /fixed run-local path/],
  ["certification", "wrong-source-commit", async (f) => {
    f.outer.commit = "c".repeat(40); await put(path.join(f.reports, "current-run.json"), f.outer);
  }, /index commit differs/],
  ["certification", "wrong-output", async (f) => {
    f.certificate.output = { files: { unexpected: "hash" } }; await f.saveOuter();
  }, /provenance differs: output/],
  ["certification", "missing-certificate", async (f) => {
    await rm(path.join(f.reports, "certification.json"));
  }, /ENOENT/],
  ["certification", "missing-child", async (f) => {
    await rm(path.join(f.reports, f.childPath));
  }, /ENOENT/],
  ["certification", "symlink-child", async (f) => {
    const target = path.join(f.directory, "untrusted-child.json");
    await cp(path.join(f.reports, f.childPath), target);
    await rm(path.join(f.reports, f.childPath)); await symlink(target, path.join(f.reports, f.childPath));
  }, /Symlink path is not allowed/],
];
for (const [kind, label, mutate, diagnostic] of invalidRelationships) {
  test(`${kind} ${label} is rejected by actual acceptance CLI before browser work`, async () => {
    const f = await fixture(kind);
    try {
      await readCurrentComparison(f.reports, f.artifact);
      await mutate(f);
      const before = await readFile(path.join(f.reports, "current-run.json"));
      const result = spawnSync(process.execPath, ["site/scripts/enhancement-acceptance.mjs", "--artifact", "enhanced-local"], {
        cwd: f.directory, encoding: "utf8",
        env: { PATH: process.env.PATH, HOME: process.env.HOME, MYELIN_EVIDENCE_EXECUTOR: "relationship-fixture", MYELIN_EVIDENCE_ROLE: "author" },
      });
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, diagnostic);
      const index = await json(path.join(f.reports, "current-run.json"));
      assert.equal(index.publication, "failed");
      assert.equal(index.reportsCurrent, false);
      assert.equal(sha(await readFile(path.join(f.reports, index.priorIndex))), sha(before));
      const failure = await json(path.join(index.recovery[0], "enhancement-acceptance.json"));
      assert.equal(failure.browserStarted, false);
      assert.equal(failure.automatedPass, false);
      assert.deepEqual(failure.cases, []);
    } finally { await rm(f.directory, { recursive: true, force: true }); }
  });
}

for (const fault of ["malformed", "primitive", "unreadable"]) {
  test(`absent comparison with ${fault} retained index fails durably and preserves opaque index bytes`, async () => {
    const f = await fixture();
    try {
      await rm(path.join(f.reports, "visual-report.json"));
      if (fault === "malformed") await writeFile(path.join(f.reports, "current-run.json"), "{broken");
      if (fault === "primitive") await writeFile(path.join(f.reports, "current-run.json"), "true");
      const before = await readFile(path.join(f.reports, "current-run.json"));
      const result = spawnSync(process.execPath, [
        ...(fault === "unreadable" ? ["--import", path.join(root, "site/test/fixtures/index-read-fault.mjs")] : []),
        "site/scripts/enhancement-acceptance.mjs", "--artifact", "enhanced-local",
      ], { cwd: f.directory, encoding: "utf8",
        env: { PATH: process.env.PATH, HOME: process.env.HOME, MYELIN_EVIDENCE_EXECUTOR: "relationship-fixture", MYELIN_EVIDENCE_ROLE: "author" } });
      assert.equal(result.status, 1);
      const index = await json(path.join(f.reports, "current-run.json"));
      assert.equal(index.publication, "failed");
      assert.equal(index.reportsCurrent, false);
      assert.equal(sha(await readFile(path.join(f.reports, index.priorIndex))), sha(before));
      const failure = await json(path.join(index.recovery[0], "enhancement-acceptance.json"));
      assert.equal(failure.browserStarted, false);
      assert.equal(failure.completed, false);
    } finally { await rm(f.directory, { recursive: true, force: true }); }
  });
}
