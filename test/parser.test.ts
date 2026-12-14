import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { parsePromptScript } from "../src/parser.js";

test("parses soft and strict declarations into separate AST fields", async () => {
  const source = await readFile(new URL("../examples/calm-journal.ps", import.meta.url), "utf8");
  const result = parsePromptScript(source, "calm-journal.ps");

  assert.deepEqual(result.diagnostics, []);
  assert.ok(result.document);
  assert.equal(result.document.softIntents.length, 2);
  assert.equal(result.document.softIntents[0]?.kind, "feel");
  assert.equal(result.document.structure[0]?.kind, "screen");
  assert.equal(result.document.state.length, 2);
  assert.equal(result.document.actions[0]?.name, "saveEntry");
  assert.equal(result.document.responsive[0]?.maxWidth, 640);
  assert.equal(result.document.designTokens[0]?.name, "space.page");
});

test("returns useful parser diagnostics for malformed source", () => {
  const result = parsePromptScript('app "Broken" {\nstate { count number = 0 }\n}', "broken.ps");

  assert.equal(result.document, undefined);
  assert.ok(result.diagnostics.some((diagnostic) => diagnostic.code === "PS1132"));
  assert.equal(result.diagnostics[0]?.span?.start.file, "broken.ps");
});
