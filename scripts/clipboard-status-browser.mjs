import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const compilerRoot = await realpath(process.env.MYELIN_COMPILER_PACKAGE_ROOT ?? root);
const { loadProject } = await import(pathToFileURL(path.join(compilerRoot, "dist/project.js")));
const { buildDocument } = await import(pathToFileURL(path.join(compilerRoot, "dist/build.js")));
const { presentationAttachmentDigest, presentationAttachmentToolchainIdentity } =
  await import(pathToFileURL(path.join(compilerRoot, "dist/presentation-attachments.js")));
assert(process.env.CHROME_BIN, "Set CHROME_BIN to the approved native browser wrapper.");
assert(process.env.MYELIN_EVIDENCE_EXECUTOR?.trim(), "Explicit actual executor attribution is required.");
assert(process.env.MYELIN_CLIPBOARD_REPORT, "Set a persistent receipt path.");
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const directory = await mkdtemp(path.join(os.tmpdir(), "myelin-clipboard-status-"));
const profile = await mkdtemp(path.join(os.tmpdir(), "myelin-clipboard-browser-"));
const example = await readFile(path.join(root, "examples/clipboard-status/app.myl"), "utf8");
const fixture = example.replace("  structure\n    screen main", `  presentation
    attachment backdrop
      kind decorative-canvas
      region main
      status rendering
      profile parcelBackdrop
      inputs viewport pointer time visibility motion data-saving capability
      lifecycle initialize resize render pause resume destroy
      fallback webgl css
      limits bounded
      accessibility hidden
      requires resources decorative
  structure
    screen main motion "user-pause"
      button pause "Pause animations" motionControl true motionStatus "motion-guidance" motionFollowLabel "Decorative animations follow your system setting. Navigation and scrolling remain available." motionPausedLabel "Decorative animations paused. Navigation and scrolling remain available." motionReducedLabel "Decorative animations are reduced by your system setting. Navigation and scrolling remain available." motionPausedReducedLabel "Decorative animations paused. Your system also requests reduced motion. Navigation and scrolling remain available."
      text motion-guidance "Animations are unavailable. Navigation and scrolling remain available." live "polite"
      text rendering "Backdrop unavailable." live "polite"`);
const config = JSON.parse(await readFile(path.join(root, "examples/clipboard-status/myelin.config.json"), "utf8"));
await writeFile(path.join(directory, "app.myl"), fixture);
const project = await loadProject("app.myl", directory, "0.7");
assert.deepEqual(project.diagnostics, []);
const declaration = project.entry.presentationAttachments[0];
const renderer = `export function createAttachment({canvas}) {
  const gl=canvas.getContext("webgl2");
  if(!gl) throw new Error("WebGL unavailable");
  return { renderer:"webgl", resize(){}, pause(){}, resume(){}, destroy(){},
    render(){gl.clearColor(.1,.2,.3,1);gl.clear(gl.COLOR_BUFFER_BIT);} };
}\n`;
await writeFile(path.join(directory, "renderer.mjs"), renderer);
config.presentation = {
  profiles: { parcelBackdrop: { kind: "decorative-canvas", inputs: declaration.inputs, lifecycle: declaration.lifecycle,
    fallback: declaration.fallback, limitsProfile: "bounded", accessibility: "hidden", resourceProfile: "decorative",
    statusLabels: { static: "Backdrop unavailable.", css: "CSS backdrop.", reducedMotion: "Still backdrop.", webgl: "WebGL backdrop." } } },
  limits: { bounded: { maxCssPixels: 5_000_000, maxDprDesktop: 1.8, maxDprMobile: 1.35, maxFpsDesktop: 60,
    maxFpsMobile: 30, initializationTimeoutMs: 3000, renderTimeoutMs: 500, maxMessagesPerSecond: 120, maxMessageBytes: 4096 } },
  resources: { decorative: { allowed: ["webgl", "offscreen-canvas", "animation-frame"] } },
  bindings: { backdrop: {
    profile: "parcelBackdrop", contract: { module: "app.myl", name: "backdrop", digest: presentationAttachmentDigest("app.myl", declaration) },
    implementation: { module: "renderer.mjs", export: "createAttachment",
      integrity: `sha256-${createHash("sha256").update(renderer).digest("base64")}`, toolchain: presentationAttachmentToolchainIdentity() },
  } },
};
await buildDocument(project.entry, undefined, config, directory, true, project);
const receipt = {
  profile: "myelin-clipboard-status-evidence/1", executor: process.env.MYELIN_EVIDENCE_EXECUTOR.trim(),
  sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim(),
  sourceTree: execFileSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: root, encoding: "utf8" }).trim(),
  cleanCheckout: execFileSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).trim() === "",
  compiler: { root: compilerRoot, input: process.env.MYELIN_COMPILER_PACKAGE_ROOT ? "explicit-package-root" : "checkout-build",
    runtimeSha256: sha(await readFile(path.join(compilerRoot, "dist/targets/vanilla-component-runtime.js"))),
    clipboardSha256: sha(await readFile(path.join(compilerRoot, "dist/targets/vanilla-clipboard-runtime.js"))) },
  runnerSha256: sha(await readFile(fileURLToPath(import.meta.url))),
  fixtureSha256: sha(fixture),
  exampleSha256: sha(example),
  fixtureKind: "source-authored parcel example plus compiler-animation and typed isolated WebGL attachment",
  output: Object.fromEntries(await Promise.all(["index.html", "app.js", "styles.css", "myelin.manifest.json", "myelin.sources.json"]
    .map(async (name) => [name, sha(await readFile(path.join(directory, "dist", name)))]))),
  native: [], controlled: [], static: [], completed: false,
  limitations: [
    "Native Chrome 159 on this host only, attributed to the recorded executor; this receipt alone does not establish independent acceptance or cross-browser/hardware coverage.",
    "DOM mutations, focus and AX name checks do not prove assistive-technology announcements; manual AT/designer acceptance remains pending.",
    "Controlled clipboard branches use explicit doubles; their success strings are not native I/O evidence.",
    "Integrated actual WebGL uses SwiftShader, not a hardware renderer claim.",
    "Broader replacementReady:false, independentAcceptance:pending, routeReplacementApproved:false; legacy 31 exact/2 reuse gaps unchanged.",
  ],
};
const server = createServer(async (request, response) => {
  try {
    const name = new URL(request.url, "http://localhost").pathname.slice(1) || "index.html";
    const file = path.resolve(directory, "dist", name);
    if (!file.startsWith(path.join(directory, "dist") + path.sep)) return response.writeHead(403).end();
    const bytes = await readFile(file);
    response.writeHead(200, { "content-type": name.endsWith(".html") ? "text/html" : name.endsWith(".css") ? "text/css" : "text/javascript" }).end(bytes);
  } catch (error) {
    if (error.code === "ENOENT") return response.writeHead(404).end();
    console.error(error);
    response.writeHead(500).end();
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = spawn(process.env.CHROME_BIN, ["--headless=new", "--enable-automation", "--remote-debugging-port=0",
  `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-background-networking",
  "--disable-component-update", "--disable-sync", "--enable-webgl", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "about:blank"], { stdio: "ignore" });
const wait = (milliseconds = 40) => new Promise((resolve) => setTimeout(resolve, milliseconds));
let cdp;
try {
  let port;
  for (let attempt = 0; attempt < 200; attempt++) {
    try { port = Number((await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); break; }
    catch (error) { if (error.code !== "ENOENT") throw error; await wait(); }
  }
  assert(port, "Native browser did not start.");
  const target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" }).then((response) => response.json());
  cdp = await connect(target.webSocketDebuggerUrl);
  receipt.browser = await cdp.send("Browser.getVersion");
  assert.equal(receipt.browser.product, "Chrome/159.0.8154.59");
  receipt.commandLine = await cdp.send("Browser.getBrowserCommandLine");
  const executable = receipt.commandLine.arguments[0];
  receipt.binary = { path: executable, sha256: sha(await readFile(executable)) };
  assert.equal(receipt.binary.sha256, "5cece4d8ec2b7cbd8234951dfb3cc15010a31b51e24dd2710db11e22d4e9e315");
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Page.bringToFront");
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  await cdp.send("Browser.grantPermissions", { origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: `
    globalThis.probe = { native: [], pending: [], failures: [], feedback: [], writes: [], mutations: [], renders: 0 };
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function(message,...rest) { if(message.type==="render") probe.renders++; return send.call(this,message,...rest); };
    const mode = new URL(location.href).searchParams.get("mode");
    const nativeClipboard = navigator.clipboard;
    const nativeWrite = nativeClipboard?.writeText;
    const pending = () => document.querySelector("#outcome")?.textContent;
    document.addEventListener("myelin:clipboard-failure", event => probe.failures.push(event.detail));
    document.addEventListener("myelin:feedback-failure", event => probe.feedback.push(event.detail));
    if (mode === "unavailable") Object.defineProperty(navigator, "clipboard", { value: undefined });
    else if (mode === "getter") Object.defineProperty(navigator, "clipboard", { get() { probe.pending.push(pending()); throw new Error("private fixture getter"); } });
    else if (["throw", "reject", "controlled"].includes(mode)) Object.defineProperty(navigator, "clipboard", { value: {
      writeText(value) {
        probe.pending.push(pending());
        if (mode === "throw") throw new Error("private fixture call");
        if (mode === "reject") return Promise.reject(new Error("private fixture rejection"));
        return new Promise((resolve, reject) => probe.writes.push({value, resolve, reject}));
      }
    } });
    else if (nativeWrite) nativeClipboard.writeText = function(value) {
      const entry = { value, pending: pending(), state: "pending" }; probe.native.push(entry);
      return nativeWrite.call(this, value).then(() => { entry.state = "fulfilled"; }, error => { entry.state = "rejected"; throw error; });
    };
    if (mode === "no-observer") globalThis.MutationObserver = undefined;
  ` });
  const evaluate = (expression) => cdp.evaluate(expression);
  const until = async (expression) => {
    for (let attempt = 0; attempt < 125; attempt++) { if (await evaluate(expression)) return; await wait(); }
    throw new Error(`Timed out: ${expression}; ${JSON.stringify(await evaluate("({probe,html:document.body.innerText})"))}`);
  };
  let navigation = 0;
  const navigate = async (mode = "native") => {
    const search = `?mode=${mode}&run=${++navigation}&myelin-presentation=webgl`;
    await cdp.send("Page.navigate", { url: `${origin}/${search}` });
    await until(`location.search === ${JSON.stringify(search)} && document.querySelector("[data-myelin-root]")?.dataset.myelinHydration === "validated"`);
    await evaluate(`globalThis.originalButton=document.querySelector("#copy"); globalThis.originalTarget=document.querySelector("#outcome");
      if(typeof MutationObserver==="function") {
        globalThis.outcomeObserver=new MutationObserver(records=>probe.mutations.push(...records.map(record=>({type:record.type,text:originalTarget.textContent}))));
        outcomeObserver.observe(originalTarget,{subtree:true,childList:true,characterData:true});
      }`);
  };
  const activate = async (method = "pointer", selector = "#copy") => {
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:"center"})`);
    if (method === "pointer") {
      const box = await evaluate(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`);
      await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...box, button: "left", clickCount: 1 });
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...box, button: "left", clickCount: 1 });
    } else {
      await evaluate(`document.querySelector(${JSON.stringify(selector)}).focus()`);
      const enter = method === "Enter";
      const key = { key: enter ? "Enter" : " ", code: enter ? "Enter" : "Space", windowsVirtualKeyCode: enter ? 13 : 32 };
      await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", ...key, text: enter ? "\r" : " " });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
    }
  };
  const status = () => evaluate('document.querySelector("#outcome").textContent');
  const stable = async () => {
    const value = await evaluate(`({node:originalButton===document.querySelector("#copy"),target:originalTarget===document.querySelector("#outcome"),
      caption:originalButton.textContent,label:originalButton.getAttribute("aria-label"),focused:document.activeElement===originalButton,
      live:originalTarget.getAttribute("aria-live"),atomic:originalTarget.getAttribute("aria-atomic")})`);
    assert.deepEqual(value, { node: true, target: true, caption: "Copy reference", label: "Copy order reference", focused: true, live: "polite", atomic: "true" });
    return value;
  };
  for (const method of ["pointer", "Enter", "Space"]) {
    await navigate();
    for (let attempt = 1; attempt <= 2; attempt++) {
      await activate(method);
      await until(`probe.native.length === ${attempt} && probe.native.every(write=>write.state==="fulfilled") && originalTarget.textContent==="Reference copied."`);
      const readback = await evaluate("navigator.clipboard.readText()");
      assert.equal(readback, "ORDER-1");
      assert.ok((await evaluate("probe.native")).every((write) => write.pending === "Copying reference..."));
      const identity = await stable();
      await evaluate("myelin.invoke('rename')");
      await wait(100);
      assert.equal(await status(), "Reference copied.");
      await stable();
      receipt.native.push({ method, attempt, readback, identity, writes: await evaluate("probe.native") });
    }
    const ax = await cdp.send("Accessibility.getFullAXTree");
    assert.ok(ax.nodes.some((node) => node.role?.value === "button" && node.name?.value === "Copy order reference"));
  }
  await navigate();
  await cdp.send("Browser.setPermission", { origin, permission: { name: "clipboard-write", allowWithoutSanitization: true }, setting: "denied" });
  await cdp.send("Browser.setPermission", { origin, permission: { name: "clipboard-write", allowWithoutSanitization: false }, setting: "denied" });
  await activate();
  await until('probe.failures.some(failure=>failure.reason==="rejected")');
  assert.equal(await status(), "Could not copy the reference. Try again, or select the reference and copy it manually.");
  receipt.native.push({ case: "native-permission-denied", writes: await evaluate("probe.native"), failure: await evaluate("probe.failures"), status: await status() });
  await cdp.send("Browser.grantPermissions", { origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
  await navigate();
  const textBox = await evaluate(`(()=>{const element=document.querySelector("#commands");element.scrollIntoView({block:"center"});
    const range=document.createRange();range.selectNodeContents(element);const r=range.getBoundingClientRect();
    return {left:r.left,right:r.right,y:r.y+r.height/2};})()`);
  await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: textBox.left, y: textBox.y, button: "left", clickCount: 1 });
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: textBox.right, y: textBox.y, button: "left", buttons: 1 });
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: textBox.right, y: textBox.y, button: "left", clickCount: 1 });
  assert.equal(await evaluate("getSelection().toString()"), "ORDER-1");
  receipt.native.push({ case: "native-manual-text-selection", selected: await evaluate("getSelection().toString()") });
  await until('document.querySelector("#rendering").textContent==="WebGL backdrop." && probe.renders>1');
  await activate("pointer", "#pause");
  const pausedFrames = await evaluate("probe.renders");
  await activate();
  await until('originalTarget.textContent==="Reference copied."');
  await evaluate("myelin.invoke('rename')");
  await wait(200);
  assert.equal(await evaluate("probe.renders"), pausedFrames);
  assert.equal(await evaluate('document.querySelector("#rendering").textContent'), "WebGL backdrop.");
  assert.match(await evaluate('document.querySelector("#motion-guidance").textContent'), /paused/);
  assert.equal(await status(), "Reference copied.");
  await stable();
  assert.equal(await evaluate("navigator.clipboard.readText()"), "ORDER-1");
  receipt.native.push({ case: "clipboard-animation-attachment-independent-ownership",
    readback: await evaluate("navigator.clipboard.readText()"), renderer: "webgl/SwiftShader", pausedFrames,
    motion: await evaluate('document.querySelector("#motion-guidance").textContent'),
    rendering: await evaluate('document.querySelector("#rendering").textContent'), status: await status() });
  for (const mode of ["unavailable", "getter", "throw", "reject"]) {
    await navigate(mode);
    await activate();
    await until("probe.failures.length === 1");
    assert.equal(await status(), "Could not copy the reference. Try again, or select the reference and copy it manually.");
    assert.equal((await evaluate("probe.failures"))[0].reason, mode === "unavailable" ? "unavailable" : "rejected");
    if (mode !== "unavailable") assert.deepEqual(await evaluate("probe.pending"), ["Copying reference..."]);
    await stable();
    receipt.controlled.push({ case: mode, status: await status(), failures: await evaluate("probe.failures") });
  }
  await navigate("controlled");
  await activate();
  await activate("Enter");
  assert.equal(await status(), "Copying reference...");
  await evaluate("probe.writes[1].reject(new Error('controlled denial'))");
  await until('originalTarget.textContent.startsWith("Could not")');
  await evaluate("probe.writes[0].resolve()");
  await wait(100);
  assert.match(await status(), /^Could not/);
  await stable();
  await evaluate("myelin.invoke('copyReference'); originalButton.click()");
  assert.equal(await evaluate("probe.writes.length"), 2);
  assert.match(await status(), /^Could not/);
  receipt.controlled.push({ case: "latest-settlement-and-programmatic", status: await status(), failures: await evaluate("probe.failures") });

  for (const removal of ["root", "ancestor", "control", "target", "replacement", "detach-update-reattach"]) {
    await navigate("controlled");
    await activate();
    await evaluate(`(()=> {
      const root=document.querySelector("[data-myelin-root]");
      const node=${removal === "ancestor" ? "root.parentElement" : removal === "control" ? "originalButton" : ["target", "replacement"].includes(removal) ? "originalTarget" : "root"};
      const parent=node.parentNode,next=node.nextSibling; node.remove();
      ${removal === "detach-update-reattach" ? "myelin.invoke('rename');" : ""}
      parent.insertBefore(${removal === "replacement" ? "node.cloneNode(true)" : "node"},next);
      probe.writes[0].resolve();
    })()`);
    await wait(100);
    assert.equal(await evaluate("originalTarget.textContent"), removal === "detach-update-reattach"
      ? "The current reference can also be selected and copied manually." : "Select the reference to copy it manually.");
    assert.notEqual(await status(), "Reference copied.");
    await activate();
    await evaluate("probe.writes[1].resolve()");
    await until('document.querySelector("#outcome").textContent==="Reference copied."');
    receipt.controlled.push({ case: removal, status: await status(), diagnostics: await evaluate("probe.feedback") });
  }
  await navigate("controlled");
  const selectors = await evaluate('[...document.querySelectorAll("button[data-action]")].map(button=>"#"+button.id)');
  for (const selector of selectors) await activate("pointer", selector);
  assert.deepEqual(await evaluate("probe.writes.map(write=>write.value)"), ["ORDER-1", "ORDER-2", "ORDER-3", "ORDER-1"]);
  await evaluate("probe.writes[1].resolve();probe.writes[3].resolve()");
  await wait(100);
  assert.deepEqual(await evaluate('[...document.querySelectorAll("[aria-atomic]")].map(target=>target.textContent)'),
    ["Copying reference...", "Reference copied.", "Copying reference...", "Projected reference copied."]);
  await evaluate("myelin.invoke('hide');myelin.invoke('show');probe.writes[0].resolve();probe.writes[2].resolve()");
  await wait(100);
  receipt.controlled.push({ case: "component-projection-conditional-independence",
    statuses: await evaluate('[...document.querySelectorAll("[aria-atomic]")].map(target=>target.textContent)') });

  await navigate("no-observer");
  assert.equal(await evaluate("originalButton.disabled"), true);
  assert.equal(await status(), "Select the reference to copy it manually.");
  assert.ok((await evaluate("probe.feedback")).some((failure) => failure.reason === "mutation-observer-unavailable"));
  receipt.static.push({ case: "no-observer", diagnostics: await evaluate("probe.feedback") });
  await cdp.send("Emulation.setScriptExecutionDisabled", { value: true });
  await cdp.send("Page.navigate", { url: `${origin}/?mode=no-js` });
  await until('location.search==="?mode=no-js" && document.querySelector("#outcome")');
  const staticState = await evaluate(`({disabled:[...document.querySelectorAll("button")].every(button=>button.disabled),
    text:document.querySelector("#outcome").textContent,selectable:getComputedStyle(document.querySelector("#commands")).userSelect,
    runtime:typeof myelin})`);
  assert.equal(staticState.disabled, true);
  assert.equal(staticState.text, "Select the reference to copy it manually.");
  assert.notEqual(staticState.selectable, "none");
  assert.equal(staticState.runtime, "undefined");
  receipt.static.push({ case: "no-js", ...staticState });
  receipt.completed = true;
} catch (error) {
  receipt.failure = { message: error.message, stack: error.stack };
  process.exitCode = 1;
} finally {
  await mkdir(path.dirname(path.resolve(process.env.MYELIN_CLIPBOARD_REPORT)), { recursive: true });
  await writeFile(process.env.MYELIN_CLIPBOARD_REPORT, JSON.stringify(receipt, null, 2) + "\n");
  console.log(JSON.stringify({ completed: receipt.completed, native: receipt.native.length,
    controlled: receipt.controlled.length, static: receipt.static.length, failure: receipt.failure?.message,
    report: process.env.MYELIN_CLIPBOARD_REPORT }));
  cdp?.close();
  const exited = new Promise((resolve) => browser.once("exit", resolve));
  browser.kill();
  await exited;
  await new Promise((resolve) => server.close(resolve));
  await rm(profile, { recursive: true, force: true });
  await rm(directory, { recursive: true, force: true });
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    const operation = pending.get(message.id);
    if (!operation) return;
    pending.delete(message.id);
    clearTimeout(operation.timeout);
    if (message.error) operation.reject(new Error(message.error.message));
    else operation.resolve(message.result);
  });
  return {
    send(method, params = {}) {
      const id = ++sequence;
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => { pending.delete(id); reject(new Error("CDP timeout: " + method)); }, 15000);
        pending.set(id, { resolve, reject, timeout });
        socket.send(JSON.stringify({ id, method, params }));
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
