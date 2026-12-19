import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { cp, mkdir, readFile, realpath, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { errorRecord } from "./case-ledger.mjs";
import { assertRealPath, reportFiles, sha } from "./artifacts.mjs";

async function atomicJson(file, value) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(value, null, 2) + "\n");
  await rename(temporary, file);
}

export async function preserveCurrentIndex(destination, previous = path.join(destination, "runs", randomUUID(), "previous")) {
  await mkdir(previous, { recursive: true });
  const file = path.join(previous, "current-run.json");
  try { await rename(path.join(destination, "current-run.json"), file); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
  return path.relative(destination, file);
}

export async function supersedeReportClaims(destination, names, artifact, accompanying) {
  assert.ok(accompanying === null || accompanying?.comparisonIndex, "An explicit validated admission context is required.");
  const supersession = randomUUID();
  const previous = path.join(destination, "runs", supersession, "previous");
  if (accompanying) {
    assert.equal(sha(await readFile(path.join(destination, "current-run.json"))), sha(accompanying.indexBytes),
      "Current comparison index changed during admission.");
    assert.equal(sha(await readFile(path.join(destination, "visual-report.json"))), sha(accompanying.bytes),
      "Comparison changed during admission.");
  } else {
    await assert.rejects(stat(path.join(destination, "visual-report.json")), { code: "ENOENT" },
      "Native-only admission requires the comparison to remain absent.");
  }
  const priorIndex = await preserveCurrentIndex(destination, previous);
  const state = accompanying ? structuredClone(accompanying.comparisonIndex) : {
    profile: "myelin-evidence-run/1", runId: supersession, kind: "native-only", artifact: artifact.id,
    publication: "superseded", reportsCurrent: false, success: false,
    comparison: "not-run", reports: {}, recovery: [previous], errors: [],
  };
  const superseded = accompanying ? names : [...new Set([...reportFiles, ...names])];
  for (const name of superseded) state.reports[name] = null;
  state.success = false;
  state.supersededReports = [...new Set([...(state.supersededReports ?? []), ...superseded])];
  state.priorIndex = priorIndex;
  await atomicJson(path.join(destination, "current-run.json"), state);
  for (const name of [...superseded, ...(accompanying ? [] : ["cases"])]) {
    try { await rename(path.join(destination, name), path.join(previous, name)); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    if (!accompanying && ["visual-report.json", "cases"].includes(name)) continue;
    await atomicJson(path.join(destination, name), {
      profile: "myelin-evidence-unavailable/1", runId: state.runId,
      publication: "superseded", reportsCurrent: false, success: false,
      currentRun: "current-run.json", recovery: [previous],
    });
  }
  return { runId: state.runId, kind: state.kind, priorIndex };
}

export async function readCurrentComparison(destination, artifact) {
  let bytes;
  try { bytes = await readFile(path.join(destination, "visual-report.json")); }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  let indexBytes;
  try { indexBytes = await readFile(path.join(destination, "current-run.json")); }
  catch (error) { if (!bytes && error.code === "ENOENT") return null; throw error; }
  const current = JSON.parse(indexBytes);
  assert.ok(current && typeof current === "object" && !Array.isArray(current), "Invalid retained index object.");
  if (!bytes) return null;
  const report = JSON.parse(bytes);
  assert.equal(report.profile, "myelin-web-visual-conformance/1", "Invalid comparison report profile.");
  assert.equal(report.artifact, artifact.id, "Comparison report selects a different artifact.");
  validateIndex(current, artifact);
  const digest = sha(bytes);
  assert.equal(current.reports?.["visual-report.json"], digest, "Frozen evidence changed after publication.");
  let comparisonIndex = current;
  if (current.kind === "certification") {
    const certificateBytes = await readFile(path.join(destination, "certification.json"));
    assert.equal(current.reports["certification.json"], sha(certificateBytes), "Certification changed after publication.");
    const certificate = JSON.parse(certificateBytes);
    assert.equal(certificate.profile, "myelin-visual-build-provenance/1", "Invalid certification profile.");
    assert.equal(certificate.runId, current.runId, "Certification run does not match its index.");
    assert.equal(certificate.completed, true, "Certification did not complete.");
    for (const key of ["profile", "commit", "tree", "cleanCheckout", "cleanlinessScope", "executor",
      "artifact", "output", "package", "installed", "harness", "contracts", "lockfileDigest"]) {
      assert.notEqual(report.provenance?.[key], undefined, `Missing comparison provenance: ${key}`);
      assert.deepEqual(certificate[key], report.provenance[key], `Certification/report provenance differs: ${key}`);
    }
    assert.equal(current.commit, certificate.commit, "Certification index commit differs.");
    assert.equal(current.tree, certificate.tree, "Certification index tree differs.");
    assert.equal(certificate.artifact.id, artifact.id, "Certification selects a different artifact.");
    assert.equal(certificate.reports?.["visual-report.json"], digest, "Certification binds a different comparison.");
    const reference = certificate.comparisonIndex;
    assert.equal(reference?.file, `runs/${current.runId}/raw/comparison-current-run.json`,
      "Certification child reference is not its fixed run-local path.");
    const childPath = path.join(await realpath(destination), reference.file);
    await assertRealPath(childPath);
    const childBytes = await readFile(childPath);
    assert.equal(reference.sha256, sha(childBytes), "Certification child index hash differs.");
    comparisonIndex = JSON.parse(childBytes);
    validateIndex(comparisonIndex, artifact);
    assert.equal(comparisonIndex.kind, "comparison", "Certification must bind a child comparison index.");
    assert.notEqual(comparisonIndex.runId, current.runId, "Certification and child comparison require distinct run identities.");
    assert.equal(comparisonIndex.reports?.["visual-report.json"], digest, "Child index binds a different comparison.");
  }
  assert.equal(comparisonIndex.runId, report.runId, "Comparison index run does not match the report run.");
  return { bytes, indexBytes, comparisonIndex, comparisonRunId: report.runId,
    indexRunId: current.runId, indexKind: current.kind };
}

function validateIndex(current, artifact) {
  assert.ok(current && typeof current === "object" && !Array.isArray(current), "Invalid current comparison index object.");
  assert.equal(current.profile, "myelin-evidence-run/1", "Invalid current comparison index profile.");
  assert.match(current.runId ?? "", /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u,
    "Invalid comparison run identity.");
  assert.ok(["comparison", "certification"].includes(current.kind), "Unsupported current index kind.");
  assert.equal(current.artifact, artifact.id, "Current comparison index selects a different artifact.");
  assert.equal(current.publication, "complete", "Frozen evidence publication failed or is incomplete.");
  assert.equal(current.reportsCurrent, true, "Frozen evidence is not current.");
}

// The index is authoritative. Fixed report aliases are current only after the
// complete set has been published; raw and superseded evidence are never removed.
export async function beginEvidenceRun(destination, names, identity) {
  const runId = randomUUID();
  const directory = path.join(destination, "runs", runId);
  const raw = path.join(directory, "raw");
  const previous = path.join(directory, "previous");
  await mkdir(raw, { recursive: true });
  await mkdir(previous);
  const state = {
    profile: "myelin-evidence-run/1", runId, ...identity,
    publication: "in-progress", reportsCurrent: false, success: false,
    recovery: [raw], errors: [], reports: {},
  };
  const run = {
    runId, raw, state,
    async save() {
      await atomicJson(path.join(directory, "run.json"), state);
      await atomicJson(path.join(destination, "current-run.json"), state);
    },
    unavailable() {
      return { profile: "myelin-evidence-unavailable/1", runId,
        publication: state.publication, reportsCurrent: false, success: false,
        currentRun: "current-run.json", recovery: state.recovery, errors: state.errors };
    },
    async invalidate() {
      for (const name of names) {
        try { await atomicJson(path.join(destination, name), run.unavailable()); }
        catch (error) { state.errors.push(errorRecord(error, `invalidate:${name}`)); }
      }
    },
    async fail(error, stage) {
      state.errors.push(errorRecord(error, stage));
      state.publication = "failed";
      state.reportsCurrent = false;
      state.success = false;
      await run.invalidate();
      await run.save();
    },
    async publish(success) {
      const staged = path.join(directory, "published");
      try {
        await mkdir(staged);
        for (const name of [...names, "cases"]) {
          try {
            await stat(path.join(raw, name));
          } catch (error) {
            if (error.code !== "ENOENT") throw error;
            if (name === "cases") continue;
            await atomicJson(path.join(staged, name), run.unavailable());
            state.reports[name] = null;
            continue;
          }
          await cp(path.join(raw, name), path.join(staged, name), { recursive: true });
          if (name !== "cases") state.reports[name] = sha(await readFile(path.join(staged, name)));
        }
        for (const name of names) {
          const temporary = path.join(destination, `${name}.${runId}.tmp`);
          await cp(path.join(staged, name), temporary);
          await rename(temporary, path.join(destination, name));
        }
        let hasCases = true;
        try { await stat(path.join(staged, "cases")); }
        catch (error) { if (error.code !== "ENOENT") throw error; hasCases = false; }
        if (hasCases) await cp(path.join(staged, "cases"), path.join(destination, "cases"), { recursive: true });
        state.publication = "complete";
        state.reportsCurrent = true;
        state.success = success;
        await run.save();
      } catch (error) {
        await run.fail(error, "publication");
        throw error;
      }
    },
  };
  await run.save();
  try {
    for (const name of [...names, "cases"]) {
      try { await rename(path.join(destination, name), path.join(previous, name)); }
      catch (error) { if (error.code !== "ENOENT") throw error; }
    }
    await run.invalidate();
    if (state.errors.length) throw new Error("Could not invalidate every prior report; see current-run.json.");
    await run.save();
  } catch (error) {
    await run.fail(error, "initialization");
    throw error;
  }
  return run;
}
