import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { Window, type HTMLButtonElement } from "happy-dom";
import { buildDocument } from "../src/build.js";
import { validateProject } from "../src/component-checker.js";
import { formatMyelin } from "../src/formatter.js";
import { parseMyelin } from "../src/parser.js";
import { loadProject } from "../src/project.js";
import { validateDocument } from "../src/validate.js";
import { loadSemanticReview } from "../src/review/model.js";

const source = await readFile(new URL("../examples/page-motion/app.myl", import.meta.url), "utf8");
const config = {
  languageVersion: "0.7" as const, entries: ["app.myl"],
  targets: [{ id: "web", type: "vanilla" as const, outDir: "dist" }],
  resolution: { provider: { adapter: "mock" as const }, harness: { mode: "cli" as const } },
};

test("page pause checks explicit version, exact contract and formatter round trip", () => {
  const document = parseMyelin(source, "app.myl", "0.7").document!;
  assert.deepEqual(validateDocument(document, { allowUnresolved: true }).diagnostics, []);
  const formatted = formatMyelin(source, "app.myl", "0.7");
  assert.deepEqual(formatted.diagnostics, []);
  assert.equal(formatMyelin(formatted.formatted!, "app.myl", "0.7").changed, false);
  for (const version of ["0.1", "0.2", "0.3", "0.4", "0.6"] as const) {
    const old = parseMyelin(source, "app.myl", version).document!;
    assert.ok(validateDocument(old, { allowUnresolved: true }).diagnostics.some(({ code }) => code === "MYL3018"));
  }
  const cases: Array<[string, string]> = [
    [source.replace('motionStatus "motion-guidance"', ""), "MYL2051"],
    [source.replace('motionStatus "motion-guidance"', 'motionStatus "schedule"'), "MYL2049"],
    [source.replace('motionStatus "motion-guidance"', 'motionStatus "absent"'), "MYL2049"],
    [source.replace('motionControl true', 'motionControl true action "refresh"'), "MYL2051"],
    [source.replace('motionControl true', 'motionControl true disabled false'), "MYL2051"],
    [source.replace('motionControl true', 'motionControl true enabledLabel "Enable"'), "MYL2051"],
    [source.replace('button pause "Pause animations"', 'button pause content = updates'), "MYL2051"],
    [source.replace('motionControl true', 'motionControl true label = updates'), "MYL2051"],
    [source.replace('live "polite"', 'live "assertive"'), "MYL2049"],
    [source.replace('text motion-guidance', 'text motion-guidance hidden false'), "MYL2049"],
    [source.replace('screen dispatch motion', 'screen dispatch hidden true motion'), "MYL2049"],
    [source.replace('      text motion-guidance', '      when true\n        text motion-guidance'), "MYL2052"],
    [source.replace('motionControl true', 'motionControl true motionControl true'), "MYL3002"],
  ];
  for (const [input, expected] of cases) {
    const parsed = parseMyelin(input, "app.myl", "0.7");
    const diagnostics = [...parsed.diagnostics, ...validateDocument(parsed.document!, { allowUnresolved: true }).diagnostics];
    assert.ok(diagnostics.some(({ code }) => code === expected), `${expected}: ${JSON.stringify(diagnostics)}`);
  }
});

async function fixture(input = source) {
  const directory = await mkdtemp(path.join(os.tmpdir(), "myelin-motion-"));
  await writeFile(path.join(directory, "app.myl"), input);
  const project = await loadProject("app.myl", directory, "0.7");
  return { directory, project };
}

test("shared project checker rejects component, projection and attachment target ownership", async () => {
  for (const [input, expected] of [
    [source + '\n  component Unsafe\n    structure\n      button control "Pause" motionControl true motionStatus "foreign"\n', "MYL2052"],
    [source.replace('      text motion-guidance content = guidance live "polite"', '      use Card card\n        slot body\n          text motion-guidance content = guidance live "polite"')
      + '\n  component Card\n    slots\n      body: structure many\n    structure\n      group box\n        slot body\n', "MYL2052"],
    [source.replace('  structure', '  presentation\n    attachment backdrop\n      kind decorative-canvas\n      region observations\n      status motion-guidance\n      profile field\n      inputs viewport time\n      lifecycle initialize resize render pause resume destroy\n      fallback webgl css\n      limits bounded\n      accessibility hidden\n      requires resources decoration\n  structure'), "MYL2050"],
  ] as const) {
    const { directory, project } = await fixture(input);
    try {
      assert.ok(validateProject(project).diagnostics.some(({ code }) => code === expected),
        JSON.stringify([...project.diagnostics, ...validateProject(project).diagnostics]));
    } finally { await rm(directory, { recursive: true, force: true }); }
  }
});

test("deterministic static projection and source/review identities expose only motion", async () => {
  const { directory, project } = await fixture();
  try {
    await buildDocument(project.entry, undefined, config, directory, true, project);
    const output = path.join(directory, "dist");
    const first = await Promise.all(["index.html", "app.js", "styles.css", "myelin.manifest.json", "myelin.sources.json"].map((file) => readFile(path.join(output, file), "utf8")));
    await buildDocument(project.entry, undefined, config, directory, true, project);
    assert.deepEqual(await Promise.all(["index.html", "app.js", "styles.css", "myelin.manifest.json", "myelin.sources.json"].map((file) => readFile(path.join(output, file), "utf8"))), first);
    assert.match(first[0]!, /id="pause"[^>]*data-motion-control disabled aria-pressed="false"/);
    assert.match(first[0]!, /Decorative animations are off/);
    assert.match(first[0]!, /Navigation and scrolling remain available/);
    assert.doesNotMatch(first[1]!, /ownedScroll|scrollEnd|scrollend|pageMotion\?\.navigation|globalThis\.scrollBy/);
    assert.match(first[2]!, /html \{[^}]*scroll-behavior: auto;/);
    assert.doesNotMatch(first[2]!, /scroll-behavior:\s*auto\s*!important/);
    assert.equal(first[2]!.match(/scroll-behavior:/g)?.length, 1, "Only the ungated emitted auto default owns scrolling CSS");
    const manifest = JSON.parse(first[3]!);
    assert.equal(manifest.semantics.accessibleControls.profile, "myelin-accessible-controls/1");
    assert.equal(manifest.semantics.accessibleControls.motion.preferenceLifetime, "document");
    assert.match(manifest.semantics.experience.motionPreference, /compiler-animation-pause-native-scrolling-preserved/);
    assert.deepEqual(manifest.semantics.accessibleControls.clipboard, []);
    assert.equal(manifest.semantics.prerender.staticProjection.motion, "static");
    assert.deepEqual(JSON.parse(first[4]!).accessibleControls, manifest.semantics.accessibleControls);
    await writeFile(path.join(directory, "next.myl"), source.replace("Decorative animations paused.", "Animations are paused."));
    await writeFile(path.join(directory, "myelin.config.json"), JSON.stringify(config));
    const review = await loadSemanticReview({ baseSource: path.join(directory, "app.myl"), proposedSource: path.join(directory, "next.myl"), projectRoot: directory,
      baseConfig: path.join(directory, "myelin.config.json"), proposedConfig: path.join(directory, "myelin.config.json") });
    assert.match(JSON.stringify(review), /Animations are paused/);
    assert.match(JSON.stringify(review), /Navigation and scrolling remain available/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("controlled DOM lifecycle: system changes, action reconciliation, teardown and failed initialization", async () => {
  const { directory, project } = await fixture();
  try {
    await buildDocument(project.entry, undefined, config, directory, true, project);
    const [html, script, css] = await Promise.all(["index.html", "app.js", "styles.css"].map((file) => readFile(path.join(directory, "dist", file), "utf8")));
    for (const failure of [false, true]) {
      const window = new Window({ url: "https://motion.test/" });
      window.document.write(html!);
      const style = window.document.createElement("style");
      style.textContent = css!;
      window.document.head.append(style);
      const changes = new Set<() => void>();
      const media = { matches: false, addEventListener: (_: string, callback: () => void) => changes.add(callback),
        removeEventListener: (_: string, callback: () => void) => changes.delete(callback) };
      const errors: unknown[] = [];
      window.document.addEventListener("myelin:motion-policy-failure", (event) => errors.push((event as unknown as { detail: unknown }).detail));
      const context = vm.createContext({
        document: window.document, navigator: {}, CustomEvent: window.CustomEvent,
        MutationObserver: window.MutationObserver, innerHeight: 900,
        matchMedia: failure ? () => { throw new Error("private detail"); } : () => media,
        setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {},
      });

      vm.runInContext(script!, context);
      const control = window.document.querySelector<HTMLButtonElement>("#pause")!;
      const target = window.document.querySelector("#motion-guidance")!;
      const api = context.myelin as { invoke(name: string): void; destroy(): void };
      if (failure) {
        assert.equal(control.disabled, true);
        assert.match(target.textContent, /controls are unavailable/);
        assert.deepEqual(JSON.parse(JSON.stringify(errors)), [{ code: "MYLR6002", operation: "initialize", reason: "motion-state-unavailable" }]);
      } else {
        assert.equal(control.disabled, false);
        assert.match(target.textContent, /follow your system/);
        control.click();
        assert.equal(control.getAttribute("aria-pressed"), "false", "synthetic activation cannot select pause");
        media.matches = true;
        for (const change of changes) change();
        assert.match(target.textContent, /reduced by your system/);
        const mutations: unknown[] = [];
        const observer = new window.MutationObserver((records) => mutations.push(...records));
        observer.observe(target, { childList: true, subtree: true, characterData: true });
        api.invoke("refresh");
        for (const change of changes) change();
        mutations.push(...observer.takeRecords());
        assert.deepEqual(mutations, [], "unchanged explanation must not repeat live-region mutations");
        observer.disconnect();
        assert.match(target.textContent, /reduced by your system/);
        const parent = window.document.createElement("article");
        const root = window.document.querySelector("[data-myelin-root]")!;
        root.parentNode!.insertBefore(parent, root);
        parent.append(root);
        await window.happyDOM.waitUntilComplete();
        assert.equal(control.disabled, true);
        assert.match(target.textContent, /refreshed schedule remains readable/);
        assert.equal(control.getAttribute("aria-pressed"), "false");
      }
      api.destroy();
      await window.happyDOM.close();
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("controlled reveal initialization distinguishes static safety from completed once content", async () => {
  const { directory, project } = await fixture(source.replace("      section observations",
    '      text initial-once "Initially exposed" reveal "once"\n      section observations'));
  try {
    await buildDocument(project.entry, undefined, config, directory, true, project);
    const [html, script, css] = await Promise.all(["index.html", "app.js", "styles.css"].map((file) =>
      readFile(path.join(directory, "dist", file), "utf8")));
    for (const reduced of [false, true]) {
      const window = new Window({ url: "https://motion.test/" });
      window.document.write(html!);
      const style = window.document.createElement("style");
      style.textContent = css!;
      window.document.head.append(style);
      const initial = window.document.querySelector("#initial-once")!;
      const detail = window.document.querySelector("#detail")!;
      const rect = new window.DOMRect(0, 2500, 300, 50);
      detail.getBoundingClientRect = () => rect;
      const observed = new Set<unknown>();
      let delivery: (entries: Array<{ target: typeof detail; isIntersecting: boolean }>) => void = () => assert.fail("Observer not initialized");
      class Observer {
        constructor(callback: typeof delivery) { delivery = callback; }
        observe(element: unknown) { observed.add(element); }
        unobserve(element: unknown) { observed.delete(element); }
        disconnect() { observed.clear(); }
      }
      const changes = new Set<() => void>();
      const media = { matches: reduced, addEventListener: (_: string, callback: () => void) => changes.add(callback),
        removeEventListener: (_: string, callback: () => void) => changes.delete(callback) };
      const context = vm.createContext({
        document: window.document, navigator: {}, CustomEvent: window.CustomEvent,
        MutationObserver: window.MutationObserver, IntersectionObserver: Observer, innerHeight: 900,
        matchMedia: () => media, setTimeout, clearTimeout, addEventListener() {}, removeEventListener() {},
      });
      vm.runInContext(script!, context);
      assert.equal(initial.classList.contains("is-visible"), true);
      assert.equal(detail.classList.contains("is-visible"), reduced);
      assert.equal(observed.has(detail), !reduced);
      if (!reduced) {
        delivery([{ target: detail, isIntersecting: true }]);
        assert.equal(detail.classList.contains("is-visible"), true);
        assert.equal(observed.has(detail), false);
      }
      media.matches = !reduced;
      for (const change of changes) change();
      media.matches = false;
      for (const change of changes) change();
      assert.equal(initial.classList.contains("is-visible"), true);
      assert.equal(detail.classList.contains("is-visible"), true);
      assert.equal(observed.has(detail), false, "Completed or reduction-exposed once content cannot replay");
      (context.myelin as { destroy(): void }).destroy();
      await window.happyDOM.close();
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});
