import { randomUUID } from "node:crypto";
import { cp, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { errorRecord } from "./case-ledger.mjs";
import { sha } from "./artifacts.mjs";

async function atomicJson(file, value) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(value, null, 2) + "\n");
  await rename(temporary, file);
}

export async function supersedeReportClaims(destination, names) {
  const file = path.join(destination, "current-run.json");
  let state;
  try { state = JSON.parse(await readFile(file, "utf8")); }
  catch (error) { if (error.code === "ENOENT") return; throw error; }
  for (const name of names) state.reports[name] = null;
  state.success = false;
  state.supersededReports = [...new Set([...(state.supersededReports ?? []), ...names])];
  await atomicJson(file, state);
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
