import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { Window } from "happy-dom";
import { buildDocument } from "../src/build.js";
import type { MyelinConfig } from "../src/config.js";
import { formatMyelin } from "../src/formatter.js";
import { parseMyelin } from "../src/parser.js";
import { lowerProductProject, validateProductOperations } from "../src/product-lowering.js";
import { loadProject } from "../src/project.js";
import { createSemanticReview } from "../src/review/model.js";

const config: MyelinConfig = {
  languageVersion: "0.6",
  entries: ["app.myl"],
  targets: [{ id: "web", type: "vanilla", outDir: "dist" }],
  resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
};

test("parses, formats, lowers, maps, and reviews the bounded product rules grammar", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-rules-"));
  try {
    const source = `app "Rules"
  information
    allowed: information boolean = true
    mode: status Mode = ready | busy
  structure
    button runButton "Run" disabled = not allowed action run
  behavior
    action choose
      set mode = busy
    action run
      set mode = busy
  rules
    after choose
      mode = busy
    while mode = busy or mode = ready
      runButton is disabled or allowed = true
    cannot run unless allowed
`;
    await writeFile(path.join(root, "app.myl"), source);
    const parsed = parseMyelin(source, "app.myl", "0.6");
    assert.deepEqual(parsed.diagnostics, []);
    assert.deepEqual(parsed.document!.rules.map((rule) => rule.kind), ["after", "while", "cannot"]);
    const formatted = formatMyelin(source, "app.myl", "0.6");
    assert.deepEqual(formatted.diagnostics, []);
    assert.equal(formatMyelin(formatted.formatted!, "app.myl", "0.6").formatted, formatted.formatted);

    const project = await loadProject("app.myl", root, "0.6");
    assert.deepEqual(validateProductOperations(project), []);
    const lowered = lowerProductProject(project, config);
    assert.deepEqual(lowered.diagnostics, []);
    assert.equal(lowered.project.entry.actions.find((action) => action.name === "run")?.guard?.mode, "when");
    assert.deepEqual(lowered.project.entry.invariants.map((invariant) => invariant.class), ["after", "always"]);

    await buildDocument(project.entry, undefined, config, root, true, project);
    const sourceMap = JSON.parse(await readFile(path.join(root, "dist/myelin.sources.json"), "utf8"));
    assert.deepEqual(sourceMap.modules[0].rules.map((rule: { kind: string }) => rule.kind), ["after", "while", "cannot"]);
    assert.ok(sourceMap.modules[0].rules[0].loweredInvariantId);

    const baseSource = source.replace("    while mode = busy or mode = ready\n      runButton is disabled or allowed = true\n", "");
    await writeFile(path.join(root, "base.myl"), baseSource);
    await writeFile(path.join(root, "proposed.myl"), source);
    const baseProject = await loadProject("base.myl", root, "0.6");
    const proposedProject = await loadProject("proposed.myl", root, "0.6");
    const review = createSemanticReview({
      base: { source: baseSource, sourceFile: "base.myl", project: baseProject, config: { ...config, entries: ["base.myl"] } },
      proposed: { source, sourceFile: "proposed.myl", project: proposedProject, config: { ...config, entries: ["proposed.myl"] } },
    });
    assert.ok(review.changes.some((change) => change.category === "invariants" && change.title === "while product condition"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("product guards skip all work and invariant failures roll back atomically", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-rules-runtime-"));
  try {
    const source = `app "Rule runtime"
  information
    allowed: information boolean = false
    count: information number = 0
  structure
    screen home
      text countText content = "count"
  behavior
    action increment
      set count = count + 1
    action breakRule
      set count = count + 2
  rules
    cannot increment unless allowed
    after breakRule
      count = before.count + 1
`;
    await writeFile(path.join(root, "app.myl"), source);
    const project = await loadProject("app.myl", root, "0.6");
    assert.deepEqual(validateProductOperations(project), []);
    await buildDocument(project.entry, undefined, config, root, true, project);
    const script = await readFile(path.join(root, "dist/app.js"), "utf8");
    const window = new Window({ url: "https://myelin.test/" });
    const rootElement = window.document.createElement("div");
    rootElement.dataset.myelinRoot = "";
    rootElement.dataset.myelinUnprerendered = "";
    window.document.body.append(rootElement);
    const context = vm.createContext({
      document: window.document,
      CustomEvent: window.CustomEvent,
      Error, JSON, Math, Number, Object, Array, String, Boolean, Set, Map, BigInt, Promise,
      setTimeout, clearTimeout,
    }) as vm.Context & { myelin: {
      invoke(name: string): void;
      getState(): Record<string, unknown>;
      getTrace(): Array<Record<string, unknown>>;
    } };
    vm.runInContext(script, context);

    context.myelin.invoke("increment");
    assert.equal(context.myelin.getState().count, 0);
    assert.ok(context.myelin.getTrace().some((entry) => entry.type === "transaction-skip"));

    context.myelin.invoke("breakRule");
    assert.equal(context.myelin.getState().count, 0);
    assert.ok(context.myelin.getTrace().some((entry) =>
      entry.type === "transaction-rollback" && entry.code === "MYLR3002"));
    window.close();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects whole-task async claims, temporal prose, guard bypass, and invalid aliases or phase targets", async () => {
  const fixture = await readFile(path.resolve(import.meta.dirname, "fixtures/product-operations/directory.myl"), "utf8");
  const cases: Array<[string, string]> = [
    [fixture.replace("    after search phase people.success", "    after search"), "MYL6035"],
    [fixture.replace("    after search phase people.success", "    after search phase missing.success"), "MYL6035"],
    [fixture.replace("    after search phase people.success", "    after search phase people.next"), "MYL6035"],
    [fixture.replace("  rules\n", "  rules\n    whenever changed view\n      view = loaded\n"), "MYL6033"],
    [fixture
      .replace("    action search", "    action search when query != \"blocked\"")
      .replace("  rules\n", "  rules\n    cannot search unless query != \"blocked\"\n"), "MYL6036"],
    [fixture.replace("      searchButton is disabled", "      missingButton is disabled"), "MYL6039"],
  ];
  for (const [source, code] of cases) {
    const root = await mkdtemp(path.join(os.tmpdir(), "myelin-rules-invalid-"));
    try {
      await writeFile(path.join(root, "app.myl"), source);
      const project = await loadProject("app.myl", root, "0.6");
      const diagnostics = [...project.diagnostics, ...validateProductOperations(project)];
      assert.ok(diagnostics.some((diagnostic) => diagnostic.code === code), `${code}: ${JSON.stringify(diagnostics)}`);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
});

test("imports component-owned rules without leaking aliases across scopes", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-rules-import-"));
  try {
    await writeFile(path.join(root, "app.myl"), `app "Imported rules"
  import { Panel } from "./panel.myl"
  structure
    screen home
      use Panel panel
`);
    await writeFile(path.join(root, "panel.myl"), `module
  export component Panel
    information
      enabled: information boolean = true
      count: information number = 0
    structure
      button addButton "Add" disabled = not enabled action add
    behavior
      action add
        set count = count + 1
    rules
      cannot add unless enabled
      after add
        count = before.count + 1
`);
    const project = await loadProject("app.myl", root, "0.6");
    assert.deepEqual(project.diagnostics, []);
    assert.deepEqual(validateProductOperations(project), []);
    const lowered = lowerProductProject(project, config);
    const panel = lowered.project.documents.get("panel.myl")!.components[0]!;
    assert.equal(panel.actions[0]!.guard?.mode, "when");
    assert.equal(panel.invariants[0]!.class, "after");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
