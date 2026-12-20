import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { loadProject } from "../dist/project.js";
import { buildDocument } from "../dist/build.js";

const chrome = process.env.CHROME_BIN;
assert(chrome, "Set CHROME_BIN to an existing native Chrome; this script never downloads a browser.");
const root = await mkdtemp(path.join(os.tmpdir(), "myelin-neutral-browser-"));
const profile = path.join(root, "browser-profile");
await mkdir(profile);
const receipt = { profile: "myelin-neutral-browser/1", browser: null, observations: {}, completed: false };
const plain = `app "Plain"
  structure
    screen main
      section content
        heading title "Hello" level 1
        text introduction "A small interface."
`;
const sources = { plain, renamed: plain.replace('"Plain"', '"Different product"') };
sources.responsive = plain.replace("section content", 'section content layout "grid" columns 2') + `  responsive
    breakpoint first max 800
      hide content
      stack content
    breakpoint second max 600
      show content
    breakpoint third max 400
      stack content
`;
for (const name of ["reading", "operations", "settings"]) {
  sources[name] = await readFile(new URL(`../examples/neutral-presentation/${name}/app.myl`, import.meta.url), "utf8");
}
sources["reading-changed"] = sources.reading.replace('"spacious"', '"compact"').replaceAll('"system-serif"', '"system-sans"')
  .replace('"65ch"', '"40ch"').replace('"#fffaf2"', '"#ffffff"').replace('typography "display"', 'typography "heading"');
sources["operations-changed"] = sources.operations.replace("columns 3", "columns 2").replace('"compact"', '"spacious"');
sources.motion = await readFile(new URL("../examples/page-motion/app.myl", import.meta.url), "utf8");
sources["pause-only"] = sources.motion.replaceAll(' reveal "viewport"', "").replaceAll(' reveal "once"', "");
let server, browser, cdp;
try {
  for (const [name, source] of Object.entries(sources)) {
    const directory = path.join(root, name);
    await mkdir(directory);
    await writeFile(path.join(directory, "app.myl"), source);
    if (name.startsWith("operations")) await writeFile(path.join(directory, "components.myl"),
      await readFile(new URL("../examples/neutral-presentation/operations/components.myl", import.meta.url)));
    const project = await loadProject("app.myl", directory, "0.8");
    assert.deepEqual(project.diagnostics, []);
    await buildDocument(project.entry, undefined, {
      languageVersion: "0.8", entries: ["app.myl"],
      targets: [{ id: "web", type: "vanilla", outDir: "dist" }],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
    }, directory, true, project);
  }
  server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url, "http://localhost").pathname);
      const file = path.resolve(root, "." + pathname + (pathname.endsWith("/") ? "index.html" : ""));
      if (!file.startsWith(root + path.sep)) return response.writeHead(403).end();
      const bytes = await readFile(file);
      response.writeHead(200, { "content-type": { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" }[path.extname(file)] ?? "application/octet-stream" }).end(bytes);
    } catch (error) {
      if (error.code !== "ENOENT") console.error(error);
      response.writeHead(404).end();
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  browser = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
    "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-component-update",
    "--disable-sync", "about:blank"], { stdio: "ignore" });
  let port;
  for (let attempt = 0; attempt < 200; attempt++) {
    try { port = Number((await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); break; }
    catch (error) { if (error.code !== "ENOENT") throw error; await wait(50); }
  }
  assert(port, "Native browser did not start");
  const target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" }).then((result) => result.json());
  cdp = await connect(target.webSocketDebuggerUrl);
  await cdp.send("Page.enable");
  receipt.browser = await cdp.send("Browser.getVersion");
  await cdp.send("Page.addScriptToEvaluateOnNewDocument", { source: `
    globalThis.probe={observers:0,timers:0,visibility:0,media:0};
    const IO=IntersectionObserver, timeout=setTimeout, listen=document.addEventListener.bind(document), media=matchMedia;
    globalThis.IntersectionObserver=class extends IO {constructor(...args){super(...args);probe.observers++;}};
    globalThis.setTimeout=(...args)=>{probe.timers++;return timeout(...args);};
    document.addEventListener=(type,...args)=>{if(type==="visibilitychange")probe.visibility++;return listen(type,...args);};
    globalThis.matchMedia=(...args)=>{probe.media++;return media(...args);};
  ` });
  async function navigate(name, width = 1200, scripting = true) {
    await cdp.send("Emulation.setScriptExecutionDisabled", { value: !scripting });
    await cdp.send("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.send("Page.navigate", { url: `${origin}/${name}/dist/` });
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await cdp.evaluate(`location.pathname === "/${name}/dist/" && document.readyState === "complete" &&
        ${scripting ? 'document.querySelector("[data-myelin-root]")?.dataset.myelinHydration === "validated"' : '!!document.querySelector("h1")'}`)) return;
      await wait(40);
    }
    throw new Error(`Failed to load/hydrate ${name}: ${await cdp.evaluate("document.body.innerText")}`);
  }
  const observe = () => cdp.evaluate(`(()=>{
    const main=document.querySelector("main"), section=document.querySelector("section"), title=document.querySelector("h1");
    const style=getComputedStyle(main), before=getComputedStyle(document.querySelector("[data-myelin-root]"),"::before");
    return {width:main.getBoundingClientRect().width,gap:parseFloat(style.gap)||0,minHeight:style.minHeight,
      font:getComputedStyle(document.body).fontFamily,background:getComputedStyle(document.body).backgroundColor,
      titleSize:getComputedStyle(title).fontSize,scheme:getComputedStyle(document.documentElement).colorScheme,
      scroll:getComputedStyle(document.documentElement).scrollBehavior,before:before.content,
      sectionBackground:section?getComputedStyle(section).backgroundColor:null,probe:globalThis.probe};
  })()`);
  for (const name of ["plain", "renamed", "reading", "reading-changed", "operations", "operations-changed", "settings"]) {
    await navigate(name);
    receipt.observations[name] = await observe();
  }
  const p = receipt.observations.plain;
  assert.equal(p.before, "none");
  assert.equal(p.scheme, "normal");
  assert.equal(p.scroll, "auto");
  assert.equal(p.minHeight, "0px");
  assert.equal(p.sectionBackground, "rgba(0, 0, 0, 0)");
  assert.deepEqual(p.probe, { observers: 0, timers: 0, visibility: 0, media: 0 });
  assert.deepEqual(receipt.observations.renamed, p);
  const displays = [];
  for (const width of [900, 700, 500, 390]) {
    await navigate("responsive", width);
    displays.push(await cdp.evaluate('getComputedStyle(document.getElementById("content")).display'));
  }
  assert.deepEqual(displays, ["grid", "none", "grid", "flex"]);
  receipt.observations.responsive = { widths: [900, 700, 500, 390], displays };
  const reading = receipt.observations.reading, changed = receipt.observations["reading-changed"];
  assert.ok(reading.width > changed.width, "Authored readable measure changes computed width");
  assert.ok(reading.gap > changed.gap, "Authored density changes computed gap");
  assert.notEqual(reading.font, changed.font);
  assert.notEqual(reading.background, changed.background);
  assert.notEqual(reading.titleSize, changed.titleSize);
  await navigate("operations");
  const columns = () => cdp.evaluate('getComputedStyle(document.getElementById("summary")).gridTemplateColumns.split(" ").length');
  assert.equal(await columns(), 3);
  await cdp.evaluate(`globalThis.inspected=document.querySelector('button[data-action="inspectItem"]').id; document.getElementById(inspected).click(); document.getElementById("reorder").click()`);
  assert.equal(await cdp.evaluate('document.getElementById(inspected).textContent'), "Inspected");
  await navigate("operations-changed");
  assert.equal(await columns(), 2);
  assert.ok(receipt.observations["operations-changed"].gap > receipt.observations.operations.gap);
  await navigate("operations", 390);
  assert.equal(await cdp.evaluate('getComputedStyle(document.getElementById("summary")).display'), "flex");
  assert.equal(await cdp.evaluate('getComputedStyle(document.querySelector(\'li > [data-myelin-kind="group"]\')).flexDirection'), "column");
  for (const name of ["reading", "operations", "settings"]) {
    await navigate(name, 390);
    assert.ok(await cdp.evaluate("document.documentElement.scrollWidth <= innerWidth"), `${name} overflows narrow viewport`);
  }
  await navigate("settings");
  assert.equal(await cdp.evaluate('document.getElementById("save").disabled'), true);
  await cdp.evaluate('document.getElementById("review").click(); document.getElementById("save").click()');
  assert.equal(await cdp.evaluate('myelin.getState().saveStatus'), "saved");
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
  assert.equal(await cdp.evaluate('getComputedStyle(document.activeElement).outlineStyle'), "solid");
  await navigate("reading", 390, false);
  assert.equal(await cdp.evaluate('document.querySelector("[data-myelin-root]").dataset.myelinHydration ?? null'), null);
  assert.ok(await cdp.evaluate('document.querySelector("article").innerText.length > 100'));
  await navigate("settings", 390, false);
  assert.equal(await cdp.evaluate('document.getElementById("save").disabled'), true);
  assert.equal(await cdp.evaluate('document.getElementById("savedState").textContent'), "unchanged");
  await navigate("motion");
  assert.equal(await cdp.evaluate('document.getElementById("pause").disabled'), false);
  const button = await cdp.evaluate('(()=>{const r=document.getElementById("pause").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
  await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...button, button: "left", clickCount: 1 });
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...button, button: "left", clickCount: 1 });
  assert.equal(await cdp.evaluate('document.getElementById("pause").getAttribute("aria-pressed")'), "true");
  assert.equal(await cdp.evaluate('getComputedStyle(document.getElementById("schedule")).opacity'), "1");
  await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await navigate("motion");
  assert.equal(await cdp.evaluate('getComputedStyle(document.getElementById("schedule")).opacity'), "1");
  await cdp.evaluate('myelin.destroy()');
  assert.equal(await cdp.evaluate('document.getElementById("pause").disabled'), true);
  await navigate("pause-only");
  assert.equal(await cdp.evaluate("probe.observers"), 0);
  assert.equal(await cdp.evaluate('document.getElementById("pause").disabled'), false);
  receipt.completed = true;
  receipt.checks = ["neutral-negative", "name-independence", "causal-measure-density-font-color-hierarchy",
    "causal-grid-columns", "component-responsive", "responsive-hide-show-stack-precedence", "narrow-overflow", "keyed-state", "settings-rules",
    "keyboard-focus", "no-javascript", "explicit-motion-pause", "system-reduction", "teardown", "pause-without-reveal"];
  if (process.argv[2]) await writeFile(path.resolve(process.argv[2]), `${JSON.stringify(receipt, null, 2)}\n`);
  console.log(JSON.stringify(receipt, null, 2));
} finally {
  cdp?.close();
  if (browser && browser.exitCode === null) {
    const exited = new Promise((resolve) => browser.once("exit", resolve));
    browser.kill("SIGTERM");
    await exited;
  }
  if (server) await new Promise((resolve) => server.close(resolve));
  await rm(root, { recursive: true, force: true });
}

function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => { socket.addEventListener("open", resolve, { once: true }); socket.addEventListener("error", reject, { once: true }); });
  let id = 0;
  const pending = new Map();
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    clearTimeout(request.timer);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  });
  return {
    send(method, params = {}) {
      const requestId = ++id;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(requestId); reject(new Error(`CDP timeout: ${method}`)); }, 15000);
        pending.set(requestId, { resolve, reject, timer });
        socket.send(JSON.stringify({ id: requestId, method, params }));
      });
    },
    async evaluate(expression) {
      const result = await this.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
      return result.result.value;
    },
    close() { for (const request of pending.values()) clearTimeout(request.timer); socket.close(); },
  };
}
