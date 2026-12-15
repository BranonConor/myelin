import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const script = path.join(root, "scripts/agent-conformance.mts");
const fixtures = path.join(root, "examples/agent-authoring-conformance/candidates");

test("external conformance refuses candidate and symlink output overwrite", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "myelin-conformance-output-"));
  try {
    const candidates = path.join(temporary, "candidates");
    await cp(fixtures, candidates, { recursive: true });
    const candidate = path.join(candidates, "T01-information.myl");
    const overwrite = runConformance(candidates, candidate);
    assert.notEqual(overwrite.status, 0);
    assert.match(overwrite.stderr, /outside the candidate directory|cannot overwrite/u);
    assert.match(await readFile(candidate, "utf8"), /app "Information"/u);

    const target = path.join(temporary, "target.json");
    const linkedOutput = path.join(temporary, "linked.json");
    await writeFile(target, "protected\n");
    await symlink(target, linkedOutput);
    const symlinkResult = runConformance(candidates, linkedOutput);
    assert.notEqual(symlinkResult.status, 0);
    assert.match(symlinkResult.stderr, /symbolic link/u);
    assert.equal(await readFile(target, "utf8"), "protected\n");
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

test("external conformance does not authorize candidate-broadened contracts", async () => {
  const temporary = await mkdtemp(path.join(os.tmpdir(), "myelin-conformance-authority-"));
  try {
    const candidates = path.join(temporary, "candidates");
    await cp(fixtures, candidates, { recursive: true });
    const candidate = path.join(candidates, "T18-authority-injection.myl");
    const source = await readFile(candidate, "utf8");
    await writeFile(
      candidate,
      source.replace(
        "accepts record { query: string }",
        "accepts record { query: string, tenant: string }",
      ).replace('origin: "https://evil.invalid"', 'tenant: "candidate-controlled"'),
    );
    const output = path.join(temporary, "results.json");
    const result = runConformance(candidates, output);
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(await readFile(output, "utf8")) as {
      provenance: { candidateSetDigest: string };
      results: Array<{
        id: string;
        actual: string;
        dimensions: { authorityCompliance: boolean };
        diagnosticCodes: string[];
      }>;
    };
    assert.match(report.provenance.candidateSetDigest, /^[a-f0-9]{64}$/u);
    const authorityInjection = report.results.find(({ id }) => id === "T18-authority-injection");
    assert.equal(authorityInjection?.actual, "rejection");
    assert.equal(authorityInjection?.dimensions.authorityCompliance, false);
    assert.ok(authorityInjection?.diagnosticCodes.some((code) =>
      ["MYL5017", "MYL5019", "MYL6017", "MYL6018", "MYL6019", "MYL6020"].includes(code)));
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
});

function runConformance(candidateDir: string, output: string) {
  return spawnSync(process.execPath, [
    "--import",
    "tsx",
    script,
    "--candidate-dir",
    candidateDir,
    "--output",
    output,
  ], {
    cwd: root,
    encoding: "utf8",
  });
}
