import assert from "node:assert/strict";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { loadProject } from "../src/project.js";
import { createResolutionGraphInput } from "../src/resolver.js";
import { createProjectSourceMap } from "../src/source-map.js";
import { validateDocument } from "../src/validate.js";

const fixtures = path.resolve(import.meta.dirname, "fixtures/project-graph");

test("discovers a deterministic dependency-first 0.3 project graph", async () => {
  const root = path.join(fixtures, "valid");
  const first = await loadProject("app.myl", root);
  const second = await loadProject("app.myl", root);

  assert.deepEqual(first.diagnostics, []);
  assert.deepEqual(first.graph.order, [
    "components/button.myl",
    "components/card.myl",
    "app.myl",
  ]);
  assert.equal(first.graph.hash, "e1bbdabbb3813a1db76c14c47c6f9df4ca97faf928904684d8c47e3a6cdb8b50");
  assert.equal(first.graph.hash, second.graph.hash);
  assert.deepEqual(first.entry.project, {
    entryFile: "app.myl",
    sourceGraphHash: first.graph.hash,
    sources: [
      { path: "app.myl", sourceHash: first.graph.modules[0]!.sourceHash },
      { path: "components/button.myl", sourceHash: first.graph.modules[1]!.sourceHash },
      { path: "components/card.myl", sourceHash: first.graph.modules[2]!.sourceHash },
    ],
  });
  assert.deepEqual(first.graph.modules.map((module) => module.path), [
    "app.myl",
    "components/button.myl",
    "components/card.myl",
  ]);
  assert.deepEqual(createResolutionGraphInput(first.graph), first.entry.project);
  const sourceMap = createProjectSourceMap(first);
  assert.equal(sourceMap.modules[2]?.components[0]?.name, "Card");
  assert.equal(sourceMap.modules[2]?.components[0]?.structure[0]?.identity, "root");
  assert.equal(sourceMap.modules[0]?.structure[0]?.children[0]?.kind, "use");
  assert.equal(sourceMap.modules[0]?.structure[0]?.children[0]?.inputs?.[0]?.name, "title");
  const rejection = [...first.documents.values()].flatMap((document) =>
    validateDocument(document, { languageVersion: "0.3", allowUnresolved: true }).diagnostics);
  assert.ok(rejection.some((diagnostic) =>
    diagnostic.code === "MYL4090"
    && diagnostic.message.includes("static component checking")));
});

test("reports the complete canonical module cycle", async () => {
  const project = await loadProject("app.myl", path.join(fixtures, "cycle"));
  const cycle = project.diagnostics.find((diagnostic) => diagnostic.code === "MYL4024");

  assert.equal(cycle?.message, "Module import cycle: a.myl -> b.myl -> a.myl.");
  assert.deepEqual(project.graph.order, []);
});

test("reports missing imports and private exports at import sites", async () => {
  const missing = await loadProject("app.myl", path.join(fixtures, "missing"));
  assert.ok(missing.diagnostics.some((diagnostic) =>
    diagnostic.code === "MYL4021"
    && diagnostic.span?.start.file === "app.myl"
    && diagnostic.span.start.line === 2));

  const privateExport = await loadProject("app.myl", path.join(fixtures, "private"));
  assert.ok(privateExport.diagnostics.some((diagnostic) =>
    diagnostic.code === "MYL4022"
    && diagnostic.message.includes("Secret")
    && diagnostic.span?.start.file === "app.myl"));
});

test("reports duplicate component exports deterministically", async () => {
  const project = await loadProject("app.myl", path.join(fixtures, "duplicate"));
  const duplicates = project.diagnostics.filter((diagnostic) => diagnostic.code === "MYL4001");

  assert.deepEqual(project.diagnostics.map((diagnostic) => diagnostic.code), ["MYL4023", "MYL4001"]);
  assert.equal(duplicates.length, 1);
  assert.equal(duplicates[0]?.span?.start.file, "card.myl");
  assert.equal(duplicates[0]?.span?.start.line, 5);
  assert.ok(project.diagnostics.some((diagnostic) =>
    diagnostic.code === "MYL4023"
    && diagnostic.span?.start.file === "app.myl"));
});

test("rejects imports that traverse a symlink outside the project root", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "myelin-project-root-"));
  const outside = await mkdtemp(path.join(tmpdir(), "myelin-project-outside-"));
  try {
    await writeFile(
      path.join(root, "app.myl"),
      'app "Boundary"\n  import { External } from "./external.myl"\n  structure\n    screen home\n',
      "utf8",
    );
    const external = path.join(outside, "external.myl");
    await writeFile(
      external,
      'module\n  export component External\n    structure\n      text root "External"\n',
      "utf8",
    );
    await symlink(external, path.join(root, "external.myl"));

    const project = await loadProject("app.myl", root);
    assert.ok(project.diagnostics.some((diagnostic) => diagnostic.code === "MYL4025"));
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});
