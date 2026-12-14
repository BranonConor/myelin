import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { formatMyelin } from "../src/formatter.js";
import { parseMyelin } from "../src/parser.js";

const messySource = `app   "Formatting"
\t# A comment in the app body.
\tstructure
\t\tscreen   home

\t\t\ttext greeting   "Hello # not a comment"   # Inline comment.
\tstate
\t\tready :boolean= true
\tdesign
\t\ttoken color.background= "#fff"
`;

const expectedSource = `app "Formatting"
  # A comment in the app body.
  structure
    screen home

      text greeting "Hello # not a comment"  # Inline comment.
  state
    ready: boolean = true
  design
    token color.background = "#fff"
`;

test("formats indentation, spacing, comments, and blank lines canonically", () => {
  const result = formatMyelin(messySource, "formatting.myl");

  assert.deepEqual(result.diagnostics, []);
  assert.equal(result.formatted, expectedSource);
  assert.equal(result.changed, true);
  assert.ok(parseMyelin(result.formatted!, "formatting.myl").document);
});

test("is idempotent", () => {
  const first = formatMyelin(messySource, "formatting.myl");
  const second = formatMyelin(first.formatted!, "formatting.myl");

  assert.equal(second.formatted, first.formatted);
  assert.equal(second.changed, false);
});

test("preserves escaped strings and comment text", () => {
  const source = 'app "Escapes"\n  feel "quote: \\"ok\\" # literal" # keep  spaces\n';
  const result = formatMyelin(source, "escapes.myl");

  assert.equal(result.formatted, 'app "Escapes"\n  feel "quote: \\"ok\\" # literal"  # keep  spaces\n');
});

test("refuses malformed input instead of returning partial formatted source", () => {
  const result = formatMyelin('app "Broken"\n  state\n    count number = 0\n', "broken.myl");

  assert.equal(result.formatted, undefined);
  assert.equal(result.changed, false);
  assert.ok(result.diagnostics.some((diagnostic) => diagnostic.code === "MYL1132"));
});

test("refuses inconsistent dedents", () => {
  const result = formatMyelin('app "Broken"\n    structure\n      screen home\n   state\n', "dedent.myl");

  assert.equal(result.formatted, undefined);
  assert.ok(result.diagnostics.some((diagnostic) => diagnostic.code === "MYL4001"));
});

test("CLI check and write modes report and update formatting", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "myelin-format-"));
  const file = path.join(directory, "input.myl");
  try {
    await writeFile(file, messySource, "utf8");
    const checkBefore = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "format", file, "--check"], {
      cwd: path.resolve(import.meta.dirname, ".."),
      encoding: "utf8",
    });

    assert.equal(checkBefore.status, 1);
    assert.match(checkBefore.stderr, /not canonically formatted/u);

    const write = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "format", file, "--write"], {
      cwd: path.resolve(import.meta.dirname, ".."),
      encoding: "utf8",
    });
    assert.equal(write.status, 0, write.stderr);
    assert.equal(await readFile(file, "utf8"), expectedSource);

    const checkAfter = spawnSync(process.execPath, ["--import", "tsx", "src/cli.ts", "format", file, "--check"], {
      cwd: path.resolve(import.meta.dirname, ".."),
      encoding: "utf8",
    });
    assert.equal(checkAfter.status, 0, checkAfter.stderr);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("formats 0.3 imports, component contracts, wiring, and keyed lists idempotently", () => {
  const source = `app   "Components"
    import {TaskRow as Row,Card} from "./components.myl"
    component Panel
      inputs
        title :string="Hello"
      events
        select :record {id:string}
      structure
        section root
    structure
      screen home
        for task in tasks key task.id
          use Row row
            input task=task
            on select action selectTask
`;
  const expected = `app "Components"
  import { TaskRow as Row, Card } from "./components.myl"
  component Panel
    inputs
      title: string = "Hello"
    events
      select: record { id: string}
    structure
      section root
  structure
    screen home
      for task in tasks key task.id
        use Row row
          input task = task
          on select action selectTask
`;

  const first = formatMyelin(source, "components.myl");
  assert.deepEqual(first.diagnostics, []);
  assert.equal(first.formatted, expected);
  const second = formatMyelin(first.formatted!, "components.myl");
  assert.equal(second.formatted, expected);
  assert.equal(second.changed, false);
});
