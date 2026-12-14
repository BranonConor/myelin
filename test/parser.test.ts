import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { lex } from "../src/lexer.js";
import { parseMyelin } from "../src/parser.js";

test("parses indentation-sensitive soft and strict declarations", async () => {
  const source = await readFile(new URL("../examples/calm-journal.myl", import.meta.url), "utf8");
  const result = parseMyelin(source, "calm-journal.myl");

  assert.deepEqual(result.diagnostics, []);
  assert.ok(result.document);
  assert.equal(result.document.softIntents.length, 2);
  assert.equal(result.document.softIntents[0]?.kind, "feel");
  assert.equal(result.document.structure[0]?.kind, "screen");
  assert.equal(result.document.structure[0]?.children[0]?.children[2]?.children.length, 2);
  assert.equal(result.document.state.length, 2);
  assert.equal(result.document.actions[0]?.name, "saveEntry");
  assert.equal(result.document.responsive[0]?.maxWidth, 640);
  assert.equal(result.document.designTokens[0]?.name, "space.page");
});

test("emits NEWLINE, INDENT, and DEDENT around logical lines", () => {
  const result = lex(`app "Tokens"

  # Comments do not change indentation.
  structure
    screen home
      text greeting "Hello" # Inline comments end the logical line.
  state
    ready: boolean = true
`, "tokens.myl");

  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(
    result.tokens.map((token) => token.kind),
    [
      "identifier", "string", "newline", "indent",
      "identifier", "newline", "indent",
      "identifier", "identifier", "newline", "indent",
      "identifier", "identifier", "string", "newline",
      "dedent", "dedent",
      "identifier", "newline", "indent",
      "identifier", "colon", "identifier", "equals", "boolean", "newline",
      "dedent", "dedent", "eof",
    ],
  );
  assert.equal(result.tokens[3]?.span.start.line, 4);
  assert.equal(result.tokens[3]?.span.start.column, 3);
});

test("reports tabs and non-two-space indentation with source spans", () => {
  const source = "app \"Bad\"\n\tstructure\n   screen home\n";
  const result = parseMyelin(source, "bad-indent.myl");

  assert.equal(result.document, undefined);
  assert.ok(result.diagnostics.some((diagnostic) => diagnostic.code === "MYL1003"));
  assert.ok(result.diagnostics.some((diagnostic) => diagnostic.code === "MYL1004"));
  assert.equal(result.diagnostics[0]?.span?.start.file, "bad-indent.myl");
});

test("reports inconsistent dedents", () => {
  const result = parseMyelin(`app "Bad"
  structure
    screen home
      group content
     text greeting "Hello"
`, "dedent.myl");

  assert.equal(result.document, undefined);
  assert.ok(result.diagnostics.some((diagnostic) => diagnostic.code === "MYL1006"));
});

test("reports unexpected indentation", () => {
  const result = parseMyelin(`app "Bad"
  feel "calm"
    prefer typography "readable"
`, "unexpected-indent.myl");

  assert.equal(result.document, undefined);
  assert.ok(result.diagnostics.some((diagnostic) => diagnostic.code === "MYL1108"));
});

test("reports a missing nested block", () => {
  const result = parseMyelin(`app "Bad"
  structure
  state
    ready: boolean = true
`, "missing-block.myl");

  assert.equal(result.document, undefined);
  assert.ok(result.diagnostics.some((diagnostic) => diagnostic.code === "MYL1120"));
});

test("rejects brace-delimited blocks with an indentation hint", () => {
  const result = parseMyelin('app "Legacy" {\n  state {\n    ready: boolean = true\n  }\n}\n', "legacy.myl");

  assert.equal(result.document, undefined);
  assert.ok(result.diagnostics.some((diagnostic) =>
    diagnostic.code === "MYL1002" && diagnostic.hint?.includes("indentation")));
});

test("returns useful parser diagnostics for malformed source", () => {
  const result = parseMyelin("app \"Broken\"\n  state\n    count number = 0\n", "broken.myl");

  assert.equal(result.document, undefined);
  assert.ok(result.diagnostics.some((diagnostic) => diagnostic.code === "MYL1132"));
  assert.equal(result.diagnostics[0]?.span?.start.file, "broken.myl");
});
