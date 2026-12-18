import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { access, readFile, readdir, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { performanceProfile, selectRendererSupport } from "../src/render/policy.js";
import { compareFocusSnapshots } from "../scripts/focus-certification.mjs";
import { projectSemanticText } from "../scripts/semantic-text.mjs";
import { Window } from "happy-dom";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

test("renderer selection is progressive and motion-aware", () => {
  assert.equal(selectRendererSupport({ hasWebGPU: true, hasWebGL: true }), "webgpu");
  assert.equal(selectRendererSupport({ hasWebGPU: false, hasWebGL: true }), "webgl");
  assert.equal(selectRendererSupport({ hasWebGPU: false, hasWebGL: false }), "static");
  assert.equal(selectRendererSupport({ hasWebGPU: true, reducedMotion: true }), "static");
  assert.equal(selectRendererSupport({ hasWebGPU: true, saveData: true }), "static");
  assert.equal(selectRendererSupport({ hasWebGPU: true, lowPower: true }), "static");
  assert.equal(selectRendererSupport({ hasWebGPU: true, hasWebGL: true, forced: "css" }), "static");
  assert.equal(selectRendererSupport({ hasWebGPU: true, hasWebGL: true, forced: "webgl" }), "webgl");
  assert.equal(selectRendererSupport({ hasWebGPU: true, hasWebGL: true, forced: "webgpu" }), "webgpu");
});

test("mobile performance profile caps DPR and frame rate", () => {
  assert.deepEqual(performanceProfile({ width: 390, height: 844, devicePixelRatio: 3, coarsePointer: true }), {
    dpr: 1.35,
    frameInterval: 1000 / 30,
    mobile: true,
  });
  assert.equal(performanceProfile({ width: 1440, height: 900, devicePixelRatio: 3 }).dpr, 1.8);
});

test("small-screen CSS prevents page overflow and touch hover shifts", async () => {
  const css = await readFile(path.join(root, "site/src/styles.css"), "utf8");
  assert.match(css, /html \{[^}]*overflow-x: hidden/);
  assert.match(css, /main \{[^}]*overflow-x: hidden/);
  assert.match(css, /@media \(hover: none\), \(pointer: coarse\)/);
  assert.match(css, /\.path-list li:hover \{ padding-inline: 0; background: transparent; \}/);
  assert.match(css, /\.button \{[^}]*width: auto/);
  assert.match(css, /\.hero-actions \.button, \.try-actions \.button \{ width: 100%/);
  assert.match(css, /\.site-header nav \{ display: none; \}/);
  assert.match(css, /\.code-window pre \{[^}]*white-space: pre-wrap/);
});

test("critical semantic and accessibility markup is present", async () => {
  const html = await readFile(path.join(root, "site/src/index.html"), "utf8");
  for (const fragment of [
    '<main id="main">',
    'class="skip-link"',
    '<header class="site-header">',
    '<link rel="icon" href="./assets/myelin-icon.svg"',
    'aria-live="polite"',
    'role="tablist"',
    'aria-selected="true"',
    'prefers-reduced-motion',
  ]) {
    if (fragment === "prefers-reduced-motion") {
      const css = await readFile(path.join(root, "site/src/styles.css"), "utf8");
      assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
    } else {
      assert.ok(html.includes(fragment), `missing ${fragment}`);
    }
  }
  assert.doesNotMatch(html, /<header class="site-header"[^>]*data-reveal/);
});

test("official wordmark typography and semantic companion stay aligned", async () => {
  const html = await readFile(path.join(root, "site/src/index.html"), "utf8");
  const css = await readFile(path.join(root, "site/src/styles.css"), "utf8");
  const myelin = await readFile(path.join(root, "site/app.myl"), "utf8");

  assert.match(css, /\.brand \{[^}]*font-family: var\(--sans\)/);
  assert.equal((html.match(/class="brand"/g) ?? []).length, 2);
  assert.ok(html.includes('class="dogfood-section"'));
  assert.ok(html.includes('href="https://github.com/BranonConor/myelin/tree/main/site/src"'));
  assert.ok(html.includes('href="./myelin-reference/"'));
  assert.ok(html.includes('class="compile-output"'));
  assert.ok(html.indexOf('class="dogfood-section"') < html.indexOf('class="try-section"'));
  assert.ok(html.indexOf('class="try-section"') < html.indexOf('class="status-section section-shell"'));
  assert.ok(html.includes("07 / CURRENT BOUNDARY"));
  assert.ok(html.includes("09 / TODAY"));
  assert.doesNotMatch(html, /not yet a production 1\.0 release/);
  assert.doesNotMatch(myelin, /not yet a production 1\.0 release/);
  for (const artifact of ["index.html", "styles.css", "app.js", "myelin.manifest.json"]) {
    assert.ok(html.includes(`<b>${artifact}</b>`), `compile output is missing ${artifact}`);
  }
  assert.match(css, /\.source-workspace > pre \{[^}]*\/1\.85 var\(--mono\)/);
  assert.match(css, /\.source-line \{[^}]*line-height: 1\.35/);
  const showcaseStart = html.indexOf('class="code-window source-workspace"');
  const showcaseText = html
    .slice(showcaseStart, html.indexOf("</section>", showcaseStart))
    .replace(/<[^>]+>/g, "");
  for (const source of [
    'heading companionTitle "This is a semantic companion, not the production site." level 2',
    'text companionIntro "The deployed site is hand-authored under site/src. site/app.myl compiles a separate bounded reference that exposes current language gaps honestly."',
  ]) {
    assert.ok(myelin.includes(source), `site/app.myl is missing ${source}`);
    assert.ok(showcaseText.includes(source), `source showcase is missing ${source}`);
  }
});

test("code surfaces share the canonical Myelin presentation", async () => {
  const html = await readFile(path.join(root, "site/src/index.html"), "utf8");
  const css = await readFile(path.join(root, "site/src/styles.css"), "utf8");

  assert.equal((html.match(/class="code-window/g) ?? []).length, 3);
  assert.ok(html.includes('class="code-window review-console"'));
  assert.ok(html.includes('class="code-window source-workspace"'));
  assert.ok(html.includes("Current implemented syntax"));
  assert.match(css, /\.review-console \{[^}]*width: var\(--page\)/);
  assert.match(css, /\.source-workspace > pre \{[^}]*color: #a7a7af/);
  assert.match(css, /\.diff \{[^}]*\/1\.85 var\(--mono\)/);
  assert.match(css, /\.kw, \.strict-token \{ color: var\(--paper\); \}/);
});

test("plain-language architecture and truthful approval status are visible", async () => {
  const html = await readFile(path.join(root, "site/src/index.html"), "utf8");
  const myelin = await readFile(path.join(root, "site/app.myl"), "utf8");

  for (const phrase of [
    "Product source",
    "Integration definition",
    "Trusted project setup",
    "one-time boundary work",
    "V2 supports signed approval and exact build binding",
    "no framework runtime required",
    "Portable output.",
    "This site is not",
    "Myelin Compiles Myelin",
    "/myelin-compiled/",
  ]) {
    assert.ok(html.includes(phrase), `site is missing ${phrase}`);
  }
  assert.ok(myelin.includes("section layers"));
  assert.doesNotMatch(html, /compile approved source/i);
});

test("logo layers have exactly equal visible thickness", async () => {
  const expectedWidths = new Map([
    ["myelin-icon.svg", [55, 45, 35, 25, 15, 5]],
    ["myelin-lockup.svg", [55, 45, 35, 25, 15, 5]],
    ["myelin-icon-white.svg", [54, 42, 30, 18, 6]],
    ["favicon.svg", [27, 21, 15, 9, 3]],
  ]);
  for (const [asset, expected] of expectedWidths) {
    const svg = await readFile(path.join(root, "brand/assets", asset), "utf8");
    const widths = [...svg.matchAll(/<path d="M(?:8 54|4 28)[^"]+"[^>]+stroke-width="(\d+)"/g)]
      .map((match) => Number(match[1]));
    assert.deepEqual(widths, expected, asset);
    const thickness = expected.at(-1);
    for (let index = 0; index < widths.length - 1; index += 1) {
      assert.equal((widths[index] - widths[index + 1]) / 2, thickness, `${asset} layer ${index + 1}`);
    }
  }
});

test("renderer lifecycle releases GPU and observers", async () => {
  const main = await readFile(path.join(root, "site/src/main.js"), "utf8");
  const renderer = await readFile(path.join(root, "site/compiled/presentation/contour.mjs"), "utf8");
  assert.match(main, /visibilitychange/);
  assert.match(main, /pagehide/);
  assert.match(main, /observer\.disconnect/);
  assert.match(main, /renderer\?\.destroy/);
  assert.doesNotMatch(main, /heroObserver/);
  assert.match(renderer, /deleteProgram/);
  assert.match(renderer, /device\.destroy/);
});

test("animated contour field keeps visible organic motion", async () => {
  const renderer = await readFile(path.join(root, "site/compiled/presentation/contour.mjs"), "utf8");
  const css = await readFile(path.join(root, "site/src/styles.css"), "utf8");
  const main = await readFile(path.join(root, "site/src/main.js"), "utf8");
  assert.match(renderer, /time \* \.55/);
  assert.match(renderer, /time \* \.14/);
  assert.match(renderer, /q\.x - q\.y|p\.x - p\.y/);
  assert.match(css, /@keyframes contour-drift/);
  assert.match(css, /animation: contour-drift 4\.8s/);
  assert.match(css, /\.gpu-active \.contour-fallback \{ opacity: 0; animation: none; \}/);
  assert.match(css, /\.contour-paused \.contour-fallback \{ animation: none; \}/);
  assert.match(css, /\.motion-enabled \.contour-fallback \{ animation: contour-drift 4\.8s/);
  assert.match(main, /classList\.toggle\("contour-paused", constrained\)/);
  assert.match(main, /localStorage\.getItem\("myelin-motion"\)/);
  assert.match(main, /reducedMotion: reducedMotion\.matches && !forcedMotion/);
  assert.match(main, /saveData: false/);
  assert.doesNotMatch(main, /getBattery|saveData\)/);
});

async function digestDirectory(directory) {
  const files = [];
  async function visit(current) {
    for (const entry of (await readdir(current, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const absolute = path.join(current, entry.name);
      if (entry.isDirectory()) await visit(absolute);
      else files.push(path.relative(directory, absolute), await readFile(absolute));
    }
  }
  await visit(directory);
  const hash = createHash("sha256");
  for (const value of files) hash.update(value);
  return hash.digest("hex");
}

test("production build is byte-stable and includes semantic companion output", async () => {
  const command = [path.join(root, "site/scripts/build.mjs")];
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = spawnSync(process.execPath, command, { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const digest = await digestDirectory(path.join(root, "site/dist"));
    if (attempt === 0) globalThis.firstDigest = digest;
    else assert.equal(digest, globalThis.firstDigest);
  }
  const manifest = JSON.parse(await readFile(path.join(root, "site/dist/myelin-reference/myelin.manifest.json"), "utf8"));
  assert.equal(manifest.generatedBy, "myelin");
  assert.equal(manifest.target, "marketing-semantic-reference");
  await access(path.join(root, "site/dist/.nojekyll"));
});

test("production assets resolve from the repository Pages subpath", async () => {
  const result = spawnSync(process.execPath, [path.join(root, "site/scripts/build.mjs")], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);

  const out = path.join(root, "site/dist");
  for (const documentPath of ["index.html", "myelin-reference/index.html", "myelin-compiled/index.html"]) {
    const html = await readFile(path.join(out, documentPath), "utf8");
    const documentUrl = new URL(documentPath, "https://branonconor.github.io/myelin/");
    const localReferences = [...html.matchAll(/\b(?:href|src)="([^"]+)"/g)]
      .map((match) => match[1])
      .filter((value) => !value.startsWith("#") && !/^[a-z]+:/i.test(value));

    for (const reference of localReferences) {
      const deployed = new URL(reference, documentUrl);
      assert.ok(deployed.pathname.startsWith("/myelin/"), `${reference} escapes the Pages repository subpath`);
      const artifactPath = path.resolve(out, deployed.pathname.slice("/myelin/".length));
      assert.ok(artifactPath === out || artifactPath.startsWith(`${out}${path.sep}`), `${reference} escapes site/dist`);
      await access(deployed.pathname.endsWith("/") ? path.join(artifactPath, "index.html") : artifactPath);
    }
  }

  const main = await readFile(path.join(out, "main.js"), "utf8");
  for (const [, moduleReference] of main.matchAll(/import\("([^"]+)"\)/g)) {
    const deployed = new URL(moduleReference, "https://branonconor.github.io/myelin/main.js");
    assert.ok(deployed.pathname.startsWith("/myelin/render/"));
    await access(path.join(out, deployed.pathname.slice("/myelin/".length)));
  }
});

test("compiled candidate is built under an enforced no-read policy for handcrafted sources", async () => {
  const forbidden = ["index.html", "styles.css", "main.js"].map((file) => path.join(root, "site/src", file));
  const originals = await Promise.all(forbidden.map((file) => readFile(file)));
  const runBuild = () => spawnSync(process.execPath, [path.join(root, "site/scripts/build-compiled.mjs")], {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      MYELIN_COMPILED_TEMPLATE: originals[0].toString("base64"),
      MYELIN_COMPILED_STYLES: originals[1].toString("base64"),
      MYELIN_COMPILED_SCRIPT: originals[2].toString("base64"),
    },
  });
  const baseline = runBuild();
  assert.equal(baseline.status, 0, baseline.stderr || baseline.stdout);
  assert.match(baseline.stdout, /cannot read site\/src/);
  const baselineDigest = await digestDirectory(path.join(root, "site/dist/myelin-compiled"));

  try {
    await Promise.all(forbidden.map((file, index) =>
      writeFile(file, `adversarial handcrafted production artifact ${index} ${"x".repeat(4096 + index)}`)));
    const adversarial = runBuild();
    assert.equal(adversarial.status, 0, adversarial.stderr || adversarial.stdout);
    assert.equal(await digestDirectory(path.join(root, "site/dist/myelin-compiled")), baselineDigest);
  } finally {
    await Promise.all(forbidden.map((file, index) => writeFile(file, originals[index])));
  }

  const sourceMap = JSON.parse(await readFile(path.join(root, "site/dist/myelin-compiled/myelin.sources.json"), "utf8"));
  assert.deepEqual(sourceMap.modules.map(({ path: modulePath }) => modulePath).sort(), ["app.myl", "components.myl"]);
});

test("compiled candidate inventory is complete and honestly blocks replacement", async () => {
  const inventory = JSON.parse(await readFile(path.join(root, "site/parity/inventory.json"), "utf8"));
  assert.deepEqual(inventory.viewports, [320, 375, 390, 768, 1024, 1440]);
  const items = inventory.categories.flatMap(({ items }) => items);
  assert.equal(items.length, inventory.summary.total);
  for (const status of ["exact", "substantial", "gap"]) {
    assert.equal(items.filter((item) => item.status === status).length, inventory.summary[status]);
  }
  assert.equal(inventory.summary.replacementReady, false);
  assert.ok(inventory.orderedGaps.length >= 1);
  assert.equal(inventory.visualConformance.profile, "myelin-web-visual-conformance/1");
  assert.equal(inventory.visualConformance.finalFullMatrix.passed, 300);
  assert.equal(inventory.visualConformance.finalFullMatrix.failed, 0);
  assert.equal(inventory.visualConformance.finalFullMatrix.regionPassed, 288);
  assert.equal(inventory.visualConformance.finalFullMatrix.regionFailed, 0);
  assert.equal(inventory.visualConformance.finalFullMatrix.focusPassed, 12);
  assert.equal(inventory.visualConformance.finalFullMatrix.focusFailed, 0);
  assert.equal(inventory.visualConformance.finalFullMatrix.contentPassed, 288);
  assert.equal(inventory.visualConformance.finalFullMatrix.accessibilityPassed, 288);
  assert.equal(inventory.visualConformance.finalFullMatrix.semanticStructurePassed, 288);
  assert.equal(inventory.visualConformance.finalFullMatrix.linksPassed, 288);
  const report = JSON.parse(await readFile(path.join(root, "site/parity/visual-report.json"), "utf8"));
  assert.equal(report.summary.replacementReady, true);
  assert.deepEqual(report.failures, []);
  assert.equal(report.summary.passed, inventory.visualConformance.finalFullMatrix.passed);
  assert.equal(report.maxima.pixelMismatchRatio, inventory.visualConformance.finalFullMatrix.pixelMismatchRatioMax);
  assert.equal(report.maxima.pixelMeanAbsoluteError, inventory.visualConformance.finalFullMatrix.pixelMeanAbsoluteErrorMax);
  assert.equal(report.maxima.lumaSimilarityMin, inventory.visualConformance.finalFullMatrix.lumaSimilarityMin);
  assert.ok(items.some(({ id, status }) => id === "pixel-parity" && status === "exact"));
  assert.ok(items.some(({ id, status }) => id === "clipboard" && status === "exact"));
  assert.equal(inventory.summary.clipboardContractVerified, true);
  assert.equal(inventory.summary.independentAcceptance, "pending");
  assert.equal(inventory.summary.routeReplacementApproved, false);
  for (const id of ["reusable-headings", "reusable-actions"]) {
    assert.equal(items.find(item => item.id === id).status, "gap", "inline duplication is not component reuse");
  }
  const layoutDiff = JSON.parse(await readFile(path.join(root, "site/parity/visual-layout-diff.json"), "utf8"));
  assert.equal(layoutDiff.summary.cases, 288);
  assert.ok(layoutDiff.summary.rootCauses.length > 0);
  assert.deepEqual(
    layoutDiff.summary.rootCauseOrder,
    layoutDiff.summary.rootCauses.map(({ id }) => id),
  );
  assert.ok(!layoutDiff.summary.rootCauseOrder.includes("font-family-and-metrics"));
  assert.ok(!layoutDiff.summary.rootCauseOrder.includes("typography-drift"));
  assert.ok(!layoutDiff.summary.rootCauseOrder.includes("border-geometry-drift"));
  const candidateHtml = await readFile(path.join(root, "site/dist/myelin-compiled/index.html"), "utf8");
  const candidateCss = await readFile(path.join(root, "site/dist/myelin-compiled/styles.css"), "utf8");
  assert.match(candidateHtml, /http-equiv="Content-Security-Policy"/);
  assert.match(candidateHtml, /connect-src 'none'/);
  assert.match(candidateHtml, /script-src 'self' blob:/);
  assert.match(candidateHtml, /<div id="myelin-app" data-myelin-root tabindex="-1" data-myelin-prerender="myelin-prerender\/1"/);
  assert.match(candidateHtml, /<main [^>]*id="main"/);
  assert.match(candidateHtml, /<section [^>]*id="top"/);
  assert.match(candidateHtml, /id="hero-actions"[^>]*data-reveal="viewport"/);
  const manifest = JSON.parse(await readFile(path.join(root, "site/dist/myelin-compiled/myelin.manifest.json"), "utf8"));
  assert.equal(manifest.semantics.prerender.noJavaScript, "authored-static-projection-with-hidden-content");
  assert.deepEqual(manifest.semantics.prerender.staticProjection.hiddenElements, ["generated-panel"]);
  assert.match(candidateHtml, /<footer [^>]*id="site-footer"/);
  assert.match(candidateCss, /\[data-myelin-kind="screen"\] \{[^}]*overflow-x: hidden/);
  assert.match(candidateCss, /\[data-role="code-window"\] pre,[^{]+\{[^}]*white-space: pre;[^}]*overflow-wrap: normal/);
  assert.match(candidateCss, /@media \(max-width: 560px\)[\s\S]*\[data-role="code-window"\] pre \{[^}]*white-space: pre-wrap;[^}]*overflow-wrap: anywhere/);
  assert.ok(items.some(({ id, status }) => id === "initial-html-semantics" && status === "exact"));
  assert.ok(items.some(({ id, status }) => id === "webgpu-webgl" && status === "exact"));
  const attachments = JSON.parse(await readFile(path.join(root, "site/dist/myelin-compiled/myelin.attachments.json"), "utf8"));
  assert.equal(attachments.isolation, "dedicated-module-worker-offscreen-canvas");
  assert.deepEqual(attachments.entries[0].contract.fallback, ["webgpu", "webgl", "css"]);
  assert.equal(attachments.entries[0].contract.accessibility, "hidden");
  assert.match(attachments.entries[0].implementation.integrity, /^sha256-/);
  const assets = JSON.parse(await readFile(path.join(root, "site/dist/myelin-compiled/myelin.assets.json"), "utf8"));
  assert.equal(assets.favicon, "favicon");
  assert.equal(assets.entries["myelin-icon"].mediaType, "image/svg+xml");
  assert.deepEqual(assets.entries["myelin-icon"].dimensions, { width: 64, height: 64 });
  assert.equal(assets.entries["myelin-icon"].references.length, 4);
  assert.match(assets.entries["myelin-icon"].emittedFile, /^assets\/myelin-icon-[0-9a-f]{16}\.svg$/u);
  const sourceMap = JSON.parse(await readFile(path.join(root, "site/dist/myelin-compiled/myelin.sources.json"), "utf8"));
  const mappedSources = new Set();
  const collect = (nodes) => {
    for (const node of nodes) {
      mappedSources.add(node.generatedEntityId);
      collect(node.children ?? []);
      for (const slot of node.slots ?? []) collect(slot.children ?? []);
    }
  };
  for (const module of sourceMap.modules) {
    collect(module.structure);
    for (const component of module.components) collect(component.structure);
  }
  const staticWindow = new Window();
  staticWindow.document.write(candidateHtml);
  const owned = [...staticWindow.document.querySelectorAll("[data-myelin-source]")];
  assert.ok(owned.length > 100);
  assert.ok(owned.every((node) => mappedSources.has(node.dataset.myelinSource)));
  assert.ok(owned.every((node) => node.hasAttribute("data-myelin-instance")));
  const ownershipPairs = owned.map((node) => `${node.dataset.myelinInstance}\u0000${node.dataset.myelinSource}`);
  assert.equal(new Set(ownershipPairs).size, ownershipPairs.length);
  staticWindow.close();
  for (const category of [
    "content-semantics",
    "editorial-components",
    "interactions",
    "presentation-responsive",
    "accessibility-lifecycle",
    "renderer-build",
  ]) {
    assert.ok(inventory.categories.some(({ id }) => id === category), `missing ${category}`);
  }
});

test("visual conformance baseline is oracle-only, explicit, and complete", async () => {
  const [configBytes, baselineBytes, script, focusCapture, certifier] = await Promise.all([
    readFile(path.join(root, "site/parity/visual-conformance.json")),
    readFile(path.join(root, "site/parity/visual-baseline.json")),
    readFile(path.join(root, "site/scripts/visual-conformance.mjs"), "utf8"),
    readFile(path.join(root, "site/scripts/focus-capture.mjs"), "utf8"),
    readFile(path.join(root, "site/scripts/visual-certify.mjs"), "utf8"),
  ]);
  const config = JSON.parse(configBytes);
  const baseline = JSON.parse(baselineBytes);
  assert.equal(config.profile, "myelin-web-visual-conformance/1");
  assert.deepEqual(config.viewports.map(({ width }) => width), [320, 375, 390, 768, 1024, 1440]);
  assert.deepEqual(config.modes.map(({ id }) => id), ["css", "reduced", "static", "webgl-contract"]);
  assert.equal(baseline.configDigest, createHash("sha256").update(configBytes).digest("hex"));
  assert.equal(baseline.evidence.length, config.viewports.length * config.modes.length * config.regions.length);
  assert.equal(new Set(baseline.evidence.map(({ id }) => id)).size, baseline.evidence.length);
  assert.ok(baseline.evidence.every(({ oracle, oracleDigest, candidate }) =>
    oracle && /^[a-f0-9]{64}$/u.test(oracleDigest) && candidate === undefined));
  assert.ok(baselineBytes.byteLength <= config.thresholds.maxArtifactBytes);
  assert.equal(config.thresholds.borderGeometryMaxPx, 2);
  assert.equal(config.modes.find(({ id }) => id === "webgl-contract").attachmentRequired, true);
  assert.match(script, /MYELIN_APPROVE_VISUAL_BASELINE/);
  assert.match(script, /Certification must cover the full viewport matrix/);
  assert.match(script, /frame-src 'none'; frame-ancestors 'none'/);
  assert.match(script, /const captureBrowsers = await launchBrowserPair/);
  assert.match(script, /async function launchBrowserPair/);
  assert.match(script, /Accessibility\.queryAXTree/);
  assert.match(script, /Runtime\.releaseObject/);
  assert.doesNotMatch(script, /Accessibility\.getFullAXTree/);
  assert.match(focusCapture, /Input\.dispatchKeyEvent/);
  assert.match(focusCapture, /const native = await snapshot\(\)/);
  assert.match(focusCapture, /scrollIntoView/);
  assert.match(focusCapture, /clippingAncestors/);
  assert.match(focusCapture, /ringCoverage/);
  assert.match(focusCapture, /paintVisible/);
  assert.match(script, /compareFocusSnapshots/);
  assert.match(script, /focusEvidence/);
  assert.doesNotMatch(script, /element\.focus\(\)/);
  assert.match(script, /myelin-web-semantic-diff\/1/);
  assert.match(script, /groupedBy: \["viewport", "mode", "region"\]/);
  assert.match(script, /linkProjection/);
  assert.match(script, /candidateBuildDigest/);
  assert.match(script, /attachment-lifecycle/);
  assert.match(script, /myelin-visual-harness\/1/);
  assert.match(script, /assetEvidence/);
  assert.match(script, /assets: descendants\.filter/);
  assert.match(script, /compareAssets\(oracle\.snapshot\.assets, candidate\.snapshot\.assets/);
  assert.match(script, /stable-frame/);
  assert.match(script, /paintedPixels/);
  assert.match(script, /frameDigest/);
  assert.match(script, /failures: failures\.map/);
  assert.doesNotMatch(script, /failures\.slice\(\s*0\s*,/u);
  assert.match(certifier, /git", \["worktree", "add", "--detach"/);
  assert.match(certifier, /npm", \["ci", "--quiet"/);
  assert.match(certifier, /npm", \["pack", "--json", "--silent"/);
  assert.match(certifier, /MYELIN_COMPILER_PACKAGE_ROOT/);
  assert.match(certifier, /semantic-diff\.json/);
  assert.match(certifier, /Visual certification requires a clean checkout/);
  assert.match(script, /candidate !== directory && !candidate\.startsWith/);
  assert.match(script, /Visual report name must be a safe parity artifact basename/);
  assert.match(script, /Page did not stabilize required selectors/);
  assert.match(script, /CDP \$\{method\} timed out after 180 seconds/);
  assert.match(focusCapture, /CSS\.createStyleSheet/);
  assert.doesNotMatch(focusCapture, /document\.createElement\("style"\)/);
  assert.doesNotMatch(script, /site\/src\/(?:index\.html|styles\.css|main\.js)/);
});

test("focus certification rejects clipping, style, order, state, and lifecycle false positives", () => {
  const snapshot = {
    keyboard: {
      steps: 2,
      sequence: [
        { tag: "a", role: "", type: "" },
        { tag: "button", role: "tab", type: "button" },
      ],
    },
    native: {
      visible: true,
      rect: { x: 120, y: 240, width: 180, height: 54 },
      scroll: { x: 0, y: 100, targetX: 120, targetY: 240 },
      clipped: false,
      ringCoverage: 1,
      ringCoverageKnown: true,
      ringSegments: [{ x: -7, y: -7, width: 194, height: 2 }],
      ringVisibleLengths: [194, 80, 194, 80],
      ringSpatialRuns: [],
    },
    before: {
      visible: true,
      rect: { x: 120, y: 240, width: 180, height: 54 },
      outline: { color: "rgb(245, 245, 242)", style: "solid", width: "2px", offset: "5px" },
      surface: "rgb(8, 8, 10)",
      clipped: false,
      ringCoverage: 1,
      ringCoverageKnown: true,
      ringSegments: [{ x: -7, y: -7, width: 194, height: 2 }],
      ringVisibleLengths: [194, 80, 194, 80],
      ringSpatialRuns: [],
      state: { selected: "true", pressed: null, expanded: null, current: null, tabIndex: 0 },
    },
    pressed: { tested: true, active: true },
    after: {
      current: true,
      active: true,
      visible: true,
      rect: { x: 120, y: 240, width: 180, height: 54 },
      outline: { color: "rgb(245, 245, 242)", style: "solid", width: "2px", offset: "5px" },
      surface: "rgb(8, 8, 10)",
      clipped: false,
      ringCoverage: 1,
      ringCoverageKnown: true,
      ringSegments: [{ x: -7, y: -7, width: 194, height: 2 }],
      ringVisibleLengths: [194, 80, 194, 80],
      ringSpatialRuns: [],
      state: { selected: "true", pressed: null, expanded: null, current: null, tabIndex: 0 },
    },
  };
  const thresholds = { focusGeometryMaxPx: 2, colorChannelMax: 2 };
  assert.equal(compareFocusSnapshots(snapshot, structuredClone(snapshot), thresholds).pass, true);

  const equivalentSurface = structuredClone(snapshot);
  snapshot.before.surface = "rgba(17, 17, 20, 0.8)";
  equivalentSurface.before.surface = "color(srgb 0.0666667 0.0666667 0.0784314 / 0.8)";
  assert.equal(compareFocusSnapshots(snapshot, equivalentSurface, thresholds).pass, true);

  const changedSurface = structuredClone(equivalentSurface);
  changedSurface.before.surface = "color(srgb 0.1 0.0666667 0.0784314 / 0.8)";
  assert.deepEqual(compareFocusSnapshots(snapshot, changedSurface, thresholds).failures, ["focus-surface"]);

  const clipped = structuredClone(snapshot);
  clipped.before.clipped = true;
  assert.deepEqual(compareFocusSnapshots(snapshot, clipped, thresholds).failures, ["focus-clipping"]);

  const partialClipping = structuredClone(snapshot);
  partialClipping.before.clipped = true;
  partialClipping.before.ringCoverage = 0.75;
  partialClipping.before.ringSegments = [{ x: 0, y: 0, width: 100, height: 2 }];
  partialClipping.before.ringVisibleLengths = [100, 40, 100, 40];
  const fullClipping = structuredClone(partialClipping);
  fullClipping.before.ringCoverage = 0;
  fullClipping.before.ringSegments = [{ x: 0, y: 0, width: 0, height: 0 }];
  fullClipping.before.ringVisibleLengths = [0, 0, 0, 0];
  assert.deepEqual(compareFocusSnapshots(partialClipping, fullClipping, thresholds).failures, ["focus-clipping"]);

  const roundedClipping = structuredClone(partialClipping);
  roundedClipping.before.ringCoverage = 0.7;
  roundedClipping.before.ringVisibleLengths = [90, 35, 90, 35];
  assert.deepEqual(compareFocusSnapshots(partialClipping, roundedClipping, thresholds).failures, ["focus-clipping"]);

  const sliverClipping = structuredClone(partialClipping);
  sliverClipping.before.ringCoverage = 0;
  sliverClipping.before.ringSegments = [{ x: 0, y: 0, width: 0, height: 0 }];
  sliverClipping.before.ringVisibleLengths = [0, 0, 0, 0];
  partialClipping.before.ringCoverage = 0.00142;
  partialClipping.before.ringSegments = [{ x: 0, y: 0, width: 1, height: 1 }];
  partialClipping.before.ringVisibleLengths = [0.5, 0, 0, 0];
  assert.deepEqual(compareFocusSnapshots(partialClipping, sliverClipping, thresholds).failures, ["focus-clipping"]);
  assert.deepEqual(compareFocusSnapshots(sliverClipping, partialClipping, thresholds).failures, ["focus-clipping"]);

  const missingRingEvidence = structuredClone(snapshot);
  delete missingRingEvidence.before.ringVisibleLengths;
  assert.deepEqual(compareFocusSnapshots(snapshot, missingRingEvidence, thresholds).failures, ["focus-clipping"]);

  const spatialRoundedClip = structuredClone(snapshot);
  spatialRoundedClip.before.ringSpatialRuns = [{ x: 20, y: 0, width: 120, height: 0.5 }];
  const relocatedRoundedClip = structuredClone(spatialRoundedClip);
  relocatedRoundedClip.before.ringSpatialRuns = [{ x: 0, y: 0, width: 120, height: 0.5 }];
  assert.deepEqual(compareFocusSnapshots(spatialRoundedClip, relocatedRoundedClip, thresholds).failures, ["focus-clipping"]);

  const missingSpatialEvidence = structuredClone(snapshot);
  delete missingSpatialEvidence.before.ringSpatialRuns;
  assert.deepEqual(compareFocusSnapshots(snapshot, missingSpatialEvidence, thresholds).failures, ["focus-clipping"]);

  const unsupportedClipping = structuredClone(partialClipping);
  unsupportedClipping.before.ringCoverageKnown = false;
  unsupportedClipping.before.ringCoverage = null;
  assert.deepEqual(compareFocusSnapshots(partialClipping, unsupportedClipping, thresholds).failures, ["focus-clipping"]);

  const outline = structuredClone(snapshot);
  outline.before.outline.offset = "8px";
  assert.deepEqual(compareFocusSnapshots(snapshot, outline, thresholds).failures, ["focus-outline"]);

  const order = structuredClone(snapshot);
  order.keyboard.sequence.reverse();
  assert.deepEqual(compareFocusSnapshots(snapshot, order, thresholds).failures, ["focus-keyboard-order"]);

  const state = structuredClone(snapshot);
  state.before.state.selected = "false";
  assert.deepEqual(compareFocusSnapshots(snapshot, state, thresholds).failures, ["focus-state"]);

  const stale = structuredClone(snapshot);
  stale.after.current = false;
  assert.deepEqual(compareFocusSnapshots(snapshot, stale, thresholds).failures, ["focus-lifecycle"]);

  const postAppearance = structuredClone(snapshot);
  postAppearance.after.visible = false;
  postAppearance.after.outline.style = "none";
  assert.deepEqual(
    compareFocusSnapshots(snapshot, postAppearance, thresholds).failures,
    ["focus-post-visibility", "focus-post-outline"],
  );
});

test("semantic text projection preserves meaningful code whitespace", () => {
  const window = new Window();
  window.document.write(`<main id="subject">
    <p>Ordinary   product
      copy</p>
    <pre id="literal"><code>action save
  set status = "ready"</code></pre>
    <pre id="breaks"><code>action save<br>  set status = "ready"</code></pre>
  </main>`);
  try {
    assert.equal(projectSemanticText(window.document.querySelector("p")), "Ordinary product copy");
    assert.equal(
      projectSemanticText(window.document.querySelector("#literal")),
      'action save\n  set status = "ready"',
    );
    assert.equal(
      projectSemanticText(window.document.querySelector("#breaks")),
      projectSemanticText(window.document.querySelector("#literal")),
    );
    assert.notEqual(
      projectSemanticText(window.document.querySelector("#literal")),
      projectSemanticText(window.document.querySelector("#literal")).replace("  set", " set"),
    );
  } finally {
    window.close();
  }
});

test("visual certification rejects diagnostic viewport and mode subsets", () => {
  for (const [name, value] of [["MYELIN_VISUAL_WIDTH", "390"], ["MYELIN_VISUAL_MODE", "css"]]) {
    const result = spawnSync(process.execPath, [path.join(root, "site/scripts/visual-conformance.mjs"), "verify"], {
      cwd: root,
      encoding: "utf8",
      env: {
        ...process.env,
        MYELIN_VISUAL_CERTIFY_PROVENANCE: path.join(root, "missing-provenance.json"),
        [name]: value,
      },
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Certification must cover the full (?:viewport|renderer) matrix/);
  }
});

test("compiled candidate renders semantic content, tabs, clipboard, and accessible states", async () => {
  const source = await readFile(path.join(root, "site/compiled/app.myl"), "utf8");
  assert.match(source, /button copy-commands "COPY".*feedback "clipboard-success" feedbackLabel "Copied" feedbackDuration 1600/);
  const result = spawnSync(process.execPath, [path.join(root, "site/scripts/build.mjs")], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  const script = await readFile(path.join(root, "site/dist/myelin-compiled/app.js"), "utf8");
  const html = await readFile(path.join(root, "site/dist/myelin-compiled/index.html"), "utf8");
  const window = new Window({ url: "https://branonconor.github.io/myelin/myelin-compiled/" });
  window.document.write(html);
  const rootElement = window.document.querySelector("[data-myelin-root]");
  const prerenderedHeader = window.document.querySelector("#site-header");
  const clipboard = [];
  const clipboardFailures = [];
  const context = vm.createContext({
    document: window.document,
    navigator: { clipboard: { writeText: async (value) => clipboard.push(value) } },
    CustomEvent: window.CustomEvent,
    IntersectionObserver: undefined,
    innerHeight: 900,
    Error, JSON, Math, Number, Object, Array, String, Boolean, Set, Map, BigInt, Promise,
    setTimeout, clearTimeout,
  });
  vm.runInContext(script, context);
  try {
    window.document.addEventListener("myelin:clipboard-failure", (event) => clipboardFailures.push(event.detail));
    assert.equal(window.document.querySelectorAll("main").length, 1);
    assert.equal(window.document.querySelectorAll("main > section").length, 10);
    assert.equal(window.document.querySelectorAll("h1").length, 1);
    assert.ok(window.document.querySelector("header nav"));
    assert.ok(window.document.querySelector("footer"));
    assert.ok(window.document.querySelector('a[href="./"]'));
    assert.equal(window.document.querySelectorAll('[role="tab"]').length, 2);
    assert.equal(window.document.querySelector("#semantic-panel").hidden, false);
    assert.equal(window.document.querySelector("#generated-panel").hidden, true);
    assert.equal(window.document.querySelector("#semantic-panel").getAttribute("aria-labelledby"), null);
    assert.equal(window.document.querySelector("#semantic-tab").getAttribute("tabindex"), "0");
    assert.equal(window.document.querySelector("#generated-tab").getAttribute("tabindex"), "0");
    assert.equal(window.document.querySelector("#brand-icon").getAttribute("width"), "32");
    assert.equal(window.document.querySelector("#brand-icon").getAttribute("height"), "32");
    assert.equal(rootElement.dataset.myelinHydration, "validated");
    assert.equal(window.document.querySelector("#site-header"), prerenderedHeader);

    context.myelin.invoke("showGenerated");
    assert.equal(window.document.querySelector("#semantic-panel").hidden, true);
    assert.equal(window.document.querySelector("#generated-panel").hidden, false);
    assert.equal(window.document.querySelector("#generated-tab").getAttribute("aria-selected"), "true");

    context.myelin.invoke("copyCommands");
    await Promise.resolve();
    assert.equal(clipboard.length, 0);
    assert.equal(clipboardFailures.length, 1);
    assert.equal(clipboardFailures[0].action, "copyCommands");
    assert.equal(clipboardFailures[0].reason, "user-activation-required");
    assert.equal(window.document.querySelector("#copy-commands").textContent, "COPY");
    assert.equal(window.document.querySelectorAll("[data-reveal]:not(.is-visible)").length, 0);

    for (const image of window.document.querySelectorAll("img")) {
      const deployed = new URL(image.getAttribute("src"), window.location.href);
      assert.ok(deployed.pathname.startsWith("/myelin/myelin-compiled/assets/"));
      assert.match(deployed.pathname, /-[0-9a-f]{16}\.svg$/u);
    }
  } finally {
    context.myelin.destroy();
    window.close();
  }
});

test("compiled responsive presentation stays bounded, source-visible, and overflow-safe", async () => {
  const [source, html, css, sourceMap] = await Promise.all([
    readFile(path.join(root, "site/compiled/app.myl"), "utf8"),
    readFile(path.join(root, "site/dist/myelin-compiled/index.html"), "utf8"),
    readFile(path.join(root, "site/dist/myelin-compiled/styles.css"), "utf8"),
    readFile(path.join(root, "site/dist/myelin-compiled/myelin.sources.json"), "utf8").then(JSON.parse),
  ]);

  for (const declaration of [
    'typography "display"',
    'role "layered-split"',
    'role "balanced-split"',
    'role "workspace-split"',
    'role "section-links"',
    'variant "source-workspace"',
    'variant "generated-verdict"',
  ]) {
    assert.ok(source.includes(declaration), `source is missing ${declaration}`);
  }
  for (const attribute of [
    'data-typography="display"',
    'data-role="layered-split"',
    'data-role="balanced-split"',
    'data-role="workspace-split"',
    'data-role="section-links"',
    'data-variant="source-workspace"',
    'data-variant="generated-verdict"',
  ]) {
    assert.ok(html.includes(attribute), `generated HTML is missing ${attribute}`);
  }
  assert.ok(!source.includes('typography "lede"'), "hero lede should inherit the exact body rhythm");
  assert.ok(!html.includes('data-typography="lede"'), "generated hero lede should inherit the exact body rhythm");

  assert.match(css, /html \{[^}]*overflow-x: hidden/);
  assert.match(css, /\[data-role="code-window"\] pre[^{]*\{[^}]*overflow: auto/);
  assert.match(css, /\[data-role="terminal"\] code \{[^}]*overflow-wrap: anywhere/);
  assert.match(css, /@media \(max-width: 900px\)/);
  assert.match(css, /@media \(max-width: 560px\)/);
  assert.match(css, /@media \(hover: none\), \(pointer: coarse\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.doesNotMatch(css, /\/myelin|320px|375px|390px|768px|1024px|1440px/);
  assert.doesNotMatch(source, /\b(?:style|selector|media|calc)\s+"/u);

  const serializedMap = JSON.stringify(sourceMap);
  for (const property of ["typography", "variant"]) {
    assert.ok(serializedMap.includes(property), `source map is missing ${property}`);
  }
});

test("compiled motion lifecycle has deterministic ownership and reduced-motion behavior", async () => {
  const [html, script] = await Promise.all([
    readFile(path.join(root, "site/dist/myelin-compiled/index.html"), "utf8"),
    readFile(path.join(root, "site/dist/myelin-compiled/app.js"), "utf8"),
  ]);
  const observers = [];
  class FakeObserver {
    constructor(callback, options) {
      this.callback = callback;
      this.options = options;
      this.observed = new Set();
      this.disconnectCount = 0;
      observers.push(this);
    }
    observe(target) { this.observed.add(target); }
    unobserve(target) { this.observed.delete(target); }
    disconnect() { this.disconnectCount += 1; this.observed.clear(); }
    emit(target, isIntersecting) { this.callback([{ target, isIntersecting }]); }
  }
  const media = {
    matches: false,
    listeners: new Set(),
    addEventListener(_type, listener) { this.listeners.add(listener); },
    removeEventListener(_type, listener) { this.listeners.delete(listener); },
  };
  const timers = new Map();
  let timerSequence = 0;
  const window = new Window({ url: "https://branonconor.github.io/myelin/myelin-compiled/" });
  window.document.write(html);
  const run = () => {
    const context = vm.createContext({
      document: window.document,
      navigator: { clipboard: { writeText: async () => undefined } },
      localStorage: window.localStorage,
      location: window.location,
      history: window.history,
      CustomEvent: window.CustomEvent,
      IntersectionObserver: FakeObserver,
      matchMedia: () => media,
      innerHeight: 900,
      addEventListener: window.addEventListener.bind(window),
      removeEventListener: window.removeEventListener.bind(window),
      Error, JSON, Math, Number, Object, Array, String, Boolean, Set, Map, BigInt, Promise, Symbol,
      setTimeout(callback) { const id = ++timerSequence; timers.set(id, callback); return id; },
      clearTimeout(id) { timers.delete(id); },
    });
    vm.runInContext(script, context);
    return context;
  };

  const first = run();
  const firstApi = first.myelin;
  const viewportReveal = window.document.querySelector('[data-reveal="viewport"]');
  assert.equal(observers.length, 1);
  assert.equal(observers[0].options.rootMargin, "0px 0px -8% 0px");
  assert.equal(observers[0].options.threshold, .08);
  assert.ok(observers[0].observed.has(viewportReveal));
  observers[0].emit(viewportReveal, false);
  assert.equal(viewportReveal.classList.contains("is-visible"), false);
  observers[0].emit(viewportReveal, true);
  assert.equal(viewportReveal.classList.contains("is-visible"), true);
  first.myelin.invoke("showGenerated");
  assert.equal(observers.length, 1);

  Object.defineProperty(window.document, "hidden", { configurable: true, value: true });
  window.document.dispatchEvent(new window.Event("visibilitychange"));
  assert.ok(observers[0].disconnectCount >= 1);
  assert.equal(timers.size, 0);
  Object.defineProperty(window.document, "hidden", { configurable: true, value: false });
  window.document.dispatchEvent(new window.Event("visibilitychange"));
  assert.ok(observers[0].observed.size > 0);

  window.dispatchEvent(new window.Event("pagehide"));
  assert.ok(observers[0].disconnectCount >= 2);
  assert.equal(media.listeners.size, 0);
  assert.equal(first.myelin, undefined);
  firstApi.destroy();
  window.close();

  const reducedWindow = new Window({ url: "https://branonconor.github.io/myelin/myelin-compiled/" });
  reducedWindow.document.write(html);
  const motionStorageKey = script.match(/myelin-motion:[a-f0-9]+/u)?.[0];
  assert.ok(motionStorageKey);
  reducedWindow.localStorage.setItem(motionStorageKey, "on");
  const reducedMedia = {
    matches: true,
    listeners: new Set(),
    addEventListener(_type, listener) { this.listeners.add(listener); },
    removeEventListener(_type, listener) { this.listeners.delete(listener); },
  };
  const reducedContext = vm.createContext({
    document: reducedWindow.document,
    navigator: {},
    localStorage: reducedWindow.localStorage,
    location: reducedWindow.location,
    history: reducedWindow.history,
    CustomEvent: reducedWindow.CustomEvent,
    IntersectionObserver: FakeObserver,
    matchMedia: () => reducedMedia,
    innerHeight: 900,
    addEventListener: reducedWindow.addEventListener.bind(reducedWindow),
    removeEventListener: reducedWindow.removeEventListener.bind(reducedWindow),
    Error, JSON, Math, Number, Object, Array, String, Boolean, Set, Map, BigInt, Promise, Symbol,
    setTimeout, clearTimeout,
  });
  const observerCount = observers.length;
  vm.runInContext(script, reducedContext);
  assert.equal(observers.length, observerCount);
  assert.equal(reducedWindow.document.querySelectorAll('[data-reveal]:not(.is-visible)').length, 0);
  assert.equal(reducedWindow.document.querySelector("[data-motion-control]").hidden, false);
  assert.equal(reducedWindow.document.querySelector("[data-motion-control]").textContent, "Motion: on");
  assert.equal(reducedWindow.document.querySelector("[data-motion-control]").getAttribute("aria-pressed"), null);
  assert.equal(reducedWindow.document.querySelector("[data-motion-control]").getAttribute("aria-label"), null);
  assert.equal(reducedWindow.document.documentElement.classList.contains("myelin-motion-reduced"), true);
  reducedContext.myelin.destroy();
  assert.equal(reducedMedia.listeners.size, 0);
  reducedWindow.close();
});

test("compiled candidate fails closed when prerendered ownership is tampered", async () => {
  const [html, script] = await Promise.all([
    readFile(path.join(root, "site/dist/myelin-compiled/index.html"), "utf8"),
    readFile(path.join(root, "site/dist/myelin-compiled/app.js"), "utf8"),
  ]);
  const window = new Window({ url: "https://branonconor.github.io/myelin/myelin-compiled/" });
  window.document.write(html);
  window.document.querySelector("#hero-title").textContent = "tampered";
  const rootElement = window.document.querySelector("[data-myelin-root]");
  const failures = [];
  const observers = [];
  const media = {
    matches: false,
    listeners: new Set(),
    addEventListener(_type, listener) { this.listeners.add(listener); },
    removeEventListener(_type, listener) { this.listeners.delete(listener); },
  };
  class FakeObserver {
    constructor() { observers.push(this); }
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  rootElement.addEventListener("myelin:hydration-mismatch", (event) => failures.push({ ...event.detail }));
  const context = vm.createContext({
    document: window.document,
    navigator: {},
    CustomEvent: window.CustomEvent,
    IntersectionObserver: FakeObserver,
    matchMedia: () => media,
    innerHeight: 900,
    history: window.history,
    location: window.location,
    addEventListener: window.addEventListener.bind(window),
    removeEventListener: window.removeEventListener.bind(window),
    Error, JSON, Math, Number, Object, Array, String, Boolean, Set, Map, BigInt, Promise,
    setTimeout, clearTimeout,
  });
  vm.runInContext(script, context);
  try {
    assert.equal(rootElement.dataset.myelinHydration, "mismatch");
    assert.equal(window.document.documentElement.classList.contains("myelin-reveal-ready"), false);
    assert.equal(window.document.querySelector("#hero-title").textContent, "tampered");
    assert.equal(context.myelin.getRenderCount(), 0);
    assert.equal(observers.length, 0);
    assert.equal(media.listeners.size, 0);
    Object.defineProperty(window.document, "hidden", { configurable: true, value: false });
    window.document.dispatchEvent(new window.Event("visibilitychange"));
    for (const listener of media.listeners) listener();
    assert.equal(window.document.documentElement.classList.contains("myelin-reveal-ready"), false);
    assert.deepEqual(failures.map(({ code, reason, profile }) => ({ code, reason, profile })), [{
      code: "MYLR6001",
      reason: "dom",
      profile: "myelin-prerender/1",
    }]);
    assert.throws(() => context.myelin.invoke("showGenerated"), /MYLR6001/);
  } finally {
    context.myelin.destroy();
    window.close();
  }
});
