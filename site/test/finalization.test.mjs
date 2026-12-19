import assert from "node:assert/strict";
import { test } from "node:test";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { root } from "../scripts/artifacts.mjs";

const names = ["visual-report.json", "semantic-diff.json", "visual-layout-diff.json", "case-ledger.json",
  "certification.json", "enhancement-acceptance.json"];
const old = JSON.stringify({ success: true, oldRun: "historical-fixture" });
const execute = (cwd, executable, args, env = {}) => spawnSync(executable, args, {
  cwd, encoding: "utf8", maxBuffer: 8_000_000,
  env: { PATH: process.env.PATH, HOME: process.env.HOME, ...env },
});
const json = async (file) => JSON.parse(await readFile(file, "utf8"));
async function fixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), "myelin-finalization-test-"));
  for (const name of ["site/scripts", "site/parity/visual-conformance.json", "node_modules/pngjs"]) {
    await mkdir(path.dirname(path.join(directory, name)), { recursive: true });
    await cp(path.join(root, name), path.join(directory, name), { recursive: true });
  }
  const reports = path.join(directory, "site/parity/enhanced-local");
  await mkdir(reports, { recursive: true });
  for (const name of names) await writeFile(path.join(reports, name), old);
  return { directory, reports };
}

test("direct provenance preflight supersedes all old reports and preserves failure evidence", async () => {
  const { directory, reports } = await fixture();
  try {
    const provenance = path.join(directory, "wrong-provenance.json");
    await writeFile(provenance, JSON.stringify({ artifact: { id: "legacy-parity" } }));
    const result = execute(directory, process.execPath,
      ["site/scripts/visual-conformance.mjs", "verify", "--artifact", "enhanced-local"],
      { MYELIN_VISUAL_CERTIFY_PROVENANCE: provenance });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /different artifact/);
    const index = await json(path.join(reports, "current-run.json"));
    assert.equal(index.success, false);
    assert.equal(index.publication, "complete");
    const report = await json(path.join(reports, "visual-report.json"));
    assert.equal(report.completed, false);
    assert.equal(report.matrix.attempted, 0);
    assert.match(report.failure.message, /different artifact/);
    const ledger = await json(path.join(reports, "case-ledger.json"));
    assert.equal(ledger.summary.attempted, 0);
    assert.equal(ledger.summary.errored, 0);
    assert.equal(ledger.globalErrors.length, 1);
    for (const name of names) {
      assert.notEqual(await readFile(path.join(reports, name), "utf8"), old);
      assert.equal(await readFile(path.join(reports, "runs", index.runId, "previous", name), "utf8"), old);
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});

for (const fault of ["setup", "early-copy", "late-copy", "early-publication", "late-publication", "cleanup"]) {
  test(`certifier ${fault} failure is durable and never leaves historical success current`, async () => {
    const { directory, reports } = await fixture();
    let index;
    const git = (args) => {
      const result = execute(directory, "git", args);
      assert.equal(result.status, 0, result.stderr);
    };
    try {
      git(["init", "--quiet"]);
      git(["add", "site"]);
      git(["-c", "user.name=Myelin fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false",
        "commit", "--quiet", "-m", "Isolated finalization fixture\n\nCo-authored-by: Copilot App <223556219+Copilot@users.noreply.github.com>"]);
      await mkdir(path.join(directory, ".git/info"), { recursive: true });
      await writeFile(path.join(directory, ".git/info/exclude"), "node_modules/\n");
      const result = execute(directory, process.execPath, ["--import",
        path.join(root, "site/test/fixtures/finalization-faults.mjs"),
        "site/scripts/visual-certify.mjs", "--artifact", "enhanced-local"], {
        MYELIN_EVIDENCE_EXECUTOR: "controlled-finalization-test", MYELIN_EVIDENCE_ROLE: "author",
        ...(["copy", "publication"].some((stage) => fault.endsWith(stage)) ? {
          FAULT_COPY: fault.startsWith("early") ? "visual-report.json" : "enhancement-acceptance.json",
          FAULT_STAGE: fault.endsWith("publication") ? "published" : "raw",
        } : {}),
        ...(fault === "cleanup" ? { FAULT_CLEANUP: "1" } : {}),
      });
      assert.notEqual(result.status, 0, result.stdout);
      index = await json(path.join(reports, "current-run.json"));
      assert.equal(index.success, false);
      assert.equal(index.publication, fault === "setup" ? "complete" : "failed");
      assert.equal(index.reportsCurrent, fault === "setup");
      const receipt = await json(path.join(index.recovery[0], "certification.json"));
      assert.match(receipt.failure.message, /Controlled dependency setup failure/);
      assert.equal(receipt.completed, false);
      if (fault.endsWith("copy")) {
        assert.equal(receipt.cleanup.state, "retained-for-recovery");
        assert.ok(index.errors.some(({ message }) => message.includes("Controlled evidence copy failure")));
      }
      if (fault === "cleanup") {
        assert.equal(receipt.cleanup.state, "failed");
        assert.ok(index.errors.some(({ message }) => message.includes("Controlled worktree cleanup failure")));
      }
      if (fault.endsWith("publication")) {
        assert.equal(receipt.cleanup.state, "complete");
        assert.equal(index.recovery.length, 1);
        assert.ok(index.errors.some(({ message }) => message.includes("Controlled evidence copy failure")));
      }
      for (const name of names) {
        assert.notEqual(await readFile(path.join(reports, name), "utf8"), old);
        assert.equal(await readFile(path.join(reports, "runs", index.runId, "previous", name), "utf8"), old);
      }
    } finally {
      for (const location of index?.recovery.slice(1) ?? []) {
        assert.match(path.basename(location), /^myelin-visual-certify-/);
        execute(directory, "git", ["worktree", "remove", "--force", path.join(location, "checkout")]);
        await rm(location, { recursive: true, force: true });
      }
      await rm(directory, { recursive: true, force: true });
    }
  });
}
