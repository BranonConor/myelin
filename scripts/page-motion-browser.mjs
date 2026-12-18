import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { spawn, execFileSync } from "node:child_process";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadProject } from "../dist/project.js";
import { buildDocument } from "../dist/build.js";
import { presentationAttachmentDigest, presentationAttachmentToolchainIdentity } from "../dist/presentation-attachments.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const chrome = process.env.CHROME_BIN;
assert(chrome, "Set CHROME_BIN to the approved native Chrome executable.");
const directory = await mkdtemp(path.join(os.tmpdir(), "myelin-page-motion-browser-"));
const profile = await mkdtemp(path.join(os.tmpdir(), "myelin-page-motion-chrome-"));
const receipt = { profile: "myelin-page-motion-evidence/1", executor: "author",
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  cleanCheckout: execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim() === "",
  native: [], controlled: [], limitations: ["No manual AT, other browsers or device certification.", "WebGL uses native Chrome with SwiftShader, not a hardware GPU claim."] };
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
  .replace('      section observations', '      text rendering "Awaiting renderer" live "polite"\n      section observations')
  .replace('      section details', Array.from({ length: 50 }, (_, index) => `      text observation${index} "Observation ${index}: sky conditions remain suitable."`).join("\n") + "\n      section details");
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
  config.targets = [{ id: "observatory-motion", type: "vanilla", outDir: mode, styling: "css-files", script: "module" }];
  config.presentation.bindings.backdrop = {
    profile: "field",
    contract: { module: "app.myl", name: "backdrop", digest: presentationAttachmentDigest("app.myl", declaration) },
    implementation: { module: "renderer.mjs", export: "createAttachment", integrity: `sha256-${createHash("sha256").update(implementation).digest("base64")}`,
      toolchain: presentationAttachmentToolchainIdentity() },
  };
  await buildDocument(project.entry, undefined, config, directory, true, project);
}
receipt.sourceSha256 = createHash("sha256").update(source).digest("hex");
receipt.candidateSha256 = createHash("sha256").update(await readFile(path.join(directory, "ready/app.js"))).digest("hex");
receipt.manifest = JSON.parse(await readFile(path.join(directory, "ready/myelin.manifest.json"), "utf8"));
const server = createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, "http://localhost").pathname;
    const file = path.resolve(directory, "." + pathname + (pathname.endsWith("/") ? "index.html" : ""));
    if (!file.startsWith(directory + path.sep)) return response.writeHead(403).end();
    await stat(file);
    response.writeHead(200, { "content-type": { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".mjs": "text/javascript" }[path.extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(response);
  } catch { response.writeHead(404).end(); }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = spawn(chrome, ["--headless=new", "--enable-automation", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run",
  "--no-default-browser-check", "--disable-background-networking", "--disable-component-update", "--disable-sync",
  "--enable-webgl", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "about:blank"], { stdio: "ignore" });
let cdp;
try {
  let port;
  for (let index = 0; index < 200; index++) {
    try { port = Number((await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); break; }
    catch { await new Promise((resolve) => setTimeout(resolve, 50)); }
  }
  assert(port, "Chrome did not start");
  const target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" }).then((value) => value.json());
  cdp = await connect(target.webSocketDebuggerUrl);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  receipt.initialVisibility = await cdp.evaluate('({state:document.visibilityState,focus:document.hasFocus()})');
  await cdp.send("Page.bringToFront");
  receipt.foregroundVisibility = await cdp.evaluate('({state:document.visibilityState,focus:document.hasFocus()})');
  receipt.browser = await cdp.send("Browser.getVersion");
  assert.match(receipt.browser.product, /159\.0\.8154\.59$/);
  receipt.commandLine = await cdp.send("Browser.getBrowserCommandLine");
  const executable = receipt.commandLine.arguments[0];
  assert(path.isAbsolute(executable), "Live CDP must identify the actual executable, not just its wrapper.");
  receipt.binary = { path: executable, sha256: createHash("sha256").update(await readFile(executable)).digest("hex") };
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  const observation = await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: `
    globalThis.motionProbe = { render: 0, resume: 0, pause: 0, terminated: 0, failures: [], ready: [], scrollCalls: [], timeline: [] };
    const sample = type => { if(motionProbe.tracing) motionProbe.timeline.push({type,time:performance.now(),x:scrollX,y:scrollY}); };
    for(const type of ["click","keydown","keyup","scroll","scrollend"]) document.addEventListener(type,()=>sample(type),true);
    matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change",()=>sample("media-change"));
    const frame = () => { sample("frame"); requestAnimationFrame(frame); }; requestAnimationFrame(frame);
    const scroll = globalThis.scrollTo;
    globalThis.scrollTo = function(...args) { sample("window-scrollTo"); motionProbe.scrollCalls.push(args); return scroll.apply(this,args); };
    const elementScroll = Element.prototype.scrollTo;
    Element.prototype.scrollTo = function(...args) { sample("element-scrollTo"); motionProbe.scrollCalls.push(args); return elementScroll.apply(this,args); };
    const scrollBy = globalThis.scrollBy;
    globalThis.scrollBy = function(...args) { sample("scrollBy"); motionProbe.scrollCalls.push(args); return scrollBy.apply(this,args); };
    const send = Worker.prototype.postMessage, terminate = Worker.prototype.terminate, listen = Worker.prototype.addEventListener;
    Worker.prototype.postMessage = function(message, ...rest) {
      if (message.type in motionProbe) motionProbe[message.type]++;
      if (message.type === "pause" && motionProbe.throwPause) throw new Error("controlled pause failure");
      return send.call(this, message, ...rest);
    };
    Worker.prototype.terminate = function() { motionProbe.terminated++; return terminate.call(this); };
    Worker.prototype.addEventListener = function(type, listener, ...rest) {
      if (type === "message") return listen.call(this, type, event => {
        if (event.data.type === "ready" && new URL(location.href).searchParams.has("hold")) motionProbe.ready.push(() => listener(event));
        else listener(event);
      }, ...rest);
      return listen.call(this, type, listener, ...rest);
    };
    document.addEventListener("myelin:motion-policy-failure", event => motionProbe.failures.push(event.detail));
  ` });
  const wait = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms));
  const evaluate = (expression) => cdp.evaluate(expression);
  const until = async (expression) => {
    for (let i = 0; i < 100; i++) { if (await evaluate(expression)) return; await wait(40); }
    assert.fail(`Timed out: ${expression}; ${JSON.stringify(await evaluate("({text:document.body.innerText,probe:motionProbe})"))}`);
  };
  const navigate = async (query = "", reduced = false, mode = "ready") => {
    await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reduced ? "reduce" : "no-preference" }] });
    const loaded = cdp.event("Page.loadEventFired");
    await cdp.send("Page.navigate", { url: `${origin}/${mode}/${query}` });
    await loaded;
    await until('document.querySelector("[data-myelin-root]").dataset.myelinHydration === "validated" && !document.querySelector("#pause").disabled');
  };
  const click = async (selector) => {
    const point = await evaluate(`(() => { const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
  };
  const key = async (key) => {
    const code = key === "Enter" ? 13 : 32;
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: key === "Space" ? " " : key, code: key, windowsVirtualKeyCode: code, text: key === "Enter" ? "\r" : " " });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: key === "Space" ? " " : key, code: key, windowsVirtualKeyCode: code });
  };
  const assertStopped = async () => {
    const before = await evaluate("motionProbe.render");
    await wait(250);
    assert.equal(await evaluate("motionProbe.render"), before, "paused render submissions");
    assert.deepEqual(await evaluate(`(() => { const e=document.querySelector("#refresh"), r=document.querySelector("#schedule"); return {
      contour:getComputedStyle(document.querySelector("[data-myelin-root]"),"::before").animationName,
      transition:getComputedStyle(e).transitionDuration, reveal:getComputedStyle(r).transform, opacity:getComputedStyle(r).opacity
    }; })()`), { contour: "none", transition: "0s", reveal: "none", opacity: "1" });
  };
  for (const query of ["?myelin-presentation=css", "?myelin-presentation=webgl"]) {
    for (const reduced of [false, true]) {
      await navigate(query, reduced);
      if (!reduced && query.includes("webgl")) await until("motionProbe.render > 1");
      const identity = await evaluate('({control:document.querySelector("#pause").outerHTML, status:document.querySelector("#rendering").textContent})');
      await evaluate('globalThis.originalPause = document.querySelector("#pause")');
      await click("#pause");
      assert.equal(await evaluate('document.querySelector("#pause").getAttribute("aria-pressed")'), "true");
      assert.equal(await evaluate('document.activeElement === originalPause'), true);
      await assertStopped();
      await evaluate('myelin.invoke("refresh"); document.querySelector("#pause").click()');
      assert.equal(await evaluate('document.querySelector("#pause") === originalPause && originalPause.getAttribute("aria-pressed")==="true"'), true);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1100, height: 850, deviceScaleFactor: 1, mobile: false });
      await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
      await until('document.querySelector("#motion-guidance").textContent === "Page motion paused. Your system also requests reduced motion."');
      await assertStopped();
      assert.equal(await evaluate('document.querySelector("#motion-guidance").textContent'), "Page motion paused. Your system also requests reduced motion.");
      await key("Enter");
      assert.equal(await evaluate('originalPause.getAttribute("aria-pressed")'), "false");
      await assertStopped();
      await key("Space");
      assert.equal(await evaluate('originalPause.getAttribute("aria-pressed")'), "true");
      await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
      await until('document.querySelector("#motion-guidance").textContent === "Page motion paused."');
      await assertStopped();
      await key("Enter");
      assert.equal(await evaluate('document.activeElement === originalPause && originalPause.textContent === "Pause page motion"'), true);
      assert.equal(await evaluate('getComputedStyle(document.querySelector("#schedule")).opacity'), "1");
      if (!reduced && query.includes("webgl")) {
        const count = await evaluate("motionProbe.render");
        await until(`motionProbe.render > ${count}`);
      }
      assert.equal(await evaluate('document.querySelector("#rendering").textContent'), identity.status);
      receipt.native.push({ query, reduced, cases: "pointer/Enter/Space, focus/name/node, system-live, unrelated action, resize, renderer independence, reveal resume, scheduling/CSS" });
    }
  }
  await navigate("?hold");
  await until("motionProbe.ready.length === 1");
  await click("#pause");
  await evaluate("motionProbe.ready.splice(0).forEach(deliver => deliver())");
  await assertStopped();
  assert.equal(await evaluate("motionProbe.resume"), 0);
  receipt.controlled.push("Native WebGL ready delivery held by test observer until manual pause; no resume or render.");
  await navigate();
  await until("motionProbe.render > 1");
  await click("#pause");
  await evaluate('scrollTo({top:document.body.scrollHeight,behavior:"instant"})');
  await wait();
  await assertStopped();
  await evaluate('scrollTo({top:0,behavior:"instant"})');
  await wait();
  await assertStopped();
  receipt.native.push({ cases: "genuine offscreen exit/return while paused" });
  await evaluate('document.documentElement.classList.add("myelin-motion-enabled"); document.querySelector("#pause").setAttribute("aria-pressed","false"); document.querySelector("[data-motion-policy]").setAttribute("data-motion-policy","user-toggle")');
  await assertStopped();
  receipt.controlled.push("Forged descriptive DOM policy/pressed/legacy class attributes do not grant scheduling or CSS resume.");
  await evaluate('Object.defineProperty(document,"hidden",{configurable:true,value:true}); document.dispatchEvent(new Event("visibilitychange")); Object.defineProperty(document,"hidden",{configurable:true,value:false}); document.dispatchEvent(new Event("visibilitychange"))');
  await assertStopped();
  receipt.controlled.push("Document visibility transitions while paused (controlled visibility property, real worker scheduling).");
  receipt.scrollInvestigation = [];
  for (const method of ["compiler", "system", "compiler", "system", "compiler", "system"]) {
    await navigate("?myelin-presentation=css");
    await evaluate('document.documentElement.style.scrollBehavior="smooth"; document.querySelector("#details-link").scrollIntoView({behavior:"instant",block:"center"})');
    await wait();
    await evaluate("motionProbe.tracing=true");
    await click("#details-link");
    await wait(70);
    if (method === "compiler") {
      await evaluate('document.querySelector("#pause").focus({preventScroll:true})');
      await key("Enter");
    } else if (method === "system") {
      await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
      await until('document.querySelector("#motion-guidance").textContent === "Motion is reduced by your system setting."');
    } else if (method === "window") await evaluate('scrollTo({left:scrollX,top:scrollY,behavior:"instant"})');
    else if (method === "element") await evaluate('document.scrollingElement.scrollTo({left:scrollX,top:scrollY,behavior:"instant"})');
    else await evaluate('motionProbe.timeline.push({type:"scrollBy",time:performance.now(),y:scrollY}); scrollBy({left:0,top:0,behavior:"instant"})');
    const stoppedPosition = await evaluate("scrollY");
    await wait(500);
    const settledPosition = await evaluate("scrollY");
    await wait(250);
    assert.equal(await evaluate("scrollY"), settledPosition, "cancellation must settle rather than continue scheduling");
    const evidence = await evaluate("({timeline:motionProbe.timeline,calls:motionProbe.scrollCalls})");
    receipt.scrollInvestigation.push({ method, stoppedPosition, settledPosition, exact: stoppedPosition === settledPosition, ...evidence });
  }
  receipt.currentPositionCancellation = receipt.scrollInvestigation.every(({exact}) => exact);
  receipt.controlled.push({ cases: "native trusted root fragment with controlled smooth CSS; timestamps and successive frame offsets retained", exactCurrentPosition: receipt.currentPositionCancellation });
  await evaluate('scrollTo({top:0,behavior:"instant"})');
  await wait();
  await click("#details-link");
  await wait(30);
  const instantPosition = await evaluate("scrollY");
  await wait(300);
  assert.ok(Math.abs(await evaluate("scrollY") - instantPosition) <= 1, "paused native fragment must remain instant under host smooth CSS");
  receipt.controlled.push({ cases: "subsequent trusted fragment is instant under controlled host smooth CSS", instantPosition });
  await navigate("?myelin-presentation=css");
  await evaluate('document.querySelector("#pause").focus(); scrollTo({top:2500,behavior:"smooth"})');
  await wait(60);
  const callsBefore = await evaluate("motionProbe.scrollCalls.length");
  await key("Enter");
  const hostPosition = await evaluate("scrollY");
  await wait(350);
  assert.equal(await evaluate("motionProbe.scrollCalls.length"), callsBefore, "pause must not submit cancellation for unowned host scrolling");
  receipt.controlled.push({ cases: "No compiler cancellation submitted for unowned native host scroll; native keyboard input may independently end scrolling.",
    hostPosition, afterInput: await evaluate("scrollY") });
  await navigate("", false, "failure");
  await until('document.querySelector("[data-myelin-root]").dataset.myelinPresentationState === "fallback"');
  await click("#pause");
  await assertStopped();
  receipt.native.push({ cases: "actual throwing worker module, static fallback and pause" });
  await navigate();
  await until("motionProbe.render > 1");
  await evaluate("motionProbe.throwPause = true");
  await click("#pause");
  await wait();
  assert.equal(await evaluate('document.querySelector("#pause").disabled'), true);
  assert.equal(await evaluate('document.querySelector("#pause").getAttribute("aria-pressed")'), "false");
  assert.ok(await evaluate("motionProbe.terminated > 0"));
  assert.ok(await evaluate('motionProbe.failures.some(f=>f.reason==="pause-failed" && f.operation==="apply")'));
  await assertStopped();
  receipt.controlled.push("Throwing worker pause transport disables control, restores guidance, terminates worker, no false pressed state.");
  for (const mutation of [
    'const r=document.querySelector("[data-myelin-root]"),p=r.parentNode; r.remove(); p.append(r)',
    'const r=document.querySelector("[data-myelin-root]"),p=document.createElement("article");r.before(p);p.append(r);p.remove();document.body.append(p)',
    'const e=document.querySelector("#motion-guidance"),p=e.parentNode;e.remove();p.append(e)',
    'const e=document.querySelector("#pause");e.replaceWith(e.cloneNode(true))',
    'myelin.cancelOwner("$app")',
    'myelin.destroy()',
    'dispatchEvent(new PageTransitionEvent("pagehide"))',
  ]) {
    await navigate();
    await until("motionProbe.render > 1");
    await evaluate(`globalThis.priorControl=document.querySelector("#pause"); (()=>{${mutation}})()`);
    await wait(100);
    assert.equal(await evaluate('priorControl.disabled'), true, mutation);
    await assertStopped();
    receipt.controlled.push({ mutation, cases: "DOM/lifecycle fault injection; real scheduling stops and control disabled" });
  }
  await cdp.send("Emulation.setScriptExecutionDisabled", { value: true });
  let loaded = cdp.event("Page.loadEventFired");
  await cdp.send("Page.navigate", { url: `${origin}/ready/` });
  await loaded;
  await cdp.send("Emulation.setScriptExecutionDisabled", { value: false });
  assert.equal(await evaluate('document.querySelector("#pause").disabled'), true);
  assert.match(await evaluate('document.querySelector("#motion-guidance").textContent'), /unavailable/);
  assert.equal(await evaluate('getComputedStyle(document.querySelector("[data-myelin-root]"),"::before").animationName'), "none");
  receipt.native.push({ cases: "no JavaScript static content, disabled control, static CSS" });
  const tamper = await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: 'document.addEventListener("DOMContentLoaded",()=>{}); new MutationObserver(()=>{const r=document.querySelector("[data-myelin-prerender]");if(r)r.setAttribute("data-myelin-prerender-digest","tampered")}).observe(document,{childList:true,subtree:true})' });
  loaded = cdp.event("Page.loadEventFired");
  await cdp.send("Page.navigate", { url: `${origin}/ready/` });
  await loaded;
  assert.equal(await evaluate('document.querySelector("#pause").disabled'), true);
  assert.equal(await evaluate('document.querySelector("[data-myelin-root]").dataset.myelinHydration'), "mismatch");
  assert.equal(await evaluate("motionProbe.render"), 0);
  receipt.controlled.push("Tampered prerender handshake fails closed without worker submissions.");
  await cdp.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: tamper.identifier });
  for (const fault of [
    'globalThis.matchMedia=()=>{throw new Error("private media failure")}',
    'globalThis.MutationObserver=undefined',
  ]) {
    const faultScript = await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: fault });
    loaded = cdp.event("Page.loadEventFired");
    await cdp.send("Page.navigate", { url: `${origin}/ready/` });
    await loaded;
    assert.equal(await evaluate('document.querySelector("#pause").disabled'), true);
    assert.equal(await evaluate("motionProbe.render"), 0);
    assert.equal(await evaluate('getComputedStyle(document.querySelector("[data-myelin-root]"),"::before").animationName'), "none");
    receipt.controlled.push({ fault, cases: "unavailable initialization remains disabled/static and reports closed diagnostic" });
    await cdp.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: faultScript.identifier });
  }
  await cdp.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: observation.identifier });
  receipt.completed = receipt.currentPositionCancellation;
  if (process.env.MYELIN_MOTION_RECEIPT) await writeFile(process.env.MYELIN_MOTION_RECEIPT, JSON.stringify(receipt, null, 2) + "\n");
  console.log(JSON.stringify({ browser: receipt.browser.product, native: receipt.native.length, controlled: receipt.controlled.length, completed: receipt.completed }));
  assert.equal(receipt.currentPositionCancellation, true, "RFC literal current-position cancellation remains qualified; see scrollInvestigation receipt.");
} finally {
  cdp?.close();
  browser.kill();
  await new Promise((resolve) => browser.once("exit", resolve));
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
    event(method) { return new Promise((resolve) => { const queue = events.get(method) ?? []; queue.push(resolve); events.set(method, queue); }); },
    async evaluate(expression) {
      const result = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
      return result.result.value;
    },
    close() { socket.close(); },
  };
}
