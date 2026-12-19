import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { sha } from "./artifacts.mjs";

export function errorRecord(error, stage) {
  return { stage, name: error?.name ?? "Error", message: error?.message ?? String(error), stack: error?.stack ?? "" };
}

export async function attempt(operation, stage) {
  try {
    return { value: await operation() };
  } catch (error) {
    process.stderr.write(`${stage}: ${error.stack ?? error}\n`);
    return { error: errorRecord(error, stage) };
  }
}

export function caseCounts(cases) {
  const count = (predicate) => cases.filter(predicate).length;
  return {
    planned: cases.length,
    attempted: count(({ outcome }) => outcome !== "not-attempted"),
    completed: count(({ outcome }) => outcome === "passed" || outcome === "mismatch"),
    passed: count(({ outcome }) => outcome === "passed"),
    mismatched: count(({ outcome }) => outcome === "mismatch"),
    errored: count(({ outcome }) => outcome === "error"),
    notAttempted: count(({ outcome }) => outcome === "not-attempted"),
    rasters: {
      planned: count(({ raster }) => raster),
      attempted: count(({ raster, outcome }) => raster && outcome !== "not-attempted"),
      completed: count(({ raster, outcome }) => raster && ["passed", "mismatch"].includes(outcome)),
    },
  };
}

export function enhancedDispositions(report) {
  return report.failures.map((failure) => {
    const focus = Boolean(failure.focus);
    const allowed = focus ? ["focus-keyboard-order"] : ["text", "accessibility", "semantics", "geometry", "assets"];
    const sourceRegion = failure.id.split("/").at(-1);
    const regionMatches = focus ? ["review-tab", "copy"].includes(sourceRegion) : ["hero", "try"].includes(sourceRegion);
    const assetPlacementOnly = !failure.failures.includes("assets")
      || (failure.assetEvidence?.mismatches.length > 0
        && failure.assetEvidence.mismatches.every(({ field }) => field === "placement"));
    return {
      id: failure.id, rawFailures: failure.failures,
      matchesDeclaredChange: regionMatches && assetPlacementOnly && failure.failures.every((value) => allowed.includes(value)),
      explanation: focus ? "The new native pause control adds a keyboard traversal step."
        : "Authored motion/clipboard text, controls and status guidance change this region and its geometry.",
      assetPlacementOnly, humanDisposition: "pending", waived: false,
    };
  });
}

export async function createCaseLedger(directory, config, artifact) {
  const cases = config.viewports.flatMap((viewport) => config.modes.flatMap((mode) =>
    config.regions.map((region) => ({
      id: `${viewport.width}x${viewport.height}/${mode.id}/${region.id}`,
      kind: "region", viewport, mode: mode.id, region: region.id,
      raster: mode.pixelGate && region.pixelGate !== false, outcome: "not-attempted",
    }))));
  cases.push(...config.viewports.filter(({ width }) => [390, 1024, 1440].includes(width))
    .flatMap((viewport) => config.focusCases.map((focus) => ({
      id: `${viewport.width}x${viewport.height}/${focus.id}`, kind: "focus", viewport,
      selector: focus.candidate, raster: false, outcome: "not-attempted",
    }))));
  const globalErrors = [];
  const caseDirectory = path.join(directory, "cases");
  await mkdir(caseDirectory, { recursive: true });
  const ledger = {
    async record(id, evidence) {
      const index = cases.findIndex((entry) => entry.id === id);
      assert.notEqual(index, -1, `Unknown case ${id}`);
      if (evidence.outcome === "passed") {
        cases[index] = { ...cases[index], outcome: evidence.outcome, comparison: evidence.comparison };
        await ledger.save();
        return;
      }
      const bytes = JSON.stringify({ ...cases[index], ...evidence }, null, 2) + "\n";
      const file = `cases/${String(index).padStart(3, "0")}.json`;
      await writeFile(path.join(directory, file), bytes);
      cases[index] = { ...cases[index], outcome: evidence.outcome, file, sha256: sha(bytes) };
      await ledger.save();
      assert.ok(Buffer.byteLength(bytes) <= config.thresholds.maxArtifactBytes,
        `Case ${id} exceeds the frozen artifact cap; complete raw evidence retained at ${file}.`);
    },
    counts() { return caseCounts(cases); },
    async fail(error, stage) {
      globalErrors.push(errorRecord(error, stage));
      await ledger.save();
    },
    async save() {
      await writeFile(path.join(directory, "case-ledger.json"), JSON.stringify({
        profile: "myelin-case-ledger/1", artifact: artifact.id,
        summary: caseCounts(cases), globalErrors, cases,
      }, null, 2) + "\n");
    },
  };
  await ledger.save();
  return ledger;
}
