import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { TextDocument } from "vscode-languageserver-textdocument";
import { getCompletions, getDefinition, getDiagnostics, getHover, getReferences, getRenameEdits } from "../src/features.js";

test("neutral vocabulary is version-aware and does not offer legacy attachments or override motion", () => {
  const current = getCompletions(undefined, undefined, "0.8");
  const old = getCompletions(undefined, undefined, "0.7");
  for (const label of ["layout", "columns", "density", "measure", "surface"]) {
    assert.ok(current.some((item) => item.label === label));
    assert.ok(!old.some((item) => item.label === label));
  }
  assert.ok(current.some((item) => item.label === "typography"));
  for (const label of ["variant", "presentation", "attachment"]) assert.ok(!current.some((item) => item.label === label));
  assert.equal(current.find((item) => item.label === "motion")?.insertText, 'motion "user-pause"');
  const document = TextDocument.create("file:///app.myl", "myelin", 1, 'app "A"\n  structure\n    screen main layout "stack"\n');
  assert.deepEqual(getDiagnostics(document, "0.8"), []);
  assert.ok(getDiagnostics(document, "0.7").some((item) => item.code === "MYL3018"));
  const position = document.positionAt(document.getText().indexOf("layout") + 2);
  assert.ok(getHover(document, position, "0.8"));
  assert.equal(getHover(document, position, "0.7"), null);
});

test("component-local responsive references and rename retain owner scope", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-neutral-tooling-"));
  const source = `app "Scope"
  component Row
    structure
      group content layout "row"
        text value "Local"
    responsive
      breakpoint narrow max 600
        stack content
  structure
    screen main
      group content
        use Row instance
`;
  try {
    const file = path.join(root, "app.myl");
    await writeFile(file, source);
    const document = TextDocument.create(pathToFileURL(file).href, "myelin", 1, source);
    const position = document.positionAt(source.indexOf("stack content") + 8);
    const definitions = await getDefinition(document, position, "app.myl", root, "0.8");
    assert.equal(definitions.length, 1);
    assert.equal(definitions[0]!.range.start.line, 3);
    const references = await getReferences(document, position, "app.myl", root, "0.8");
    assert.equal(references.length, 2);
    const edits = await getRenameEdits(document, position, "rowContent", "app.myl", root, "0.8");
    assert.ok(edits);
    assert.equal(edits.changes?.[document.uri]?.length, 2);
  } finally { await rm(root, { recursive: true, force: true }); }
});
