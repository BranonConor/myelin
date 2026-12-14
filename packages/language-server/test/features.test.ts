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
  getReferences,
} from "../src/features.js";
import path from "node:path";
import { pathToFileURL } from "node:url";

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
