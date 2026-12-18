import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export async function buildPresentationFixture(root) {
  const compiler = process.env.MYELIN_COMPILER_PACKAGE_ROOT ?? root;
  const { loadProject } = await import(pathToFileURL(path.join(compiler, "dist/project.js")));
  const { buildDocument } = await import(pathToFileURL(path.join(compiler, "dist/build.js")));
  const { presentationAttachmentDigest, presentationAttachmentToolchainIdentity } =
    await import(pathToFileURL(path.join(compiler, "dist/presentation-attachments.js")));
  const directory = await mkdtemp(path.join(os.tmpdir(), "myelin-presentation-browser-"));
  try {
    await writeFile(path.join(directory, "app.myl"), `app "Dispatch board"
  presentation
    attachment backdrop
      kind decorative-canvas
      region board
      status rendering
      profile contourField
      inputs viewport pointer time visibility motion data-saving capability
      lifecycle initialize resize render pause resume destroy
      fallback webgpu webgl css
      limits contourFieldBudget
      accessibility hidden
      requires resources decorativeGpu
  structure
    screen main
      section board
        heading title "Dispatch board" level 1
        label rendering content = caption live "polite"
        text ordinary content = caption
        button refresh "Refresh orders" action "refresh"
  information
    caption: temporary string = "Awaiting renderer"
  behavior
    action refresh
      set caption = "Orders refreshed"
`);
    const project = await loadProject("app.myl", directory, "0.7");
    const template = JSON.parse(await readFile(path.join(root, "site/compiled/myelin.config.json"), "utf8"));
    const config = {
      languageVersion: "0.7", entries: ["app.myl"], resolution: template.resolution,
      presentation: { ...template.presentation, bindings: {} },
    };
    config.presentation.profiles.contourField.statusLabels = {
      static: "Rendering unavailable", css: "CSS backdrop", reducedMotion: "Still backdrop",
      webgl: "WebGL backdrop", webgpu: "WebGPU backdrop",
    };
    for (const mode of ["ready", "failure"]) {
      const source = mode === "failure"
        ? 'export function createAttachment() { throw new Error("deliberate-fixture-failure"); }\n'
        : `export function createAttachment({ canvas }) {
  const context = canvas.getContext("webgl2");
  if (!context) throw new Error("webgl-unavailable");
  return {
    renderer: "webgl",
    resize() {}, pause() {}, resume() {}, destroy() {},
    render() { context.clearColor(.2, .3, .4, 1); context.clear(context.COLOR_BUFFER_BIT); }
  };
}\n`;
      await writeFile(path.join(directory, "renderer.mjs"), source);
      config.targets = [{ id: "web", type: "vanilla", outDir: `dist/${mode}`, styling: "css-files", script: "module" }];
      config.presentation.bindings.backdrop = {
        profile: "contourField",
        contract: { module: "app.myl", name: "backdrop", digest: presentationAttachmentDigest("app.myl", project.entry.presentationAttachments[0]) },
        implementation: {
          module: "renderer.mjs", export: "createAttachment",
          integrity: `sha256-${createHash("sha256").update(source).digest("base64")}`,
          toolchain: presentationAttachmentToolchainIdentity(),
        },
      };
      await buildDocument(project.entry, undefined, config, directory, true, project);
    }
    return directory;
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
}

export async function certifyProductParity(cdp, origin) {
  let navigation = 0;
  const wait = (ms) => cdp.evaluate(`new Promise(resolve => setTimeout(resolve, ${ms}))`, true);
  const key = async (value) => {
    const code = value === "Tab" ? 9 : 13;
    await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: value, code: value, windowsVirtualKeyCode: code, ...(value === "Enter" ? { text: "\r" } : {}) });
    await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: value, code: value, windowsVirtualKeyCode: code });
  };
  const navigate = async (route, reduced = false) => {
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: reduced ? "reduce" : "no-preference" }] });
    const url = new URL(`${origin}/myelin/${route}`);
    url.searchParams.set("product-probe", String(++navigation));
    const loaded = cdp.event("Page.loadEventFired");
    await cdp.send("Page.navigate", { url: url.href });
    await loaded;
    assert.equal(await cdp.evaluate("location.href"), url.href);
    await cdp.evaluate("document.fonts.ready", true);
    await wait(250);
  };
  const click = async (selector) => {
    await cdp.evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({ block: "center", behavior: "instant" })`);
    await wait(1100);
    const point = await cdp.evaluate(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, button: "left", clickCount: 1 });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...point, button: "left", clickCount: 1 });
  };
  const text = (selector) => cdp.evaluate(`document.querySelector(${JSON.stringify(selector)}).textContent`);
  const waitText = async (selector, expected) => {
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (await text(selector) === expected) return;
      await wait(50);
    }
    assert.equal(await text(selector), expected);
  };

  for (const reduced of [false, true]) {
    const focus = [];
    for (const candidate of [false, true]) {
      const route = candidate ? "myelin-compiled/" : "";
      const status = candidate ? "#renderer-status" : ".renderer-status";
      const actions = candidate ? "#hero-actions" : ".hero-actions";
      await navigate(`${route}?myelin-presentation=css`, reduced);
      assert.equal(await cdp.evaluate(`document.querySelector(${JSON.stringify(actions)}).hasAttribute("data-reveal")`), true);
      const entry = await cdp.evaluate(`(() => { const s = getComputedStyle(document.querySelector(${JSON.stringify(actions)})); return { duration: s.transitionDuration, transform: s.transform, opacity: s.opacity }; })()`);
      assert.equal(entry.duration.split(",").every(value => parseFloat(value) <= 0.00001), reduced);
      if (reduced) {
        assert.equal(entry.opacity, "1");
        assert.equal(entry.transform, "none");
      }
      await wait(1100);
      const expected = reduced ? "Reduced-motion contour" : "CSS contour field";
      await waitText(status, expected);
      await cdp.evaluate(`globalThis.outcomeChanges = 0; new MutationObserver(records => outcomeChanges += records.length).observe(document.querySelector(${JSON.stringify(status)}), { childList: true, characterData: true, subtree: true })`);
      const tab = '[role="tab"][aria-selected="false"]';
      assert.equal((await text(tab)).trim(), "Control change");
      await click(tab);
      await wait(1500);
      assert.equal((await text('[role="tab"][aria-selected="true"]')).trim(), "Control change");
      assert.equal(await text(status), expected);
      assert.equal(await cdp.evaluate("outcomeChanges"), 0, "unrelated tab activation repeated the renderer announcement");

      await navigate(`${route}?myelin-presentation=css`, reduced);
      for (let index = 0; index < 10; index += 1) {
        await key("Tab");
        await wait(1100);
        if (await cdp.evaluate(`document.querySelector(${JSON.stringify(actions)}).contains(document.activeElement)`)) break;
      }
      await wait(4000);
      const snapshot = await cdp.evaluate(`(() => {
        const e = document.activeElement, r = e.getBoundingClientRect(), a = document.querySelector(${JSON.stringify(actions)});
        return { label: e.textContent.trim(), top: r.top, bottom: r.bottom, scroll: scrollY, opacity: getComputedStyle(a).opacity, transform: getComputedStyle(a).transform };
      })()`);
      assert.match(snapshot.label, /^See how it works/u);
      assert.ok(snapshot.top >= 0 && snapshot.bottom <= 900, JSON.stringify({ route, reduced, ...snapshot }));
      assert.equal(snapshot.opacity, "1");
      focus.push(snapshot);
      await key("Enter");
      await wait(1500);
      assert.equal(await cdp.evaluate("location.hash"), "#review");
      if (!reduced) {
        assert.equal(await cdp.evaluate(`document.querySelector(${JSON.stringify(actions)}).classList.contains("is-visible")`), false);
        const scroll = await cdp.evaluate("scrollY");
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 100, y: 400, deltaX: 0, deltaY: snapshot.scroll - scroll });
        await wait(1100);
        assert.equal(await cdp.evaluate(`document.querySelector(${JSON.stringify(actions)}).classList.contains("is-visible")`), true, `${route} wheel reentry`);
      }
    }
    console.log(`Unsuppressed ${reduced ? "reduced" : "normal"} focus observations: ${JSON.stringify(focus)}`);
    console.log(`Product parity: native unsuppressed ${reduced ? "reduced" : "normal"} motion entry/focus/scroll and CSS status after Control change passed.`);
  }

  for (const [mode, reduced, query, expected] of [
    ["ready", false, "?myelin-presentation=css", "CSS backdrop"],
    ["ready", true, "", "Still backdrop"],
    ["ready", false, "?myelin-presentation=webgl", "WebGL backdrop"],
    ["failure", false, "?myelin-presentation=webgl", "Rendering unavailable"],
  ]) {
    await navigate(`__presentation-fixture/${mode}/${query}`, reduced);
    await waitText("#rendering", expected);
    await cdp.evaluate(`globalThis.statusNode = document.getElementById("rendering");
      globalThis.outcomeChanges = 0;
      new MutationObserver(records => outcomeChanges += records.length).observe(statusNode, { childList: true, characterData: true, subtree: true });
      const outside = document.createElement("span"); outside.id = "rendering"; outside.textContent = "Outside"; document.body.prepend(outside);`);
    await click("#refresh");
    await key("Enter");
    await wait(100);
    assert.equal(await text('[data-myelin-root] #rendering'), expected);
    assert.equal(await text("#ordinary"), "Orders refreshed");
    assert.equal(await text("body > #rendering"), "Outside");
    assert.equal(await cdp.evaluate("outcomeChanges"), 0);
    await cdp.evaluate("myelin.destroy()");
    assert.equal(await text('[data-myelin-root] #rendering'), "Orders refreshed");
    await wait(1100);
    assert.equal(await cdp.evaluate("Boolean(document.querySelector('[data-myelin-attachment]'))"), false);
    console.log(`Alternate product: ${expected}, native actions, current content, duplicate external ID and teardown passed.`);
  }
}
