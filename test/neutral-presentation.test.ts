import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { Window } from "happy-dom";
import { buildDocument } from "../src/build.js";
import { parseMyelin } from "../src/parser.js";
import { loadProject } from "../src/project.js";
import { validateDocument } from "../src/validate.js";
import { formatMyelin } from "../src/formatter.js";
import { neutralEffects } from "../src/neutral-presentation.js";
import { materializeResolvedDocument } from "../src/resolved.js";
import type { LanguageVersion } from "../src/types.js";
import { MyelinError } from "../src/diagnostics.js";
import { createResolutionLock, MockResolver } from "../src/resolver.js";
import { createSemanticReview } from "../src/review/model.js";

const plain = `app "Plain"
  structure
    screen main
      section content
        heading title "Hello" level 1
        text introduction "A small interface."
`;
const config = (version: LanguageVersion = "0.8", inline = false) => ({
  languageVersion: version, entries: ["app.myl"],
  targets: [{ id: "web", type: "vanilla" as const, outDir: "dist", styling: inline ? "inline" as const : "css-files" as const }],
  resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" as const } },
});
async function build(source: string, version: LanguageVersion = "0.8", inline = false, module?: string) {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-neutral-"));
  try {
    await writeFile(path.join(root, "app.myl"), source);
    if (module) await writeFile(path.join(root, "components.myl"), module);
    const project = await loadProject("app.myl", root, version);
    assert.deepEqual(project.diagnostics, []);
    await buildDocument(project.entry, undefined, config(version, inline), root, true, project);
    const output = await Promise.all(["index.html", "app.js", "myelin.manifest.json", "myelin.sources.json", ...(inline ? [] : ["styles.css"])]
      .map(async (name) => [name, await readFile(path.join(root, "dist", name), "utf8")] as const));
    return Object.fromEntries(output);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
function execute(html: string, script: string, tamper = false) {
  const window = new Window({ url: "http://localhost/" });
  window.document.write(html);
  if (tamper) window.document.querySelector("h1")!.textContent = "changed";
  let observers = 0;
  let timers = 0;
  const context = vm.createContext({
    document: window.document, navigator: {}, history: window.history, location: window.location,
    CustomEvent: window.CustomEvent, innerHeight: 900,
    IntersectionObserver: class { constructor() { observers++; } observe() {} unobserve() {} disconnect() {} },
    setTimeout() { timers++; return 1; }, clearTimeout() {},
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    addEventListener() {}, removeEventListener() {}, console,
  });
  vm.runInContext(script, context);
  return {
    window, context, counts: () => ({ observers, timers }),
    click(id: string) { [...window.document.querySelectorAll("button")].find((button) => button.id === id)!.click(); },
    close() { context.myelin?.destroy(); window.close(); },
  };
}

test("0.8 plain output is neutral, deterministic, hydrated, and has no unused reveal work", async () => {
  const output = await build(plain);
  assert.deepEqual(await build(plain), output);
  const css = output["styles.css"]!;
  assert.doesNotMatch(css, /contour|gradient|color-scheme|scroll-behavior|hero|100vh|100svh|animation|data-role|myelin-reveal-ready/);
  assert.doesNotMatch(output["app.js"]!, /new IntersectionObserver|revealFallback|myelin-reveal-ready|visibilitychange|prefers-reduced-motion/);
  const manifest = JSON.parse(output["myelin.manifest.json"]!);
  assert.equal(manifest.languageVersion, "0.8");
  assert.equal(manifest.compiler.version, "0.2.0-next.1");
  assert.equal(manifest.outputSchema.sourceMap, 9);
  assert.equal(manifest.semantics.presentation.profile, "myelin-neutral/1");
  assert.deepEqual(manifest.semantics.presentation.effects, { reveal: false, motion: false, transitions: [] });
  assert.ok(manifest.semantics.presentation.tokens.every((token: { provenance: string }) => token.provenance === "default"));
  const runtime = execute(output["index.html"]!, output["app.js"]!);
  try {
    assert.equal(runtime.window.document.querySelector("[data-myelin-root]")?.getAttribute("data-myelin-hydration"), "validated");
    assert.deepEqual(runtime.counts(), { observers: 0, timers: 0 });
    assert.equal(runtime.window.document.querySelector("h1")?.textContent, "Hello");
  } finally { runtime.close(); }
  const failed = execute(output["index.html"]!, output["app.js"]!, true);
  try {
    assert.equal(failed.window.document.querySelector("[data-myelin-root]")?.getAttribute("data-myelin-hydration"), "mismatch");
    assert.equal(failed.window.document.querySelector("h1")?.textContent, "changed");
    assert.deepEqual(failed.counts(), { observers: 0, timers: 0 });
  } finally { failed.close(); }
  const inline = await build(plain, "0.8", true);
  assert.match(inline["index.html"]!, /<style>/);
  assert.doesNotMatch(inline["index.html"]!, /contour|color-scheme: dark/);
});

test("legacy versions retain editorial treatment and 0.6 custom role acceptance", async () => {
  for (const version of ["0.6", "0.7"] as const) {
    const output = await build(plain, version);
    assert.match(output["styles.css"]!, /myelin-contour-drift 4\.8s/);
    assert.match(output["styles.css"]!, /color-scheme: dark/);
  }
  const document = parseMyelin(plain.replace("section content", 'section content role "custom-editorial-band"'), "app.myl", "0.6").document!;
  assert.deepEqual(validateDocument(document, { allowUnresolved: true }).diagnostics, []);
});

test("a static transition requests CSS without claiming or emitting reveal runtime", async () => {
  const output = await build(plain.replace("section content", 'section content transition "surface"'));
  const manifest = JSON.parse(output["myelin.manifest.json"]!);
  assert.equal(manifest.semantics.experience.reveal, undefined);
  assert.equal(manifest.semantics.experience.lifecycle, "css-only");
  assert.deepEqual(manifest.semantics.presentation.effects, { reveal: false, motion: false, transitions: ["surface"] });
  assert.doesNotMatch(output["app.js"]!, /new IntersectionObserver|revealFallback|visibilitychange|prefers-reduced-motion/);
});

test("typed presentation diagnoses invalid values, placements, unknowns and legacy migration", () => {
  for (const property of ['layout "hero"', 'columns 7', 'columns 2', 'density = "compact"', 'surface "glass"', 'mystery true',
    'role "hero"', 'variant "source-workspace"', 'layout "stack" layout "row"']) {
    const parsed = parseMyelin(plain.replace("screen main", `screen main ${property}`), "app.myl", "0.8");
    assert.deepEqual(parsed.diagnostics, []);
    assert.ok(validateDocument(parsed.document!, { allowUnresolved: true }).diagnostics.some((item) => /^MYL800/.test(item.code)), property);
  }
  const wrongKind = parseMyelin(plain.replace('heading title "Hello"', 'heading title "Hello" layout "grid"'), "app.myl", "0.8").document!;
  assert.ok(validateDocument(wrongKind, { allowUnresolved: true }).diagnostics.some((item) => item.code === "MYL8001"));
  for (const token of ['space.unit = "0rem"', 'measure.reading = "200ch"', 'font.body = "Arial"',
    'color.text = "red"', 'color.scheme = "auto"', 'unused.geometry = "2rem"']) {
    const document = parseMyelin(`${plain}  design\n    token ${token}\n`, "app.myl", "0.8").document!;
    assert.ok(validateDocument(document, { allowUnresolved: true }).diagnostics.some((item) => item.code === "MYL8002"), token);
  }
  const old = parseMyelin(plain.replace("screen main", 'screen main layout "stack"'), "app.myl", "0.7").document!;
  assert.ok(validateDocument(old, { allowUnresolved: true }).diagnostics.some((item) => item.code === "MYL3018"));
});

test("legal overlapping responsive declarations preserve source order, invalid duplicates fail", async () => {
  const source = plain.replace("section content", 'section content layout "grid" columns 2') + `  responsive
    breakpoint first max 800
      hide content
    breakpoint second max 800
      show content
      stack content
`;
  const output = await build(source);
  assert.ok(output["styles.css"]!.indexOf("--myelin-visibility: none") < output["styles.css"]!.indexOf("--myelin-visibility: initial"));
  for (const invalid of [source.replace("second max", "first max"), source.replace("stack content", "show content"),
    source.replace("max 800", "max 10001"), source.replace("stack content", "stack title")]) {
    const document = parseMyelin(invalid, "app.myl", "0.8").document!;
    assert.ok(validateDocument(document, { allowUnresolved: true }).diagnostics.some((item) => item.code === "MYL8003"));
  }
});

test("component-local responsive scope, slots and keyed state remain functional", async () => {
  const base = path.resolve("examples/neutral-presentation/operations");
  const source = await readFile(path.join(base, "app.myl"), "utf8");
  const module = await readFile(path.join(base, "components.myl"), "utf8");
  const output = await build(source, "0.8", false, module);
  assert.doesNotMatch(output["styles.css"]!, /#row\s/);
  assert.match(output["styles.css"]!, /data-myelin-source="[a-f0-9]+"/);
  const map = JSON.parse(output["myelin.sources.json"]!);
  assert.ok(map.componentResponsive.some((item: { component: string; responsive: unknown[] }) => item.component === "QueueRow" && item.responsive.length === 1));
  const runtime = execute(output["index.html"]!, output["app.js"]!);
  try {
    const buttons = [...runtime.window.document.querySelectorAll("button")].filter((button) => button.textContent === "Inspect");
    assert.equal(buttons.length, 3);
    const firstId = buttons[0]!.id;
    buttons[0]!.click();
    assert.equal(runtime.window.document.getElementById(firstId)?.textContent, "Inspected");
    runtime.click("reorder");
    assert.equal(runtime.window.document.getElementById(firstId)?.textContent, "Inspected");
    assert.deepEqual([...runtime.window.document.querySelectorAll('[data-myelin-kind="list-item"]')].map((item) => item.querySelector("strong")?.textContent),
      ["Publish release notes", "Confirm inventory", "Review deployment"]);
  } finally { runtime.close(); }
});

test("settings rules and disabled controls survive neutral presentation", async () => {
  const output = await build(await readFile("examples/neutral-presentation/settings/app.myl", "utf8"));
  const runtime = execute(output["index.html"]!, output["app.js"]!);
  try {
    assert.equal(runtime.window.document.getElementById("save")?.hasAttribute("disabled"), true);
    runtime.click("save");
    assert.equal(runtime.context.myelin.getState().saveStatus, "unchanged");
    runtime.click("review");
    assert.equal(runtime.window.document.getElementById("save")?.hasAttribute("disabled"), false);
    runtime.click("save");
    assert.equal(runtime.context.myelin.getState().saveStatus, "saved");
    runtime.click("reset");
    assert.equal(runtime.context.myelin.getState().saveStatus, "unchanged");
  } finally { runtime.close(); }
});

test("unused component effects are not requested; conditional and projected effects are", async () => {
  const unused = `app "Effects"
  component Unused
    structure
      text message "Not instantiated" reveal "viewport"
  structure
    screen main
      text message "Visible"
`;
  const absent = await build(unused);
  assert.doesNotMatch(absent["app.js"]!, /new IntersectionObserver|revealFallback/);
  const requested = unused.replace('      text message "Visible"', "      when true\n        use Unused one");
  const present = await build(requested);
  assert.match(present["app.js"]!, /new IntersectionObserver/);
  assert.match(present["styles.css"]!, /opacity 150ms ease/);
  assert.doesNotMatch(present["styles.css"]!, /translateY\(28px\)|contour/);
  const parsed = parseMyelin(requested, "app.myl", "0.8").document!;
  assert.equal(neutralEffects(materializeResolvedDocument(parsed)).reveal, true);
  const projected = await build(`app "Projected effects"
  import { Frame } from "./components.myl"
  structure
    screen main
      use Frame one
        slot body
          text message "Caller-owned reveal" reveal "viewport"
`, "0.8", false, `module
  export component Frame
    slots
      body: structure many
    structure
      section content
        slot body
`);
  assert.match(projected["app.js"]!, /new IntersectionObserver/);
  assert.match(projected["index.html"]!, /data-reveal="viewport"/);
});

test("strict token customization is effective and formatting is stable", async () => {
  const source = plain.replace("screen main", 'screen main layout "grid" columns 2 density "compact" measure "reading"')
    + '  design\n    token color.background = "#fffaf2"\n    token measure.reading = "45ch"\n';
  const output = await build(source);
  const changed = await build(source.replace("columns 2", "columns 3").replace('"compact"', '"spacious"').replace('"45ch"', '"75ch"'));
  assert.match(output["styles.css"]!, /repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(changed["styles.css"]!, /repeat\(3, minmax\(0, 1fr\)\)/);
  assert.match(changed["styles.css"]!, /--myelin-measure-reading: 75ch/);
  assert.match(changed["styles.css"]!, /--myelin-rhythm: calc\(var\(--myelin-space-unit\) \* 3\)/);
  assert.match(output["styles.css"]!, /--myelin-color-background: #fffaf2/);
  const formatted = formatMyelin(source, "app.myl", "0.8");
  assert.deepEqual(formatted.diagnostics, []);
  assert.equal(formatMyelin(formatted.formatted!, "app.myl", "0.8").changed, false);
});

test("resolved tokens and API presentation configuration cannot bypass the typed boundary", async () => {
  const document = parseMyelin(plain.replace('app "Plain"', 'app "Plain"\n  feel "quiet"'), "app.myl", "0.8").document!;
  const resolution = await createResolutionLock(document, new MockResolver(), { projectRoot: ".", targetIds: ["web"] });
  resolution.decisions[0]!.values["color.background"] = "red";
  assert.ok(validateDocument(document, { resolution }).diagnostics.some((item) => item.code === "MYL8002"));
  const bare = parseMyelin(plain, "app.myl", "0.8").document!;
  await assert.rejects(() => buildDocument(bare, undefined, { ...config(), presentation: { profiles: {}, limits: {}, resources: {}, bindings: {} } }, ".", true),
    (error: unknown) => error instanceof MyelinError && error.diagnostics.some((item) => item.code === "MYL8004"));
  assert.ok(parseMyelin('app "Legacy"\n  presentation\n', "app.myl", "0.8").diagnostics.some((item) => item.code === "MYL8004"));
});

test("semantic review exposes authored layout, tokens and component responsive changes", () => {
  const source = `app "Review"
  component Card
    structure
      section content layout "grid" columns 2
        text message "Readable"
    responsive
      breakpoint narrow max 600
        stack content
  structure
    screen main
      use Card one
  design
    token measure.reading = "65ch"
`;
  const review = createSemanticReview({
    base: { source, sourceFile: "app.myl", config: config() },
    proposed: { source: source.replace("columns 2", "columns 3").replace("max 600", "max 700").replace('"65ch"', '"45ch"'),
      sourceFile: "app.myl", config: config() },
  });
  assert.equal(review.base.preview.status, "ready");
  assert.equal(review.proposed.preview.status, "ready");
  assert.ok(review.changes.some((item) => item.category === "strict-tokens"));
  assert.ok(review.changes.some((item) => item.category === "responsive"));
  assert.ok(review.changes.some((item) => JSON.stringify(item).includes("columns")));
});
