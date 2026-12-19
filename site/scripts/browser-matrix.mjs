import assert from "node:assert/strict";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { captureFocus } from "./focus-capture.mjs";
import { compareFocusSnapshots } from "./focus-certification.mjs";
import { buildPresentationFixture, certifyProductParity } from "./product-parity.mjs";
import { selectArtifact } from "./artifacts.mjs";

const artifact = selectArtifact();
if (artifact.id === "enhanced-local") {
  assert.equal(process.env.MYELIN_MATRIX_WIDTH, undefined, "Enhanced acceptance requires the full width matrix.");
  assert.equal(process.env.MYELIN_MATRIX_MODE, undefined, "Enhanced acceptance requires every declared state.");
  assert.equal(process.env.MYELIN_MATRIX_ROUTE, undefined, "Enhanced routes come from the artifact descriptor.");
  await import("./enhancement-acceptance.mjs");
  process.exit(process.exitCode ?? 0);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const output = path.join(root, "site/dist");
const prefix = "/myelin/";
const focusConfig = JSON.parse(await readFile(path.join(root, "site/parity/visual-conformance.json"), "utf8"));
const chrome = process.env.CHROME_BIN
  ?? (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome");
const allViewports = [
  [320, 740],
  [375, 812],
  [390, 844],
  [768, 1024],
  [1024, 768],
  [1440, 1000],
];
const allModes = [
  { id: "normal", query: "", reduced: false, javaScript: true },
  { id: "webgl", query: "?myelin-presentation=webgl", reduced: false, javaScript: true },
  { id: "reduced", query: "", reduced: true, javaScript: true },
  { id: "css", query: "?myelin-presentation=css", reduced: false, javaScript: true },
  { id: "no-js", query: "", reduced: false, javaScript: false },
];
const viewports = process.env.MYELIN_MATRIX_WIDTH
  ? allViewports.filter(([width]) => width === Number(process.env.MYELIN_MATRIX_WIDTH))
  : allViewports;
const modes = process.env.MYELIN_MATRIX_MODE
  ? allModes.filter(({ id }) => id === process.env.MYELIN_MATRIX_MODE)
  : allModes;
const routes = process.env.MYELIN_MATRIX_ROUTE === "compiled" ? ["myelin-compiled/"] : ["", "myelin-compiled/"];
const clipboardFixture = await buildClipboardFixture();
const presentationFixture = await buildPresentationFixture(root);

const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
    if (!pathname.startsWith(prefix)) return response.writeHead(404).end("Not found");
    const relative = pathname.slice(prefix.length) || "index.html";
    if (relative.startsWith("__focus-fixture/")) {
      response.writeHead(200, { "content-type": "text/html" });
      return response.end(focusFixture(relative.slice("__focus-fixture/".length)));
    }
    const fixturePrefix = ["__clipboard-fixture/", "__presentation-fixture/"].find(value => relative.startsWith(value));
    const directory = fixturePrefix ? path.join(fixturePrefix === "__clipboard-fixture/" ? clipboardFixture : presentationFixture, "dist") : output;
    const candidate = path.resolve(directory, fixturePrefix ? relative.slice(fixturePrefix.length) : relative);
    if (candidate !== directory && !candidate.startsWith(`${directory}${path.sep}`)) return response.writeHead(403).end("Forbidden");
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
    });
    createReadStream(file).pipe(response);
  } catch {
    response.writeHead(404).end("Not found");
  }
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
assert(address && typeof address === "object");
const origin = `http://127.0.0.1:${address.port}`;
const profile = await mkdtemp(path.join(os.tmpdir(), "myelin-chrome-"));
const browser = spawn(chrome, [
  "--headless=new",
  "--remote-debugging-port=0",
  `--user-data-dir=${profile}`,
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-background-networking",
  "--disable-component-update",
  "--disable-sync",
  "--metrics-recording-only",
  "--enable-webgl",
  "--enable-unsafe-webgpu",
  "--use-angle=swiftshader",
  "about:blank",
], { stdio: "ignore" });

try {
  const portFile = path.join(profile, "DevToolsActivePort");
  let port;
  for (let attempt = 0; attempt < 400; attempt += 1) {
    try {
      port = Number((await readFile(portFile, "utf8")).split("\n")[0]);
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  assert(Number.isInteger(port), "Chrome DevTools port was not created");
  const target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" }).then((response) => response.json());
  const cdp = await connect(target.webSocketDebuggerUrl);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const browserIdentity = await cdp.send("Browser.getVersion");
  console.log(`Browser matrix: ${browserIdentity.product}`);
  await certifyProductParity(cdp, origin);

  for (const route of routes) {
    for (const [width, height] of viewports) {
      for (const mode of modes) {
        await cdp.send("Emulation.setDeviceMetricsOverride", {
          width,
          height,
          deviceScaleFactor: width <= 390 ? 3 : 2,
          mobile: width <= 390,
        });
        await cdp.send("Emulation.setEmulatedMedia", {
          media: "",
          features: [{ name: "prefers-reduced-motion", value: mode.reduced ? "reduce" : "no-preference" }],
        });
        await cdp.send("Emulation.setScriptExecutionDisabled", { value: !mode.javaScript });
        const loaded = cdp.event("Page.loadEventFired");
        await cdp.send("Page.navigate", { url: `${origin}${prefix}${route}${mode.query}` });
        await loaded;
        if (mode.javaScript) {
          await cdp.evaluate("new Promise((resolve) => setTimeout(resolve, 350))", true);
        }
        const result = await cdp.evaluate(`(() => {
          const root = document.querySelector("[data-myelin-root]") || document.documentElement;
          const canvas = document.querySelector("[data-myelin-attachment]");
          return {
            title: document.title,
            main: Boolean(document.querySelector("main")),
            overflow: document.documentElement.scrollWidth > innerWidth + 1,
            overflowSize: document.documentElement.scrollWidth + "/" + document.body.scrollWidth + "/" + innerWidth,
            canvasHidden: !canvas || (canvas.getAttribute("aria-hidden") === "true" && canvas.getAttribute("role") === "presentation"),
            renderer: document.getElementById("rendererStatus")?.textContent
              ?? document.getElementById("renderer-status")?.textContent
              ?? document.querySelector(".renderer-status")?.textContent
              ?? "",
            webGpuAvailable: Boolean(navigator.gpu),
            attachmentActive: root.classList.contains("myelin-attachment-active"),
            fallbackReason: root.dataset.myelinPresentationFallback ?? "",
            editorialPaint: (() => {
              const header = document.querySelector('[data-role="page-header"]');
              if (!header) return null;
              const brand = header.querySelector('[data-role="brand"]');
              const icon = brand.querySelector("img");
              const brandText = [...brand.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
              const range = document.createRange();
              range.selectNodeContents(brandText);
              const eyebrow = document.querySelector('[data-role="eyebrow"]');
              return {
                iconFirst: brand.firstElementChild === icon && Boolean(icon.compareDocumentPosition(brandText) & Node.DOCUMENT_POSITION_FOLLOWING),
                iconRight: icon.getBoundingClientRect().right,
                textLeft: range.getBoundingClientRect().left,
                headerPaddingTop: getComputedStyle(header).paddingTop,
                headerPaddingBottom: getComputedStyle(header).paddingBottom,
                eyebrowColor: getComputedStyle(eyebrow).color,
                secondaryBackdrop: getComputedStyle(document.querySelector('[data-role="button-secondary"]')).backdropFilter,
              };
            })(),
            overflowElements: [...document.querySelectorAll("*")].flatMap((element) => {
              const rect = element.getBoundingClientRect();
              return rect.right > innerWidth + 1 || rect.left < -1
                ? [String(element.id || element.className || element.tagName)
                  + "(" + Math.round(rect.left) + ".." + Math.round(rect.right)
                  + ";" + element.scrollWidth + "/" + element.clientWidth + ")"]
                : [];
            }).slice(0, 10),
          };
        })()`);
        assert.match(result.title, /Myelin/);
        assert.equal(result.main, true, `${route || "oracle"} ${width} ${mode.id} missing main`);
        assert.equal(result.overflow, false, `${route || "oracle"} ${width} ${mode.id} overflow ${result.overflowSize}: ${result.overflowElements.join(", ")}`);
        assert.equal(result.canvasHidden, true, `${route || "oracle"} ${width} ${mode.id} exposed decorative canvas`);
        if (route) {
          assert.ok(result.editorialPaint, `${width} ${mode.id} missing editorial paint evidence`);
          assert.equal(result.editorialPaint.iconFirst, true, `${width} ${mode.id} reversed brand source order`);
          assert.ok(result.editorialPaint.iconRight < result.editorialPaint.textLeft, `${width} ${mode.id} reversed brand paint order`);
          assert.equal(result.editorialPaint.headerPaddingTop, width <= 560 ? "16px" : "24px");
          assert.equal(result.editorialPaint.headerPaddingBottom, "24px");
          assert.equal(result.editorialPaint.eyebrowColor, "rgb(167, 167, 175)");
          assert.equal(result.editorialPaint.secondaryBackdrop, "blur(12px)");
        }
        if (route && (mode.id === "css" || mode.id === "reduced" || mode.id === "no-js")) {
          assert.equal(result.attachmentActive, false, `${width} ${mode.id} activated GPU`);
        }
        if (mode.id === "webgl") {
          assert.doesNotMatch(result.renderer, /WebGPU/iu, `${route || "oracle"} ${width} ignored forced WebGL`);
          if (route) {
            assert.ok(
              result.attachmentActive
                ? result.renderer === "WebGL contour field"
                : result.renderer === "Static contour system" || result.renderer === "CSS contour field",
              `${width} forced WebGL produced misleading status: ${result.renderer} (${result.fallbackReason})`,
            );
          }
        }
      }
    }
  }

  await cdp.send("Emulation.setScriptExecutionDisabled", { value: false });
  const loaded = cdp.event("Page.loadEventFired");
  await cdp.send("Page.navigate", { url: `${origin}${prefix}myelin-compiled/?myelin-presentation=webgl` });
  await loaded;
  await cdp.evaluate("new Promise((resolve) => setTimeout(resolve, 600))", true);
  await cdp.evaluate("dispatchEvent(new PointerEvent('pointermove', { clientX: 120, clientY: 240 })); dispatchEvent(new Event('resize'));");
  const beforeHide = await cdp.evaluate(`({
    renderer: document.getElementById("renderer-status")?.textContent ?? "",
    canvas: Boolean(document.querySelector("[data-myelin-attachment]"))
  })`);
  assert.ok(["WebGL contour field", "CSS contour field", "Static contour system"].includes(beforeHide.renderer));
  await cdp.evaluate("dispatchEvent(new PageTransitionEvent('pagehide'));");
  const afterHide = await cdp.evaluate(`new Promise((resolve) => {
    const deadline = performance.now() + 2000;
    const inspect = () => {
      if (!document.querySelector("[data-myelin-attachment]")) return resolve(false);
      if (performance.now() >= deadline) return resolve(true);
      setTimeout(inspect, 20);
    };
    inspect();
  })`, true);
  assert.equal(afterHide, false, "pagehide did not release the attachment surface within 2 seconds");
  await certifyClipboard(cdp, origin);
  await certifyAdversarialFocusFixtures(cdp, origin);
  cdp.close();
  console.log(`Validated ${routes.length * viewports.length * modes.length} browser matrix cases, pointer/resize/pagehide, and nine adversarial focus fixtures.`);
} finally {
  browser.kill("SIGTERM");
  await new Promise((resolve) => browser.once("exit", resolve));
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  await rm(clipboardFixture, { recursive: true, force: true });
  await rm(presentationFixture, { recursive: true, force: true });
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

async function buildClipboardFixture() {
  const directory = await mkdtemp(path.join(os.tmpdir(), "myelin-clipboard-browser-"));
  try {
    await writeFile(path.join(directory, "app.myl"), `app "Reference lifecycle"
  structure
    screen main
      button copy-reference content = caption action "copyReference" label "Copy order reference" feedback "clipboard-success" feedbackLabel "Reference copied" feedbackDuration 1600
  state
    caption: string = "Original reference"
  behavior
    action copyReference
      copy "ORDER-37"
    action rename
      set caption = "New reference"
`);
    await writeFile(path.join(directory, "myelin.config.json"), JSON.stringify({
      languageVersion: "0.7", entries: ["app.myl"],
      targets: [{ id: "web", type: "vanilla", outDir: "dist", styling: "css-files", script: "module" }],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
    }));
    const compilerArgs = process.env.MYELIN_COMPILER_PACKAGE_ROOT
      ? [path.resolve(process.env.MYELIN_COMPILER_PACKAGE_ROOT, "dist/cli.js")]
      : ["--import", path.join(root, "node_modules/tsx/dist/loader.mjs"), path.join(root, "src/cli.ts")];
    const result = spawnSync(process.execPath, [
      ...compilerArgs, "build", "app.myl", "--config", "myelin.config.json", "--allow-unresolved",
    ], { cwd: directory, encoding: "utf8" });
    assert.equal(result.status, 0, `Clipboard fixture compilation failed: ${result.error ?? ""}\n${result.stdout}\n${result.stderr}`);
    return directory;
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

async function certifyClipboard(cdp, origin) {
  const command = "git clone https://github.com/BranonConor/myelin.git\ncd myelin && npm install\nnpm run policy:review";
  const navigate = async (fixture = false) => {
    const loaded = cdp.event("Page.loadEventFired");
    await cdp.send("Page.navigate", { url: `${origin}${prefix}${fixture ? "__clipboard-fixture/" : "myelin-compiled/?myelin-presentation=css"}` });
    await loaded;
    await cdp.evaluate(`globalThis.clipboardProbe = { failures: [], writes: [], pending: [] };
      document.addEventListener("myelin:clipboard-failure", e => clipboardProbe.failures.push(e.detail.reason));
      clipboardProbe.button = document.getElementById(${JSON.stringify(fixture ? "copy-reference" : "copy-commands")});
      clipboardProbe.button.scrollIntoView({ block: "center", behavior: "instant" });`);
    await cdp.evaluate(`new Promise((resolve, reject) => {
      const deadline = performance.now() + 3000;
      let previous = "", stable = 0;
      const inspect = () => {
        const r = clipboardProbe.button.getBoundingClientRect();
        const key = [r.x, r.y, r.width, r.height].join(",");
        stable = key === previous ? stable + 1 : 0;
        previous = key;
        if (stable >= 5 && r.top >= 0 && r.bottom <= innerHeight) return resolve();
        if (performance.now() >= deadline) return reject(new Error("Clipboard control did not stabilize"));
        setTimeout(inspect, 30);
      }; inspect();
    })`, true);
  };
  const activate = async (key) => {
    if (key) {
      const code = key === "Enter" ? 13 : 32;
      await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key, code: key === "Enter" ? "Enter" : "Space", windowsVirtualKeyCode: code, text: key === "Enter" ? "\r" : " " });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key, code: key === "Enter" ? "Enter" : "Space", windowsVirtualKeyCode: code });
    } else {
      const point = await cdp.evaluate(`(() => { const r = clipboardProbe.button.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
      await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
    }
  };
  const snapshot = () => cdp.evaluate(`({
    content: clipboardProbe.button.textContent,
    label: clipboardProbe.button.getAttribute("aria-label"),
    focus: document.activeElement === clipboardProbe.button,
    retained: document.getElementById(clipboardProbe.button.id) === clipboardProbe.button,
    failures: clipboardProbe.failures, writes: clipboardProbe.writes
  })`);
  const waitLabel = async (label) => {
    const result = await cdp.evaluate(`new Promise(resolve => {
      const deadline = performance.now() + 3000;
      const inspect = () => {
        const content = clipboardProbe.button.textContent;
        if (content === ${JSON.stringify(label)} || performance.now() >= deadline) return resolve(content);
        setTimeout(inspect, 10);
      }; inspect();
    })`, true);
    assert.equal(result, label, JSON.stringify(await snapshot()));
  };
  await navigate();
  await cdp.send("Browser.grantPermissions", { origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
  await activate();
  await waitLabel("Copied");
  assert.equal(await cdp.evaluate("navigator.clipboard.readText()", true), command, "native clipboard contents");
  assert.deepEqual(await snapshot(), {
    content: "Copied", label: "Copy local try commands", focus: true, retained: true, failures: [], writes: [],
  });
  await waitLabel("COPY");

  await cdp.evaluate(`Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
    writeText(value) { clipboardProbe.writes.push(value); return new Promise((resolve, reject) => clipboardProbe.pending.push({ resolve, reject })); }
  } });`);
  for (const key of ["Enter", " "]) {
    await activate(key);
    assert.equal((await snapshot()).content, "COPY", "pending native keyboard activation must not show success");
    await cdp.evaluate("clipboardProbe.pending.shift().resolve()");
    await waitLabel("Copied");
    await cdp.evaluate("new Promise(resolve => setTimeout(resolve, 1200))", true);
    assert.equal((await snapshot()).content, "Copied", "success must not reset early");
    await waitLabel("COPY");
  }
  assert.deepEqual((await snapshot()).writes, [command, command]);
  await activate("Enter");
  await activate("Enter");
  await cdp.evaluate("clipboardProbe.pending[1].resolve()");
  await waitLabel("Copied");
  await cdp.evaluate("clipboardProbe.pending[0].reject(new Error('older denial')); clipboardProbe.pending = [];");
  assert.deepEqual((await snapshot()).failures, []);
  await activate("Enter");
  assert.equal((await snapshot()).content, "COPY");
  await cdp.evaluate("clipboardProbe.pending.shift().reject(new Error('current denial'))");
  assert.deepEqual((await snapshot()).failures, ["rejected"]);
  assert.equal((await snapshot()).focus, true);

  for (const phase of ["pending", "visible", "queued-success"]) {
    for (const delivered of [false, true]) {
      await navigate(true);
      await cdp.evaluate(`Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
        writeText(value) { clipboardProbe.writes.push(value); return new Promise(resolve => clipboardProbe.pending.push({ resolve })); }
      } });`);
      await activate();
      if (phase === "visible") {
        await cdp.evaluate("clipboardProbe.pending[0].resolve()");
        await waitLabel("Reference copied");
      }
      await cdp.evaluate(`(async () => {
        const root = clipboardProbe.button.closest("[data-myelin-root]");
        const parent = root.parentNode, next = root.nextSibling;
        ${phase === "queued-success" ? "clipboardProbe.pending[0].resolve();" : ""}
        root.remove();
        ${delivered ? "await new Promise(resolve => setTimeout(resolve, 30));" : ""}
        parent.insertBefore(root, next);
        ${delivered ? "await new Promise(resolve => setTimeout(resolve, 30));" : ""}
        clipboardProbe.pending[0].resolve();
      })()`, true);
      assert.equal((await snapshot()).content, "Original reference", `${phase}/${delivered} resurrected old feedback`);
      await activate();
      await cdp.evaluate("clipboardProbe.pending[1].resolve()");
      await waitLabel("Reference copied");
      assert.equal((await snapshot()).focus, true);
      assert.equal((await snapshot()).retained, true);
      assert.deepEqual((await snapshot()).writes, ["ORDER-37", "ORDER-37"]);
      await cdp.evaluate("myelin.destroy()");
      assert.equal((await snapshot()).content, "Original reference");
    }
  }
  await navigate(true);
  await cdp.evaluate(`Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
    writeText() { return new Promise(resolve => clipboardProbe.resolve = resolve); }
  } });`);
  await activate();
  await cdp.evaluate(`(async () => {
    const root = clipboardProbe.button.closest("[data-myelin-root]");
    const parent = root.parentNode, next = root.nextSibling;
    root.remove();
    await new Promise(resolve => setTimeout(resolve, 30));
    myelin.invoke("rename");
    parent.insertBefore(root, next);
    clipboardProbe.resolve();
  })()`, true);
  assert.equal(await cdp.evaluate("myelin.getState().caption"), "New reference");
  assert.equal((await snapshot()).content, "New reference", "detached reconciliation restored obsolete content");

  for (const [expression, reason] of [
    ["undefined", "unavailable"],
    ["{ writeText() { throw new Error('denied'); } }", "rejected"],
    ["{ writeText() { return Promise.reject(new Error('denied')); } }", "rejected"],
  ]) {
    await navigate();
    await cdp.evaluate(`Object.defineProperty(navigator, "clipboard", { configurable: true, value: ${expression} });`);
    await activate();
    assert.deepEqual((await snapshot()).failures, [reason]);
    assert.equal((await snapshot()).content, "COPY");
  }
  await navigate();
  await cdp.evaluate(`Object.defineProperty(navigator, "clipboard", { configurable: true, value: {
    writeText() { return new Promise(resolve => clipboardProbe.resolve = resolve); }
  } });`);
  await activate();
  await cdp.evaluate("myelin.destroy(); clipboardProbe.resolve()");
  assert.equal((await snapshot()).content, "COPY");
  assert.deepEqual((await snapshot()).failures, []);
  await navigate();
  await cdp.evaluate("myelin.invoke('copyCommands');");
  assert.deepEqual((await snapshot()).failures, ["user-activation-required"]);
  assert.equal((await snapshot()).content, "COPY");
  console.log("Validated clipboard native write/read, pointer/Enter/Space, delayed success/reset, repeat/stale outcomes, unsupported/throw/reject, disposal, untrusted invocation, and alternate-product root detach/reconnect/queued settlement/current-content restoration.");
}

function focusFixture(variant) {
  const css = {
    clipping: "#wrap:focus-within{overflow:hidden}",
    invisible: "#target:focus{opacity:0}",
    postoutline: "#target.changed{outline:none}",
    "partial-clipping": "#wrap:focus-within{width:160px;height:60px;overflow:hidden}",
    "partial-equivalent": "#wrap:focus-within{width:160px;height:60px;overflow:hidden}",
    "full-clipping": "#wrap:focus-within{width:160px;height:60px;overflow:hidden;clip-path:inset(50%)}",
    "self-clipping": "#wrap:focus-within{width:160px;height:60px;overflow:hidden}#target:focus{clip-path:inset(50%)}",
    "rounded-clipping": "#wrap:focus-within{width:160px;height:60px;overflow:hidden;clip-path:inset(0 round 50%)}",
    "sliver-oracle": "#wrap:focus-within{width:160px;height:60px;overflow:hidden;clip-path:inset(0 159px 59px 0)}#target:focus{outline-width:2px;outline-offset:-2px}",
    "sliver-candidate": "#wrap:focus-within{width:160px;height:60px;overflow:hidden;clip-path:inset(50%)}#target:focus{outline-width:2px;outline-offset:-2px}",
    "diagonal-oracle": "#target:focus{outline-width:2px;outline-offset:-2px;clip-path:inset(0 round 20px 0)}",
    "diagonal-equivalent": "#target:focus{outline-width:2px;outline-offset:-2px;clip-path:inset(0 round 20px 0)}",
    "diagonal-candidate": "#target:focus{outline-width:2px;outline-offset:-2px;clip-path:inset(0 round 0 20px)}",
  }[variant] ?? "";
  const action = variant === "postoutline" ? "this.classList.add('changed')" : "";
  const top = variant.startsWith("scroll") ? 1800 : 100;
  const focusHandler = variant === "scroll-broken"
    ? "<script>document.getElementById('target').addEventListener('focus',()=>scrollTo(0,0));</script>"
    : "";
  return `<!doctype html><html><head><style>
    body{margin:0;background:rgb(8,8,10);height:3000px}
    #wrap{margin:${top}px 100px 0;width:140px;height:40px}
    button{display:block;box-sizing:border-box;width:140px;height:40px;border:0;background:rgb(8,8,10);color:white}
    button:focus{outline:3px solid rgb(245,245,242);outline-offset:5px}
    ${css}
  </style></head><body><main id="wrap"><button id="target" onclick="${action}">Target</button></main>${focusHandler}</body></html>`;
}

async function certifyAdversarialFocusFixtures(cdp, origin) {
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1024,
    height: 768,
    deviceScaleFactor: 1,
    mobile: false,
  });
  const capture = (variant) =>
    captureFocus(cdp, origin, `${prefix}__focus-fixture/${variant}`, "#target");
  const baseline = await capture("baseline");
  const clipping = compareFocusSnapshots(baseline, await capture("clipping"), focusConfig.thresholds);
  assert.ok(clipping.failures.includes("focus-clipping"), "Ancestor-clipped focus ring passed certification.");

  const partialClipping = await capture("partial-clipping");
  const equivalentPartial = await capture("partial-equivalent");
  const fullClipping = await capture("full-clipping");
  const selfClipping = await capture("self-clipping");
  const roundedClipping = await capture("rounded-clipping");
  assert.equal(partialClipping.before.clipped, true);
  assert.equal(fullClipping.before.clipped, true);
  assert.ok(partialClipping.before.ringCoverage > 0);
  assert.equal(fullClipping.before.ringCoverage, 0);
  assert.equal(selfClipping.before.ringCoverage, 0);
  assert.ok(roundedClipping.before.ringCoverage > 0);
  assert.ok(roundedClipping.before.ringCoverage < partialClipping.before.ringCoverage);
  assert.equal(compareFocusSnapshots(partialClipping, equivalentPartial, focusConfig.thresholds).pass, true);
  const clippingCoverage = compareFocusSnapshots(partialClipping, fullClipping, focusConfig.thresholds);
  assert.ok(clippingCoverage.failures.includes("focus-clipping"), "Fully clipped ring matched partial ring coverage.");
  assert.ok(
    compareFocusSnapshots(partialClipping, selfClipping, focusConfig.thresholds).failures.includes("focus-clipping"),
    "Focused-element clip-path erased the ring without failing certification.",
  );
  assert.ok(
    compareFocusSnapshots(partialClipping, roundedClipping, focusConfig.thresholds).failures.includes("focus-clipping"),
    "Rounded inset clipping changed painted ring coverage without failing certification.",
  );
  const sliverOracle = await capture("sliver-oracle");
  const sliverCandidate = await capture("sliver-candidate");
  assert.ok(sliverOracle.before.ringVisibleLengths.some((length) => length > 0));
  assert.ok(sliverCandidate.before.ringVisibleLengths.every((length) => length === 0));
  assert.ok(
    compareFocusSnapshots(sliverOracle, sliverCandidate, focusConfig.thresholds).failures.includes("focus-clipping"),
    "Complete ring loss inside the geometry tolerance passed certification.",
  );
  const diagonalOracle = await capture("diagonal-oracle");
  const diagonalEquivalent = await capture("diagonal-equivalent");
  const diagonalCandidate = await capture("diagonal-candidate");
  assert.equal(compareFocusSnapshots(diagonalOracle, diagonalEquivalent, focusConfig.thresholds).pass, true);
  assert.equal(diagonalOracle.before.ringCoverage, diagonalCandidate.before.ringCoverage);
  assert.deepEqual(diagonalOracle.before.ringVisibleLengths, diagonalCandidate.before.ringVisibleLengths);
  assert.notDeepEqual(diagonalOracle.before.ringSpatialRuns, diagonalCandidate.before.ringSpatialRuns);
  assert.ok(
    compareFocusSnapshots(diagonalOracle, diagonalCandidate, focusConfig.thresholds).failures.includes("focus-clipping"),
    "Relocated rounded-corner clipping passed certification with equal area totals.",
  );

  const invisible = compareFocusSnapshots(baseline, await capture("invisible"), focusConfig.thresholds);
  assert.ok(invisible.failures.includes("focus-visibility"), "Transparent focus target passed certification.");

  const postOutline = compareFocusSnapshots(baseline, await capture("postoutline"), focusConfig.thresholds);
  assert.ok(postOutline.failures.includes("focus-post-visibility"), "Post-activation outline loss passed certification.");
  assert.ok(postOutline.failures.includes("focus-post-outline"), "Post-activation appearance drift passed certification.");

  const nativeScroll = compareFocusSnapshots(
    await capture("scroll-baseline"),
    await capture("scroll-broken"),
    focusConfig.thresholds,
  );
  assert.ok(nativeScroll.failures.includes("focus-native-visibility"), "Broken native Tab scrolling passed certification.");
  assert.ok(nativeScroll.failures.includes("focus-native-scroll"), "Native post-Tab scroll drift passed certification.");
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
    const queue = listeners.get(message.method);
    const listener = queue?.shift();
    listener?.(message.params);
  });
  return {
    send(method, params = {}) {
      const requestId = ++id;
      socket.send(JSON.stringify({ id: requestId, method, params }));
      return new Promise((resolve, reject) => pending.set(requestId, { resolve, reject }));
    },
    event(method) {
      return new Promise((resolve) => {
        const queue = listeners.get(method) ?? [];
        queue.push(resolve);
        listeners.set(method, queue);
      });
    },
    async evaluate(expression, awaitPromise = false) {
      const result = await this.send("Runtime.evaluate", {
        expression,
        awaitPromise,
        returnByValue: true,
      });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
      return result.result.value;
    },
    close() {
      socket.close();
    },
  };
}
