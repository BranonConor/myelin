import assert from "node:assert/strict";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { root, sha } from "../../scripts/artifacts.mjs";

assert.ok(process.env.MYELIN_TEST_EVIDENCE, "Explicit persistent test evidence directory is required.");
assert.ok(process.env.MYELIN_VISUAL_CERTIFY_PROVENANCE, "Build the isolated fixture and bind provenance first.");
assert.ok(process.env.CHROME_BIN, "Explicit pinned browser is required.");
const destination = path.resolve(process.env.MYELIN_TEST_EVIDENCE);
await mkdir(destination, { recursive: true });
const reports = path.join(root, "site/parity/enhanced-local");
const summary = [];
for (const fault of ["both", "one", "individual", "empty"]) {
  const directory = path.join(destination, fault);
  await mkdir(directory);
  const callsFile = path.join(directory, "calls.jsonl");
  await writeFile(callsFile, "");
  const result = spawnSync(process.execPath, ["--import",
    fileURLToPath(new URL("./comparator-faults.mjs", import.meta.url)),
    "site/scripts/visual-conformance.mjs", "verify", "--artifact", "enhanced-local"], {
    cwd: root, encoding: "utf8", maxBuffer: 32_000_000,
    env: { ...process.env, MYELIN_TEST_FAULT: fault, MYELIN_TEST_CALLS: callsFile },
  });
  await writeFile(path.join(directory, "execution.log"), result.stdout + "\n" + result.stderr);
  assert.equal(result.status, 1, result.stderr);
  const index = JSON.parse(await readFile(path.join(reports, "current-run.json")));
  await cp(index.recovery[0], path.join(directory, "raw"), { recursive: true });
  const ledger = JSON.parse(await readFile(path.join(reports, "case-ledger.json")));
  const report = JSON.parse(await readFile(path.join(reports, "visual-report.json")));
  const calls = (await readFile(callsFile, "utf8")).trim().split("\n").filter(Boolean).map(JSON.parse);
  const count = (kind, side) => calls.filter((call) => call.kind === kind && (!side || call.side === side)).length;
  assert.equal(count("prepare"), 49);
  assert.equal(ledger.sharedOperations.filter(({ stage }) => stage.includes("prepare")).length, count("prepare"));
  for (const side of ["oracle", "candidate"]) {
    const regions = ledger.cases.filter(({ kind }) => kind === "region");
    assert.equal(regions.filter(({ stages }) => stages?.[`${side}Capture`]?.started).length,
      count("region-capture", side));
    assert.equal(ledger.summary.operations[`${side}Raster`].started, count("raster-start", side));
    assert.equal(ledger.summary.operations[`${side}Raster`].completed, count("raster-complete", side));
  }
  assert.equal(count("region-capture"), fault === "one" ? 288 : fault === "individual" ? 576 : 0);
  assert.equal(count("raster-start"), fault === "one" ? 144 : 0);
  assert.equal(count("raster-complete"), count("raster-start"));
  assert.equal(count("focus-capture"), 24);
  assert.equal(ledger.summary.attempted, ["both", "empty"].includes(fault) ? 12 : 300);
  assert.equal(ledger.summary.completed, fault === "empty" ? 0 : fault === "individual" ? 11 : 12);
  assert.equal(ledger.summary.errored, fault === "empty" ? 300 : fault === "individual" ? 289 : 288);
  assert.equal(ledger.summary.rasters.completed, 0);
  assert.ok(ledger.globalErrors.some(({ stage }) => stage === "attachment-lifecycle"));
  assert.deepEqual(report.matrix, ledger.summary);
  for (const name of ["semantic-diff.json", "visual-layout-diff.json"]) {
    assert.deepEqual(JSON.parse(await readFile(path.join(reports, name))).matrix, ledger.summary);
  }
  for (const entry of ledger.cases.filter(({ file }) => file)) {
    assert.equal(sha(await readFile(path.join(reports, entry.file))), entry.sha256);
  }
  assert.equal(report.summary.cases, 0);
  assert.equal(report.summary.replacementReady, false);
  assert.equal(report.browser.oracle.version.product, "Chrome/159.0.8154.59");
  summary.push({ fault, status: result.status, actualCalls: calls.length, matrix: ledger.summary, browser: report.browser });
  await writeFile(path.join(destination, "regressions.json"), JSON.stringify(summary, null, 2) + "\n");
  console.log(`${fault}: actual-call and final-matrix assertions passed`);
}
