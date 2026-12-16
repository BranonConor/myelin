import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";

const command = process.argv[2] ?? "verify";
assert.ok(["approve", "verify"].includes(command), "Usage: visual-conformance.mjs <approve|verify>");
if (command === "approve") {
  assert.equal(process.env.MYELIN_APPROVE_VISUAL_BASELINE, "1", "Baseline approval requires MYELIN_APPROVE_VISUAL_BASELINE=1.");
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const output = path.join(root, "site/dist");
const configPath = path.join(root, "site/parity/visual-conformance.json");
const baselinePath = path.join(root, "site/parity/visual-baseline.json");
const reportName = process.env.MYELIN_VISUAL_REPORT ?? "visual-report.json";
assert.match(reportName, /^visual-report(?:-[a-z0-9-]+)?\.json$/u, "Visual report name must be a safe parity artifact basename.");
const reportPath = path.join(root, "site/parity", reportName);
const configBytes = await readFile(configPath);
const config = JSON.parse(configBytes);
assert.equal(config.schemaVersion, 1);
assert.equal(config.profile, "myelin-web-visual-conformance/1");
if (command === "approve") {
  assert.equal(process.env.MYELIN_VISUAL_WIDTH, undefined, "Baseline approval must cover the full viewport matrix.");
  assert.equal(process.env.MYELIN_VISUAL_MODE, undefined, "Baseline approval must cover the full renderer matrix.");
}
const selectedViewports = process.env.MYELIN_VISUAL_WIDTH
  ? config.viewports.filter(({ width }) => width === Number(process.env.MYELIN_VISUAL_WIDTH))
  : config.viewports;
const selectedModes = process.env.MYELIN_VISUAL_MODE
  ? config.modes.filter(({ id }) => id === process.env.MYELIN_VISUAL_MODE)
  : config.modes;
assert.ok(selectedViewports.length, "No visual viewport matched MYELIN_VISUAL_WIDTH.");
assert.ok(selectedModes.length, "No visual mode matched MYELIN_VISUAL_MODE.");
const configDigest = sha(configBytes);
const chrome = process.env.CHROME_BIN
  ?? (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");
const chromeVersion = await processOutput(chrome, ["--version"]);
assert.match(chromeVersion, new RegExp(`^${escapeRegExp(config.browser.product)} ${config.browser.major}\\.`));
const oracleBuildDigest = await digestDirectory(output, ["myelin-compiled", "myelin-reference"]);

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", "http://localhost");
    const decoded = decodeURIComponent(url.pathname);
    const relative = decoded.replace(/^\/+/, "") || "index.html";
    const candidate = path.resolve(output, relative);
    if (candidate !== output && !candidate.startsWith(`${output}${path.sep}`)) {
      response.writeHead(403).end("Forbidden");
      return;
    }
    const info = await stat(candidate);
    const file = info.isDirectory() ? path.join(candidate, "index.html") : candidate;
    response.writeHead(200, {
      "content-type": {
        ".css": "text/css",
        ".html": "text/html",
        ".js": "text/javascript",
        ".mjs": "text/javascript",
        ".json": "application/json",
        ".svg": "image/svg+xml",
      }[path.extname(file)] ?? "application/octet-stream",
      "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
      "cache-control": "no-store",
    });
    createReadStream(file).pipe(response);
  } catch {
    response.writeHead(404).end("Not found");
  }
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
assert(address && typeof address === "object");
const origin = `http://127.0.0.1:${address.port}/`;
const profile = await mkdtemp(path.join(os.tmpdir(), "myelin-visual-"));
const browser = spawn(chrome, [
  "--headless=new",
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
  "--use-angle=swiftshader",
  "--hide-scrollbars",
  "about:blank",
], {
  env: { ...process.env, TZ: config.browser.timezone, LANG: "en_US.UTF-8" },
  stdio: "ignore",
});

try {
  const cdp = await openCdp(profile);
  await Promise.all(["Page.enable", "Runtime.enable", "DOM.enable", "CSS.enable", "Accessibility.enable"].map((method) => cdp.send(method)));
  const evidence = [];
  for (const viewport of selectedViewports) {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      ...viewport,
      mobile: viewport.width <= 390,
      screenWidth: viewport.width,
      screenHeight: viewport.height,
    });
    for (const mode of selectedModes) {
      process.stdout.write(`capture ${viewport.width}x${viewport.height} ${mode.id}\n`);
      await cdp.send("Emulation.setEmulatedMedia", {
        media: "screen",
        features: [
          { name: "prefers-reduced-motion", value: mode.reducedMotion ? "reduce" : "no-preference" },
          { name: "prefers-color-scheme", value: "dark" },
        ],
      });
      await preparePage(cdp, origin, config.oracle, mode, config.regions.map(({ oracle }) => oracle));
      const oracleCaptures = [];
      for (const region of config.regions) {
        process.stdout.write(`  oracle ${region.id}\n`);
        oracleCaptures.push(await captureRegion(
          cdp,
          region.oracle,
          region.oracleSetup,
          command === "verify" && mode.pixelGate && region.pixelGate !== false,
          viewport,
        ));
      }
      const candidateCaptures = [];
      if (command === "verify") {
        await preparePage(cdp, origin, config.candidate, mode, config.regions.map(({ candidate }) => candidate));
        for (const region of config.regions) {
          candidateCaptures.push(await captureRegion(
            cdp,
            region.candidate,
            region.candidateSetup,
            mode.pixelGate && region.pixelGate !== false,
            viewport,
          ));
        }
      }
      for (let regionIndex = 0; regionIndex < config.regions.length; regionIndex += 1) {
        const region = config.regions[regionIndex];
        const oracle = oracleCaptures[regionIndex];
        const candidate = candidateCaptures[regionIndex];
        const comparison = candidate
          ? compareCaptures(oracle, candidate, config.thresholds, mode.pixelGate && region.pixelGate !== false)
          : undefined;
        evidence.push({
          id: `${viewport.width}x${viewport.height}/${mode.id}/${region.id}`,
          viewport,
          mode: mode.id,
          region: region.id,
          oracle: summarizeCapture(oracle),
          ...(candidate ? { candidate: summarizeCapture(candidate), comparison } : {}),
        });
      }
    }
  }
  const focusEvidence = [];
  if (command === "verify") {
    for (const viewport of selectedViewports.filter(({ width }) => [390, 1024, 1440].includes(width))) {
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        ...viewport,
        mobile: viewport.width <= 390,
        screenWidth: viewport.width,
        screenHeight: viewport.height,
      });
      for (const focusCase of config.focusCases) {
        const oracle = await captureFocus(cdp, origin, config.oracle, focusCase.oracle);
        const candidate = await captureFocus(cdp, origin, config.candidate, focusCase.candidate);
        focusEvidence.push({
          id: `${viewport.width}x${viewport.height}/${focusCase.id}`,
          oracle,
          candidate,
          pass: oracle.visible && candidate.visible
            && geometryDelta(oracle.rect, candidate.rect).max <= config.thresholds.focusGeometryMaxPx,
        });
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
    failures.push(...focusEvidence.filter((item) => !item.pass).map((item) => ({
      id: item.id,
      comparison: { failures: ["focus"] },
    })));
    const report = {
      schemaVersion: 1,
      profile: config.profile,
      configDigest,
      chromeVersion,
      oracleBuildDigest,
      summary: {
        cases: evidence.length,
        focusCases: focusEvidence.length,
        passed: evidence.length + focusEvidence.length - failures.length,
        failed: failures.length,
        replacementReady: failures.length === 0,
      },
      maxima: aggregateComparisons(evidence),
      failures: failures.slice(0, 100).map(({ id, comparison }) => ({
        id,
        failures: comparison.failures,
        ...(comparison.pixels ? { pixels: comparison.pixels } : {}),
      })),
    };
    const serialized = `${JSON.stringify(report, null, 2)}\n`;
    assert.ok(Buffer.byteLength(serialized) <= config.thresholds.maxArtifactBytes, "Report exceeds configured size cap.");
    await writeFile(reportPath, serialized);
    console.log(JSON.stringify(report.summary));
    console.log(JSON.stringify(report.maxima));
    assert.equal(failures.length, 0, `${failures.length} visual conformance cases failed; see ${path.relative(root, reportPath)}.`);
  }
  cdp.close();
} finally {
  browser.kill("SIGTERM");
  await new Promise((resolve) => browser.once("exit", resolve));
  await rm(profile, { recursive: true, force: true });
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

async function preparePage(cdp, origin, route, mode, requiredSelectors) {
  await cdp.send("Emulation.setScriptExecutionDisabled", { value: !mode.javaScript });
  const url = new URL(`${route}${mode.query}`, origin);
  url.searchParams.set("myelin-conformance-mode", mode.id);
  await cdp.send("Page.navigate", { url: url.href });
  await waitForDocument(cdp);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const ready = await cdp.evaluate(`document.fonts.status === "loaded"
      && [...document.images].every((image) => image.complete)`);
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  await new Promise((resolve) => setTimeout(resolve, mode.javaScript ? 500 : 200));
  let stableChecks = 0;
  for (let attempt = 0; attempt < 100 && stableChecks < 3; attempt += 1) {
    const ready = await cdp.evaluate(`(${JSON.stringify(requiredSelectors)}).every((selector) => document.querySelector(selector))`);
    stableChecks = ready ? stableChecks + 1 : 0;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(stableChecks, 3, `Page did not stabilize required selectors for ${route || "/"}.`);
}

async function captureRegion(cdp, selector, setup, includePixels, viewport) {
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
  await new Promise((resolve) => setTimeout(resolve, 50));
  const snapshot = await cdp.evaluate(`(() => {
    const target = document.querySelector(${JSON.stringify(selector)});
    const root = document.querySelector("[data-myelin-root]") || document.documentElement;
    const canvas = document.querySelector("[data-myelin-attachment], #signal-field");
    const visible = (element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
    };
    const normalize = (value) => value.replace(/\\s+/gu, " ").trim();
    const elementSnapshot = (element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        tag: element.tagName.toLowerCase(),
        role: element.getAttribute("role") || element.dataset.role || "",
        text: normalize(element.innerText || element.textContent || ""),
        rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        style: {
          display: style.display, position: style.position, fontFamily: style.fontFamily,
          fontSize: style.fontSize, fontWeight: style.fontWeight, lineHeight: style.lineHeight,
          letterSpacing: style.letterSpacing, color: style.color, backgroundColor: style.backgroundColor,
          borderTopColor: style.borderTopColor, borderTopWidth: style.borderTopWidth,
          borderRadius: style.borderRadius, boxShadow: style.boxShadow, outlineColor: style.outlineColor,
          outlineWidth: style.outlineWidth, opacity: style.opacity, transform: style.transform
        },
        asset: element instanceof HTMLImageElement ? {
          source: new URL(element.currentSrc || element.src).pathname.split("/").pop(),
          naturalWidth: element.naturalWidth, naturalHeight: element.naturalHeight
        } : null
      };
    };
    const descendants = [target, ...target.querySelectorAll("h1,h2,h3,p,a,button,img,[role=tab],[role=tabpanel]")]
      .filter(visible).slice(0, 80).map(elementSnapshot);
    return {
      url: location.pathname + location.search,
      title: document.title,
      text: normalize(target.innerText || target.textContent || ""),
      target: elementSnapshot(target),
      descendants,
      accessibility: descendants.map(({ tag, role, text }) => ({ tag, role, text })).filter(({ text, role, tag }) =>
        text && (role || /^(h[1-6]|a|button|img|header|nav|main|section|footer)$/u.test(tag))),
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      documentSize: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
      renderer: document.getElementById("rendererStatus")?.textContent ?? document.querySelector(".renderer-status")?.textContent ?? "",
      attachment: canvas ? {
        hidden: canvas.getAttribute("aria-hidden") === "true",
        role: canvas.getAttribute("role") || "",
        active: root.classList.contains("myelin-attachment-active") || document.documentElement.classList.contains("gpu-active"),
        rect: elementSnapshot(canvas).rect
      } : null
    };
  })()`);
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

async function captureFocus(cdp, origin, route, selector) {
  await cdp.send("Emulation.setScriptExecutionDisabled", { value: false });
  const url = new URL(`${route}?myelin-presentation=css`, origin);
  url.searchParams.set("myelin-conformance-focus", selector);
  await cdp.send("Page.navigate", { url: url.href });
  await waitForDocument(cdp);
  await cdp.evaluate(`document.fonts.ready.then(() => new Promise((resolve) => requestAnimationFrame(resolve)))`, true);
  return cdp.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) throw new Error("Missing focus selector: " + ${JSON.stringify(selector)});
    element.focus();
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return {
      visible: document.activeElement === element && parseFloat(style.outlineWidth) >= 2 && style.outlineStyle !== "none",
      rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      outline: { color: style.outlineColor, width: style.outlineWidth, offset: style.outlineOffset }
    };
  })()`);
}

function compareCaptures(oracle, candidate, thresholds, pixelGate) {
  const failures = [];
  if (thresholds.textExact && oracle.snapshot.text !== candidate.snapshot.text) failures.push("text");
  if (thresholds.accessibilityExact
    && JSON.stringify(oracle.snapshot.accessibility) !== JSON.stringify(candidate.snapshot.accessibility)) failures.push("accessibility");
  if (oracle.snapshot.overflow !== candidate.snapshot.overflow || candidate.snapshot.overflow) failures.push("overflow");
  const geometry = compareGeometry(oracle.snapshot.descendants, candidate.snapshot.descendants);
  if (geometry.max > thresholds.geometryMaxPx || geometry.mean > thresholds.geometryMeanPx) failures.push("geometry");
  const typography = compareStyles(oracle.snapshot.descendants, candidate.snapshot.descendants);
  if (typography.maxTypography > thresholds.typographyMaxPx) failures.push("typography");
  if (typography.maxColor > thresholds.colorChannelMax) failures.push("color");
  if (typography.exactMismatch) failures.push("style");
  if (!compareAssets(oracle.snapshot.descendants, candidate.snapshot.descendants, thresholds.geometryMaxPx)) failures.push("assets");
  if (candidate.snapshot.attachment && (!candidate.snapshot.attachment.hidden || candidate.snapshot.attachment.rect.width <= 0)) failures.push("attachment");
  const pixels = pixelGate ? comparePixels(oracle.png, candidate.png, thresholds.pixelChannelTolerance) : null;
  if (pixels && (pixels.mismatchRatio > thresholds.pixelMismatchRatio
    || pixels.meanAbsoluteError > thresholds.pixelMeanAbsoluteError
    || pixels.lumaSimilarity < thresholds.lumaSimilarity)) failures.push("pixels");
  return { pass: failures.length === 0, failures, geometry, typography, pixels };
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

function geometryDelta(oracle, candidate) {
  const values = Object.keys(oracle).map((key) => Math.abs(oracle[key] - candidate[key]));
  return { max: Math.max(...values), mean: values.reduce((sum, value) => sum + value, 0) / values.length };
}

function compareStyles(oracle, candidate) {
  let maxTypography = 0;
  let maxColor = 0;
  let exactMismatch = oracle.length !== candidate.length;
  for (let index = 0; index < Math.min(oracle.length, candidate.length); index += 1) {
    const a = oracle[index].style;
    const b = candidate[index].style;
    for (const key of ["fontSize", "lineHeight", "letterSpacing", "borderTopWidth", "borderRadius"]) {
      const left = parseFloat(a[key]);
      const right = parseFloat(b[key]);
      if (Number.isFinite(left) && Number.isFinite(right)) {
        const delta = Math.abs(left - right);
        if (["fontSize", "lineHeight", "letterSpacing"].includes(key)) maxTypography = Math.max(maxTypography, delta);
      } else if (a[key] !== b[key]) exactMismatch = true;
    }
    for (const key of ["color", "backgroundColor", "borderTopColor", "outlineColor"]) {
      maxColor = Math.max(maxColor, colorDelta(a[key], b[key]));
    }
    for (const key of ["display", "position", "fontFamily", "fontWeight", "boxShadow", "opacity", "transform"]) {
      if (a[key] !== b[key]) exactMismatch = true;
    }
  }
  return { maxTypography, maxColor, exactMismatch };
}

function compareAssets(oracle, candidate, tolerance) {
  const a = oracle.filter(({ asset }) => asset).map(({ asset, rect }) => ({ ...asset, rect }));
  const b = candidate.filter(({ asset }) => asset).map(({ asset, rect }) => ({ ...asset, rect }));
  return a.length === b.length && a.every((asset, index) =>
    asset.source === b[index].source
    && asset.naturalWidth === b[index].naturalWidth
    && asset.naturalHeight === b[index].naturalHeight
    && geometryDelta(asset.rect, b[index].rect).max <= tolerance);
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
    mismatchRatio: mismatched / pixels,
    meanAbsoluteError: absolute / (pixels * 3 * 255),
    lumaSimilarity,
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
      rect: rect(snapshot.attachment.rect),
    } : null,
  };
}

function aggregateComparisons(evidence) {
  const comparisons = evidence.map(({ comparison }) => comparison).filter(Boolean);
  return {
    geometryMaxPx: Math.max(0, ...comparisons.map(({ geometry }) => geometry.max)),
    geometryMeanPx: Math.max(0, ...comparisons.map(({ geometry }) => geometry.mean)),
    typographyMaxPx: Math.max(0, ...comparisons.map(({ typography }) => typography.maxTypography)),
    colorChannelMax: Math.max(0, ...comparisons.map(({ typography }) => typography.maxColor)),
    pixelMismatchRatio: Math.max(0, ...comparisons.map(({ pixels }) => pixels?.mismatchRatio ?? 0)),
    pixelMeanAbsoluteError: Math.max(0, ...comparisons.map(({ pixels }) => pixels?.meanAbsoluteError ?? 0)),
    lumaSimilarityMin: Math.min(1, ...comparisons.map(({ pixels }) => pixels?.lumaSimilarity ?? 1)),
  };
}

function colorDelta(left, right) {
  const a = left.match(/[\d.]+/gu)?.map(Number) ?? [];
  const b = right.match(/[\d.]+/gu)?.map(Number) ?? [];
  if (a.length !== b.length) return 255;
  return Math.max(0, ...a.map((value, index) => Math.abs(value - b[index])));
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
