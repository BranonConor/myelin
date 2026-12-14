import assert from "node:assert/strict";
import test from "node:test";
import { TextDocument } from "vscode-languageserver-textdocument";
import {
  getCompletions,
  getDiagnostics,
  getFormattingEdits,
  getHover,
} from "../src/features.js";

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

test("does not format malformed source", () => {
  const document = TextDocument.create(
    "file:///workspace/broken.myl",
    "myelin",
    1,
    'app "Broken"\n  state\n    count number = 0\n',
  );
  assert.deepEqual(getFormattingEdits(document), []);
});
