import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { startServer } from "./server.mjs";
import { lessons } from "./lessons.mjs";
import { sourceHash } from "./compile.mjs";

const chrome = process.env.CHROME_BIN ?? (process.platform === "darwin"
  ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : undefined);
assert.ok(chrome, "Set CHROME_BIN to an existing Chrome/Chromium executable. No browser is downloaded.");
await access(chrome);
const profile = await mkdtemp(path.join(tmpdir(), "myelin-course-browser-"));
const server = await startServer({ port: 0 });
const browser = spawn(chrome, [
  "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
  "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "about:blank",
], { stdio: "ignore" });
const exited = new Promise((resolve) => browser.once("exit", resolve));
let cdp;
try {
  let port;
  for (let attempt = 0; attempt < 100; attempt++) {
    try { port = Number((await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); break; }
    catch (error) { if (error.code !== "ENOENT") throw error; await new Promise((resolve) => setTimeout(resolve, 100)); }
  }
  assert.ok(port, "Chrome did not start.");
  const target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" }).then((response) => response.json());
  cdp = await connect(target.webSocketDebuggerUrl);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  const evaluate = (expression) => cdp.evaluate(expression);
  const wait = async (expression, message, timeout = 20_000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      if (await evaluate(expression)) return;
      await new Promise((resolve) => setTimeout(resolve, 80));
    }
    throw new Error(`${message}: ${await evaluate('document.getElementById("status")?.textContent')}`);
  };
  const navigate = async (id) => {
    const loaded = cdp.event("Page.loadEventFired");
    await cdp.send("Page.navigate", { url: `${server.url}${id ? `${id}/` : ""}` });
    await loaded;
    await wait('document.getElementById("shell")?.hidden === false', "Course did not load");
  };
  const edit = (source) => evaluate(`document.getElementById("source").value = ${JSON.stringify(source)}; document.getElementById("source").dispatchEvent(new Event("input", {bubbles:true}));`);
  const check = async (source, expected, label) => {
    await edit(source);
    await evaluate('document.getElementById("check").click()');
    await wait('["passed","incomplete","error"].includes(document.getElementById("status").dataset.state)', label);
    assert.equal(await evaluate('document.getElementById("status").dataset.state'), expected, `${label}: ${await evaluate('document.getElementById("status").textContent')}`);
  };
  console.log(`Browser: ${(await cdp.send("Browser.getVersion")).product}`);
  for (const lesson of lessons) {
    await navigate(lesson.id);
    await check(lesson.starter, "incomplete", `${lesson.id} starter must not complete`);
    await check(lesson.solution, "passed", `${lesson.id} solution`);
    assert.equal(await evaluate('document.querySelector("iframe").getAttribute("sandbox")'), "allow-scripts");
    assert.ok((await evaluate('document.getElementById("identity").textContent')).includes(sourceHash(lesson.solution)));
    console.log(`PASS ${lesson.id}: wrong-but-compiling starter, solution, source identity`);
  }
  await navigate("rules");
  const rules = lessons.find((lesson) => lesson.id === "rules");
  await check(rules.solution.replace("unless reviewStatus = reviewed", 'unless not (reviewStatus == "draft")'), "passed", "equivalent guard");
  await check(rules.error, "error", "actual type diagnostic");
  assert.match(await evaluate('document.getElementById("diagnostics").textContent'), /MYL\d+/);
  assert.equal(await evaluate('document.querySelector("iframe") === null'), true);
  await check(rules.solution, "passed", "recovery after error");
  await evaluate(`window.originalFetch = window.fetch;
    window.fetch = async (...args) => {
      const response = await window.originalFetch(...args);
      if (String(args[0]).endsWith("api/compile")) {
        window.courseResponseReady = true;
        await new Promise(resolve => { window.releaseCourseResponse = resolve; });
      }
      return response;
    };
    document.getElementById("run").click();`);
  await wait("window.courseResponseReady === true", "delayed compiler response");
  await evaluate('document.getElementById("source").value += "\\n# newer edit"; document.getElementById("source").dispatchEvent(new Event("input")); window.releaseCourseResponse(); window.fetch = window.originalFetch;');
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(await evaluate('document.querySelector("iframe") === null'), true, "stale response cannot install preview");
  await evaluate(`window.fetch = async () => new Response("Two builds are already running. Wait and Run again.", {status:429});
    document.getElementById("run").click();`);
  await wait('document.getElementById("status").dataset.state === "error"', "busy UI");
  assert.match(await evaluate('document.getElementById("status").textContent'), /429.*already running/);
  assert.equal(await evaluate('document.querySelector("iframe") === null'), true);
  await evaluate("window.fetch = window.originalFetch;");
  await evaluate('document.getElementById("check").click(); document.getElementById("check").click();');
  await wait('document.getElementById("status").dataset.state === "passed"', "repeated runs");
  await evaluate('document.getElementById("next").click()');
  assert.ok((await evaluate("location.pathname")).endsWith("/components/"));
  assert.equal(await evaluate('document.querySelector("iframe") === null'), true);
  await navigate("design");
  await check(lessons.find((lesson) => lesson.id === "design").solution, "passed", "design repeated");
  await evaluate('document.getElementById("width").value = "narrow"; document.getElementById("width").dispatchEvent(new Event("change"));');
  assert.equal(await evaluate('document.querySelector("iframe").getBoundingClientRect().width'), 360);
  const targets = await cdp.send("Target.getTargets");
  const previewTarget = targets.targetInfos.find((target) => target.type === "iframe");
  assert.ok(previewTarget, "Opaque preview should be a separate browser target.");
  const attached = await cdp.send("Target.attachToTarget", { targetId: previewTarget.targetId, flatten: true });
  const inFrame = (expression) => cdp.evaluate(expression, undefined, attached.sessionId);
  assert.equal(await inFrame('getComputedStyle(document.getElementById("actions")).flexDirection'), "column");
  assert.equal(await inFrame('(() => {try {return parent.document.title;} catch {return "blocked";}})()'), "blocked");
  assert.equal(await inFrame('(() => {try {localStorage.setItem("escape", "no"); return "allowed";} catch {return "blocked";}})()'), "blocked");
  assert.equal(await inFrame('fetch("https://example.invalid/").then(() => "allowed", () => "blocked")'), "blocked");
  console.log("PASS native preview viewport, parent/storage isolation, and network CSP");
  await navigate("intent");
  await check(lessons[0].solution, "passed", "saved progress");
  await evaluate('document.getElementById("source").focus()');
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
  assert.equal(await evaluate("document.activeElement.id"), "run", "editor does not trap Tab");
  const reloaded = cdp.event("Page.loadEventFired");
  await cdp.send("Page.reload");
  await reloaded;
  await wait('document.getElementById("shell")?.hidden === false && document.getElementById("source")?.value.includes("My review desk")', "draft reload");
  assert.ok((await evaluate('document.getElementById("progress").textContent')).includes("tasks complete"));
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: "window.confirm = () => true;" });
  await evaluate('window.confirm = () => true; document.getElementById("reset").click();');
  assert.equal(await evaluate('document.getElementById("source").value'), lessons[0].starter);
  await evaluate('document.getElementById("reset-course").click()');
  assert.equal(await evaluate('document.getElementById("progress").textContent'), "0 of 8 tasks complete");
  const storageFailure = await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: 'Storage.prototype.setItem = function() {throw new Error("Storage blocked for test");};' });
  await navigate("intent");
  await edit(lessons[0].solution);
  assert.match(await evaluate('document.getElementById("storage-warning").textContent'), /Storage blocked/);
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true, "mobile shell has no horizontal overflow");
  console.log("PASS repeated/error/stale runs, direct navigation, drafts, reset, storage failure, narrow shell");
  await cdp.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: storageFailure.identifier });
  await navigate("intent");
  await check(lessons[0].solution.replace("My review desk", "</script><script>parent.courseEscape=1</script>"), "passed", "literal markup remains text");
  assert.equal(await evaluate("window.courseEscape === undefined"), true);
  assert.match(await evaluate('document.getElementById("output").textContent'), /&lt;script&gt;/);
  for (const route of ["/", "/myelin/", "/myelin/myelin-reference/", "/myelin/myelin-compiled/"]) {
    assert.equal((await fetch(`${server.origin}${route}`)).status, 200, route);
  }
  console.log("PASS existing marketing root/base/companion routes");
  if (process.env.COURSE_SCREENSHOT) {
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    await navigate("rules");
    await check(rules.solution, "passed", "screenshot preview");
    const screenshot = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
    await writeFile(process.env.COURSE_SCREENSHOT, Buffer.from(screenshot.data, "base64"));
  }
} finally {
  cdp?.close();
  if (browser.exitCode === null) { browser.kill("SIGTERM"); await exited; }
  await server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  const events = new Map();
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(String(data));
    if (message.method && events.has(message.method)) {
      const listener = events.get(message.method);
      events.delete(message.method);
      clearTimeout(listener.timer);
      listener.resolve(message.params);
    }
    if (!message.id) return;
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id); clearTimeout(request.timer);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  });
  return {
    event(method) {
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { events.delete(method); reject(new Error(`CDP event timeout: ${method}`)); }, 20_000);
        events.set(method, { resolve, reject, timer });
      });
    },
    send(method, params = {}, sessionId) {
      const requestId = ++id;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(requestId); reject(new Error(`CDP timeout: ${method}`)); }, 20_000);
        pending.set(requestId, { resolve, reject, timer });
        socket.send(JSON.stringify({ id: requestId, method, params, sessionId }));
      });
    },
    async evaluate(expression, contextId, sessionId) {
      const result = await this.send("Runtime.evaluate", { expression, contextId, returnByValue: true, awaitPromise: true }, sessionId);
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    },
    close() {
      for (const request of pending.values()) { clearTimeout(request.timer); request.reject(new Error("CDP closed")); }
      for (const listener of events.values()) { clearTimeout(listener.timer); listener.reject(new Error("CDP closed")); }
      pending.clear(); socket.close();
    },
  };
}
