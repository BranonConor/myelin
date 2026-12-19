import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { cp, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { errorRecord } from "./case-ledger.mjs";
import { sha } from "./artifacts.mjs";

async function atomicJson(file, value) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(value, null, 2) + "\n");
  await rename(temporary, file);
}

export async function supersedeReportClaims(destination, names, artifact) {
  const file = path.join(destination, "current-run.json");
  const supersession = randomUUID();
  const previous = path.join(destination, "runs", supersession, "previous");
  let state;
  try { state = JSON.parse(await readFile(file, "utf8")); }
  catch (error) {
    if (error.code !== "ENOENT") throw error;
    state = { profile: "myelin-evidence-run/1", runId: supersession, kind: "native-only", artifact: artifact.id,
      publication: "superseded", reportsCurrent: false, success: false,
      reports: {}, recovery: [previous], errors: [] };
  }
  for (const name of names) state.reports[name] = null;
  state.success = false;
  state.supersededReports = [...new Set([...(state.supersededReports ?? []), ...names])];
  await atomicJson(file, state);
  await mkdir(previous, { recursive: true });
  for (const name of names) {
    try { await rename(path.join(destination, name), path.join(previous, name)); }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    await atomicJson(path.join(destination, name), {
      profile: "myelin-evidence-unavailable/1", runId: state.runId,
      publication: "superseded", reportsCurrent: false, success: false,
      currentRun: "current-run.json", recovery: [previous],
    });
  }
}

export async function readCurrentComparison(destination, artifact) {
  let bytes;
  try { bytes = await readFile(path.join(destination, "visual-report.json")); }
  catch (error) { if (error.code === "ENOENT") return null; throw error; }
  const current = JSON.parse(await readFile(path.join(destination, "current-run.json"), "utf8"));
  assert.equal(current.profile, "myelin-evidence-run/1", "Invalid current comparison index profile.");
  assert.ok(typeof current.runId === "string" && current.runId.length > 0, "Missing comparison run identity.");
  assert.equal(current.artifact, artifact.id, "Current comparison index selects a different artifact.");
  assert.equal(current.publication, "complete", "Frozen evidence publication failed or is incomplete.");
  assert.equal(current.reportsCurrent, true, "Frozen evidence is not current.");
  assert.equal(current.reports?.["visual-report.json"], sha(bytes), "Frozen evidence changed after publication.");
  return { bytes, indexRunId: current.runId };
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
