import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { access, readFile, readdir } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { performanceProfile, selectRendererSupport } from "../src/render/policy.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

test("renderer selection is progressive and motion-aware", () => {
  assert.equal(selectRendererSupport({ hasWebGPU: true, hasWebGL: true }), "webgpu");
  assert.equal(selectRendererSupport({ hasWebGPU: false, hasWebGL: true }), "webgl");
  assert.equal(selectRendererSupport({ hasWebGPU: false, hasWebGL: false }), "static");
  assert.equal(selectRendererSupport({ hasWebGPU: true, reducedMotion: true }), "static");
  assert.equal(selectRendererSupport({ hasWebGPU: true, saveData: true }), "static");
  assert.equal(selectRendererSupport({ hasWebGPU: true, lowPower: true }), "static");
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

test("official wordmark typography and dogfooded site source stay aligned", async () => {
  const html = await readFile(path.join(root, "site/src/index.html"), "utf8");
  const css = await readFile(path.join(root, "site/src/styles.css"), "utf8");
  const myelin = await readFile(path.join(root, "site/app.myl"), "utf8");

  assert.match(css, /\.brand \{[^}]*font-family: var\(--sans\)/);
  assert.equal((html.match(/class="brand"/g) ?? []).length, 2);
  assert.ok(html.includes('class="dogfood-section"'));
  assert.ok(html.includes('href="https://github.com/BranonConor/myelin/blob/main/site/app.myl"'));
  assert.ok(html.includes('href="./myelin-reference/"'));
  assert.ok(html.includes('class="compile-output"'));
  assert.ok(html.indexOf('class="dogfood-section"') < html.indexOf('class="try-section"'));
  assert.ok(html.indexOf('class="try-section"') < html.indexOf('class="status-section section-shell"'));
  assert.ok(html.includes("07 / BUILT IN MYELIN"));
  assert.ok(html.includes("09 / TODAY"));
  assert.doesNotMatch(html, /not yet a production 1\.0 release/);
  assert.doesNotMatch(myelin, /not yet a production 1\.0 release/);
  for (const artifact of ["index.html", "styles.css", "main.js", "manifest.json"]) {
    assert.ok(html.includes(`<b>${artifact}</b>`), `compile output is missing ${artifact}`);
  }
  assert.match(css, /\.source-workspace > pre \{[^}]*\/1\.85 var\(--mono\)/);
  assert.match(css, /\.source-line \{[^}]*line-height: 1\.35/);
  const showcaseStart = html.indexOf('class="code-window source-workspace"');
  const showcaseText = html
    .slice(showcaseStart, html.indexOf("</section>", showcaseStart))
    .replace(/<[^>]+>/g, "");
  for (const source of [
    'heading dogfoodTitle "This website explains itself in Myelin." level 2',
    'text dogfoodIntro "Its product intent, behavior, accessibility, responsive rules, and visual tokens live in site/app.myl."',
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
    "Legacy locks are not approval",
    "configure branch protection and signer enrollment externally",
    "no React or framework runtime required",
  ]) {
    assert.ok(html.includes(phrase), `site is missing ${phrase}`);
  }
  assert.ok(myelin.includes("section layers"));
  assert.doesNotMatch(html, /legacy locks? (?:are|is) approval/i);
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
  const webgl = await readFile(path.join(root, "site/src/render/webgl.js"), "utf8");
  const webgpu = await readFile(path.join(root, "site/src/render/webgpu.js"), "utf8");
  assert.match(main, /visibilitychange/);
  assert.match(main, /pagehide/);
  assert.match(main, /observer\.disconnect/);
  assert.match(main, /renderer\?\.destroy/);
  assert.doesNotMatch(main, /heroObserver/);
  assert.match(webgl, /deleteProgram/);
  assert.match(webgpu, /device\.destroy/);
});

test("animated contour field keeps visible organic motion", async () => {
  const webgl = await readFile(path.join(root, "site/src/render/webgl.js"), "utf8");
  const webgpu = await readFile(path.join(root, "site/src/render/webgpu.js"), "utf8");
  const css = await readFile(path.join(root, "site/src/styles.css"), "utf8");
  const main = await readFile(path.join(root, "site/src/main.js"), "utf8");
  for (const shader of [webgl, webgpu]) {
    assert.match(shader, /time \* \.55/);
    assert.match(shader, /time \* \.14/);
    assert.match(shader, /q\.x - q\.y|p\.x - p\.y/);
  }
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

test("production build is byte-stable and includes dogfood output", async () => {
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
  for (const documentPath of ["index.html", "myelin-reference/index.html"]) {
    const html = await readFile(path.join(out, documentPath), "utf8");
    const documentUrl = new URL(documentPath, "https://branonconor.github.io/myelin/");
    const localReferences = [...html.matchAll(/\b(?:href|src)="([^"]+)"/g)]
      .map((match) => match[1])
      .filter((value) => !value.startsWith("#") && !/^[a-z]+:/i.test(value));

    for (const reference of localReferences) {
      const deployed = new URL(reference, documentUrl);
      assert.ok(deployed.pathname.startsWith("/myelin/"), `${reference} escapes the Pages repository subpath`);
      const artifactPath = path.resolve(out, deployed.pathname.slice("/myelin/".length));
      assert.ok(artifactPath.startsWith(`${out}${path.sep}`), `${reference} escapes site/dist`);
      await access(artifactPath);
    }
  }

  const main = await readFile(path.join(out, "main.js"), "utf8");
  for (const [, moduleReference] of main.matchAll(/import\("([^"]+)"\)/g)) {
    const deployed = new URL(moduleReference, "https://branonconor.github.io/myelin/main.js");
    assert.ok(deployed.pathname.startsWith("/myelin/render/"));
    await access(path.join(out, deployed.pathname.slice("/myelin/".length)));
  }
});
