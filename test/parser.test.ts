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
  assert.equal(result.document.structure[0]?.nodeKind, "element");
  assert.equal(result.document.structure[0]?.nodeKind === "element" ? result.document.structure[0].kind : undefined, "screen");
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

test("parses the accepted 0.3 component and composition AST with exact ranges", () => {
  const source = `app "Components"
  import { TaskRow as Row } from "./task-row.myl"
  component Panel
    inputs
      title: string
      tone: string = "neutral"
    slots
      body: structure many
    events
      dismiss
      select: record { id: string }
    state
      open: boolean = true
    structure
      section root
        slot body
    behavior
      action choose(payload: record { id: string })
        emit select = payload
      action close
        emit dismiss
  structure
    screen home
      for task in tasks key task.id
        use Row row
          input task = task
          on select action selectTask
          slot actions
            button retry "Retry" action retrySave
`;
  const result = parseMyelin(source, "components.myl", "0.3");

  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.document?.version, 3);
  assert.equal(result.document?.imports[0]?.items[0]?.local, "Row");
  const component = result.document?.components[0];
  assert.equal(component?.inputs[1]?.defaultValue?.kind, "literal");
  assert.equal(component?.slots[0]?.cardinality, "many");
  assert.equal(component?.events[1]?.payloadType?.kind, "record");
  assert.equal(component?.actions[0]?.parameter?.name, "payload");
  assert.equal(component?.actions[0]?.emissions[0]?.event, "select");
  assert.deepEqual(component?.span.start, { file: "components.myl", line: 3, column: 3, offset: 69 });

  const loop = result.document?.structure[0]?.children[0];
  assert.equal(loop?.nodeKind, "for");
  if (loop?.nodeKind !== "for") assert.fail("expected keyed list");
  assert.equal(loop.item, "task");
  assert.equal(loop.key.kind, "member");
  const use = loop.children[0];
  assert.equal(use?.nodeKind, "use");
  if (use?.nodeKind !== "use") assert.fail("expected component use");
  assert.equal(use.handlers[0]?.action, "selectTask");
  assert.equal(use.slots[0]?.children[0]?.span.start.line, 29);
  assert.deepEqual(use.span.start, { file: "components.myl", line: 25, column: 9, offset: 540 });
});
