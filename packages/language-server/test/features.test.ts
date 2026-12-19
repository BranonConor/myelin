import assert from "node:assert/strict";
import test from "node:test";
import { TextDocument } from "vscode-languageserver-textdocument";
import {
  getCompletions,
  getDiagnostics,
  getFormattingEdits,
  getHover,
  getDefinition,
  getProjectCompletions,
  getProjectDiagnostics,
  getProjectHover,
  getReferences,
  getRenameEdits,
  getResolutionCodeLenses,
} from "../src/features.js";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import type { MyelinConfig } from "myelin";

test("clipboard action rename retains product rules and full-project validity like the no-policy baseline", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-rule-rename-"));
  const policy = ' feedback "clipboard-status" feedbackTarget "outcome" feedbackPending "Copying" feedbackSuccess "Copied" feedbackFailure "Failed" feedbackRecovery "Select manually"';
  try {
    for (const [version, feedback] of [["0.7", policy], ["0.7", ""], ["0.6", ""]] as const) {
      const source = `app "Rule rename"
  structure
    screen main
      button copy "Copy reference" action "copyReference"${feedback}
      text outcome content = caption live "polite"
      use Emitter emitter
        on fired action copyReference
  state
    caption: string = "Select manually."
    count: number = 0
  behavior
    action copyReference
      copy "VALUE"
  rules
    cannot copyReference unless count >= 0
    after copyReference
      count = before.count
  component Emitter
    events
      fired
    structure
      text message "Emitter"
`;
      await assertRuleNavigation(root, source, version, [[
        "\n    action copyReference", 'action "copyReference', "on fired action copyReference",
        "cannot copyReference", "after copyReference",
      ]], "copyReference");
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("clipboard action rules retain lexical owners, projections, status namespaces and async phase targets", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-rule-owners-"));
  const policy = 'feedback "clipboard-status" feedbackTarget "copyReference" feedbackPending "Copying" feedbackSuccess "Copied" feedbackFailure "Failed" feedbackRecovery "Select manually"';
  const body = `  state
    count: number = 0
    loaded: boolean = false
  structure
    group contents
      button copy "copyReference" action "copyReference" ${policy}
      text copyReference "copyReference" live "polite"
      button fetch "Fetch" action "fetchData"
      use Emitter emitter
        on copyReference action copyReference
        on fetched action fetchData
      use Frame projected
        slot body
          button projectedCopy "Copy" action "copyReference" ${policy.replace('feedbackTarget "copyReference"', 'feedbackTarget "projectedOutcome"')}
          text projectedOutcome "Select manually" live "polite"
  behavior
    action copyReference
      copy "VALUE"
    action fetchData
      load people from directory using {}
        keep only newest
        when loaded matches
          set loaded = true
        when unavailable
          set loaded = false
        when cancelled
          set loaded = false
  rules
    cannot copyReference unless count >= 0
    after copyReference
      count = before.count
    cannot fetchData unless count >= 0
    after fetchData phase people.success
      loaded = true
`;
  const source = `app "Rule owners"
  integration directory
    class network
    requires authority directoryRead
    load people
      accepts record {}
      returns list<string>
      may be unavailable
${body}  component Local
${body.split("\n").filter(Boolean).map((line) => `  ${line}`).join("\n")}
  component Emitter
    events
      copyReference
      fetched
    structure
      text message "Emitter"
  component Frame
    slots
      body: structure many
    structure
      group frame
        slot body
`;
  try {
    await assertRuleNavigation(root, source, "0.7", [
      ["\n    action copyReference", 'action "copyReference', "on copyReference action copyReference",
        'action "copyReference', "cannot copyReference", "after copyReference"],
      ["\n      action copyReference", 'action "copyReference', "on copyReference action copyReference",
        'action "copyReference', "cannot copyReference", "after copyReference"],
      ["\n      text copyReference", 'feedbackTarget "copyReference'],
      ["\n        text copyReference", 'feedbackTarget "copyReference'],
    ], "copyReference", [0, source.indexOf("  component Local"), 0, source.indexOf("  component Local")]);
    await assertRuleNavigation(root, source, "0.7", [
      ["\n    action fetchData", 'action "fetchData', "on fetched action fetchData", "cannot fetchData", "after fetchData"],
      ["\n      action fetchData", 'action "fetchData', "on fetched action fetchData", "cannot fetchData", "after fetchData"],
    ], "fetchData", [0, source.indexOf("  component Local")]);
  } finally { await rm(root, { recursive: true, force: true }); }
});

async function assertRuleNavigation(
  root: string, source: string, version: "0.6" | "0.7", groups: string[][], name: string,
  ownerStarts = groups.map(() => 0),
): Promise<void> {
  const file = path.join(root, "app.myl");
  await writeFile(file, source);
  const document = TextDocument.create(pathToFileURL(file).href, "myelin", 1, source);
  const diagnostics = async (text: string) => [...(await getProjectDiagnostics(
    "app.myl", root, version, undefined, new Map([["app.myl", text]]),
  )).values()].flat();
  assert.deepEqual(await diagnostics(source), []);
  for (const [index, patterns] of groups.entries()) {
    const seen = new Map<string, number>();
    const locations = patterns.map((pattern) => {
      const found = source.indexOf(pattern, seen.get(pattern) ?? ownerStarts[index]);
      assert.ok(found >= 0, pattern);
      seen.set(pattern, found + pattern.length);
      const start = found + pattern.lastIndexOf(name);
      return { uri: document.uri, range: { start: document.positionAt(start), end: document.positionAt(start + name.length) } };
    });
    const sorted = (values: typeof locations) => values.toSorted((a, b) => document.offsetAt(a.range.start) - document.offsetAt(b.range.start));
    for (const { range } of locations) {
      const position = { ...range.start, character: range.start.character + 2 };
      assert.deepEqual(await getDefinition(document, position, "app.myl", root, version), [locations[0]]);
      const references = await getReferences(document, position, "app.myl", root, version);
      assert.deepEqual(sorted(references), sorted(locations));
      const rename = await getRenameEdits(document, position, "renamedValue", "app.myl", root, version);
      assert.deepEqual(rename, { changes: { [document.uri]: references.map(({ range }) => ({ range, newText: "renamedValue" })) } });
      const changed = TextDocument.applyEdits(document, rename!.changes![document.uri]!);
      assert.deepEqual(await diagnostics(changed), []);
    }
  }
}

test("clipboard-status catalog and navigation use cursor spans and lexical/projection owners, never token-global names", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-status-editor-"));
  const policy = 'feedback "clipboard-status" feedbackTarget "update" feedbackPending "Copying" feedbackSuccess "Copied" feedbackFailure "Failed" feedbackRecovery "Select manually"';
  const source = `app "Status collision"
  structure
    screen main
      button copy "update" action "update" ${policy}
      text update "Manual copy" live "polite"
      use Local first
      use Local second
      use Frame projected
        slot body
          button projected "Copy" action "update" ${policy.replace('feedbackTarget "update"', 'feedbackTarget "projectedUpdate"')}
          text projectedUpdate "Manual projected copy" live "polite"
  behavior
    action update
      copy "Root"
  component Local
    structure
      group card
        button copy "Copy" action "update" ${policy}
        label update "Manual component copy" live "polite"
    behavior
      action update
        copy "Component"
  component Frame
    slots
      body: structure many
    structure
      group frame
        slot body
`;
  try {
    const file = path.join(root, "app.myl");
    await writeFile(file, source);
    const document = TextDocument.create(pathToFileURL(file).href, "myelin", 1, source);
    assert.deepEqual(getDiagnostics(document, "0.7"), []);
    assert.ok(getDiagnostics(document, "0.6").some(({ code }) => code === "MYL3018"));
    const group = (prefix: string, search: string, from = 0) => {
      const start = source.indexOf(prefix, from) + prefix.length;
      assert.equal(source.slice(start, start + search.length), search);
      return { uri: document.uri, range: { start: document.positionAt(start), end: document.positionAt(start + search.length) } };
    };
    const rootRef = group('feedbackTarget "', "update");
    const projectionStart = source.indexOf("      use Frame");
    const componentStart = source.indexOf("  component Local");
    const statusGroups = [
      [group("      text ", "update"), rootRef],
      [group("          text ", "projectedUpdate", projectionStart), group('feedbackTarget "', "projectedUpdate", projectionStart)],
      [group("        label ", "update", componentStart), group('feedbackTarget "', "update", componentStart)],
    ];
    const actionGroups = [
      [group("    action ", "update"), group('action "', "update"), group('action "', "update", projectionStart)],
      [group("      action ", "update", componentStart), group('action "', "update", componentStart)],
    ];
    for (const locations of [...statusGroups, ...actionGroups]) {
      for (const location of locations) {
        assert.deepEqual(await getDefinition(document, location.range.start, "app.myl", root, "0.7"), [locations[0]]);
        const references = await getReferences(document, location.range.start, "app.myl", root, "0.7");
        assert.deepEqual(new Set(references.map((value) => JSON.stringify(value))), new Set(locations.map((value) => JSON.stringify(value))));
        const rename = await getRenameEdits(document, location.range.start, "new-update", "app.myl", root, "0.7");
        assert.deepEqual(new Set(rename?.changes?.[document.uri]?.map((edit) => JSON.stringify(edit.range))),
          new Set(locations.map((value) => JSON.stringify(value.range))));
      }
    }
    for (const name of ["feedbackTarget", "feedbackPending", "feedbackSuccess", "feedbackFailure", "feedbackRecovery"]) {
      const position = document.positionAt(source.indexOf(name) + 2);
      assert.ok(getCompletions(document, position, "0.7").some(({ label }) => label === name));
      assert.ok(!getCompletions(document, position, "0.6").some(({ label }) => label === name));
      assert.ok(getHover(document, position, "0.7"));
    }
    const malformed = TextDocument.create(document.uri, "myelin", 2, source.replaceAll('feedbackRecovery "Select manually"', ""));
    assert.ok(getDiagnostics(malformed, "0.7").some(({ code }) => code === "MYL2047"));
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("page motion property catalogs, diagnostics and target navigation share explicit 0.7", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-motion-editor-"));
  try {
    const source = `app "Motion"
  structure
    screen main motion "user-pause"
      button pause "Pause animations" motionControl true motionStatus "explanation" motionFollowLabel "System" motionPausedLabel "Paused" motionReducedLabel "Reduced" motionPausedReducedLabel "Both"
      text explanation "Unavailable" live "polite"
`;
    const file = path.join(root, "app.myl");
    await writeFile(file, source);
    const document = TextDocument.create(pathToFileURL(file).href, "myelin", 1, source);
    const position = document.positionAt(source.indexOf("motionStatus") + 2);
    assert.deepEqual(getDiagnostics(document, "0.7"), []);
    assert.ok(getDiagnostics(document, "0.6").some(({ code }) => code === "MYL3018"));
    for (const name of ["motionStatus", "motionFollowLabel", "motionPausedLabel", "motionReducedLabel", "motionPausedReducedLabel"]) {
      assert.ok(getCompletions(document, position, "0.7").some(({ label }) => label === name));
      assert.ok(!getCompletions(document, position, "0.6").some(({ label }) => label === name));
      assert.ok(getHover(document, document.positionAt(source.indexOf(name) + 2), "0.7"));
    }
    const policyHover = getHover(document, document.positionAt(source.indexOf('motion "user-pause"') + 2), "0.7");
    assert.match(String(policyHover && "value" in policyHover.contents ? policyHover.contents.value : ""), /Native navigation and scrolling remain available/);
    const target = document.positionAt(source.indexOf('"explanation"') + 3);
    const definitions = await getDefinition(document, target, "app.myl", root, "0.7");
    assert.equal(definitions.length, 1);
    assert.equal(definitions[0]?.range.start.line, 4);
    assert.equal((await getReferences(document, target, "app.myl", root, "0.7")).length, 2);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("motion status and same-spelled actions resolve and rename only their own namespace", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-motion-collision-"));
  try {
    const source = `app "Collision"
  structure
    screen main motion "user-pause"
      button pause "Pause animations" motionControl true motionStatus "update" motionFollowLabel "System" motionPausedLabel "Paused" motionReducedLabel "Reduced" motionPausedReducedLabel "Both"
      text update "Unavailable" live "polite"
      button refresh "Refresh" action "update"
      use Emitter emitter
        on fired action update
  state
    count: number = 0
  behavior
    action update
      set count = count + 1
  component Emitter
    events
      fired
    structure
      text message "Emitter"
`;
    const file = path.join(root, "app.myl");
    await writeFile(file, source);
    const document = TextDocument.create(pathToFileURL(file).href, "myelin", 1, source);
    assert.deepEqual(getDiagnostics(document, "0.7"), []);
    const offset = (prefix: string) => source.indexOf(prefix) + prefix.length;
    const status = [offset("text "), offset('motionStatus "')];
    const action = [offset("\n    action "), offset('action "'), offset("on fired action ")];
    for (const [name, offsets] of [["statusChanged", status], ["changedAction", action]] as const) {
      const locations = offsets.map((start) => ({
        uri: document.uri, range: { start: document.positionAt(start), end: document.positionAt(start + "update".length) },
      }));
      for (const start of offsets) {
        const position = document.positionAt(start + 2);
        assert.deepEqual(await getDefinition(document, position, "app.myl", root, "0.7"), [locations[0]]);
        const references = await getReferences(document, position, "app.myl", root, "0.7");
        const byOffset = (items: typeof locations) => items.toSorted((a, b) => document.offsetAt(a.range.start) - document.offsetAt(b.range.start));
        assert.deepEqual(byOffset(references), byOffset(locations));
        const rename = await getRenameEdits(document, position, name, "app.myl", root, "0.7");
        assert.deepEqual(rename, { changes: { [document.uri]: references.map(({ range }) => ({ range, newText: name })) } });
        const changed = TextDocument.applyEdits(document, rename!.changes![document.uri]!);
        assert.deepEqual(getDiagnostics(TextDocument.create(document.uri, "myelin", 2, changed), "0.7"), []);
      }
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("motion status does not capture state, component, private element or caption tokens", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-motion-owners-"));
  try {
    const prefix = `app "Namespaces"
  structure
    screen main motion "user-pause"
      button pause "Pause animations" motionControl true motionStatus "update" motionFollowLabel "System" motionPausedLabel "Paused" motionReducedLabel "Reduced" motionPausedReducedLabel "Both"
      text update "update" live "polite"
`;
    for (const [suffix, cursor] of [
      ["  state\n    update: number = 0\n", "update:"],
      ['  component update\n    structure\n      text message "Private"\n', "component update"],
      ['  component Widget\n    structure\n      text update "Private"\n', 'text update "Private"'],
      ["", '"update" live'],
    ]) {
      const source = prefix + suffix;
      const document = TextDocument.create(pathToFileURL(path.join(root, "app.myl")).href, "myelin", 1, source);
      await writeFile(path.join(root, "app.myl"), source);
      assert.deepEqual(getDiagnostics(document, "0.7"), []);
      const start = source.indexOf(cursor) + cursor.indexOf("update");
      const position = document.positionAt(start + 2);
      const baseline = source.replace('motion "user-pause"', (value) => " ".repeat(value.length))
        .replace(/^.*button pause.*$/mu, (value) => " ".repeat(value.length));
      const older = TextDocument.create(document.uri, "myelin", 1, baseline);
      assert.deepEqual(getDiagnostics(older, "0.6"), []);
      for (const operation of [getDefinition, getReferences]) {
        assert.deepEqual(await operation(document, position, "app.myl", root, "0.7"),
          await operation(older, position, "app.myl", root, "0.6", new Map([["app.myl", baseline]])));
      }
      assert.deepEqual(await getRenameEdits(document, position, "renamed", "app.myl", root, "0.7"),
        await getRenameEdits(older, position, "renamed", "app.myl", root, "0.6", new Map([["app.myl", baseline]])));
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("clipboard feedback completion, hover and diagnostics are bounded to 0.7", () => {
  const source = `app "Reference"
  structure
    button copy "Copy reference" action "copyReference" feedback "clipboard-success" feedbackLabel "Reference copied" feedbackDuration 800
  behavior
    action copyReference
      copy "ORDER-2"
`;
  const document = TextDocument.create("file:///workspace/reference.myl", "myelin", 1, source);
  const position = document.positionAt(source.indexOf("feedback") + 2);
  assert.deepEqual(getDiagnostics(document, "0.7"), []);
  assert.ok(getDiagnostics(document, "0.6").some(({ code }) => code === "MYL3018"));
  for (const name of ["feedback", "feedbackLabel", "feedbackDuration"]) {
    assert.ok(getCompletions(document, position, "0.7").some(({ label }) => label === name));
    assert.ok(!getCompletions(document, position, "0.6").some(({ label }) => label === name));
  }
  const hover = getHover(document, position, "0.7");
  assert.match(String(hover && "value" in hover.contents ? hover.contents.value : ""), /single direct copy/u);
  assert.equal(getHover(document, position, "0.6"), null);
  const invalid = TextDocument.create(document.uri, "myelin", 2, source.replace("800", "0"));
  assert.ok(getDiagnostics(invalid, "0.7").some(({ code }) => code === "MYL2047"));
});

test("0.5 diagnostics, authored-ID hover, definition and formatter share source ranges", async () => {
  const source = 'app "Café 😀"\n  feel    "calm" id journal-palette\n';
  const document = TextDocument.create("file:///workspace/identity.myl", "myelin", 1, source);
  assert.deepEqual(getDiagnostics(document, "0.5"), []);
  assert.ok(getDiagnostics(document, "0.4").some((diagnostic) => diagnostic.code === "MYL3018"));
  const offset = source.indexOf("journal-palette");
  const position = document.positionAt(offset + 2);
  const hover = getHover(document, position, "0.5");
  assert.match(String(hover && "value" in hover.contents ? hover.contents.value : ""), /artifact v2/);
  const definitions = await getDefinition(document, position, "identity.myl", "/workspace", "0.5");
  assert.deepEqual(definitions[0]?.range, { start: document.positionAt(offset), end: document.positionAt(offset + 15) });
  assert.match(getFormattingEdits(document)[0]!.newText, /id journal-palette/);
  assert.ok(getCompletions(document, position, "0.5").some((entry) => entry.label === "feel" && entry.insertText?.includes("id ")));
  assert.ok(!getCompletions(document, position, "0.4").some((entry) => entry.label === "id"));
  const missing = TextDocument.create(document.uri, "myelin", 2, 'app "A"\n  feel "calm"\n');
  assert.ok(getDiagnostics(missing, "0.5").some((diagnostic) => diagnostic.code === "MYL2201"));
});

test("0.5 project tooling checks unbuilt entries and unsaved buffers without writing them", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-ids-lsp-"));
  try {
    const source = 'app "A"\n  feel "calm" id palette\n';
    await writeFile(path.join(root, "app.myl"), source);
    await writeFile(path.join(root, "other.myl"), source.replace("id palette", "id second"));
    const projectId = "01234567-89ab-cdef-0123-456789abcdef";
    const config: MyelinConfig = {
      languageVersion: "0.5", entries: ["app.myl", "other.myl"],
      resolution: { artifactVersion: 2, projectId, provider: { adapter: "mock" }, harness: { mode: "ide" },
        identityRegistry: { profile: "myelin-intent-registry/1", projectId, entries: [
          { authoredId: "palette", status: "active", predecessors: [] },
          { authoredId: "second", status: "active", predecessors: [] },
        ] },
      },
    };
    const diagnostics = await getProjectDiagnostics("app.myl", root, "0.5", config, new Map([["other.myl", source]]));
    assert.ok([...diagnostics.values()].flat().some((diagnostic) => diagnostic.code === "MYL2201"));
    const lenses = await getResolutionCodeLenses("app.myl", root, config);
    assert.match(lenses[0]?.command?.title ?? "", /presentation\.palette\/1/u);
    assert.match(lenses[0]?.command?.title ?? "", /trust missing/u);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("publishes parser and checker diagnostics with zero-based accurate ranges", () => {
  const document = TextDocument.create(
    "file:///workspace/broken.myl",
    "myelin",
    1,
    'app "Broken"\n  state\n    count number = 0\n',
  );
  const diagnostics = getDiagnostics(document);
  const colon = diagnostics.find((diagnostic) => diagnostic.code === "MYL1132");

  assert.ok(colon);
  assert.deepEqual(colon.range.start, { line: 2, character: 10 });
  assert.equal(colon.source, "myelin");
});

test("publishes semantic checker diagnostics", () => {
  const document = TextDocument.create(
    "file:///workspace/semantic.myl",
    "myelin",
    1,
    'app "Semantic"\n  structure\n    input email "Email"\n',
  );
  const diagnostics = getDiagnostics(document);

  assert.ok(diagnostics.some((diagnostic) => diagnostic.code === "MYL2004"));
});

test("offers shared construct completions and hover documentation", () => {
  const completions = getCompletions();
  assert.ok(completions.some((item) => item.label === "structure"));
  assert.ok(completions.some((item) => item.label === "screen"));

  const document = TextDocument.create("file:///workspace/hover.myl", "myelin", 1, "structure\n");
  const hover = getHover(document, { line: 0, character: 4 });
  assert.match(String(hover && "value" in hover.contents ? hover.contents.value : ""), /semantic UI element tree/u);

  const operatorDocument = TextDocument.create("file:///workspace/operator.myl", "myelin", 1, "value ?? fallback\n");
  const operatorHover = getHover(operatorDocument, { line: 0, character: 7 });
  assert.match(String(operatorHover && "value" in operatorHover.contents ? operatorHover.contents.value : ""), /expression operator/u);
});

test("supports 0.6 information diagnostics, formatting, completion, and hover", () => {
  const source = `app "Product"
  information
    view: status ViewStatus = ready | loading
`;
  const document = TextDocument.create("file:///workspace/product.myl", "myelin", 1, source);
  assert.deepEqual(getDiagnostics(document, "0.6"), []);
  assert.ok(getDiagnostics(document, "0.5").some((diagnostic) => diagnostic.code === "MYL1104"));
  const messy = TextDocument.create(document.uri, "myelin", 2, source.replace(
    "view: status ViewStatus = ready | loading",
    "view:status ViewStatus=ready|loading",
  ));
  assert.match(getFormattingEdits(messy, "0.6")[0]!.newText, /view: status ViewStatus = ready \| loading/u);
  assert.ok(getCompletions(document, { line: 2, character: 6 }, "0.6").some((entry) => entry.label === "status"));
  assert.ok(!getCompletions(document, { line: 2, character: 6 }, "0.5").some((entry) => entry.label === "status"));
  const hover = getHover(document, { line: 1, character: 6 }, "0.6");
  assert.match(String(hover && "value" in hover.contents ? hover.contents.value : ""), /lower deterministically/u);
});

test("supports closed 0.7 presentation attachment diagnostics and completion", () => {
  const source = `app "Presentation"
  presentation
    attachment field
      kind decorative-canvas
      region hero
      profile contour
      inputs viewport pointer time visibility motion data-saving capability
      lifecycle initialize resize render pause resume destroy
      fallback webgpu webgl css
      limits bounded
      accessibility hidden
      requires resources decorative

  structure
    screen main
      section hero
`;
  const document = TextDocument.create("file:///workspace/presentation.myl", "myelin", 1, source);
  assert.deepEqual(getDiagnostics(document, "0.7"), []);
  assert.ok(getDiagnostics(document, "0.6").some((diagnostic) => diagnostic.code === "MYL1104"));
  assert.ok(getCompletions(document, { line: 2, character: 6 }, "0.7").some((entry) => entry.label === "attachment"));
  assert.ok(!getCompletions(document, { line: 2, character: 6 }, "0.6").some((entry) => entry.label === "attachment"));
});

test("version-gates 0.7 typography and presentation variant completion and hover", () => {
  const source = `app "Presentation"
  structure
    heading title "Title" level 1 role "hero-title" typography "display"
    group workspace role "code-window" variant "source-workspace"
`;
  const document = TextDocument.create("file:///workspace/editorial.myl", "myelin", 1, source);
  assert.deepEqual(getDiagnostics(document, "0.7"), []);
  for (const label of ["typography", "variant"]) {
    assert.ok(getCompletions(document, { line: 2, character: 30 }, "0.7").some((entry) => entry.label === label));
    assert.ok(!getCompletions(document, { line: 2, character: 30 }, "0.6").some((entry) => entry.label === label));
    const line = label === "typography" ? 2 : 3;
    const character = source.split("\n")[line]!.indexOf(label) + 2;
    assert.ok(getHover(document, { line, character }, "0.7"));
    assert.equal(getHover(document, { line, character }, "0.6"), null);
  }
});

test("supports closed 0.6 experience policy completion and hover", () => {
  const source = `app "Product"
  structure
    screen main motion "user-toggle"
      heading title "Title" level 1 reveal "viewport" transition "lift"
`;
  const document = TextDocument.create("file:///workspace/experience.myl", "myelin", 1, source);
  assert.deepEqual(getDiagnostics(document, "0.6"), []);
  const completions = getCompletions(document, { line: 3, character: 20 }, "0.6");
  assert.ok(completions.some((entry) => entry.label === "reveal"));
  assert.ok(completions.some((entry) => entry.label === "transition"));
  assert.ok(!getCompletions(document, { line: 3, character: 20 }, "0.5").some((entry) => entry.label === "reveal"));
  const hover = getHover(document, { line: 3, character: 41 }, "0.6");
  assert.match(String(hover && "value" in hover.contents ? hover.contents.value : ""), /repeatable viewport/u);
});

test("version-gates semantic document completion and hover", () => {
  const document = TextDocument.create(
    "file:///workspace/semantic-document.myl",
    "myelin",
    1,
    'app "Document"\n  structure\n    ordered-list steps\n',
  );
  const position = { line: 2, character: 9 };
  for (const label of [
    "ordered-list", "list-item", "description-list", "term", "description", "phrase", "label",
    "bold", "strong", "italic", "emphasis", "break", "symbol", "cue",
    "association", "focus", "staticHidden", "copy",
  ]) {
    assert.ok(getCompletions(document, position, "0.6").some((entry) => entry.label === label), label);
    assert.ok(!getCompletions(document, position, "0.5").some((entry) => entry.label === label), label);
  }
  assert.ok(getHover(document, position, "0.6"));
  assert.equal(getHover(document, position, "0.5"), null);
});

test("supports 0.6 integration diagnostics, formatting, completion, and hover", () => {
  const source = `app "Product"
  integration teamDirectory
    class network
    requires authority teamDirectoryRead
    load people
      accepts record { query: string }
      returns list<Person>
      may be unavailable retryable
      safe to retry
`;
  const document = TextDocument.create("file:///workspace/product.myl", "myelin", 1, source);
  assert.deepEqual(getDiagnostics(document, "0.6"), []);
  assert.ok(getDiagnostics(document, "0.5").some((diagnostic) => diagnostic.code === "MYL1104"));
  const messy = TextDocument.create(document.uri, "myelin", 2, source.replace(
    "accepts record { query: string }",
    "accepts record{query:string}",
  ));
  assert.match(getFormattingEdits(messy, "0.6")[0]!.newText, /accepts record \{ query: string\}/u);
  const completions = getCompletions(document, { line: 2, character: 6 }, "0.6");
  assert.ok(completions.some((entry) => entry.label === "integration"));
  assert.ok(completions.some((entry) => entry.label === "teamDirectory"));
  assert.ok(!getCompletions(document, { line: 2, character: 6 }, "0.5").some((entry) => entry.label === "integration"));
  const hover = getHover(document, { line: 1, character: 18 }, "0.6");
  const value = String(hover && "value" in hover.contents ? hover.contents.value : "");
  assert.match(value, /Authority profile/u);
  assert.match(value, /No provider.*is inferred/us);
});

test("supports 0.6 product operation completion, hover, formatting, and diagnostics", () => {
  const source = `app "Product"
  integration teamDirectory
    class network
    requires authority teamDirectoryRead
    load people
      accepts record {}
      returns list<string>
      may be unavailable
  information
    people: information list<string> = []
    view: status View = ready | loaded | unavailable
  behavior
    action search
      load people from teamDirectory using {}
        keep only newest
        when loaded matches
          set people = matches
          set view = loaded
        when unavailable
          set view = unavailable
        when cancelled
          set view = ready
  rules
    while view = loaded
      length(people) >= 0
`;
  const document = TextDocument.create("file:///workspace/product-call.myl", "myelin", 1, source);
  assert.deepEqual(getDiagnostics(document, "0.6"), []);
  const completions = getCompletions(document, { line: 14, character: 10 }, "0.6");
  assert.ok(completions.some((entry) => entry.label === "load"));
  assert.ok(completions.some((entry) => entry.label === "keep only newest"));
  assert.ok(completions.some((entry) => entry.label === "stop after"));
  assert.ok(completions.some((entry) => entry.label === "rules"));
  assert.ok(completions.some((entry) => entry.label === "cannot"));
  assert.ok(completions.some((entry) => entry.label === "after phase"));
  assert.ok(!getCompletions(document, { line: 14, character: 10 }, "0.5")
    .some((entry) => entry.label === "keep only newest"));
  const hover = getHover(document, { line: 13, character: 8 }, "0.6");
  assert.match(String(hover && "value" in hover.contents ? hover.contents.value : ""), /trusted pinned integration/u);
  const formatted = getFormattingEdits(TextDocument.create(
    document.uri,
    "myelin",
    2,
    source.replace("keep only newest", "keep   only   newest"),
  ), "0.6");
  assert.match(formatted[0]!.newText, /keep only newest/u);
  const missingCancellation = TextDocument.create(
    document.uri,
    "myelin",
    3,
    source.replace("        when cancelled\n          set view = ready\n", ""),
  );
  assert.ok(getDiagnostics(missingCancellation, "0.6")
    .some((diagnostic) => diagnostic.code === "MYL6025"));
});

test("publishes trusted integration profile and binding diagnostics for projects", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-integration-lsp-"));
  try {
    const source = `app "Product"
  integration teamDirectory
    class network
    requires authority teamDirectoryRead
    load people
      accepts record {}
      returns record {}
      may be unavailable
`;
    await writeFile(path.join(root, "app.myl"), source);
    const config: MyelinConfig = {
      languageVersion: "0.6",
      entries: ["app.myl"],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "ide" } },
      integrations: {
        authorityProfiles: {
          teamDirectoryRead: {
            effectClass: "network",
            permissions: { origin: ["https://api.example.test"], method: ["GET"] },
          },
        },
        bindings: {},
      },
    };
    const diagnostics = await getProjectDiagnostics("app.myl", root, "0.6", config);
    assert.ok(diagnostics.get("app.myl")?.some((diagnostic) => diagnostic.code === "MYL6019"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("offers only configured authority and reachable phase targets and renames product integrations", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-product-intelligence-"));
  try {
    const source = `app "Product"
  integration directory
    class network
    requires authority directoryRead
    load people
      accepts record {}
      returns list<string>
      may be unavailable
  information
    people: information list<string> = []
    view: status View = ready | loaded | unavailable
  behavior
    action search
      load people from directory using {}
        keep only newest
        when loaded matches
          set people = matches
          set view = loaded
        when unavailable
          set view = unavailable
        when cancelled
          set view = ready
  rules
    after search phase people.success
      after.view = loaded
`;
    await writeFile(path.join(root, "app.myl"), source);
    const config: MyelinConfig = {
      languageVersion: "0.6",
      entries: ["app.myl"],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "ide" } },
      integrations: {
        authorityProfiles: {
          directoryRead: { effectClass: "network", permissions: { origin: ["https://api.example.test"] } },
          localFiles: { effectClass: "files", permissions: { accept: ["text/plain"] } },
        },
        bindings: {},
      },
    };
    const document = TextDocument.create(pathToFileURL(path.join(root, "app.myl")).href, "myelin", 1, source);
    const authorityPosition = document.positionAt(source.indexOf("directoryRead") + "directoryRead".length);
    const authority = await getProjectCompletions(document, authorityPosition, "app.myl", root, "0.6", config);
    assert.ok(authority.some((entry) => entry.label === "directoryRead"));
    assert.ok(!authority.some((entry) => entry.label === "localFiles"));
    const phasePosition = document.positionAt(source.indexOf("people.success") + "people.success".length);
    const phases = await getProjectCompletions(document, phasePosition, "app.myl", root, "0.6", config);
    assert.ok(phases.some((entry) => entry.label === "people.success"));
    assert.ok(!phases.some((entry) => entry.label === "missing.success"));
    const hover = await getProjectHover(document, authorityPosition, "app.myl", root, "0.6", config);
    const hoverText = String(hover && "value" in hover.contents ? hover.contents.value : "");
    assert.match(hoverText, /Configured permission fields/u);
    assert.doesNotMatch(hoverText, /api\.example\.test/u);
    const integrationPosition = document.positionAt(source.indexOf("integration directory") + "integration ".length + 2);
    const rename = await getRenameEdits(document, integrationPosition, "teamDirectory", "app.myl", root, "0.6");
    assert.equal(rename?.changes?.[document.uri]?.length, 2);
    assert.ok(rename?.changes?.[document.uri]?.every((edit) => document.getText(edit.range) === "directory"));
    const informationPosition = document.positionAt(source.indexOf("view: status") + 2);
    const informationRename = await getRenameEdits(document, informationPosition, "screenStatus", "app.myl", root, "0.6");
    assert.ok((informationRename?.changes?.[document.uri]?.length ?? 0) >= 5);
    assert.ok(informationRename?.changes?.[document.uri]?.every((edit) => document.getText(edit.range) === "view"));
    const ambiguousPosition = document.positionAt(source.indexOf("people: information") + 2);
    assert.equal(await getRenameEdits(document, ambiguousPosition, "results", "app.myl", root, "0.6"), null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("project intelligence uses unsaved modules and refuses cross-owner rename", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-product-owner-"));
  try {
    const appSource = `app "Imported"
  import { teamDirectory } from "./directory.myl"
`;
    const moduleSource = `module
  integration teamDirectory
    class network
    requires authority directoryRead
    load people
      accepts record {}
      returns list<string>
      may be unavailable
`;
    await writeFile(path.join(root, "app.myl"), appSource);
    await writeFile(path.join(root, "directory.myl"), moduleSource.replace("people", "stalePeople"));
    const app = TextDocument.create(pathToFileURL(path.join(root, "app.myl")).href, "myelin", 1, appSource);
    const module = TextDocument.create(pathToFileURL(path.join(root, "directory.myl")).href, "myelin", 2, moduleSource);
    const sources = new Map([
      ["app.myl", appSource],
      ["directory.myl", moduleSource],
    ]);
    const position = app.positionAt(appSource.indexOf("teamDirectory") + 2);
    const definitions = await getDefinition(app, position, "app.myl", root, "0.6", sources);
    assert.equal(definitions.length, 1);
    assert.equal(definitions[0]?.uri, module.uri);
    assert.equal(await getRenameEdits(app, position, "directory", "app.myl", root, "0.6", sources), null);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("publishes 0.2 typed semantic diagnostics with exact ranges", () => {
  const document = TextDocument.create(
    "file:///workspace/typed.myl",
    "myelin",
    1,
    'app "Typed"\n  derived\n    value: number = missing\n',
  );
  const diagnostics = getDiagnostics(document, "0.2");
  const unknown = diagnostics.find((diagnostic) => diagnostic.code === "MYL3001");
  assert.ok(unknown);
  assert.deepEqual(unknown.range, {
    start: { line: 2, character: 20 },
    end: { line: 2, character: 27 },
  });
});

test("returns a whole-document formatting edit only when needed", () => {
  const document = TextDocument.create(
    "file:///workspace/format.myl",
    "myelin",
    1,
    'app   "Format"\n    state\n        ready : boolean=true\n',
  );
  const edits = getFormattingEdits(document);

  assert.equal(edits.length, 1);
  assert.equal(edits[0]?.newText, 'app "Format"\n  state\n    ready: boolean = true\n');

  const formatted = TextDocument.create("file:///workspace/format.myl", "myelin", 2, edits[0]!.newText);
  assert.deepEqual(getFormattingEdits(formatted), []);
});

test("recognizes statically checked 0.3 component syntax", () => {
  const completions = getCompletions();
  assert.ok(completions.some((item) => item.label === "component"));
  assert.ok(completions.some((item) => item.label === "use"));
  assert.ok(completions.some((item) => item.label === "key"));

  const document = TextDocument.create(
    "file:///workspace/component.myl",
    "myelin",
    1,
    'module\n  export component Card\n    structure\n      text root "Card"\n',
  );
  const diagnostics = getDiagnostics(document, "0.3");
  assert.deepEqual(diagnostics, []);

  const hover = getHover(document, { line: 1, character: 11 });
  assert.match(String(hover && "value" in hover.contents ? hover.contents.value : ""), /reusable component contract/u);
});

test("recognizes Myelin 0.4 capability syntax, diagnostics, completions, and hover", () => {
  const source = `module
  export capability Orders: network
    permissions
      origin "https://api.example.test"
    effect list(input: record {})
      success record {}
      failure unavailable retryable
      idempotent
`;
  const document = TextDocument.create("file:///workspace/orders.myl", "myelin", 1, source);
  assert.deepEqual(getDiagnostics(document, "0.4"), []);
  const completions = getCompletions(document, { line: 7, character: 16 }, "0.4");
  assert.ok(completions.some((item) => item.label === "capability"));
  assert.ok(completions.some((item) => item.label === "await"));
  assert.ok(completions.some((item) => item.label === "Orders" && item.detail?.includes("network capability")));
  const hover = getHover(document, { line: 1, character: 22 });
  const hoverValue = String(hover && "value" in hover.contents ? hover.contents.value : "");
  assert.match(hoverValue, /Requested authority/u);
  assert.match(hoverValue, /origin "https:\/\/api\.example\.test"/u);
  assert.match(hoverValue, /Importing this contract does not grant/u);

  const invalid = TextDocument.create(
    "file:///workspace/invalid.myl",
    "myelin",
    1,
    `app "Invalid"
  behavior
    action load
      await request = orders.list({})
        outcome
          success value
            set message = ""
          failure
            otherwise
              set message = ""
          cancelled
            set message = ""
`,
  );
  const diagnostics = getDiagnostics(invalid, "0.4");
  assert.ok(diagnostics.some((diagnostic) => diagnostic.code === "MYL5011"));
});

test("offers component-contract completions and hover", () => {
  const source = `app "Completions"
  component Notice
    inputs
      message: string
      tone: string = "neutral"
    slots
      actions: structure optional
    events
      dismiss
    structure
      section root
        slot actions
  structure
    screen home
      use Notice notice
`;
  const document = TextDocument.create("file:///workspace/completions.myl", "myelin", 1, source);
  const completions = getCompletions(document, { line: 14, character: 23 }, "0.3");
  assert.ok(completions.some((item) => item.label === "message" && item.detail?.includes("Required input")));
  assert.ok(completions.some((item) => item.label === "dismiss" && item.detail?.includes("Event")));
  assert.ok(completions.some((item) => item.label === "actions" && item.detail?.includes("Slot")));

  const hover = getHover(document, { line: 14, character: 12 });
  const value = String(hover && "value" in hover.contents ? hover.contents.value : "");
  assert.match(value, /Inputs/u);
  assert.match(value, /message: string/u);
});

test("shares project graph diagnostics with CLI tooling", async () => {
  const root = path.resolve(import.meta.dirname, "../../../test/fixtures/project-graph/missing");
  const diagnostics = await getProjectDiagnostics("app.myl", root);

  assert.ok(diagnostics.get("app.myl")?.some((diagnostic) => diagnostic.code === "MYL4021"));
});

test("indexes project capability definitions, references, and completions", async () => {
  const root = path.resolve(import.meta.dirname, "../../../test/fixtures/capabilities/valid");
  const document = TextDocument.create(
    pathToFileURL(path.join(root, "app.myl")).href,
    "myelin",
    1,
    await import("node:fs/promises").then(({ readFile }) => readFile(path.join(root, "app.myl"), "utf8")),
  );
  const capabilityOffset = document.getText().indexOf("Orders");
  const position = document.positionAt(capabilityOffset + 2);
  const definitions = await getDefinition(document, position, "app.myl", root);
  const references = await getReferences(document, position, "app.myl", root);
  const completions = await getProjectCompletions(document, position, "app.myl", root);

  assert.ok(definitions.some((location) => location.uri.endsWith("/orders.myl")));
  assert.ok(references.length >= 2);
  assert.ok(completions.some((item) => item.label === "Orders" && item.detail?.includes("orders.myl")));
});

test("does not format malformed source", () => {
  const document = TextDocument.create(
    "file:///workspace/broken.myl",
    "myelin",
    1,
    'app "Broken"\n  state\n    count number = 0\n',
  );
  assert.deepEqual(getFormattingEdits(document), []);
});
