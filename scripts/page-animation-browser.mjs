import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { spawn, execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const compilerRoot = await realpath(process.env.MYELIN_COMPILER_PACKAGE_ROOT ?? root);
const { loadProject } = await import(pathToFileURL(path.join(compilerRoot, "dist/project.js")).href);
const { buildDocument } = await import(pathToFileURL(path.join(compilerRoot, "dist/build.js")).href);
const { presentationAttachmentDigest, presentationAttachmentToolchainIdentity } =
  await import(pathToFileURL(path.join(compilerRoot, "dist/presentation-attachments.js")).href);
const chrome = process.env.CHROME_BIN;
assert(chrome, "Set CHROME_BIN to the approved native Chrome executable.");
assert(process.env.MYELIN_EVIDENCE_EXECUTOR?.trim(), "Set MYELIN_EVIDENCE_EXECUTOR to the actual executor; no author attribution is inferred.");
const directory = await mkdtemp(path.join(os.tmpdir(), "myelin-animation-browser-"));
const profile = await mkdtemp(path.join(os.tmpdir(), "myelin-animation-chrome-"));
const sha = (value) => createHash("sha256").update(value).digest("hex");
const compilerPackage = JSON.parse(await readFile(path.join(compilerRoot, "package.json"), "utf8"));
assert.equal(compilerPackage.name, "myelin");
const receipt = {
  profile: "myelin-compiler-animation-evidence/1", scopeRevision: "2026-12-18",
  executor: process.env.MYELIN_EVIDENCE_EXECUTOR.trim(),
  compiler: { root: compilerRoot, input: process.env.MYELIN_COMPILER_PACKAGE_ROOT ? "explicit-package-root" : "checkout-build",
    name: compilerPackage.name, version: compilerPackage.version,
    runtimeSha256: sha(await readFile(path.join(compilerRoot, "dist/targets/vanilla-component-runtime.js"))),
    motionSha256: sha(await readFile(path.join(compilerRoot, "dist/targets/vanilla-motion-runtime.js"))) },
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  cleanCheckout: execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim() === "",
  historicalFailure: { source: "d69ef2340ae3f4b4a82e6888cbbb3a25968cf278", requirement: "retired, not fixed",
    harnessSha256: sha(await readFile(new URL("./page-motion-browser.mjs", import.meta.url))) },
  native: [], controlled: [], navigation: [], reveals: [], completed: false,
  limitations: [
    "Chrome 159.0.8154.59 on this host only; no manual AT, other browsers or device certification.",
    "Actual WebGL uses SwiftShader, not a hardware GPU claim.",
    "Native reference serves the same generated HTML/CSS without app.js; it is a test-only browser-semantic reference, not a production artifact.",
    "Host-only target/download/named/encoded/nested fixtures are injected by CDP after hydration; no source-language support is implied.",
    "Native smooth scrolling is an explicit exception, not an exact-position cancellation success.",
  ],
};
const source = (await readFile(path.join(root, "examples/page-motion/app.myl"), "utf8"))
  .replace("  structure", `  presentation
    attachment backdrop
      kind decorative-canvas
      region observations
      status rendering
      profile field
      inputs viewport pointer time visibility motion data-saving capability
      lifecycle initialize resize render pause resume destroy
      fallback webgl css
      limits bounded
      accessibility hidden
      requires resources decorative
  structure`)
  .replace("      section observations", '      text initial-once "Visible initial once content" reveal "once"\n      text rendering "Awaiting renderer" live "polite"\n      section observations')
  .replace("      section details", Array.from({ length: 50 }, (_, index) =>
    `      text observation${index} "Observation ${index}: sky conditions remain suitable."`).join("\n") + "\n      section details");
await writeFile(path.join(directory, "app.myl"), source);
const project = await loadProject("app.myl", directory, "0.7");
assert.deepEqual(project.diagnostics, []);
const declaration = project.entry.presentationAttachments[0];
const config = {
  languageVersion: "0.7", entries: ["app.myl"],
  resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
  presentation: {
    profiles: { field: { kind: "decorative-canvas", inputs: declaration.inputs, lifecycle: declaration.lifecycle,
      fallback: declaration.fallback, limitsProfile: "bounded", accessibility: "hidden", resourceProfile: "decorative",
      statusLabels: { static: "Rendering unavailable", css: "CSS backdrop", reducedMotion: "Still backdrop", webgl: "WebGL backdrop" } } },
    limits: { bounded: { maxCssPixels: 5_000_000, maxDprDesktop: 1.8, maxDprMobile: 1.35, maxFpsDesktop: 60,
      maxFpsMobile: 30, initializationTimeoutMs: 3000, renderTimeoutMs: 500, maxMessagesPerSecond: 120, maxMessageBytes: 4096 } },
    resources: { decorative: { allowed: ["webgl", "offscreen-canvas", "animation-frame"] } }, bindings: {},
  },
};
for (const mode of ["ready", "failure"]) {
  const implementation = mode === "failure" ? 'export function createAttachment() { throw new Error("fixture"); }\n'
    : `export function createAttachment({canvas}) {
  const gl = canvas.getContext("webgl2");
  if (!gl) throw new Error("WebGL unavailable");
  return { renderer: "webgl", resize() {}, pause() {}, resume() {}, destroy() {},
    render({time}) { gl.clearColor((time % 1000) / 1000, .3, .4, 1); gl.clear(gl.COLOR_BUFFER_BIT); } };
}\n`;
  await writeFile(path.join(directory, "renderer.mjs"), implementation);
  config.targets = [{ id: "observatory-animation", type: "vanilla", outDir: mode, styling: "css-files", script: "module" }];
  config.presentation.bindings.backdrop = {
    profile: "field", contract: { module: "app.myl", name: "backdrop", digest: presentationAttachmentDigest("app.myl", declaration) },
    implementation: { module: "renderer.mjs", export: "createAttachment", integrity: `sha256-${createHash("sha256").update(implementation).digest("base64")}`,
      toolchain: presentationAttachmentToolchainIdentity() },
  };
  await buildDocument(project.entry, undefined, config, directory, true, project);
}
receipt.sourceSha256 = sha(source);
receipt.candidateSha256 = sha(await readFile(path.join(directory, "ready/app.js")));
receipt.manifest = JSON.parse(await readFile(path.join(directory, "ready/myelin.manifest.json"), "utf8"));
const html = await readFile(path.join(directory, "ready/index.html"), "utf8");
const nativeHtml = html.replace(/<script\b[^>]*src="[^"]*app\.js"[^>]*><\/script>/g, "");
assert.notEqual(nativeHtml, html, "Native reference must omit the generated runtime.");
await writeFile(path.join(directory, "host.css"), `
#nested-box, #host-box { height:160px; overflow:auto; scroll-behavior:smooth; }
#nested-box > p:first-child, #host-box > p { height:700px; }
#nested-box > p:last-child { height:180px; }
`);
const server = createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, "http://localhost").pathname;
    if (pathname === "/payload.txt") return response.writeHead(200, { "content-type": "text/plain" }).end("Native download fixture\n");
    if (pathname === "/landing") return response.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><title>Native destination</title><p>External destination</p>");
    if (pathname === "/native/") return response.writeHead(200, { "content-type": "text/html" }).end(nativeHtml);
    const mapped = pathname.replace(/^\/native\//, "/ready/");
    const file = path.resolve(directory, "." + mapped + (mapped.endsWith("/") ? "index.html" : ""));
    if (!file.startsWith(directory + path.sep)) return response.writeHead(403).end();
    await stat(file);
    response.writeHead(200, { "content-type": { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".mjs": "text/javascript" }[path.extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(response);
  } catch (error) {
    if (error.code !== "ENOENT") console.error(error);
    response.writeHead(404).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = spawn(chrome, ["--headless=new", "--enable-automation", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
  "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-component-update", "--disable-sync",
  "--enable-webgl", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "about:blank"], { stdio: "ignore" });
let cdp, browserCdp;
const wait = (ms = 120) => new Promise((resolve) => setTimeout(resolve, ms));
try {
  let port;
  for (let i = 0; i < 200; i++) {
    try { port = Number((await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); break; }
    catch (error) { if (error.code !== "ENOENT") throw error; await wait(50); }
  }
  assert(port, "Chrome did not start");
  const version = await fetch(`http://127.0.0.1:${port}/json/version`).then((value) => value.json());
  browserCdp = await connect(version.webSocketDebuggerUrl);
  const target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" }).then((value) => value.json());
  cdp = await connect(target.webSocketDebuggerUrl);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Page.bringToFront");
  receipt.browser = await cdp.send("Browser.getVersion");
  assert.equal(receipt.browser.product, "Chrome/159.0.8154.59");
  receipt.commandLine = await cdp.send("Browser.getBrowserCommandLine");
  const executable = receipt.commandLine.arguments[0];
  assert(path.isAbsolute(executable));
  receipt.binary = { path: executable, sha256: sha(await readFile(executable)) };
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: `
    globalThis.probe = { render:0, resume:0, pause:0, terminated:0, failures:[], ready:[], calls:[], hashes:[] };
    probe.reveals=[];probe.observed=[];probe.unobserved=[];
    const NativeIntersectionObserver=IntersectionObserver;
    globalThis.IntersectionObserver=class extends NativeIntersectionObserver {
      constructor(callback,options) {
        super((entries,observer)=>{
          for(const entry of entries) if(entry.target.matches("[data-reveal]"))
            probe.reveals.push({id:entry.target.id,intersecting:entry.isIntersecting,time:performance.now()});
          callback.call(observer,entries,observer);
        },options);
      }
      observe(element) { probe.observed.push(element.id); return super.observe(element); }
      unobserve(element) { probe.unobserved.push(element.id); return super.unobserve(element); }
    };
    globalThis.revealSample=(id)=>{
      const element=document.getElementById(id),style=getComputedStyle(element),rect=element.getBoundingClientRect();
      return {id,time:performance.now(),top:rect.top,bottom:rect.bottom,height:innerHeight,
        visible:element.classList.contains("is-visible"),opacity:Number(style.opacity),
        transform:style.transform,transition:style.transitionDuration};
    };
    for (const object of [globalThis, Element.prototype]) for (const name of ["scroll","scrollTo","scrollBy","scrollIntoView"]) {
      const original = object[name]; if (typeof original !== "function") continue;
      object[name] = function(...args) { probe.calls.push(name); return original.apply(this,args); };
    }
    addEventListener("hashchange",()=>probe.hashes.push(location.hash));
    const send=Worker.prototype.postMessage, terminate=Worker.prototype.terminate, listen=Worker.prototype.addEventListener;
    Worker.prototype.postMessage=function(message,...rest) {
      if (message.type in probe) probe[message.type]++;
      if (message.type==="pause" && probe.throwPause) throw new Error("controlled pause failure");
      return send.call(this,message,...rest);
    };
    Worker.prototype.terminate=function() { probe.terminated++; return terminate.call(this); };
    Worker.prototype.addEventListener=function(type,listener,...rest) {
      if(type==="message") return listen.call(this,type,event=>{
        if(event.data.type==="ready" && new URL(location.href).searchParams.has("hold")) probe.ready.push(()=>listener(event));
        else listener(event);
      },...rest);
      return listen.call(this,type,listener,...rest);
    };
    document.addEventListener("myelin:motion-policy-failure",event=>probe.failures.push(event.detail));
  ` });
  const evaluate = (expression) => cdp.evaluate(expression);
  const until = async (expression) => {
    for (let i = 0; i < 100; i++) { if (await evaluate(expression)) return; await wait(40); }
    throw new Error(`Timed out: ${expression}; ${JSON.stringify(await evaluate(`({url:location.href,probe,
      scroll:[scrollX,scrollY],nested:(()=>{const e=document.querySelector("#nested-box");return e && {top:e.scrollTop,height:e.clientHeight,extent:e.scrollHeight,style:getComputedStyle(e).scrollBehavior,overflow:getComputedStyle(e).overflow}})(),
      body:document.body.innerText})`))}`);
  };
  const media = (reduced) => cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reduced ? "reduce" : "no-preference" }] });
  const navigate = async ({ mode = "ready", query = "?myelin-presentation=css", reduced = false, hash = "" } = {}) => {
    await media(reduced);
    const loaded = cdp.event("Page.loadEventFired");
    await cdp.send("Page.navigate", { url: `${origin}/${mode}/${query}${hash}` });
    await loaded;
    if (mode !== "native") await until('document.querySelector("[data-myelin-root]").dataset.myelinHydration==="validated" && !document.querySelector("#pause").disabled');
  };
  const click = async (selector, { button = "left", modifiers = 0 } = {}) => {
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({behavior:"instant",block:"center"})`);
    const point = await evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    await evaluate("probe.calls=[]");
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button, modifiers, clickCount: 1 });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button, modifiers, clickCount: 1 });
  };
  const key = async (key) => {
    const code = { Enter: 13, Space: 32, Tab: 9, Escape: 27 }[key];
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: key === "Space" ? " " : key, code: key, windowsVirtualKeyCode: code,
      ...(key === "Enter" ? { text: "\r" } : key === "Space" ? { text: " " } : {}) });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: key === "Space" ? " " : key, code: key, windowsVirtualKeyCode: code });
  };
  const stopped = async () => {
    const before = await evaluate("probe.render");
    await wait(250);
    assert.equal(await evaluate("probe.render"), before, "No gated render submissions");
    assert.deepEqual(await evaluate(`({
      contour:getComputedStyle(document.querySelector("[data-myelin-root]"),"::before").animationName,
      transition:getComputedStyle(document.querySelector("#refresh")).transitionDuration,
      reveal:getComputedStyle(document.querySelector("#schedule")).transform,
      opacity:getComputedStyle(document.querySelector("#schedule")).opacity
    })`), { contour: "none", transition: "0s", reveal: "none", opacity: "1" });
  };
  for (const scenario of ["normal", "reduced-resume", "manual-resume"]) {
    await navigate({ reduced: scenario === "reduced-resume" });
    const initial = await evaluate('[revealSample("initial-once"),revealSample("detail")]');
    assert(initial[0].top < initial[0].height && initial[0].bottom > 0);
    assert.equal(initial[0].visible, true);
    assert.equal(initial[0].opacity, 1, "Initially exposed once content stays visible");
    assert(initial[1].top > initial[1].height, "The once target must genuinely start offscreen");
    const evidence = { scenario, initial };
    if (scenario === "normal") {
      assert.equal(initial[1].visible, false, "Pending static safety must not complete an unseen once reveal");
      assert.equal(await evaluate('probe.observed.includes("detail")'), true);
      await until('revealSample("detail").opacity===0');
      evidence.prepared = await evaluate('revealSample("detail")');
      await evaluate('document.querySelector("#detail").scrollIntoView({behavior:"instant",block:"center"})');
      await until('probe.reveals.some(entry=>entry.id==="detail" && entry.intersecting)');
      await until('(globalThis.firstEntry=revealSample("detail")).opacity>0 && firstEntry.opacity<1');
      evidence.firstEntry = await evaluate("firstEntry");
      assert(evidence.firstEntry.time < 3000, "Positive first entry must precede the existing 3-second fallback");
      assert.equal(evidence.firstEntry.visible, true);
      assert.notEqual(evidence.firstEntry.transform, "none");
      assert.equal(await evaluate('probe.unobserved.includes("detail")'), true);
      await until('revealSample("detail").opacity===1');
      const entries = await evaluate('probe.reveals.filter(entry=>entry.id==="detail").length');
      await evaluate('scrollTo({top:0,behavior:"instant"})');
      await until('revealSample("detail").top>innerHeight');
      await evaluate('document.querySelector("#detail").scrollIntoView({behavior:"instant",block:"center"})');
      await wait();
      evidence.noReplay = await evaluate('revealSample("detail")');
      assert.equal(evidence.noReplay.opacity, 1);
      assert.equal(evidence.noReplay.visible, true);
      assert.equal(await evaluate('probe.reveals.filter(entry=>entry.id==="detail").length'), entries);

      evidence.onceEvents = await evaluate("probe.reveals");
      await navigate();
      await evaluate('document.querySelector("#schedule").scrollIntoView({behavior:"instant",block:"center"})');
      await until('probe.reveals.filter(entry=>entry.id==="schedule").at(-1)?.intersecting && revealSample("schedule").opacity===1');
      await evaluate('document.querySelector("#detail").scrollIntoView({behavior:"instant",block:"center"})');
      await until('probe.reveals.filter(entry=>entry.id==="schedule").at(-1)?.intersecting===false && !revealSample("schedule").visible && revealSample("schedule").opacity===0');
      evidence.viewportExit = await evaluate('revealSample("schedule")');
      await evaluate('document.querySelector("#schedule").scrollIntoView({behavior:"instant",block:"center"})');
      await until('probe.reveals.filter(entry=>entry.id==="schedule").at(-1)?.intersecting && (globalThis.reentry=revealSample("schedule")).opacity>0 && reentry.opacity<1');
      evidence.viewportReentry = await evaluate("reentry");
      assert.equal(evidence.viewportReentry.visible, true);
      assert.notEqual(evidence.viewportReentry.transform, "none");
    } else {
      if (scenario === "manual-resume") await click("#pause");
      evidence.paused = await evaluate('[revealSample("initial-once"),revealSample("detail")]');
      assert(evidence.paused.every((sample) => sample.visible && sample.opacity === 1));
      if (scenario === "reduced-resume") {
        await media(false);
        await until('document.querySelector("#motion-guidance").textContent.includes("follow your system")');
      } else await key("Enter");
      assert.equal(await evaluate('document.querySelector("#pause").getAttribute("aria-pressed")'), "false");
      await evaluate('document.querySelector("#detail").scrollIntoView({behavior:"instant",block:"center"})');
      await wait();
      evidence.resumed = await evaluate('[revealSample("initial-once"),revealSample("detail")]');
      assert(evidence.resumed.every((sample) => sample.visible && sample.opacity === 1));
    }
    evidence.events = await evaluate("probe.reveals");
    receipt.reveals.push(evidence);
  }
  for (const renderer of ["css", "webgl"]) for (const reduced of [false, true]) {
    await navigate({ query: `?myelin-presentation=${renderer}`, reduced });
    if (!reduced && renderer === "webgl") await until("probe.render>1");
    await evaluate('globalThis.originalPause=document.querySelector("#pause"); globalThis.rendererText=document.querySelector("#rendering").textContent');
    if (!reduced && renderer === "css") {
      const sample = '({transform:getComputedStyle(document.querySelector("[data-myelin-root]"),"::before").transform,visibility:document.visibilityState,animations:document.getAnimations().map(a=>({name:a.animationName,time:a.currentTime,state:a.playState}))})';
      const before = await evaluate(sample);
      await until(`getComputedStyle(document.querySelector("[data-myelin-root]"),"::before").transform!==${JSON.stringify(before.transform)}`);
      const after = await evaluate(sample);
      receipt.contourSamples = { before, after };
      assert.notEqual(after.transform, before.transform, "Actual decorative animation advances");
    }
    await click("#pause");
    assert.equal(await evaluate('document.activeElement===originalPause && originalPause.getAttribute("aria-pressed")==="true"'), true);
    await stopped();
    await evaluate(`globalThis.statusMutations=[];
      globalThis.statusObserver=new MutationObserver(records=>statusMutations.push(...records));
      statusObserver.observe(document.querySelector("#motion-guidance"),{childList:true,subtree:true,characterData:true});
      myelin.invoke("refresh"); originalPause.click();`);
    await wait();
    assert.equal(await evaluate("statusMutations.length"), 0, "Unchanged live explanation is not rewritten");
    await evaluate("statusObserver.disconnect()");
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 850, deviceScaleFactor: 1, mobile: false });
    await media(true);
    await until('document.querySelector("#motion-guidance").textContent.includes("Your system also requests reduced motion.")');
    await stopped();
    await key("Enter");
    assert.equal(await evaluate('originalPause.getAttribute("aria-pressed")'), "false");
    await stopped();
    await key("Space");
    await media(false);
    await until('document.querySelector("#motion-guidance").textContent==="Decorative animations paused. Navigation and scrolling remain available."');
    await stopped();
    await key("Enter");
    assert.equal(await evaluate('document.activeElement===originalPause && document.querySelector("#pause")===originalPause && originalPause.textContent==="Pause animations"'), true);
    assert.equal(await evaluate('document.querySelector("#rendering").textContent===rendererText'), true);
    assert.equal(await evaluate('getComputedStyle(document.querySelector("#schedule")).opacity'), "1");
    if (!reduced && renderer === "webgl") { const count = await evaluate("probe.render"); await until(`probe.render>${count}`); }
    receipt.native.push({ renderer, reduced, cases: "actual animation, scheduling, pointer/Enter/Space, identity/focus, live system, action, resize, renderer independence, reveal resume, no repeated live mutation" });
  }

  // Only this test setup supplies attributes/scrollports outside the closed source language.
  const hostFixture = `(()=>{
    const stylesheet=document.createElement("link");stylesheet.rel="stylesheet";stylesheet.href="/host.css";document.head.append(stylesheet);
    document.querySelector("#pause").disabled=false;
    const host=document.createElement("div"); host.id="host-fixture";
    host.innerHTML='<a id="skip-focus" href="#focus-target">Focusable skip</a> <a id="skip-plain" href="#plain-target">Plain skip</a> <a id="cancel-link" href="#focus-target">Cancelled</a> <a id="context-link" href="#focus-target">Context</a> <a id="download-link" href="/payload.txt" download="native.txt">Download</a> <a id="external-link" href="/landing">External</a> <a id="encoded-link" href="#encoded%20target">Encoded</a> <a id="literal-link" href="#literal-target">Literal</a> <a id="named-link" href="#named-target">Named</a> <a id="missing-link" href="#missing">Missing</a> <a id="top-link" href="#top">Top</a> <a id="nested-link" href="#nested-target">Nested</a>';
    document.querySelector("#dispatch").prepend(host);
    const targets=document.createElement("div");
    targets.innerHTML='<div id="focus-target" tabindex="-1">Focusable target</div><a id="after-focus" href="#top">After focus</a><div id="plain-target">Plain target</div><a id="after-plain" href="#top">After plain</a><div id="encoded target">Encoded target</div><div id="literal-target">Literal target</div><a name="named-target">Named target</a><div id="nested-box"><p>Nested host content</p><div id="nested-target">Nested destination</div><p>Nested trailing content</p></div>';
    document.querySelector("[data-myelin-root]").append(targets);
    const outside=document.createElement("div");outside.id="outside-root";
    outside.innerHTML='<div id="host-box"><p>Unrelated host root</p><button id="host-focus">Host focus target</button></div>';
    document.body.append(outside);
    document.querySelector("#cancel-link").addEventListener("click",event=>event.preventDefault());
    globalThis.activations=[];document.addEventListener("click",event=>activations.push({trusted:event.isTrusted,prevented:event.defaultPrevented}));
  })()`;
  const prepare = async (mode, reduced, manual) => {
    await navigate({ mode, reduced });
    if (mode === "ready" && manual) await click("#pause");
    await evaluate(hostFixture);
    await until('getComputedStyle(document.querySelector("#nested-box")).scrollBehavior==="smooth" && document.querySelector("#nested-box").scrollHeight>document.querySelector("#nested-box").clientHeight');
  };
  const state = () => evaluate('({hash:location.hash,focus:document.activeElement.id,calls:probe.calls,hashes:probe.hashes,activations})');
  for (const reduced of [false, true]) for (const manual of [false, true]) {
    for (const [selector, input] of [
      ["#skip-focus", "pointer"], ["#skip-plain", "Enter"], ["#cancel-link", "pointer"],
      ["#encoded-link", "pointer"], ["#literal-link", "pointer"], ["#named-link", "Enter"],
      ["#missing-link", "pointer"], ["#top-link", "Enter"], ["#details-link", "pointer"],
    ]) {
      const results = [];
      for (const mode of ["native", "ready"]) {
        await prepare(mode, reduced, manual);
        const historyBefore = await cdp.send("Page.getNavigationHistory");
        if (input === "pointer") await click(selector);
        else { await evaluate(`document.querySelector(${JSON.stringify(selector)}).focus();probe.calls=[]`); await key("Enter"); }
        await wait();
        const first = await state();
        const historyAfter = await cdp.send("Page.getNavigationHistory");
        first.createdHistoryEntry = historyAfter.entries[historyAfter.currentIndex].id !== historyBefore.entries[historyBefore.currentIndex].id;
        await key("Tab");
        first.nextTab = await evaluate("document.activeElement.id");
        assert.deepEqual(first.calls, [], "Policy does not issue scrolling calls for native activation");
        assert(first.activations.length && first.activations.every((event) => event.trusted));
        if (selector === "#skip-focus") assert.equal(first.focus, "focus-target");
        if (selector === "#skip-plain") assert.equal(first.nextTab, "after-plain");
        if (selector === "#cancel-link") assert.equal(first.hash, "");
        results.push(first);
      }
      assert.deepEqual(results[1], results[0], `${selector}, reduced=${reduced}, manual=${manual}`);
      receipt.navigation.push({ reduced, manual, selector, input, native: results[0], candidate: results[1] });
    }
    for (const activation of [{ button: "middle" }, { modifiers: 4 }, { modifiers: 8 }, { target: "_blank" }, { baseTarget: "_blank" }]) {
      for (const mode of ["native", "ready"]) {
        await prepare(mode, reduced, manual);
        if (activation.target) await evaluate('document.querySelector("#context-link").target="_blank"');
        if (activation.baseTarget) await evaluate('const base=document.createElement("base");base.target="_blank";document.head.append(base)');
        const before = new Set((await browserCdp.send("Target.getTargets")).targetInfos.map((info) => info.targetId));
        await click("#context-link", activation);
        await wait(300);
        const added = (await browserCdp.send("Target.getTargets")).targetInfos.filter((info) => info.type === "page" && !before.has(info.targetId));
        assert.equal(added.length, 1, `Native browsing context: ${JSON.stringify(activation)}`);
        assert.equal(new URL(added[0].url).hash, "#focus-target", "New browsing context reaches its native fragment");
        assert.equal(await evaluate("location.hash"), "", "Original browsing context must not navigate");
        assert.deepEqual(await evaluate("probe.calls"), []);
        receipt.navigation.push({ mode, reduced, manual, activation, destination: added[0].url, originalHash: "" });
        for (const info of added) await browserCdp.send("Target.closeTarget", { targetId: info.targetId });
        await cdp.send("Page.bringToFront");
      }
    }
    for (const mode of ["native", "ready"]) {
      await prepare(mode, reduced, manual);
      await click("#context-link", { button: "right" });
      await key("Escape");
      assert.equal(await evaluate("location.hash"), "");
      assert.deepEqual(await evaluate("probe.calls"), []);
      const downloads = path.join(directory, `downloads-${mode}-${reduced}-${manual}`);
      await mkdir(downloads);
      await browserCdp.send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads, eventsEnabled: true });
      const download = browserCdp.event("Browser.downloadWillBegin");
      const downloadFinished = browserCdp.event("Browser.downloadProgress", (event) => ["completed", "canceled"].includes(event.state));
      await click("#download-link");
      const downloadEvent = await download;
      const finished = await downloadFinished;
      assert.equal(downloadEvent.suggestedFilename, "native.txt");
      assert.equal(finished.guid, downloadEvent.guid);
      assert.equal(finished.state, "completed");
      assert.equal(await evaluate("location.hash"), "");
      assert.equal(await readFile(path.join(downloads, "native.txt"), "utf8"), "Native download fixture\n");
      receipt.navigation.push({ mode, reduced, manual, cases: "right-click stays native; actual download bytes", download: downloadEvent.suggestedFilename });
      const loaded = cdp.event("Page.loadEventFired");
      await click("#external-link");
      await loaded;
      assert.equal(await evaluate("location.pathname"), "/landing");
      receipt.navigation.push({ mode, reduced, manual, cases: "external navigation remains native" });
    }
    const historyResults = [];
    for (const mode of ["native", "ready"]) {
      await navigate({ mode, reduced, hash: "#details" });
      assert.equal(await evaluate("location.hash"), "#details");
      assert.ok(await evaluate("scrollY") > 0);
      await prepare(mode, reduced, manual);
      await click("#skip-focus");
      await wait();
      const firstHistory = await cdp.send("Page.getNavigationHistory");
      await click("#skip-focus");
      await wait();
      const repeatedHistory = await cdp.send("Page.getNavigationHistory");
      assert.equal(repeatedHistory.entries[repeatedHistory.currentIndex].id, firstHistory.entries[firstHistory.currentIndex].id, "Repeated fragment must not add duplicate history");
      assert.deepEqual(await evaluate("probe.hashes"), ["#focus-target"]);
      await click("#skip-plain");
      await wait();
      const entries = await cdp.send("Page.getNavigationHistory");
      await cdp.send("Page.navigateToHistoryEntry", { entryId: entries.entries[entries.currentIndex - 1].id });
      await until('location.hash==="#focus-target"');
      await wait();
      const back = await evaluate('({y:scrollY,focus:document.activeElement.id})');
      await cdp.send("Page.navigateToHistoryEntry", { entryId: entries.entries[entries.currentIndex].id });
      await until('location.hash==="#plain-target"');
      await wait();
      const forward = await evaluate('({y:scrollY,focus:document.activeElement.id})');
      assert.deepEqual(await evaluate("probe.calls"), []);
      await evaluate('document.querySelector("#nested-box").scrollTo({top:400,behavior:"instant"})');
      await click("#literal-link");
      await wait();
      const nestedEntries = await cdp.send("Page.getNavigationHistory");
      await cdp.send("Page.navigateToHistoryEntry", { entryId: nestedEntries.entries[nestedEntries.currentIndex - 1].id });
      await until('location.hash==="#plain-target"');
      await wait();
      const nestedBack = await evaluate('document.querySelector("#nested-box").scrollTop');
      historyResults.push({ back, forward, nestedBack });
      receipt.navigation.push({ mode, reduced, manual, initialManual: false,
        cases: "initial/repeated fragments, viewport/focus and nested history restoration",
        hashes: await evaluate("probe.hashes"), back, forward, nestedBack });
    }
    assert.deepEqual(historyResults[1], historyResults[0], "History restoration matches browser-owned reference");
    const exceptionResults = [];
    for (const mode of ["native", "ready"]) {
      await prepare(mode, reduced, manual);
      assert.equal(await evaluate("getComputedStyle(document.documentElement).scrollBehavior"), "auto");
      await click("#details-link");
      const autoPosition = await evaluate("scrollY");
      await wait(300);
      assert.equal(await evaluate("scrollY"), autoPosition, "Effective generated auto default remains non-smooth");
      await evaluate('document.documentElement.style.scrollBehavior="smooth"');
      await click("#top-link");
      await wait(700);
      await click("#skip-focus");
      const smoothStart = await evaluate("scrollY");
      await until(`scrollY!==${smoothStart}`);
      const smoothDuring = await evaluate("scrollY");
      assert.notEqual(smoothDuring, smoothStart, "Host override causes actual native smooth movement, even while paused/reduced");
      assert.deepEqual(await evaluate("probe.calls"), []);
      await wait(700);
      await click("#nested-link");
      await wait(1000);
      const nestedFragmentPosition = await evaluate('document.querySelector("#nested-box").scrollTop');
      assert.equal(await evaluate('getComputedStyle(document.querySelector("#nested-box")).scrollBehavior'), "smooth");
      await evaluate('document.querySelector("#nested-box").scrollTo({top:0,behavior:"instant"});document.querySelector("#host-box").scrollTo({top:0,behavior:"instant"});document.querySelector("#nested-box").scrollTo({top:700});document.querySelector("#host-box").scrollTo({top:700});probe.calls=[]');
      const positions = await evaluate('[document.querySelector("#nested-box").scrollTop,document.querySelector("#host-box").scrollTop]');
      await until(`document.querySelector("#nested-box").scrollTop>${positions[0]} && document.querySelector("#host-box").scrollTop>${positions[1]}`);
      const moving = await evaluate('[document.querySelector("#nested-box").scrollTop,document.querySelector("#host-box").scrollTop]');
      assert(moving.every((value, index) => value > positions[index]), "Nested and unrelated host smooth scrolling remain active");
      assert.deepEqual(await evaluate("probe.calls"), []);
      await evaluate('document.querySelector("#host-box").scrollTo({top:0,behavior:"instant"});document.querySelector("#host-focus").focus();probe.calls=[]');
      await until('document.querySelector("#host-box").scrollTop>0');
      const focusScroll = await evaluate('document.querySelector("#host-box").scrollTop');
      await evaluate('document.querySelector("#nested-box").scrollIntoView({behavior:"instant",block:"center"});document.querySelector("#nested-box").scrollTo({top:0,behavior:"instant"});probe.calls=[]');
      const point = await evaluate('(()=>{const r=document.querySelector("#nested-box").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", ...point, deltaX: 0, deltaY: 200 });
      await until('document.querySelector("#nested-box").scrollTop>0');
      assert.deepEqual(await evaluate("probe.calls"), []);
      exceptionResults.push(nestedFragmentPosition);
      receipt.navigation.push({ mode, reduced, manual,
        cases: "emitted auto vs host smooth, nested fragment/host imperative/focus/native wheel exceptions",
        autoPosition, smoothStart, smoothDuring, nestedFragmentPosition, positions, moving, focusScroll, wheelScroll: await evaluate('document.querySelector("#nested-box").scrollTop') });
    }
    assert.equal(exceptionResults[1], exceptionResults[0], "Nested fragment result matches native reference, not simulated scrolling");
  }

  await prepare("ready", false, false);
  await evaluate('document.documentElement.style.scrollBehavior="smooth";document.querySelector("#pause").focus({preventScroll:true});document.querySelector("#nested-box").scrollTo({top:700});scrollTo({top:1800});probe.calls=[]');
  await until('document.querySelector("#nested-box").scrollTop>0');
  const inFlight = await evaluate('({viewport:scrollY,nested:document.querySelector("#nested-box").scrollTop})');
  await key("Enter");
  await media(true);
  await until('document.querySelector("#motion-guidance").textContent.includes("Your system also requests reduced motion.")');
  await stopped();
  assert.deepEqual(await evaluate("probe.calls"), [], "Live manual/system changes do not issue cancellation writes");
  assert.deepEqual(await evaluate('[getComputedStyle(document.documentElement).scrollBehavior,getComputedStyle(document.querySelector("#nested-box")).scrollBehavior]'), ["smooth", "smooth"]);
  assert.equal(await evaluate('document.activeElement.id==="pause" && document.querySelector("#pause").getAttribute("aria-pressed")==="true"'), true);
  receipt.navigation.push({ cases: "Live manual/system pause during host scroll: no policy cancellation or style override; native keyboard effects are not exact-position guarantees",
    inFlight, after: await evaluate('({viewport:scrollY,nested:document.querySelector("#nested-box").scrollTop})') });

  await navigate({ query: "?hold" });
  await until("probe.ready.length===1");
  await click("#pause");
  await evaluate("probe.ready.splice(0).forEach(deliver=>deliver())");
  await stopped();
  assert.equal(await evaluate("probe.resume"), 0);
  receipt.controlled.push("Native WebGL ready delivery held until manual pause; no render/resume.");
  await navigate({ query: "" });
  await until("probe.render>1");
  await click("#pause");
  await evaluate('scrollTo({top:document.body.scrollHeight,behavior:"instant"})');
  await wait();
  await stopped();
  await evaluate('scrollTo({top:0,behavior:"instant"})');
  await stopped();
  receipt.native.push("Genuine offscreen exit/return while paused.");
  await evaluate('document.documentElement.classList.add("myelin-motion-enabled");document.querySelector("#pause").setAttribute("aria-pressed","false");document.querySelector("[data-motion-policy]").setAttribute("data-motion-policy","user-toggle")');
  await stopped();
  await evaluate('Object.defineProperty(document,"hidden",{configurable:true,value:true});document.dispatchEvent(new Event("visibilitychange"));Object.defineProperty(document,"hidden",{configurable:true,value:false});document.dispatchEvent(new Event("visibilitychange"))');
  await stopped();
  receipt.controlled.push("Forged DOM policy/pressed state and controlled visibility transitions do not resume real scheduling.");
  await navigate({ mode: "failure", query: "" });
  await until('document.querySelector("[data-myelin-root]").dataset.myelinPresentationState==="fallback"');
  await click("#pause");
  await stopped();
  receipt.native.push("Actual throwing worker module falls back and remains paused.");
  await navigate({ query: "" });
  await until("probe.render>1");
  await evaluate("probe.throwPause=true");
  await click("#pause");
  await until('document.querySelector("#pause").disabled');
  assert.equal(await evaluate('document.querySelector("#pause").getAttribute("aria-pressed")'), "false");
  assert.ok(await evaluate("probe.terminated>0 && probe.failures.some(f=>f.reason==='pause-failed')"));
  await stopped();
  receipt.controlled.push("Throwing worker pause transport: disabled/unpressed, owned work terminated, explicit diagnostic.");
  for (const mutation of [
    'const r=document.querySelector("[data-myelin-root]"),p=r.parentNode;r.remove();p.append(r)',
    'const r=document.querySelector("[data-myelin-root]"),p=document.createElement("article");r.before(p);p.append(r);p.remove();document.body.append(p)',
    'const e=document.querySelector("#motion-guidance"),p=e.parentNode;e.remove();p.append(e)',
    'const e=document.querySelector("#pause");e.replaceWith(e.cloneNode(true))',
    'myelin.cancelOwner("$app")', "myelin.destroy()", 'dispatchEvent(new PageTransitionEvent("pagehide"))',
  ]) {
    await navigate({ query: "" });
    await until("probe.render>1");
    await evaluate(`globalThis.priorControl=document.querySelector("#pause");(()=>{${mutation}})()`);
    await wait();
    assert.equal(await evaluate("priorControl.disabled"), true, mutation);
    await stopped();
    receipt.controlled.push({ mutation, cases: "Injected DOM/lifecycle fault; real scheduling stops." });
  }
  await cdp.send("Emulation.setScriptExecutionDisabled", { value: true });
  let loaded = cdp.event("Page.loadEventFired");
  await cdp.send("Page.navigate", { url: `${origin}/ready/` });
  await loaded;
  await cdp.send("Emulation.setScriptExecutionDisabled", { value: false });
  assert.equal(await evaluate('document.querySelector("#pause").disabled'), true);
  assert.match(await evaluate('document.querySelector("#motion-guidance").textContent'), /unavailable/);
  assert.equal(await evaluate('getComputedStyle(document.querySelector("[data-myelin-root]"),"::before").animationName'), "none");
  receipt.native.push("No-JS static CSS/content and disabled control.");
  for (const fault of [
    'new MutationObserver(()=>{const r=document.querySelector("[data-myelin-prerender]");if(r)r.setAttribute("data-myelin-prerender-digest","tampered")}).observe(document,{childList:true,subtree:true})',
    'globalThis.matchMedia=()=>{throw new Error("controlled media failure")}',
    "globalThis.MutationObserver=undefined",
  ]) {
    const injected = await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: fault });
    loaded = cdp.event("Page.loadEventFired");
    await cdp.send("Page.navigate", { url: `${origin}/ready/` });
    await loaded;
    assert.equal(await evaluate('document.querySelector("#pause").disabled'), true);
    assert.equal(await evaluate("probe.render"), 0);
    assert.equal(await evaluate('getComputedStyle(document.querySelector("[data-myelin-root]"),"::before").animationName'), "none");
    receipt.controlled.push({ fault, cases: "Failed initialization/handshake stays static and disabled." });
    await cdp.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: injected.identifier });
  }
  receipt.completed = true;
  console.log(JSON.stringify({ browser: receipt.browser.product, native: receipt.native.length, controlled: receipt.controlled.length, navigation: receipt.navigation.length, reveals: receipt.reveals.length, completed: true }));
} catch (error) {
  receipt.error = error.stack;
  throw error;
} finally {
  if (process.env.MYELIN_MOTION_RECEIPT) await writeFile(process.env.MYELIN_MOTION_RECEIPT, JSON.stringify(receipt, null, 2) + "\n");
  cdp?.close();
  browserCdp?.close();
  const exited = new Promise((resolve) => browser.once("exit", resolve));
  browser.kill();
  if (browser.exitCode === null) await exited;
  await new Promise((resolve) => server.close(resolve));
  await rm(profile, { recursive: true, force: true });
  await rm(directory, { recursive: true, force: true });
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => { socket.addEventListener("open", resolve, { once: true }); socket.addEventListener("error", reject, { once: true }); });
  let id = 0;
  const pending = new Map(), events = new Map();
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const promise = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) promise.reject(new Error(message.error.message));
      else promise.resolve(message.result);
    } else events.get(message.method)?.shift()?.(message.params);
  });
  return {
    send(method, params = {}) {
      const requestId = ++id;
      return new Promise((resolve, reject) => { pending.set(requestId, { resolve, reject }); socket.send(JSON.stringify({ id: requestId, method, params })); });
    },
    event(method, accept = () => true) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`CDP event timeout: ${method}`)), 15000);
        const queue = events.get(method) ?? [];
        const receive = (value) => {
          if (accept(value)) { clearTimeout(timer); resolve(value); }
          else queue.push(receive);
        };
        queue.push(receive);
        events.set(method, queue);
      });
    },
    async evaluate(expression) {
      const result = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
      return result.result.value;
    },
    close() { socket.close(); },
  };
}
