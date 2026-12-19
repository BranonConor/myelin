import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { compareFocusSnapshots } from "./focus-certification.mjs";
import { captureFocus } from "./focus-capture.mjs";
import { projectSemanticTextSource } from "./semantic-text.mjs";
import { inspectArtifact, inspectOutput, selectArtifact } from "./artifacts.mjs";
import { attempt, createCaseLedger, errorRecord } from "./case-ledger.mjs";
import { browserIdentity } from "./browser-identity.mjs";
import { beginEvidenceRun } from "./evidence-run.mjs";

const command = process.argv[2] ?? "verify";
const artifact = selectArtifact(process.argv.slice(3));

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const output = path.join(root, "site/dist");
const configPath = path.join(root, "site/parity/visual-conformance.json");
const baselinePath = path.join(root, "site/parity/visual-baseline.json");
const reportName = "visual-report.json";
assert.match(reportName, /^visual-report(?:-[a-z0-9-]+)?\.json$/u, "Visual report name must be a safe parity artifact basename.");
const reportNames = ["visual-report.json", "semantic-diff.json", "visual-layout-diff.json", "case-ledger.json",
  "certification.json", ...(artifact.id === "enhanced-local" ? ["enhancement-acceptance.json"] : [])];
let reportRun = command !== "approve" ? await beginEvidenceRun(path.join(root, artifact.reports), reportNames,
  { kind: "comparison", artifact: artifact.id }) : null;
const reportDirectory = reportRun?.raw ?? path.join(root, artifact.reports);
const reportPath = path.join(reportDirectory, reportName);
const semanticDiffName = "semantic-diff.json";
assert.match(semanticDiffName, /^semantic-diff(?:-[a-z0-9-]+)?\.json$/u, "Semantic diff name must be a safe parity artifact basename.");
const semanticDiffPath = path.join(reportDirectory, semanticDiffName);
const layoutDiffName = "visual-layout-diff.json";
assert.match(layoutDiffName, /^visual-layout-diff(?:-[a-z0-9-]+)?\.json$/u, "Visual layout diff name must be a safe parity artifact basename.");
const layoutDiffPath = path.join(reportDirectory, layoutDiffName);
let config, ledger, preflightOracleServer, preflightCandidateServer;
let reportWritten = false;
try {
assert.ok(["approve", "verify"].includes(command), "Usage: visual-conformance.mjs <approve|verify>");
if (command === "approve") {
  assert.equal(artifact.id, "legacy-parity", "Enhanced acceptance cannot replace the frozen baseline.");
  assert.equal(process.env.MYELIN_APPROVE_VISUAL_BASELINE, "1", "Baseline approval requires MYELIN_APPROVE_VISUAL_BASELINE=1.");
}
for (const name of ["MYELIN_VISUAL_REPORT", "MYELIN_SEMANTIC_DIFF", "MYELIN_LAYOUT_DIFF"]) {
  assert.equal(process.env[name], undefined, "Report paths are selected by the closed artifact descriptor.");
}
const configBytes = await readFile(configPath);
config = JSON.parse(configBytes);
assert.equal(config.schemaVersion, 1);
assert.equal(config.profile, "myelin-web-visual-conformance/1");
assert.equal(process.env.MYELIN_VISUAL_WIDTH, undefined, "Certification must cover the full viewport matrix.");
assert.equal(process.env.MYELIN_VISUAL_MODE, undefined, "Certification must cover the full renderer matrix.");
const selectedViewports = config.viewports;
const selectedModes = config.modes;
const configDigest = sha(configBytes);
ledger = command === "verify" ? await createCaseLedger(reportDirectory, config, artifact) : null;
const caseOperation = (id, stage, operation) => ledger ? ledger.operation(id, stage, operation) : operation();
const sharedOperation = (id, stage, affected, operation) => ledger
  ? ledger.shared(id, stage, affected, operation) : operation();
let comparingCase;
const uninstrumentedComparePixels = comparePixels;
comparePixels = (...args) => ledger
  ? ledger.synchronous(comparingCase, "rasterComparison", () => uninstrumentedComparePixels(...args))
  : uninstrumentedComparePixels(...args);
if (command === "verify") assert.ok(process.env.MYELIN_VISUAL_CERTIFY_PROVENANCE,
  "Certifying verification must run through `npm run site:visual:check`.");
const visualHarnessToken = command === "verify" ? randomBytes(32).toString("hex") : undefined;
const provenance = command === "verify"
  ? JSON.parse(await readFile(process.env.MYELIN_VISUAL_CERTIFY_PROVENANCE, "utf8"))
  : null;
if (provenance) {
  assert.equal(provenance.artifact.id, artifact.id, "Certification selected a different artifact.");
  assert.deepEqual(await inspectArtifact(artifact), provenance.artifact, "Source provenance changed.");
  const built = await inspectOutput(artifact);
  assert.deepEqual(built.files, provenance.output.files, "Built output provenance changed.");
}
const chrome = process.env.CHROME_BIN
  ?? (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");
const chromeVersion = await processOutput(chrome, ["--version"]);
assert.match(chromeVersion, new RegExp(`^${escapeRegExp(config.browser.product)} ${config.browser.major}\\.`));
const oracleBuildDigest = await digestDirectory(output, ["myelin-compiled", "myelin-reference"]);
const candidateBuildDigest = command === "verify"
  ? await digestDirectory(path.join(root, artifact.output))
  : null;

const oracleServer = await startStaticServer(output, config.thresholds.maxServedFileBytes, ["myelin-compiled"]);
preflightOracleServer = oracleServer;
const candidateServer = command === "verify"
  ? await startStaticServer(path.join(root, artifact.output), config.thresholds.maxServedFileBytes)
  : null;
preflightCandidateServer = candidateServer;
const oracleOrigin = serverOrigin(oracleServer);
const candidateOrigin = candidateServer ? serverOrigin(candidateServer) : null;
const captureBrowsers = await launchBrowserPair(chrome, config, command === "verify");
const oracleBrowser = captureBrowsers.primary;
const candidateBrowser = captureBrowsers.secondary;
let captureBrowsersClosed = false;

try {
  const oracleCdp = oracleBrowser.cdp;
  const candidateCdp = candidateBrowser?.cdp;
  const configureCandidateBrowser = async (cdp = candidateCdp) => {
    if (!cdp || !visualHarnessToken) return;
    await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
      source: `Object.defineProperty(globalThis, "__MYELIN_VISUAL_HARNESS__", {
        value: Object.freeze({ protocol: "myelin-visual-harness/1", token: ${JSON.stringify(visualHarnessToken)}, frameTime: 1250 }),
        writable: false,
        configurable: false
      });`,
    });
  };
  await configureCandidateBrowser();
  const evidence = [];
  for (const viewport of selectedViewports) {
    await Promise.all([oracleCdp, candidateCdp].filter(Boolean).map((cdp) =>
      cdp.send("Emulation.setDeviceMetricsOverride", {
        ...viewport,
        mobile: viewport.width <= 390,
        screenWidth: viewport.width,
        screenHeight: viewport.height,
      })));
    for (const mode of selectedModes) {
      const group = `${viewport.width}x${viewport.height}/${mode.id}`;
      const affected = config.regions.map(({ id }) => `${group}/${id}`);
      process.stdout.write(`capture ${viewport.width}x${viewport.height} ${mode.id}\n`);
      await Promise.all([oracleCdp, candidateCdp].filter(Boolean).map((cdp) =>
        cdp.send("Emulation.setEmulatedMedia", {
          media: "screen",
          features: [
            { name: "prefers-reduced-motion", value: mode.reducedMotion ? "reduce" : "no-preference" },
            { name: "prefers-color-scheme", value: "dark" },
          ],
        })));
      const oraclePrepared = await attempt(() => sharedOperation(group, "oracle-prepare", affected, () =>
        preparePage(oracleCdp, oracleOrigin, config.oracle, mode, config.regions.map(({ oracle }) => oracle))), "oracle-prepare");
      const oracleCaptures = [];
      for (const region of config.regions) {
        process.stdout.write(`  oracle ${region.id}\n`);
        const id = `${group}/${region.id}`;
        oracleCaptures.push(oraclePrepared.error ? oraclePrepared : await attempt(() => caseOperation(id, "oracleCapture", () => captureRegion(
          ledger ? ledger.captureCdp(id, "oracle", oracleCdp) : oracleCdp,
          region.oracle,
          region.oracleSetup,
          command === "verify" && mode.pixelGate && region.pixelGate !== false,
          viewport,
          config.oracle,
          mode.javaScript,
        )), "oracle-capture"));
      }
      const candidateCaptures = [];
      if (command === "verify") {
        const candidatePrepared = await attempt(() => sharedOperation(group, "candidate-prepare", affected, () => preparePage(
          candidateCdp,
          candidateOrigin,
          "",
          mode,
          config.regions.map(({ candidate }) => candidate),
          visualHarnessToken,
        )), "candidate-prepare");
        for (const region of config.regions) {
          const id = `${group}/${region.id}`;
          candidateCaptures.push(candidatePrepared.error ? candidatePrepared : await attempt(() => caseOperation(id, "candidateCapture", () => captureRegion(
            ledger.captureCdp(id, "candidate", candidateCdp),
            region.candidate,
            region.candidateSetup,
            mode.pixelGate && region.pixelGate !== false,
            viewport,
            config.candidate,
            mode.javaScript,
          )), "candidate-capture"));
        }
      }
      for (let regionIndex = 0; regionIndex < config.regions.length; regionIndex += 1) {
        const region = config.regions[regionIndex];
        const id = `${viewport.width}x${viewport.height}/${mode.id}/${region.id}`;
        const oracleAttempt = oracleCaptures[regionIndex];
        const candidateAttempt = candidateCaptures[regionIndex];
        const errors = [oracleAttempt?.error, candidateAttempt?.error].filter(Boolean);
        if (errors.length) {
          if (!ledger) throw new Error(JSON.stringify(errors));
          await ledger.record(id, { outcome: "error", errors,
            ...(oracleAttempt.value ? { oracle: summarizeCapture(oracleAttempt.value) } : {}),
            ...(candidateAttempt?.value ? { candidate: summarizeCapture(candidateAttempt.value) } : {}) });
          continue;
        }
        const oracle = oracleAttempt.value;
        const candidate = candidateAttempt?.value;
        comparingCase = id;
        const compared = candidate
          ? await attempt(() => caseOperation(id, "comparison", () => compareCaptures(
              oracle,
              candidate,
              config.thresholds,
              mode.pixelGate && region.pixelGate !== false,
              Boolean(mode.attachmentRequired),
            )), "compare")
          : {};
        if (compared.error) {
          await ledger.record(id, { outcome: "error", errors: [compared.error],
            oracle: summarizeCapture(oracle), candidate: summarizeCapture(candidate) });
          continue;
        }
        const comparison = compared.value;
        const item = {
          id,
          viewport,
          mode: mode.id,
          region: region.id,
          oracle: summarizeCapture(oracle),
          ...(candidate ? { candidate: summarizeCapture(candidate), comparison } : {}),
        };
        evidence.push(item);
        if (ledger) await ledger.record(id, { ...item, outcome: comparison.pass ? "passed" : "mismatch" });
      }
    }
  }
  await closeBrowser(oracleBrowser);
  if (candidateBrowser) await closeBrowser(candidateBrowser);
  captureBrowsersClosed = true;
  if (command === "verify") {
    const lifecycleMode = config.modes.find(({ attachmentLifecycle }) => attachmentLifecycle);
    if (lifecycleMode) {
      process.stdout.write("capture attachment lifecycle\n");
      const lifecycleBrowser = await launchBrowser(chrome, config);
      try {
        const lifecycleCdp = lifecycleBrowser.cdp;
        const lifecycleViewport = config.viewports.at(-1);
        await configureCandidateBrowser(lifecycleCdp);
        await lifecycleCdp.send("Emulation.setDeviceMetricsOverride", {
          ...lifecycleViewport,
          mobile: false,
          screenWidth: lifecycleViewport.width,
          screenHeight: lifecycleViewport.height,
        });
        await lifecycleCdp.send("Emulation.setEmulatedMedia", {
          media: "screen",
          features: [
            { name: "prefers-reduced-motion", value: lifecycleMode.reducedMotion ? "reduce" : "no-preference" },
            { name: "prefers-color-scheme", value: "dark" },
          ],
        });
        const affected = evidence.filter(({ mode }) => mode === lifecycleMode.id).map(({ id }) => id);
        await ledger.shared("attachment-lifecycle", "candidate-prepare", affected, () => preparePage(
          lifecycleCdp,
          candidateOrigin,
          "",
          lifecycleMode,
          config.regions.map(({ candidate }) => candidate),
          visualHarnessToken,
        ));
        const lifecyclePass = await ledger.shared("attachment-lifecycle", "teardown", affected,
          () => captureAttachmentTeardown(lifecycleCdp));
        if (!lifecyclePass) {
          for (const item of evidence.filter(({ mode }) => mode === lifecycleMode.id)) {
            item.comparison.failures.push("attachment-lifecycle");
            item.comparison.pass = false;
            await ledger.record(item.id, { ...item, outcome: "mismatch" });
          }
        }
      } catch (error) {
        await ledger.fail(error, "attachment-lifecycle");
        for (const item of evidence.filter(({ mode }) => mode === lifecycleMode.id)) {
          item.comparison.failures.push("attachment-lifecycle");
          item.comparison.pass = false;
          await ledger.record(item.id, { ...item, outcome: "error", errors: [{ stage: "attachment-lifecycle", message: error.message, stack: error.stack }] });
        }
      } finally {
        await closeBrowser(lifecycleBrowser);
      }
    }
  }
  const focusEvidence = [];
  if (command === "verify") {
    process.stdout.write("capture focus matrix\n");
    for (const viewport of selectedViewports.filter(({ width }) => [390, 1024, 1440].includes(width))) {
      const focusBrowsers = await launchBrowserPair(chrome, config, true);
      const focusOracleBrowser = focusBrowsers.primary;
      const focusCandidateBrowser = focusBrowsers.secondary;
      try {
        const focusOracleCdp = focusOracleBrowser.cdp;
        const focusCandidateCdp = focusCandidateBrowser.cdp;
        await Promise.all([focusOracleCdp, focusCandidateCdp].map((cdp) =>
          cdp.send("Emulation.setDeviceMetricsOverride", {
            ...viewport,
            mobile: viewport.width <= 390,
            screenWidth: viewport.width,
            screenHeight: viewport.height,
          })));
        await Promise.all([focusOracleCdp, focusCandidateCdp].map((cdp) =>
          cdp.send("Emulation.setEmulatedMedia", {
            media: "screen",
            features: [
              { name: "prefers-reduced-motion", value: "no-preference" },
              { name: "prefers-color-scheme", value: "dark" },
            ],
          })));
        for (const focusCase of config.focusCases) {
          process.stdout.write(`  focus ${viewport.width}x${viewport.height} ${focusCase.id}\n`);
          const id = `${viewport.width}x${viewport.height}/${focusCase.id}`;
          const oracleAttempt = await attempt(() => ledger.operation(id, "oracleCapture",
            () => captureFocus(focusOracleCdp, oracleOrigin, config.oracle, focusCase.oracle)), "oracle-focus");
          const candidateAttempt = await attempt(() => ledger.operation(id, "candidateCapture",
            () => captureFocus(focusCandidateCdp, candidateOrigin, "", focusCase.candidate)), "candidate-focus");
          if (oracleAttempt.error || candidateAttempt.error) {
            await ledger.record(id, { outcome: "error", errors: [oracleAttempt.error, candidateAttempt.error].filter(Boolean),
              oracle: oracleAttempt.value, candidate: candidateAttempt.value });
            continue;
          }
          const oracle = oracleAttempt.value;
          const candidate = candidateAttempt.value;
          const compared = await attempt(() => ledger.operation(id, "comparison",
            () => compareFocusSnapshots(oracle, candidate, config.thresholds)), "focus-compare");
          if (compared.error) {
            await ledger.record(id, { outcome: "error", errors: [compared.error], oracle, candidate });
            continue;
          }
          const comparison = compared.value;
          const item = {
            id,
            oracle,
            candidate,
            comparison,
            pass: comparison.pass,
          };
          focusEvidence.push(item);
          await ledger.record(id, { ...item, outcome: comparison.pass ? "passed" : "mismatch" });
        }
      } finally {
        await closeBrowser(focusOracleBrowser);
        await closeBrowser(focusCandidateBrowser);
      }
    }
  }

  if (command === "approve") {
    const baseline = {
      schemaVersion: 1,
      profile: config.profile,
      configDigest,
      chromeVersion,
      oracleBuildDigest,
      evidence: evidence.map((item) => {
        const oracle = baselineProjection(item.oracle.snapshot);
        return { id: item.id, oracle, oracleDigest: sha(JSON.stringify(oracle)) };
      }),
    };
    const serialized = `${JSON.stringify(baseline, null, 2)}\n`;
    assert.ok(Buffer.byteLength(serialized) <= config.thresholds.maxArtifactBytes, "Baseline exceeds configured size cap.");
    await writeFile(baselinePath, serialized);
    console.log(`Approved ${baseline.evidence.length} structured oracle cases in ${path.relative(root, baselinePath)}.`);
  } else {
    const baseline = JSON.parse(await readFile(baselinePath, "utf8"));
    assert.equal(baseline.schemaVersion, 1);
    assert.equal(baseline.profile, config.profile);
    assert.equal(baseline.configDigest, configDigest, "Visual configuration changed without baseline approval.");
    assert.equal(baseline.chromeVersion, chromeVersion, "Chrome version drifted from the approved baseline.");
    assert.equal(baseline.oracleBuildDigest, oracleBuildDigest, "Oracle build changed without baseline approval.");
    const expected = new Map(baseline.evidence.map((item) => [item.id, item]));
    assert.equal(expected.size, config.viewports.length * config.modes.length * config.regions.length);
    assert.deepEqual(
      [...expected.keys()].sort(),
      config.viewports.flatMap((viewport) => config.modes.flatMap((mode) =>
        config.regions.map((region) => `${viewport.width}x${viewport.height}/${mode.id}/${region.id}`))).sort(),
      "Baseline does not exactly cover the configured matrix.",
    );
    for (const item of evidence) {
      const projection = baselineProjection(item.oracle.snapshot);
      assert.deepEqual(projection, expected.get(item.id)?.oracle, `Oracle evidence is stale for ${item.id}.`);
      assert.equal(
        expected.get(item.id)?.oracleDigest,
        sha(JSON.stringify(projection)),
        `Oracle evidence is stale for ${item.id}.`,
      );
    }
    const failures = evidence.filter((item) => !item.comparison.pass);
    const focusFailures = focusEvidence.filter((item) => !item.pass);
    failures.push(...focusFailures.map((item) => ({
      id: item.id,
      comparison: {
        failures: item.comparison.failures,
        focus: {
          oracle: item.oracle,
          candidate: item.candidate,
          comparison: item.comparison,
        },
      },
    })));
    const regionFailures = evidence.filter((item) => !item.comparison.pass);
    const layoutDiff = `${JSON.stringify({ ...createLayoutDiff(evidence, config.thresholds), runId: reportRun.runId,
      matrix: ledger.counts(), matrixScope: "final-full-matrix", caseLedger: "case-ledger.json" })}\n`;
    assert.ok(Buffer.byteLength(layoutDiff) <= config.thresholds.maxArtifactBytes,
      "Visual layout diff exceeds configured artifact size cap.");
    await writeFile(layoutDiffPath, layoutDiff);
    const semanticDiff = { ...createSemanticDiff(evidence), runId: reportRun.runId,
      matrix: ledger.counts(), caseLedger: "case-ledger.json" };
    const semanticSerialized = `${JSON.stringify(semanticDiff, null, 2)}\n`;
    assert.ok(
      Buffer.byteLength(semanticSerialized) <= config.thresholds.maxServedFileBytes,
      "Semantic diff exceeds configured artifact size cap.",
    );
    await writeFile(semanticDiffPath, semanticSerialized);
    const report = {
      schemaVersion: 1,
      profile: config.profile,
      runId: reportRun.runId,
      configDigest,
      chromeVersion,
      oracleBuildDigest,
      candidateBuildDigest,
      browser: { oracle: oracleBrowser.identity, candidate: candidateBrowser.identity },
      provenance,
      artifact: artifact.id,
      matrix: ledger.counts(),
      caseLedger: "case-ledger.json",
      summary: {
        cases: evidence.length,
        focusCases: focusEvidence.length,
        passed: evidence.length + focusEvidence.length - failures.length,
        failed: failures.length,
        regions: {
          passed: evidence.length - regionFailures.length,
          failed: regionFailures.length,
        },
        focus: {
          passed: focusEvidence.length - focusFailures.length,
          failed: focusFailures.length,
        },
        replacementReady: artifact.id === "legacy-parity" && failures.length === 0
          && ledger.counts().completed === ledger.counts().planned && ledger.counts().errored === 0,
        failureClasses: Object.fromEntries([...regionFailures.reduce((counts, item) => {
          const key = item.comparison.failures.filter((failure) => ["assets", "attachment", "pixels"].includes(failure)).sort().join("+")
            || item.comparison.failures.slice().sort().join("+");
          counts.set(key, (counts.get(key) ?? 0) + 1);
          return counts;
        }, new Map()).entries()].sort(([left], [right]) => left.localeCompare(right))),
      },
      semanticSummary: semanticDiff.summary,
      maxima: aggregateComparisons(evidence),
      focusMaxima: focusEvidence.length ? {
        nativeGeometryMaxPx: stableMetric(Math.max(0, ...focusEvidence.map(({ comparison }) => comparison.nativeGeometry.max))),
        nativeScrollMaxPx: stableMetric(Math.max(0, ...focusEvidence.map(({ comparison }) => comparison.nativeScroll))),
        geometryMaxPx: stableMetric(Math.max(0, ...focusEvidence.map(({ comparison }) => comparison.geometry.max))),
        geometryMeanPx: stableMetric(Math.max(0, ...focusEvidence.map(({ comparison }) => comparison.geometry.mean))),
        postGeometryMaxPx: stableMetric(Math.max(0, ...focusEvidence.map(({ comparison }) => comparison.postGeometry.max))),
        outlineGeometryMaxPx: stableMetric(Math.max(0, ...focusEvidence.map(({ comparison }) => comparison.outlineGeometry))),
        outlineColorChannelMax: stableMetric(Math.max(0, ...focusEvidence.map(({ comparison }) => comparison.outlineColor))),
        postOutlineGeometryMaxPx: stableMetric(Math.max(0, ...focusEvidence.map(({ comparison }) => comparison.postOutlineGeometry))),
        postOutlineColorChannelMax: stableMetric(Math.max(0, ...focusEvidence.map(({ comparison }) => comparison.postOutlineColor))),
        ringCoverageDeltaMax: stableMetric(Math.max(0, ...focusEvidence.map(({ comparison }) => comparison.ringCoverageDelta))),
        ringSegmentGeometryMaxPx: stableMetric(Math.max(0, ...focusEvidence.map(({ comparison }) => comparison.ringSegmentDelta))),
        ringVisibleLengthMaxPx: stableMetric(Math.max(0, ...focusEvidence.map(({ comparison }) => comparison.ringLengthDelta))),
        ringSpatialGeometryMaxPx: stableMetric(Math.max(0, ...focusEvidence.map(({ comparison }) => comparison.ringSpatialDelta))),
      } : null,
      focusEvidence,
      failures: failures.map(({ id, comparison }) => ({
        id,
        failures: comparison.failures,
        ...(comparison.assetEvidence && !comparison.assetEvidence.pass ? { assetEvidence: comparison.assetEvidence } : {}),
        ...(comparison.attachmentEvidence && !comparison.attachmentEvidence.pass
          ? { attachmentEvidence: comparison.attachmentEvidence }
          : {}),
        ...(comparison.focus ? { focus: comparison.focus } : {}),
        ...(comparison.pixels ? { pixels: comparison.pixels } : {}),
      })),
    };
    const serialized = `${JSON.stringify(report, null, 2)}\n`;
    assert.ok(Buffer.byteLength(serialized) <= config.thresholds.maxArtifactBytes, "Report exceeds configured size cap.");
    await writeFile(reportPath, serialized);
    reportWritten = true;
    console.log(JSON.stringify(report.summary));
    console.log(JSON.stringify(report.maxima));
    assert.equal(failures.length, 0, `${failures.length} visual conformance cases failed; see ${path.relative(root, reportPath)}.`);
    assert.equal(ledger.counts().completed, ledger.counts().planned, "Incomplete comparison; see case-ledger.json.");
  }

  function createSemanticDiff(evidence) {
    const expanded = evidence.map((item) => {
      const oracleLinks = linkProjection(item.oracle.snapshot.semantics);
      const candidateLinks = linkProjection(item.candidate.snapshot.semantics);
      const content = diffValues(item.oracle.snapshot.text, item.candidate.snapshot.text);
      const accessibility = diffValues(item.oracle.snapshot.accessibility, item.candidate.snapshot.accessibility);
      const semantics = diffValues(item.oracle.snapshot.semantics, item.candidate.snapshot.semantics);
      const links = diffValues(oracleLinks, candidateLinks);
      return {
        id: item.id,
        viewport: item.viewport,
        mode: item.mode,
        region: item.region,
        pass: {
          content: content.length === 0,
          accessibility: accessibility.length === 0,
          semantics: semantics.length === 0,
          links: links.length === 0,
        },
        mismatches: { content, accessibility, semantics, links },
      };
    });
    const gates = Object.fromEntries(["content", "accessibility", "semantics", "links"].map((gate) => {
      const passed = expanded.filter((entry) => entry.pass[gate]).length;
      return [gate, { passed, failed: expanded.length - passed, total: expanded.length }];
    }));
    const grouped = new Map();
    const cases = expanded.map(({ mismatches, ...entry }) => {
      if (Object.values(entry.pass).every(Boolean)) return entry;
      const signature = JSON.stringify({ pass: entry.pass, mismatches });
      let group = grouped.get(signature);
      if (!group) {
        group = { id: `mismatch-${grouped.size + 1}`, pass: entry.pass, mismatches };
        grouped.set(signature, group);
      }
      return { ...entry, mismatchGroup: group.id };
    });
    return {
      schemaVersion: 1,
      profile: "myelin-web-semantic-diff/1",
      groupedBy: ["viewport", "mode", "region"],
      summary: { cases: cases.length, mismatchGroups: grouped.size, gates },
      cases,
      mismatchGroups: [...grouped.values()],
    };
  }

  function linkProjection(semantics) {
    return semantics
      .filter(({ tag, role }) => tag === "a" || role === "link")
      .map(({ text, href, target, rel, tabIndex }) => ({ text, href, target, rel, tabIndex }));
  }

  function diffValues(oracle, candidate, path = "$") {
    if (Object.is(oracle, candidate)) return [];
    if (Array.isArray(oracle) && Array.isArray(candidate)) {
      const mismatches = [];
      const length = Math.max(oracle.length, candidate.length);
      for (let index = 0; index < length; index += 1) {
        if (index >= oracle.length) {
          mismatches.push({ path: `${path}[${index}]`, kind: "extra-candidate", candidate: candidate[index] });
        } else if (index >= candidate.length) {
          mismatches.push({ path: `${path}[${index}]`, kind: "missing-candidate", oracle: oracle[index] });
        } else {
          mismatches.push(...diffValues(oracle[index], candidate[index], `${path}[${index}]`));
        }
      }
      return mismatches;
    }
    if (isPlainObject(oracle) && isPlainObject(candidate)) {
      const mismatches = [];
      const keys = [...new Set([...Object.keys(oracle), ...Object.keys(candidate)])].sort();
      for (const key of keys) {
        if (!(key in candidate)) {
          mismatches.push({ path: `${path}.${key}`, kind: "missing-candidate", oracle: oracle[key] });
        } else if (!(key in oracle)) {
          mismatches.push({ path: `${path}.${key}`, kind: "extra-candidate", candidate: candidate[key] });
        } else {
          mismatches.push(...diffValues(oracle[key], candidate[key], `${path}.${key}`));
        }
      }
      return mismatches;
    }
    return [{ path, kind: "value", oracle, candidate }];
  }

  function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }
} finally {
  if (!captureBrowsersClosed) {
    await closeBrowser(oracleBrowser);
    if (candidateBrowser) await closeBrowser(candidateBrowser);
  }
  await closeServer(oracleServer);
  if (candidateServer) await closeServer(candidateServer);
  preflightOracleServer = null;
  preflightCandidateServer = null;
}
if (reportRun) await reportRun.publish(true);
} catch (error) {
  reportRun ??= await beginEvidenceRun(path.join(root, artifact.reports), reportNames,
    { kind: "comparison-preflight", artifact: artifact.id });
  if (ledger) await ledger.fail(error, "verification-or-preflight");
  if (preflightOracleServer?.listening) await closeServer(preflightOracleServer);
  if (preflightCandidateServer?.listening) await closeServer(preflightCandidateServer);
  if (reportRun) {
    reportRun.state.errors.push(errorRecord(error, "verification-or-preflight"));
    if (!reportWritten) {
      await writeFile(path.join(reportRun.raw, reportName), JSON.stringify({
        profile: "myelin-web-visual-conformance/1", runId: reportRun.runId, artifact: artifact.id,
        completed: false, failure: errorRecord(error, "verification-or-preflight"),
        matrix: ledger?.counts() ?? null, caseLedger: ledger ? "case-ledger.json" : null,
        summary: { replacementReady: false },
      }, null, 2) + "\n");
    }
    if (reportRun.state.publication !== "failed") await reportRun.publish(false);
    else await reportRun.save();
  }
  throw error;
}

function linkProjection(semantics) {
  return semantics
    .filter(({ tag, role }) => tag === "a" || role === "link")
    .map(({ text, href, target, rel, tabIndex }) => ({ text, href, target, rel, tabIndex }));
}

async function preparePage(cdp, origin, route, mode, requiredSelectors, harnessToken) {
  assert.ok(origin, "Capture origin is required.");
  await cdp.send("Storage.clearDataForOrigin", { origin: new URL(origin).origin, storageTypes: "all" });
  await cdp.send("Emulation.setScriptExecutionDisabled", { value: !mode.javaScript });
  const url = new URL(`${route}${mode.query}`, origin);
  url.searchParams.set("myelin-conformance-mode", mode.id);
  if (harnessToken) url.searchParams.set("myelin-conformance-token", harnessToken);
  await cdp.send("Page.navigate", { url: url.href });
  await waitForDocument(cdp);
  const resourcesReady = await cdp.evaluate(`(async () => {
    await document.fonts.ready;
    const images = await Promise.all([...document.images].map(async (image) => {
      if (!image.complete) await new Promise((resolve) => {
        image.addEventListener("load", resolve, { once: true });
        image.addEventListener("error", resolve, { once: true });
      });
      try { await image.decode(); } catch {}
      return {
        source: image.currentSrc || image.src,
        complete: image.complete,
        decoded: image.naturalWidth > 0 && image.naturalHeight > 0
      };
    }));
    const root = document.querySelector("[data-myelin-root]");
    if (${Boolean(mode.javaScript)} && root?.hasAttribute("data-myelin-prerender")) {
      await new Promise((resolve, reject) => {
        const check = () => {
          if (root.dataset.myelinHydration === "validated") return resolve();
          if (root.dataset.myelinHydration === "mismatch") return reject(new Error("hydration-mismatch"));
          requestAnimationFrame(check);
        };
        check();
      });
    }
    if (${Boolean(mode.javaScript)}) {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }
    return { fonts: document.fonts.status, images };
  })()`, true);
  assert.equal(resourcesReady.fonts, "loaded", `Fonts did not become ready for ${route || "/"}.`);
  assert.ok(resourcesReady.images.every(({ complete, decoded }) => complete && decoded), `An asset failed to decode for ${route || "/"}.`);
  if (mode.javaScript && mode.query.includes("myelin-presentation=webgl")) {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const settled = await cdp.evaluate(`(() => {
        const root = document.querySelector("[data-myelin-root]");
        if (!root) {
          return document.documentElement.classList.contains("gpu-active")
            || Boolean(document.querySelector("#signal-field")?.hidden);
        }
        return root.dataset.myelinPresentationState === "stable-frame"
          || root.dataset.myelinPresentationState === "fallback";
      })()`);
      if (settled) break;
      await settleVisualFrame(cdp, mode.javaScript);
    }
  }
  let stableChecks = 0;
  for (let attempt = 0; attempt < 100 && stableChecks < 3; attempt += 1) {
    const ready = await cdp.evaluate(`(${JSON.stringify(requiredSelectors)}).every((selector) => document.querySelector(selector))`);
    stableChecks = ready ? stableChecks + 1 : 0;
    await settleVisualFrame(cdp, mode.javaScript);
  }
  assert.equal(stableChecks, 3, `Page did not stabilize required selectors for ${route || "/"}.`);
}

async function captureRegion(cdp, selector, setup, includePixels, viewport, routePrefix, javaScript) {
  const normalizedRoutePrefix = String(routePrefix ?? "").replace(/^\/+|\/+$/gu, "");
  const hrefPrefix = normalizedRoutePrefix ? `${normalizedRoutePrefix}/` : "";
  if (setup) await cdp.evaluate(setup);
  const frameTree = await cdp.send("Page.getFrameTree");
  const captureSheet = await cdp.send("CSS.createStyleSheet", { frameId: frameTree.frameTree.frame.id });
  await cdp.send("CSS.setStyleSheetText", {
    styleSheetId: captureSheet.styleSheetId,
    text: "html{scroll-behavior:auto!important}*,*::before,*::after{caret-color:transparent!important;transition:none!important;animation:none!important}[data-reveal]{opacity:1!important;transform:none!important}.contour-fallback,[data-myelin-root]::before{background-position:4vw -3vh,2vw -1vh!important;transform:scale(1.14,1.04) translate3d(2%,-3%,0)!important}",
  });
  await cdp.evaluate(`(() => {
    const target = document.querySelector(${JSON.stringify(selector)});
    if (!target) throw new Error("Missing capture selector: " + ${JSON.stringify(selector)});
    const top = Math.max(0, scrollY + target.getBoundingClientRect().top - Math.min(48, innerHeight * .05));
    scrollTo(0, top);
  })()`);
  await settleVisualFrame(cdp, javaScript);
  const snapshot = await cdp.evaluate(`(async () => {
    const routePrefix = ${JSON.stringify(hrefPrefix)};
    const target = document.querySelector(${JSON.stringify(selector)});
    const root = document.querySelector("[data-myelin-root]") || document.documentElement;
    const canvas = document.querySelector("[data-myelin-attachment], #signal-field");
    const visible = (element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
    };
    const textValue = ${projectSemanticTextSource};
    const elementSnapshot = (element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        tag: element.tagName.toLowerCase(),
        role: element.getAttribute("role") || "",
        text: textValue(element),
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        style: {
          display: style.display, position: style.position, fontFamily: style.fontFamily,
          fontSize: style.fontSize, fontWeight: style.fontWeight, lineHeight: style.lineHeight,
          letterSpacing: style.letterSpacing, color: style.color, backgroundColor: style.backgroundColor,
          borderTopColor: style.borderTopColor, borderTopWidth: style.borderTopWidth,
          borderRadius: style.borderRadius, boxShadow: style.boxShadow, outlineColor: style.outlineColor,
          outlineWidth: style.outlineWidth, opacity: style.opacity, transform: style.transform
        },
        asset: null,
        semantics: {
          href: element instanceof HTMLAnchorElement
            ? (() => {
                const authoredHref = element.getAttribute("href") ?? "";
                if (authoredHref.startsWith("#")) return authoredHref;
                const syntheticBase = new URL("/" + routePrefix, location.origin);
                const url = new URL(authoredHref, syntheticBase);
                if (url.origin !== location.origin) return url.href;
                return url.pathname + url.search + url.hash;
              })()
            : "",
          alt: element instanceof HTMLImageElement ? element.alt : "",
          disabled: "disabled" in element ? Boolean(element.disabled) : false,
          selected: element.getAttribute("aria-selected") ?? "",
          controls: element.getAttribute("aria-controls") ?? "",
          labelledBy: element.getAttribute("aria-labelledby") ?? "",
          describedBy: element.getAttribute("aria-describedby") ?? "",
          expanded: element.getAttribute("aria-expanded") ?? "",
          pressed: element.getAttribute("aria-pressed") ?? "",
          current: element.getAttribute("aria-current") ?? "",
          target: element instanceof HTMLAnchorElement ? element.target : "",
          rel: element instanceof HTMLAnchorElement ? element.rel : "",
          tabIndex: element.tabIndex
        }
      };
    };
    const descendantElements = [target, ...target.querySelectorAll(
      "header,nav,main,section,article,aside,footer,h1,h2,h3,h4,h5,h6,p,ol,ul,li,dl,dt,dd,a,button,input,img,pre,code,b,strong,em,i,br,[role]",
    )].filter(visible);
    const descendants = descendantElements.map(elementSnapshot);
    for (let index = 0; index < descendantElements.length; index += 1) {
      const element = descendantElements[index];
      if (!(element instanceof HTMLImageElement)) continue;
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      descendants[index].asset = {
        sourceUrl: element.currentSrc || element.src,
        complete: element.complete,
        decoded: element.naturalWidth > 0 && element.naturalHeight > 0,
        naturalWidth: element.naturalWidth,
        naturalHeight: element.naturalHeight,
        intrinsicRatio: element.naturalWidth / Math.max(1, element.naturalHeight),
        renderedRatio: rect.width / Math.max(1, rect.height),
        authoredWidth: element.getAttribute("width") ?? "",
        authoredHeight: element.getAttribute("height") ?? "",
        objectFit: style.objectFit,
        objectPosition: style.objectPosition,
        devicePixelRatio,
      };
    }
    return {
      url: location.pathname + location.search,
      title: document.title,
      text: textValue(target),
      target: elementSnapshot(target),
      descendants: descendants.slice(0, 2),
      assets: descendants.filter((entry) => entry.asset),
      semantics: descendants.map((entry) => ({
        tag: entry.tag,
        role: entry.role,
        text: entry.text,
        ...entry.semantics
      })),
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      documentSize: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
      renderer: document.getElementById("rendererStatus")?.textContent ?? document.querySelector(".renderer-status")?.textContent ?? "",
      attachment: canvas ? {
        hidden: canvas.getAttribute("aria-hidden") === "true",
        role: canvas.getAttribute("role") || "",
        active: root.classList.contains("myelin-attachment-active") || document.documentElement.classList.contains("gpu-active"),
        rect: elementSnapshot(canvas).rect,
        pixelWidth: Number(canvas.dataset.myelinPixelWidth || canvas.width || 0),
        pixelHeight: Number(canvas.dataset.myelinPixelHeight || canvas.height || 0),
        dpr: Number(canvas.dataset.myelinDpr || devicePixelRatio || 1),
        state: canvas.dataset.myelinPresentationState || root.dataset.myelinPresentationState
          || (root.classList.contains("myelin-attachment-active") || document.documentElement.classList.contains("gpu-active")
            ? "active"
            : "fallback"),
        renderer: canvas.dataset.myelinPresentationRenderer || root.dataset.myelinPresentationRenderer
          || document.getElementById("rendererStatus")?.textContent
          || document.querySelector(".renderer-status")?.textContent
          || "",
        frame: Number(canvas.dataset.myelinPresentationFrame || root.dataset.myelinPresentationFrame || 0),
        frameDigest: canvas.dataset.myelinFrameDigest || "",
        paintedPixels: Number(canvas.dataset.myelinPaintedPixels || 0),
        fallback: canvas.dataset.myelinPresentationFallback || root.dataset.myelinPresentationFallback || ""
      } : null
    };
  })()`, true);
  for (const descendant of snapshot.assets) {
    const response = await fetch(descendant.asset.sourceUrl, { cache: "no-store" });
    assert.ok(response.ok, `Asset fetch failed for ${descendant.asset.sourceUrl}.`);
    const bytes = Buffer.from(await response.arrayBuffer());
    descendant.asset.source = new URL(descendant.asset.sourceUrl).pathname;
    descendant.asset.mediaType = response.headers.get("content-type")?.split(";")[0] ?? "";
    descendant.asset.bytes = bytes.byteLength;
    descendant.asset.digest = sha(bytes);
    delete descendant.asset.sourceUrl;
  }
  snapshot.accessibility = await captureAccessibility(cdp, selector);
  const screenshot = includePixels
    ? await cdp.send("Page.captureScreenshot", {
        format: "png",
        fromSurface: true,
        captureBeyondViewport: false,
        optimizeForSpeed: true,
        clip: {
          x: 0,
          y: 0,
          width: viewport.width,
          height: viewport.height,
          scale: 1 / viewport.deviceScaleFactor,
        },
      })
    : undefined;
  return { snapshot, png: screenshot ? Buffer.from(screenshot.data, "base64") : undefined };
}

async function settleVisualFrame(cdp, javaScript) {
  if (javaScript) {
    await cdp.evaluate("new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))", true);
  } else {
    await cdp.send("Page.getLayoutMetrics");
  }
}

async function captureAttachmentTeardown(cdp) {
  const before = await cdp.evaluate(`(() => {
    const root = document.querySelector("[data-myelin-root]") || document.documentElement;
    const attachment = document.querySelector("[data-myelin-attachment]");
    return Boolean(attachment)
      && attachment.getAttribute("aria-hidden") === "true"
      && attachment.getAttribute("role") === "presentation"
      && root.classList.contains("myelin-attachment-active");
  })()`);
  await cdp.evaluate("dispatchEvent(new PageTransitionEvent('pagehide'))");
  let removed = false;
  for (let attempt = 0; attempt < 30 && !removed; attempt += 1) {
    removed = await cdp.evaluate("!document.querySelector('[data-myelin-attachment]')");
    if (!removed) await settleVisualFrame(cdp, true);
  }
  return before && removed;
}

function compareCaptures(oracle, candidate, thresholds, pixelGate, attachmentRequired) {
  const failures = [];
  if (thresholds.textExact && oracle.snapshot.text !== candidate.snapshot.text) failures.push("text");
  if (thresholds.accessibilityExact
    && JSON.stringify(oracle.snapshot.accessibility) !== JSON.stringify(candidate.snapshot.accessibility)) failures.push("accessibility");
  if (thresholds.accessibilityExact
    && JSON.stringify(oracle.snapshot.semantics) !== JSON.stringify(candidate.snapshot.semantics)) failures.push("semantics");
  if (thresholds.accessibilityExact
    && JSON.stringify(linkProjection(oracle.snapshot.semantics))
      !== JSON.stringify(linkProjection(candidate.snapshot.semantics))) failures.push("links");
  if (oracle.snapshot.overflow !== candidate.snapshot.overflow || candidate.snapshot.overflow) failures.push("overflow");
  const geometry = compareGeometry(oracle.snapshot.descendants, candidate.snapshot.descendants);
  if (geometry.max > thresholds.geometryMaxPx || geometry.mean > thresholds.geometryMeanPx) failures.push("geometry");
  const typography = compareStyles(oracle.snapshot.descendants, candidate.snapshot.descendants);
  if (typography.maxTypography > thresholds.typographyMaxPx) failures.push("typography");
  if (typography.maxBorderGeometry > thresholds.borderGeometryMaxPx) failures.push("border-geometry");
  if (typography.maxColor > thresholds.colorChannelMax) failures.push("color");
  if (typography.exactMismatch) failures.push("style");
  const assetEvidence = compareAssets(oracle.snapshot.assets, candidate.snapshot.assets, thresholds.geometryMaxPx);
  if (!assetEvidence.pass) failures.push("assets");
  const attachmentEvidence = compareAttachments(oracle.snapshot, candidate.snapshot, thresholds.geometryMaxPx, attachmentRequired);
  if (!attachmentEvidence.pass) failures.push("attachment");
  const pixels = pixelGate ? comparePixels(oracle.png, candidate.png, thresholds.pixelChannelTolerance) : null;
  if (pixels && (pixels.mismatchRatio > thresholds.pixelMismatchRatio
    || pixels.meanAbsoluteError > thresholds.pixelMeanAbsoluteError
    || pixels.lumaSimilarity < thresholds.lumaSimilarity)) failures.push("pixels");
  return { pass: failures.length === 0, failures, geometry, typography, assetEvidence, attachmentEvidence, pixels };
}

function compareGeometry(oracle, candidate) {
  const count = Math.min(oracle.length, candidate.length);
  const deltas = [];
  for (let index = 0; index < count; index += 1) {
    deltas.push(...Object.keys(oracle[index].rect).map((key) => Math.abs(oracle[index].rect[key] - candidate[index].rect[key])));
  }
  if (oracle.length !== candidate.length) deltas.push(10_000);
  return { max: Math.max(0, ...deltas), mean: deltas.length ? deltas.reduce((sum, value) => sum + value, 0) / deltas.length : 0 };
}

function createLayoutDiff(evidence, thresholds) {
  const cases = evidence.map((item) => {
    const descendants = item.oracle.snapshot.descendants.map((oracle, index) => {
      const candidate = item.candidate.snapshot.descendants[index];
      if (!candidate) {
        return { index, tag: oracle.tag, text: oracle.text, missingCandidate: true, priority: 10_000 };
      }
      const rect = Object.fromEntries(Object.keys(oracle.rect).map((key) => [
        key,
        stableMetric(candidate.rect[key] - oracle.rect[key]),
      ]));
      const typography = Object.fromEntries(["fontSize", "lineHeight", "letterSpacing"].map((key) => [
        key,
        { oracle: oracle.style[key], candidate: candidate.style[key], delta: numericCssDelta(oracle.style[key], candidate.style[key]) },
      ]));
      const exactStyle = Object.fromEntries([
        "display", "position", "fontFamily", "fontWeight", "boxShadow", "opacity", "transform",
      ].filter((key) => oracle.style[key] !== candidate.style[key]).map((key) => [
        key,
        { oracle: oracle.style[key], candidate: candidate.style[key] },
      ]));
      const colors = Object.fromEntries([
        "color", "backgroundColor", "borderTopColor", "outlineColor",
      ].map((key) => [
        key,
        { oracle: oracle.style[key], candidate: candidate.style[key], delta: colorDelta(oracle.style[key], candidate.style[key]) },
      ]).filter(([, value]) => value.delta > 0));
      const border = Object.fromEntries(["borderTopWidth", "borderRadius"].map((key) => [
        key,
        { oracle: oracle.style[key], candidate: candidate.style[key], delta: numericCssDelta(oracle.style[key], candidate.style[key]) },
      ]).filter(([, value]) => value.delta !== 0));
      const priority = Math.max(...Object.values(rect).map(Math.abs), 0)
        + Math.max(...Object.values(typography).map(({ delta }) => delta ?? 0), 0) * 4
        + Object.keys(exactStyle).length * 25
        + Math.max(...Object.values(colors).map(({ delta }) => delta), 0) / 4
        + Math.max(...Object.values(border).map(({ delta }) => delta ?? 0), 0) * 2;
      return {
        index,
        tag: oracle.tag,
        text: oracle.text,
        rect: { oracle: oracle.rect, candidate: candidate.rect, delta: rect },
        typography,
        exactStyle,
        colors,
        border,
        priority: stableMetric(priority),
      };
    }).sort((left, right) => right.priority - left.priority);
    return {
      id: item.id,
      failures: item.comparison.failures,
      geometry: item.comparison.geometry,
      typography: item.comparison.typography,
      overflow: {
        oracle: item.oracle.snapshot.overflow,
        candidate: item.candidate.snapshot.overflow,
        documentSize: {
          oracle: item.oracle.snapshot.documentSize,
          candidate: item.candidate.snapshot.documentSize,
        },
      },
      descendants,
    };
  }).sort((left, right) =>
    right.geometry.max - left.geometry.max
    || right.geometry.mean - left.geometry.mean
    || right.typography.maxTypography - left.typography.maxTypography);
  const observed = [
    {
      id: "remaining-geometry-drift",
      affectedCases: cases.filter(({ geometry }) =>
        geometry.max > thresholds.geometryMaxPx || geometry.mean > thresholds.geometryMeanPx).length,
      maximum: stableMetric(Math.max(...cases.map(({ geometry }) => geometry.max))),
    },
    {
      id: "color-style-drift",
      affectedCases: cases.filter(({ typography }) => typography.maxColor > thresholds.colorChannelMax).length,
      maximum: stableMetric(Math.max(...cases.map(({ typography }) => typography.maxColor))),
    },
    {
      id: "pixel-paint-drift",
      affectedCases: cases.filter(({ failures }) => failures.includes("pixels")).length,
    },
    {
      id: "positioning-style-drift",
      affectedCases: cases.filter(({ descendants }) =>
        descendants.some(({ exactStyle }) => exactStyle?.position)).length,
      mismatchedDescendants: cases.reduce((total, { descendants }) =>
        total + descendants.filter(({ exactStyle }) => exactStyle?.position).length, 0),
    },
    {
      id: "typography-drift",
      affectedCases: cases.filter(({ typography, descendants }) =>
        typography.maxTypography > thresholds.typographyMaxPx
        || descendants.some(({ exactStyle }) => exactStyle?.fontFamily || exactStyle?.fontWeight)).length,
      maximum: stableMetric(Math.max(...cases.map(({ typography }) => typography.maxTypography))),
    },
    {
      id: "border-geometry-drift",
      affectedCases: cases.filter(({ typography }) =>
        typography.maxBorderGeometry > thresholds.borderGeometryMaxPx).length,
      maximum: stableMetric(Math.max(...cases.map(({ typography }) => typography.maxBorderGeometry))),
    },
    {
      id: "document-flow-drift",
      affectedCases: cases.filter(({ overflow }) =>
        overflow.oracle !== overflow.candidate
        || JSON.stringify(overflow.documentSize.oracle) !== JSON.stringify(overflow.documentSize.candidate)).length,
    },
  ].filter(({ affectedCases }) => affectedCases > 0)
    .sort((left, right) => right.affectedCases - left.affectedCases || left.id.localeCompare(right.id));
  return {
    schemaVersion: 1,
    profile: config.profile,
    thresholds,
    summary: {
      cases: cases.length,
      failing: cases.filter(({ failures }) => failures.length > 0).length,
      rootCauseOrder: observed.map(({ id }) => id),
      rootCauses: observed,
    },
    cases,
  };
}

function geometryDelta(oracle, candidate) {
  const values = Object.keys(oracle).map((key) => Math.abs(oracle[key] - candidate[key]));
  return { max: Math.max(...values), mean: values.reduce((sum, value) => sum + value, 0) / values.length };
}

function compareStyles(oracle, candidate) {
  let maxTypography = 0;
  let maxBorderGeometry = 0;
  let maxColor = 0;
  let exactMismatch = oracle.length !== candidate.length;
  for (let index = 0; index < Math.min(oracle.length, candidate.length); index += 1) {
    const a = oracle[index].style;
    const b = candidate[index].style;
    for (const key of ["fontSize", "lineHeight", "letterSpacing"]) {
      const delta = numericCssDelta(a[key], b[key]);
      if (delta === null) exactMismatch ||= a[key] !== b[key];
      else maxTypography = Math.max(maxTypography, delta);
    }
    for (const key of ["borderTopWidth", "borderRadius"]) {
      const delta = numericCssDelta(a[key], b[key]);
      if (delta === null) exactMismatch ||= a[key] !== b[key];
      else maxBorderGeometry = Math.max(maxBorderGeometry, delta);
    }
    for (const key of ["color", "backgroundColor", "borderTopColor", "outlineColor"]) {
      maxColor = Math.max(maxColor, colorDelta(a[key], b[key]));
    }
    for (const key of ["display", "position", "fontFamily", "fontWeight", "boxShadow", "opacity", "transform"]) {
      if (a[key] !== b[key]) exactMismatch = true;
    }
  }
  return { maxTypography, maxBorderGeometry, maxColor, exactMismatch };
}

function numericCssDelta(left, right) {
  const a = left.match(/-?[\d.]+/gu)?.map(Number) ?? [];
  const b = right.match(/-?[\d.]+/gu)?.map(Number) ?? [];
  if (a.length !== b.length || a.some((value) => !Number.isFinite(value)) || b.some((value) => !Number.isFinite(value))) {
    return null;
  }
  return Math.max(0, ...a.map((value, index) => Math.abs(value - b[index])));
}

function compareAttachments(oracle, candidate, geometryTolerance, required) {
  const a = oracle.attachment;
  const b = candidate.attachment;
  const mismatches = [];
  if (!required) {
    if (!b) return { pass: true, required, oracle: a, candidate: b, mismatches };
    if (!b.hidden) mismatches.push({ field: "hidden", oracle: true, candidate: b.hidden });
    if (b.role !== "" && b.role !== "presentation") mismatches.push({ field: "role", oracle: "presentation", candidate: b.role });
    return { pass: mismatches.length === 0, required, oracle: a, candidate: b, mismatches };
  }
  if (!a || !b) {
    mismatches.push({ field: "surface", oracle: Boolean(a), candidate: Boolean(b) });
    return { pass: false, required, oracle: a, candidate: b, mismatches };
  }
  const oracleRole = a.role || (a.hidden ? "presentation" : "");
  const candidateRole = b.role || (b.hidden ? "presentation" : "");
  const checks = [
    ["hidden", a.hidden, b.hidden],
    ["role", oracleRole, candidateRole],
    ["active", a.active, b.active],
    ["renderer", a.renderer, b.renderer],
    ["pixelWidth", a.pixelWidth, b.pixelWidth],
    ["pixelHeight", a.pixelHeight, b.pixelHeight],
  ];
  for (const [field, expected, actual] of checks) {
    if (expected !== actual) mismatches.push({ field, oracle: expected, candidate: actual });
  }
  if (!a.hidden || candidateRole !== "presentation") mismatches.push({ field: "accessibility-contract", oracle: true, candidate: false });
  if (a.rect.width <= 0 || a.rect.height <= 0 || b.rect.width <= 0 || b.rect.height <= 0) {
    mismatches.push({ field: "visible-surface", oracle: a.rect, candidate: b.rect });
  }
  const geometry = geometryDelta(a.rect, b.rect);
  if (geometry.max > geometryTolerance) mismatches.push({ field: "placement", oracle: a.rect, candidate: b.rect, delta: geometry });
  if (b.state !== "stable-frame") mismatches.push({ field: "stableFrame", oracle: "captured", candidate: b.state });
  if (b.frame < 1) mismatches.push({ field: "frameAcknowledgment", oracle: ">=1", candidate: b.frame });
  if (!/^sha256:[a-f0-9]{64}$/u.test(b.frameDigest)) {
    mismatches.push({ field: "frameDigest", oracle: "sha256", candidate: b.frameDigest });
  }
  if (!Number.isSafeInteger(b.paintedPixels) || b.paintedPixels < 1) {
    mismatches.push({ field: "paintedPixels", oracle: ">=1", candidate: b.paintedPixels });
  }
  if (b.fallback) mismatches.push({ field: "fallback", oracle: "", candidate: b.fallback });
  return { pass: mismatches.length === 0, required, oracle: a, candidate: b, mismatches };
}

function compareAssets(oracle, candidate, tolerance) {
  const a = oracle.filter(({ asset }) => asset).map(({ asset, rect }) => ({ ...asset, rect }));
  const b = candidate.filter(({ asset }) => asset).map(({ asset, rect }) => ({ ...asset, rect }));
  const mismatches = [];
  if (a.length !== b.length) mismatches.push({ field: "count", oracle: a.length, candidate: b.length });
  for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
    const oracleAsset = a[index];
    const candidateAsset = b[index];
    for (const field of [
      "digest", "mediaType", "bytes", "naturalWidth", "naturalHeight", "intrinsicRatio",
      "authoredWidth", "authoredHeight", "objectFit", "objectPosition", "complete", "decoded",
    ]) {
      if (oracleAsset[field] !== candidateAsset[field]) {
        mismatches.push({ index, field, oracle: oracleAsset[field], candidate: candidateAsset[field] });
      }
    }
    const geometry = geometryDelta(oracleAsset.rect, candidateAsset.rect);
    if (geometry.max > tolerance) {
      mismatches.push({ index, field: "placement", oracle: oracleAsset.rect, candidate: candidateAsset.rect, delta: geometry });
    }
    if (Math.abs(oracleAsset.renderedRatio - candidateAsset.renderedRatio) > .000001) {
      mismatches.push({ index, field: "renderedRatio", oracle: oracleAsset.renderedRatio, candidate: candidateAsset.renderedRatio });
    }
  }
  return { pass: mismatches.length === 0, oracle: a, candidate: b, mismatches };
}

function comparePixels(oracleBytes, candidateBytes, channelTolerance) {
  const oracle = PNG.sync.read(oracleBytes);
  const candidate = PNG.sync.read(candidateBytes);
  if (oracle.width !== candidate.width || oracle.height !== candidate.height) {
    return { mismatchRatio: 1, meanAbsoluteError: 1, lumaSimilarity: 0 };
  }
  let mismatched = 0;
  let absolute = 0;
  let sumA = 0;
  let sumB = 0;
  let sumAA = 0;
  let sumBB = 0;
  let sumAB = 0;
  const pixels = oracle.width * oracle.height;
  for (let offset = 0; offset < oracle.data.length; offset += 4) {
    let maximum = 0;
    for (let channel = 0; channel < 3; channel += 1) {
      const delta = Math.abs(oracle.data[offset + channel] - candidate.data[offset + channel]);
      absolute += delta;
      maximum = Math.max(maximum, delta);
    }
    if (maximum > channelTolerance) mismatched += 1;
    const a = .2126 * oracle.data[offset] + .7152 * oracle.data[offset + 1] + .0722 * oracle.data[offset + 2];
    const b = .2126 * candidate.data[offset] + .7152 * candidate.data[offset + 1] + .0722 * candidate.data[offset + 2];
    sumA += a; sumB += b; sumAA += a * a; sumBB += b * b; sumAB += a * b;
  }
  const meanA = sumA / pixels;
  const meanB = sumB / pixels;
  const varianceA = sumAA / pixels - meanA * meanA;
  const varianceB = sumBB / pixels - meanB * meanB;
  const covariance = sumAB / pixels - meanA * meanB;
  const c1 = (0.01 * 255) ** 2;
  const c2 = (0.03 * 255) ** 2;
  const lumaSimilarity = ((2 * meanA * meanB + c1) * (2 * covariance + c2))
    / ((meanA ** 2 + meanB ** 2 + c1) * (varianceA + varianceB + c2));
  return {
    mismatchRatio: stableMetric(mismatched / pixels),
    meanAbsoluteError: stableMetric(absolute / (pixels * 3 * 255)),
    lumaSimilarity: stableMetric(lumaSimilarity),
  };
}

function summarizeCapture(capture) {
  return {
    snapshot: capture.snapshot,
    ...(capture.png ? { pixelDigest: sha(capture.png) } : {}),
  };
}

function baselineProjection(snapshot) {
  const round = (value) => typeof value === "number" ? Math.round(value * 10) / 10 : value;
  const rect = (value) => value
    ? Object.fromEntries(Object.entries(value)
      .filter(([key]) => key === "width" || key === "height")
      .map(([key, entry]) => [key, round(entry)]))
    : null;
  return {
    textDigest: sha(snapshot.text),
    accessibilityDigest: sha(JSON.stringify(snapshot.accessibility)),
    semanticsDigest: sha(JSON.stringify(snapshot.semantics)),
    target: {
      tag: snapshot.target.tag,
      role: snapshot.target.role,
      rect: rect(snapshot.target.rect),
      style: Object.fromEntries([
        "display", "position", "fontFamily", "fontSize", "fontWeight", "lineHeight",
        "letterSpacing", "color", "backgroundColor", "borderTopColor", "borderTopWidth",
        "borderRadius", "boxShadow",
      ].map((key) => [key, snapshot.target.style[key]])),
    },
    overflow: snapshot.overflow,
    documentSize: snapshot.documentSize,
    renderer: snapshot.renderer,
    attachment: snapshot.attachment ? {
      hidden: snapshot.attachment.hidden,
      role: snapshot.attachment.role,
      active: snapshot.attachment.active,
      rect: rect(snapshot.attachment.rect),
    } : null,
  };
}

function aggregateComparisons(evidence) {
  const comparisons = evidence.map(({ comparison }) => comparison).filter(Boolean);
  if (!comparisons.length) return null;
  return Object.fromEntries(Object.entries({
    geometryMaxPx: Math.max(0, ...comparisons.map(({ geometry }) => geometry.max)),
    geometryMeanPx: Math.max(0, ...comparisons.map(({ geometry }) => geometry.mean)),
    typographyMaxPx: Math.max(0, ...comparisons.map(({ typography }) => typography.maxTypography)),
    borderGeometryMaxPx: Math.max(0, ...comparisons.map(({ typography }) => typography.maxBorderGeometry)),
    colorChannelMax: Math.max(0, ...comparisons.map(({ typography }) => typography.maxColor)),
    pixelMismatchRatio: Math.max(0, ...comparisons.map(({ pixels }) => pixels?.mismatchRatio ?? 0)),
    pixelMeanAbsoluteError: Math.max(0, ...comparisons.map(({ pixels }) => pixels?.meanAbsoluteError ?? 0)),
    lumaSimilarityMin: Math.min(1, ...comparisons.map(({ pixels }) => pixels?.lumaSimilarity ?? 1)),
  }).map(([key, value]) => [key, stableMetric(value)]));
}

function stableMetric(value) {
  return Math.round(value * 100_000_000) / 100_000_000;
}

function colorDelta(left, right) {
  const a = left.match(/[\d.]+/gu)?.map(Number) ?? [];
  const b = right.match(/[\d.]+/gu)?.map(Number) ?? [];
  if (a.length !== b.length) return 255;
  return Math.max(0, ...a.map((value, index) => Math.abs(value - b[index])));
}

async function captureAccessibility(cdp, selector) {
  const evaluated = await cdp.send("Runtime.evaluate", {
    expression: `document.querySelector(${JSON.stringify(selector)})`,
    returnByValue: false,
  });
  if (evaluated.exceptionDetails || !evaluated.result.objectId) {
    throw new Error(`Could not resolve accessibility target ${selector}.`);
  }
  try {
    const described = await cdp.send("DOM.describeNode", { objectId: evaluated.result.objectId });
    const tree = await cdp.send("Accessibility.queryAXTree", { objectId: evaluated.result.objectId });
    const root = tree.nodes.find((node) => node.backendDOMNodeId === described.node.backendNodeId);
    assert.ok(root, `Could not find accessibility root for ${selector}.`);
    const byId = new Map(tree.nodes.map((node) => [node.nodeId, node]));
    const subtree = [];
    const includeAxNode = (node) => !node.ignored
      && !["InlineTextBox", "StaticText", "LineBreak", "paragraph"].includes(node.role?.value)
      && !(node.role?.value === "generic" && !node.name?.value);
    const accessibleText = (node) => {
      if (node.role?.value === "StaticText" || node.role?.value === "LineBreak") {
        return String(node.name?.value ?? "");
      }
      return (node.childIds ?? [])
        .map((childId) => byId.get(childId))
        .filter(Boolean)
        .map(accessibleText)
        .join("");
    };
    const visitChildren = (node, parentPath) => {
      let childIndex = 0;
      const visit = (child) => {
        if (includeAxNode(child)) {
          const path = parentPath === "" ? String(childIndex++) : `${parentPath}.${childIndex++}`;
          const entry = { node: child, path, childCount: 0 };
          subtree.push(entry);
          entry.childCount = visitChildren(child, path);
          return;
        }
        for (const grandchildId of child.childIds ?? []) {
          const grandchild = byId.get(grandchildId);
          if (grandchild) visit(grandchild);
        }
      };
      for (const childId of node.childIds ?? []) {
        const child = byId.get(childId);
        if (child) visit(child);
      }
      return childIndex;
    };
    if (includeAxNode(root)) {
      const entry = { node: root, path: "0", childCount: 0 };
      subtree.push(entry);
      entry.childCount = visitChildren(root, "0");
    } else {
      visitChildren(root, "");
    }
    assert.ok(
      subtree.length <= config.thresholds.maxAccessibilityNodes,
      `Accessibility subtree for ${selector} exceeds ${config.thresholds.maxAccessibilityNodes} nodes.`,
    );
    const propertyNames = new Set([
      "disabled", "expanded", "focusable", "focused", "hasPopup", "invalid", "level",
      "multiselectable", "orientation", "pressed", "readonly", "required", "selected",
    ]);
    return subtree.map(({ node, path, childCount }) => ({
      path,
      role: node.role?.value ?? "",
      name: node.name?.value ?? "",
      description: node.description?.value ?? "",
      childCount,
      properties: Object.fromEntries((node.properties ?? [])
        .filter(({ name }) => propertyNames.has(name))
        .map(({ name, value }) => [name, value?.value ?? null])
        .sort(([left], [right]) => left.localeCompare(right))),
    }));
  } finally {
    await cdp.send("Runtime.releaseObject", { objectId: evaluated.result.objectId });
  }
}

async function startStaticServer(directory, maxFileBytes, excluded = []) {
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? "/", "http://localhost");
      const decoded = decodeURIComponent(url.pathname);
      const relative = decoded.replace(/^\/+/, "") || "index.html";
      if (excluded.some((prefix) => relative === prefix || relative.startsWith(`${prefix}/`))) {
        response.writeHead(404).end("Not found");
        return;
      }
      const candidate = path.resolve(directory, relative);
      if (candidate !== directory && !candidate.startsWith(`${directory}${path.sep}`)) {
        response.writeHead(403).end("Forbidden");
        return;
      }
      const info = await stat(candidate);
      const file = info.isDirectory() ? path.join(candidate, "index.html") : candidate;
      const fileInfo = info.isDirectory() ? await stat(file) : info;
      if (fileInfo.size > maxFileBytes) {
        response.writeHead(413).end("Artifact exceeds conformance resource limit");
        return;
      }
      response.writeHead(200, {
        "content-type": {
          ".css": "text/css",
          ".html": "text/html",
          ".js": "text/javascript",
          ".mjs": "text/javascript",
          ".json": "application/json",
          ".svg": "image/svg+xml",
        }[path.extname(file)] ?? "application/octet-stream",
        "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'none'; frame-src 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      });
      createReadStream(file).pipe(response);
    } catch (error) {
      if (error?.code !== "ENOENT" && error?.code !== "ENOTDIR") {
        process.stderr.write(`visual conformance server error: ${error instanceof Error ? error.message : String(error)}\n`);
      }
      response.writeHead(404).end("Not found");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

function serverOrigin(server) {
  const address = server.address();
  assert(address && typeof address === "object");
  return `http://127.0.0.1:${address.port}/`;
}

async function closeServer(server) {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

async function launchBrowser(executable, browserConfig) {
  const profile = await mkdtemp(path.join(os.tmpdir(), "myelin-visual-"));
  const process = spawn(executable, [
    "--headless=new",
    "--enable-automation",
    "--remote-debugging-port=0",
    `--user-data-dir=${profile}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--disable-features=Translate,OptimizationHints,MediaRouter",
    "--metrics-recording-only",
    "--force-color-profile=srgb",
    "--lang=en-US",
    "--enable-webgl",
    "--enable-unsafe-webgpu",
    "--enable-unsafe-swiftshader",
    "--use-gl=angle",
    "--use-angle=swiftshader-webgl",
    "--hide-scrollbars",
    "about:blank",
  ], {
    env: { ...globalThis.process.env, TZ: browserConfig.browser.timezone, LANG: "en_US.UTF-8" },
    stdio: "ignore",
  });
  try {
    const cdp = await openCdp(profile);
    await Promise.all(["Page.enable", "Runtime.enable", "DOM.enable", "CSS.enable", "Accessibility.enable"]
      .map((method) => cdp.send(method)));
    return { process, profile, cdp, identity: await browserIdentity(cdp, executable) };
  } catch (error) {
    process.kill("SIGTERM");
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    throw error;
  }
}

async function launchBrowserPair(executable, browserConfig, includeSecondary) {
  const primary = await launchBrowser(executable, browserConfig);
  if (!includeSecondary) return { primary, secondary: null };
  try {
    return { primary, secondary: await launchBrowser(executable, browserConfig) };
  } catch (error) {
    await closeBrowser(primary);
    throw error;
  }
}

async function closeBrowser(browser) {
  browser.cdp.close();
  browser.process.kill("SIGTERM");
  await new Promise((resolve) => browser.process.once("exit", resolve));
  await rm(browser.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

async function openCdp(profile) {
  const portFile = path.join(profile, "DevToolsActivePort");
  let port;
  for (let attempt = 0; attempt < 200; attempt += 1) {
    try {
      port = Number((await readFile(portFile, "utf8")).split("\n")[0]);
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }

  }
  assert(Number.isInteger(port), "Chrome DevTools port was not created.");
  const target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" }).then((response) => response.json());
  return connect(target.webSocketDebuggerUrl);
}

async function waitForDocument(cdp) {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    try {
      if (await cdp.evaluate("document.readyState === 'complete'")) return;
    } catch {
      // The execution context is replaced while navigation commits.
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("Timed out waiting for document readiness.");
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(String(event.data));
    if (message.id) {
      const request = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) request?.reject(new Error(message.error.message));
      else request?.resolve(message.result);
      return;
    }
    const listener = listeners.get(message.method)?.shift();
    listener?.(message.params);
  });
  return {
    send(method, params = {}) {
      const requestId = ++id;
      socket.send(JSON.stringify({ id: requestId, method, params }));
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(requestId);
          reject(new Error(`CDP ${method} timed out after 180 seconds.`));
        }, 180_000);
        pending.set(requestId, {
          resolve(value) {
            clearTimeout(timer);
            resolve(value);
          },
          reject(error) {
            clearTimeout(timer);
            reject(error);
          },
        });
      });
    },
    event(method) {
      return new Promise((resolve) => {
        const queue = listeners.get(method) ?? [];
        queue.push(resolve);
        listeners.set(method, queue);
      });
    },
    async evaluate(expression, awaitPromise = false) {
      const result = await this.send("Runtime.evaluate", { expression, awaitPromise, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    },
    close() {
      socket.close();
    },
  };
}

async function digestDirectory(directory, excluded = []) {
  const hash = createHash("sha256");
  async function visit(current, relative = "") {
    for (const entry of (await readdir(current, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const childRelative = path.join(relative, entry.name);
      if (excluded.some((prefix) => childRelative === prefix || childRelative.startsWith(`${prefix}${path.sep}`))) continue;
      const child = path.join(current, entry.name);
      hash.update(childRelative);
      if (entry.isDirectory()) await visit(child, childRelative);
      else hash.update(await readFile(child));
    }
  }
  await visit(directory);
  return hash.digest("hex");
}

function sha(value) {
  return createHash("sha256").update(value).digest("hex");
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

async function processOutput(executable, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { output += chunk; });
    child.once("error", reject);
    child.once("exit", (code) => code === 0 ? resolve(output.trim()) : reject(new Error(output.trim())));
  });
}
