import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildDocument } from "../src/build.js";
import { formatMyelin } from "../src/formatter.js";
import { parseMyelin } from "../src/parser.js";
import { loadProject } from "../src/project.js";
import { validateDocument } from "../src/validate.js";

const source = `app "Editorial"
  structure
    header masthead role "page-header"
      nav primary label "Primary"
        link docs "Docs" href "./docs"
    screen main
      section review
        tabs modes label "Representation"
          tab semantic "Semantic" controls "semanticPanel" selected = mode == "semantic" action "showSemantic"
          tab generated "Generated" controls "generatedPanel" selected = mode == "generated" action "showGenerated"
        panel semanticPanel hidden = mode != "semantic"
          codeblock sourceCode "app \\"Example\\""
        panel generatedPanel hidden = mode != "generated"
          text generatedText "Generated output"
    footer footer role "site-footer"
  state
    mode: string = "semantic"
    copied: boolean = false
  behavior
    action showSemantic
      set mode = "semantic"
    action showGenerated
      set mode = "generated"
    action copySource
      copy "app \\"Example\\""
      set copied = true
`;

test("parses and formats closed semantic-document and clipboard vocabulary", () => {
  const parsed = parseMyelin(source, "app.myl", "0.6");
  assert.deepEqual(parsed.diagnostics, []);
  assert.deepEqual(parsed.document?.structure.map((node) => node.nodeKind === "element" ? node.kind : node.nodeKind), [
    "header", "screen", "footer",
  ]);
  assert.equal(parsed.document?.actions.at(-1)?.steps[0]?.kind, "copy");
  assert.deepEqual(validateDocument(parsed.document!, { languageVersion: "0.6", allowUnresolved: true }).diagnostics, []);

  const formatted = formatMyelin(source, "app.myl", "0.6");
  assert.deepEqual(formatted.diagnostics, []);
  assert.equal(formatMyelin(formatted.formatted!, "app.myl", "0.6").changed, false);
});

test("gates semantic-document elements and clipboard actions before 0.6", () => {
  const parsed = parseMyelin(source, "app.myl", "0.5");
  assert.ok(parsed.diagnostics.some(({ code, message }) =>
    code === "MYL3018" && message.includes("Clipboard actions")));
  const document = parseMyelin(source.replace('      copy "app \\"Example\\""\n', ""), "app.myl", "0.5").document!;
  const diagnostics = validateDocument(document, { languageVersion: "0.5", allowUnresolved: true }).diagnostics;
  assert.ok(diagnostics.some(({ code, message }) =>
    code === "MYL3018" && message.includes("Element kind `header`")));
});

test("rejects tab references that do not name a panel", () => {
  const unknown = parseMyelin(source.replace('controls "semanticPanel"', 'controls "missingPanel"'), "app.myl", "0.6").document!;
  assert.ok(validateDocument(unknown, { languageVersion: "0.6", allowUnresolved: true }).diagnostics.some(({ code, message }) =>
    code === "MYL2022" && message.includes("unknown panel")));

  const wrongKind = parseMyelin(source.replace('controls "semanticPanel"', 'controls "sourceCode"'), "app.myl", "0.6").document!;
  assert.ok(validateDocument(wrongKind, { languageVersion: "0.6", allowUnresolved: true }).diagnostics.some(({ code, message }) =>
    code === "MYL2022" && message.includes("not a panel")));
});

test("lowers semantic roles, tabs, clipboard, and source correspondence deterministically", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-semantic-document-"));
  try {
    await writeFile(path.join(root, "app.myl"), source);
    const project = await loadProject("app.myl", root, "0.6");
    assert.deepEqual(project.diagnostics, []);
    const config = {
      languageVersion: "0.6" as const,
      entries: ["app.myl"],
      targets: [{ id: "web", type: "vanilla" as const, outDir: "dist", styling: "css-files" as const, script: "module" as const }],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" as const } },
    };
    await buildDocument(project.entry, undefined, config, root, true, project);
    const [css, script, sourceMap] = await Promise.all([
      readFile(path.join(root, "dist/styles.css"), "utf8"),
      readFile(path.join(root, "dist/app.js"), "utf8"),
      readFile(path.join(root, "dist/myelin.sources.json"), "utf8").then(JSON.parse),
    ]);
    assert.match(css, /\[data-role="hero"\]/);
    assert.match(script, /myelin:clipboard-failure/);
    assert.match(script, /ArrowLeft/);
    assert.match(script, /aria-labelledby/);
    const kinds = sourceMap.modules[0].structure.map(({ identity }: { identity: string }) => identity);
    assert.deepEqual(kinds, ["masthead", "main", "footer"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
