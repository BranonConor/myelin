import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildDocument } from "../src/build.js";
import { formatMyelin } from "../src/formatter.js";
import { lex } from "../src/lexer.js";
import { parseMyelin } from "../src/parser.js";
import { loadProject } from "../src/project.js";
import { validateDocument } from "../src/validate.js";

const source = `app "Directory"
  information
    query: temporary string = ""
    people: information list<string> = []
    preferredDensity: remembered string = "comfortable"
    visibleQuery: derived string = query
    view: status DirectoryView = ready | loading | loaded | offline
`;

test("parses the complete 0.6 information-category and closed-status model with exact spans", () => {
  const parsed = parseMyelin(source, "directory.myl", "0.6");

  assert.deepEqual(parsed.diagnostics, []);
  assert.equal(parsed.document?.version, 6);
  assert.equal(parsed.document?.languageVersion, "0.6");
  assert.deepEqual(parsed.document?.information.map((declaration) =>
    declaration.kind === "status"
      ? {
          kind: declaration.kind,
          name: declaration.name,
          statusType: declaration.statusType,
          representation: declaration.representation,
          initialCase: declaration.initialCase,
          cases: declaration.cases.map((statusCase) => [statusCase.name, statusCase.canonicalValue]),
        }
      : { kind: declaration.kind, name: declaration.name, category: declaration.category }),
  [
    { kind: "value", name: "query", category: "temporary" },
    { kind: "value", name: "people", category: "information" },
    { kind: "value", name: "preferredDensity", category: "remembered" },
    { kind: "value", name: "visibleQuery", category: "derived" },
    {
      kind: "status",
      name: "view",
      statusType: "DirectoryView",
      representation: "canonical-string",
      initialCase: "ready",
      cases: [["ready", "ready"], ["loading", "loading"], ["loaded", "loaded"], ["offline", "offline"]],
    },
  ]);
  assert.deepEqual(parsed.document?.information[0]?.span.start, {
    file: "directory.myl",
    line: 3,
    column: 5,
    offset: 34,
  });
  assert.equal(parsed.document?.state.length, 0);
  assert.equal(parsed.document?.derived.length, 0);
  assert.equal(
    JSON.stringify(parseMyelin(source, "directory.myl", "0.6").document),
    JSON.stringify(parseMyelin(source, "directory.myl", "0.6").document),
  );
  assert.deepEqual(validateDocument(parsed.document!, { languageVersion: "0.6", allowUnresolved: true }).diagnostics, []);
});

test("gates 0.6 tokens without changing 0.1-0.5 acceptance", () => {
  const legacy = `app "Legacy"
  state
    ready: boolean = true
  behavior
    action continueFlow
      set ready = false
`;
  for (const version of ["0.1", "0.2", "0.3", "0.4", "0.5"] as const) {
    const parsed = parseMyelin(legacy, "legacy.myl", version);
    assert.deepEqual(parsed.diagnostics, [], version);
    assert.equal(parsed.document?.state[0]?.name, "ready");
    assert.equal(parsed.document?.actions[0]?.name, "continueFlow");
  }

  const oldInformation = parseMyelin(source, "directory.myl", "0.5");
  assert.equal(oldInformation.document, undefined);
  assert.ok(oldInformation.diagnostics.some((diagnostic) =>
    diagnostic.code === "MYL1104" && diagnostic.message === "Unknown top-level declaration `information`."));
  assert.ok(oldInformation.diagnostics.some((diagnostic) => diagnostic.code === "MYL1002"));

  const legacyPipe = lex("ready | loading\n", "legacy.myl", "0.5");
  assert.ok(legacyPipe.diagnostics.some((diagnostic) => diagnostic.code === "MYL1002"));
  const productPipe = lex("ready | loading\n", "product.myl", "0.6");
  assert.deepEqual(productPipe.diagnostics, []);
  assert.ok(productPipe.tokens.some((token) => token.kind === "pipe"));
});

test("rejects malformed, duplicate, and unbounded product declarations deterministically", () => {
  const malformed = parseMyelin(`app "Bad"
  information
    view: status DirectoryView = ready
`, "bad.myl", "0.6");
  assert.equal(malformed.document, undefined);
  assert.ok(malformed.diagnostics.some((diagnostic) => diagnostic.code === "MYL6003"));

  const duplicateCase = parseMyelin(`app "Bad"
  information
    view: status DirectoryView = ready | loading | ready
`, "bad.myl", "0.6");
  assert.ok(duplicateCase.diagnostics.some((diagnostic) => diagnostic.code === "MYL6004"));

  const duplicateDeclaration = parseMyelin(`app "Bad"
  information
    query: information string = ""
    query: temporary string = ""
`, "bad.myl", "0.6");
  assert.ok(duplicateDeclaration.document);
  assert.ok(validateDocument(duplicateDeclaration.document, { languageVersion: "0.6", allowUnresolved: true })
    .diagnostics.some((diagnostic) => diagnostic.code === "MYL2012"));

  for (const declaration of ["rules"]) {
    const deferred = parseMyelin(`app "Deferred"
  ${declaration}
    placeholder
`, "deferred.myl", "0.6");
    assert.equal(deferred.document, undefined);
    assert.deepEqual(deferred.diagnostics.map(({ code }) => code), ["MYL6007"]);
  }

  const productCall = parseMyelin(`app "Deferred"
  behavior
    action search
      load people from directory
        when loaded
          set ready = true
`, "deferred.myl", "0.6");
  assert.equal(productCall.document, undefined);
  assert.ok(productCall.diagnostics.some(({ code }) => code === "MYL6021"));
  assert.ok(productCall.diagnostics.some(({ code }) => code === "MYL6023"));
  assert.ok(productCall.diagnostics.some(({ code }) => code === "MYL6025"));
});

test("accepts information metadata in component ownership scope", () => {
  const parsed = parseMyelin(`module
  export component SearchBox
    information
      query: temporary string = ""
      view: status SearchView = ready | editing
    structure
      input queryField label "Query"
`, "search-box.myl", "0.6");
  assert.deepEqual(parsed.diagnostics, []);
  assert.equal(parsed.document?.components[0]?.information.length, 2);
  assert.equal(parsed.document?.information.length, 0);
});

test("enforces component information ownership names and derived scope", () => {
  const parsed = parseMyelin(`module
  export component SearchBox
    inputs
      initialQuery: string
    information
      query: temporary string = initialQuery
      visibleQuery: derived string = query
    state
      legacy: string = initialQuery
    derived
      legacyCopy: string = legacy
    structure
      input queryField label "Query"
`, "search-box.myl", "0.6");
  assert.deepEqual(parsed.diagnostics, []);
  assert.deepEqual(validateDocument(parsed.document!, { languageVersion: "0.6", allowUnresolved: true }).diagnostics, []);

  const collision = parseMyelin(`module
  export component SearchBox
    inputs
      query: string
    information
      query: temporary string = ""
    structure
      input queryField label "Query"
`, "collision.myl", "0.6");
  assert.ok(collision.document);
  assert.ok(validateDocument(collision.document, { languageVersion: "0.6", allowUnresolved: true })
    .diagnostics.some((diagnostic) => diagnostic.code === "MYL6005"));
});

test("formats 0.6 information syntax canonically and idempotently", () => {
  const messy = `app   "Directory"
    information
      query : temporary string=""
      view:status DirectoryView=ready|loading|loaded
`;
  const expected = `app "Directory"
  information
    query: temporary string = ""
    view: status DirectoryView = ready | loading | loaded
`;
  const first = formatMyelin(messy, "directory.myl", "0.6");
  assert.deepEqual(first.diagnostics, []);
  assert.equal(first.formatted, expected);
  const second = formatMyelin(first.formatted!, "directory.myl", "0.6");
  assert.equal(second.formatted, expected);
  assert.equal(second.changed, false);
  assert.deepEqual(
    parseMyelin(first.formatted!, "directory.myl", "0.6").document?.information,
    parseMyelin(second.formatted!, "directory.myl", "0.6").document?.information,
  );
});

test("lowers information declarations deterministically for executable 0.6 builds", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-product-foundation-"));
  try {
    await writeFile(path.join(root, "app.myl"), source);
    const project = await loadProject("app.myl", root, "0.6");
    assert.deepEqual(project.diagnostics, []);
    const outputs = await buildDocument(project.entry, undefined, {
      languageVersion: "0.6",
      entries: ["app.myl"],
      targets: [{ id: "web", type: "vanilla", outDir: "dist", styling: "css-files", script: "module" }],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
    }, root, true, project);
    assert.ok(outputs[0]?.files.some((file) => file.endsWith("app.js")));
    const sourceMap = JSON.parse(await readFile(path.join(root, "dist/myelin.sources.json"), "utf8"));
    assert.deepEqual(sourceMap.modules[0].information.map(({ name, category }: { name: string; category: string }) =>
      [name, category]), [
      ["query", "temporary"],
      ["people", "information"],
      ["preferredDensity", "remembered"],
      ["visibleQuery", "derived"],
      ["view", "status"],
    ]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("lowers imported component information under component ownership", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-imported-product-foundation-"));
  try {
    await writeFile(path.join(root, "app.myl"), `app "Directory"
  import { SearchBox } from "./search-box.myl"
  structure
    screen home
      use SearchBox search
        input initialQuery = ""
`);
    await writeFile(path.join(root, "search-box.myl"), `module
  export component SearchBox
    inputs
      initialQuery: string
    information
      query: temporary string = initialQuery
    structure
      input queryField label "Query"
`);
    const project = await loadProject("app.myl", root, "0.6");
    assert.deepEqual(project.diagnostics, []);
    await buildDocument(project.entry, undefined, {
      languageVersion: "0.6",
      entries: ["app.myl"],
      targets: [{ id: "web", type: "vanilla", outDir: "dist", styling: "css-files", script: "module" }],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
    }, root, true, project);
    const sourceMap = JSON.parse(await readFile(path.join(root, "dist/myelin.sources.json"), "utf8"));
    const imported = sourceMap.modules.find(({ path: modulePath }: { path: string }) => modulePath === "search-box.myl");
    assert.equal(imported.components[0].information[0].name, "query");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
