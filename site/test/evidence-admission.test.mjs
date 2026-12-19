import assert from "node:assert/strict";
import { test } from "node:test";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileDigests, reportFiles, root, selectArtifact, sha } from "../scripts/artifacts.mjs";
import { readCurrentComparison, supersedeReportClaims } from "../scripts/evidence-run.mjs";

const json = async (file) => JSON.parse(await readFile(file, "utf8"));
const execute = (cwd, executable, args, env = {}) => spawnSync(executable, args, {
  cwd, encoding: "utf8", maxBuffer: 8_000_000,
  env: { PATH: process.env.PATH, HOME: process.env.HOME,
    MYELIN_EVIDENCE_EXECUTOR: "admission-fixture", MYELIN_EVIDENCE_ROLE: "author", ...env },
});
async function fixture(id = "enhanced-local") {
  const directory = await mkdtemp(path.join(os.tmpdir(), "myelin-admission-test-"));
  const artifact = selectArtifact(["--artifact", id]);
  for (const name of ["site/scripts", "site/parity/visual-conformance.json", "node_modules/pngjs"]) {
    await mkdir(path.dirname(path.join(directory, name)), { recursive: true });
    await cp(path.join(root, name), path.join(directory, name), { recursive: true });
  }
  const reports = path.join(directory, artifact.reports);
  await mkdir(reports, { recursive: true });
  const names = [...reportFiles, "certification.json", ...(id === "enhanced-local" ? ["enhancement-acceptance.json"] : [])];
  const prior = {};
  for (const name of names) {
    prior[name] = JSON.stringify({ historical: true, success: true, artifact: id, report: name });
    await writeFile(path.join(reports, name), prior[name]);
  }
  const runId = "11111111-1111-4111-8111-111111111111";
  prior["visual-report.json"] = JSON.stringify({ profile: "myelin-web-visual-conformance/1", artifact: id, runId });
  await writeFile(path.join(reports, "visual-report.json"), prior["visual-report.json"]);
  const index = { profile: "myelin-evidence-run/1", artifact: id, runId, kind: "comparison",
    publication: "complete", reportsCurrent: true, success: true,
    reports: Object.fromEntries(Object.entries(prior).map(([name, bytes]) => [name, sha(bytes)])) };
  await writeFile(path.join(reports, "current-run.json"), JSON.stringify(index));
  return { directory, reports, names, prior, index, artifact };
}
function initializeGit(directory) {
  for (const args of [["init", "--quiet"], ["add", "site"], ["-c", "user.name=Myelin fixture",
    "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", "commit", "--quiet", "-m",
    "Controlled evidence admission fixture\n\nCo-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>"]]) {
    const result = execute(directory, "git", args);
    assert.equal(result.status, 0, result.stderr);
  }
}

for (const id of ["legacy-parity", "enhanced-local"]) {
  for (const script of ["visual-conformance.mjs", "visual-certify.mjs"]) {
    const controls = [
      ["report-path", { MYELIN_VISUAL_REPORT: "forbidden.json" }, /closed artifact descriptor/],
      ["semantic-path", { MYELIN_SEMANTIC_DIFF: "forbidden.json" }, /closed artifact descriptor/],
      ["layout-path", { MYELIN_LAYOUT_DIFF: "forbidden.json" }, /closed artifact descriptor/],
      ["width", { MYELIN_VISUAL_WIDTH: "390" }, /full viewport matrix/],
      ["mode", { MYELIN_VISUAL_MODE: "css" }, /full renderer matrix/],
      ...(script === "visual-conformance.mjs" ? [
        ["invalid-command", {}, /Usage:/],
        ["unapproved-baseline", {}, /Baseline approval requires|cannot replace the frozen baseline/],
      ] : []),
      ...(script === "visual-certify.mjs" ? [
        ["missing-executor", { MYELIN_EVIDENCE_EXECUTOR: undefined }, /executor is required/],
        ["blank-executor", { MYELIN_EVIDENCE_EXECUTOR: " " }, /executor is required/],
        ["missing-role", { MYELIN_EVIDENCE_ROLE: undefined }, /executor role is required/],
        ["invalid-role", { MYELIN_EVIDENCE_ROLE: "invalid" }, /executor role is required/],
        ["dirty-checkout", {}, /clean checkout/],
      ] : []),
    ];
    for (const [label, env, diagnostic] of controls) {
      test(`${id} ${script} ${label} supersedes prior success before any build/browser work`, async () => {
        const f = await fixture(id);
        try {
          initializeGit(f.directory);
          await mkdir(path.join(f.directory, ".git/info"), { recursive: true });
          await writeFile(path.join(f.directory, ".git/info/exclude"), "node_modules/\n");
          if (label === "dirty-checkout") await writeFile(path.join(f.directory, "dirty.txt"), "controlled untracked source\n");
          const before = execute(f.directory, "git", ["status", "--porcelain=v1", "--untracked-files=all"]).stdout.trim();
          const result = execute(f.directory, process.execPath, [`site/scripts/${script}`,
            ...(script === "visual-conformance.mjs"
              ? [label === "invalid-command" ? "invalid" : label === "unapproved-baseline" ? "approve" : "verify"] : []),
            "--artifact", id], env);
          assert.equal(result.status, 1, result.stderr);
          assert.match(result.stderr, diagnostic);
          const current = await json(path.join(f.reports, "current-run.json"));
          assert.equal(current.success, false);
          assert.notEqual(current.runId, f.index.runId);
          assert.ok(current.errors.length > 0);
          for (const name of f.names) {
            assert.notEqual(await readFile(path.join(f.reports, name), "utf8"), f.prior[name]);
            assert.equal(await readFile(path.join(f.reports, "runs", current.runId, "previous", name), "utf8"), f.prior[name]);
          }
          if (script === "visual-certify.mjs") {
            const certificate = await json(path.join(f.reports, "certification.json"));
            assert.equal(certificate.sourceSnapshot.status, before);
            assert.equal(certificate.sourceSnapshot.clean, label !== "dirty-checkout");
            assert.equal(certificate.worktreeAdded, false);
            assert.equal(certificate.completed, false);
            assert.equal(certificate.output, undefined);
            assert.equal(certificate.legacyComparison, undefined);
          } else {
            const report = await json(path.join(f.reports, "visual-report.json"));
            assert.equal(report.completed, false);
            assert.equal(report.matrix, null);
            assert.equal(report.browser, undefined);
          }
          await assert.rejects(readFile(path.join(f.directory, "forbidden.json")), { code: "ENOENT" });
        } finally { await rm(f.directory, { recursive: true, force: true }); }
      });
    }
  }
}

for (const fault of ["missing-index", "historical-missing-index", "corrupt-index", "unreadable-index",
  "failed-index", "noncurrent-index", "mixed-hash", "wrong-artifact", "invalid-profile"]) {
  test(`native acceptance rejects ${fault} before product/browser work with durable diagnostics`, async () => {
    const f = await fixture();
    try {
      if (fault === "historical-missing-index") {
        f.prior["visual-report.json"] = await readFile(path.join(root, "site/parity/enhanced-local/visual-report.json"), "utf8");
        await writeFile(path.join(f.reports, "visual-report.json"), f.prior["visual-report.json"]);
      }
      if (fault.endsWith("missing-index")) await rm(path.join(f.reports, "current-run.json"));
      else if (fault === "corrupt-index") await writeFile(path.join(f.reports, "current-run.json"), "{broken");
      else {
        const changed = { ...f.index };
        if (fault === "failed-index") changed.publication = "failed";
        if (fault === "noncurrent-index") changed.reportsCurrent = false;
        if (fault === "mixed-hash") changed.reports["visual-report.json"] = "wrong";
        if (fault === "wrong-artifact") changed.artifact = "legacy-parity";
        if (fault === "invalid-profile") changed.profile = "invalid";
        await writeFile(path.join(f.reports, "current-run.json"), JSON.stringify(changed));
      }
      const result = execute(f.directory, process.execPath, [
        ...(fault === "unreadable-index" ? ["--import", path.join(root, "site/test/fixtures/index-read-fault.mjs")] : []),
        "site/scripts/enhancement-acceptance.mjs", "--artifact", "enhanced-local",
      ]);
      assert.equal(result.status, 1, result.stderr);
      const current = await json(path.join(f.reports, "current-run.json"));
      assert.equal(current.publication, "failed");
      assert.equal(current.reportsCurrent, false);
      assert.equal(current.success, false);
      const failure = await json(path.join(current.recovery[0], "enhancement-acceptance.json"));
      assert.equal(failure.completed, false);
      assert.equal(failure.automatedPass, false);
      assert.equal(failure.browserStarted, false);
      assert.deepEqual(failure.cases, []);
      assert.match(failure.failure.message, /current-run\.json|JSON|index|publication|not current|changed after|different artifact/);
      if (!fault.endsWith("missing-index")) assert.ok(current.priorIndex);
      for (const name of f.names) {
        assert.notEqual(await readFile(path.join(f.reports, name), "utf8"), f.prior[name]);
        assert.equal(await readFile(path.join(f.reports, "runs", current.runId, "previous", name), "utf8"), f.prior[name]);
      }
    } finally { await rm(f.directory, { recursive: true, force: true }); }
  });
}

test("current raw mismatch is usable; absent comparison alone permits native-only admission", async () => {
  const f = await fixture();
  try {
    f.index.success = false;
    await writeFile(path.join(f.reports, "current-run.json"), JSON.stringify(f.index));
    const accompanying = await readCurrentComparison(f.reports, f.artifact);
    assert.equal(sha(accompanying.bytes), f.index.reports["visual-report.json"]);
    await rm(path.join(f.reports, "visual-report.json"));
    await rm(path.join(f.reports, "current-run.json"));
    assert.equal(await readCurrentComparison(f.reports, f.artifact), null);
    await supersedeReportClaims(f.reports, ["certification.json", "enhancement-acceptance.json"], f.artifact, null);
    const current = await json(path.join(f.reports, "current-run.json"));
    assert.equal(current.success, false);
    assert.equal(current.reportsCurrent, false);
    for (const name of ["certification.json", "enhancement-acceptance.json"]) {
      assert.equal((await json(path.join(f.reports, name))).reportsCurrent, false);
      assert.equal(await readFile(path.join(current.recovery[0], name), "utf8"), f.prior[name]);
    }
  } finally { await rm(f.directory, { recursive: true, force: true }); }
});

for (const script of ["visual-conformance.mjs", "visual-certify.mjs", "enhancement-acceptance.mjs"]) {
  test(`${script} rejects unknown selection without mutating any evidence`, async () => {
    const f = await fixture();
    try {
      const before = await fileDigests(path.join(f.directory, "site/parity"));
      const result = execute(f.directory, process.execPath, [`site/scripts/${script}`,
        ...(script === "visual-conformance.mjs" ? ["verify"] : []), "--artifact", "../elsewhere"]);
      assert.equal(result.status, 1);
      assert.deepEqual(await fileDigests(path.join(f.directory, "site/parity")), before);
    } finally { await rm(f.directory, { recursive: true, force: true }); }
  });
}
