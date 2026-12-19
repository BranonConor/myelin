import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const readJson = async (relative) => JSON.parse(await readFile(new URL(relative, import.meta.url), "utf8"));

test("registers .myl and the bundled language client", async () => {
  const manifest = await readJson("../package.json");
  assert.equal(manifest.main, "./dist/extension.cjs");
  assert.deepEqual(manifest.contributes.languages[0].extensions, [".myl"]);
  assert.equal(manifest.contributes.grammars[0].scopeName, "source.myelin");
  assert.ok(manifest.contributes.configuration.properties["myelin.languageVersion"].enum.includes("0.4"));
  assert.ok(manifest.contributes.configuration.properties["myelin.languageVersion"].enum.includes("0.5"));
  assert.ok(manifest.contributes.configuration.properties["myelin.languageVersion"].enum.includes("0.6"));
});

test("syntax grammar covers comments, strings, keywords, and element kinds", async () => {
  const grammar = await readJson("../syntaxes/myelin.tmLanguage.json");
  const serialized = JSON.stringify(grammar);
  for (const expected of ["comment.line", "string.quoted.double", "structure", "screen", "boolean"]) {
    assert.match(serialized, new RegExp(expected));
  }
  for (const expected of ["capability", "await", "outcome", "cancelled", "network"]) {
    assert.match(serialized, new RegExp(expected));
  }
  assert.match(serialized, /meta.intent.identity.myelin/);
  assert.match(serialized, /entity.name.label.myelin/);
  for (const property of ["feedbackTarget", "feedbackPending", "feedbackSuccess", "feedbackFailure", "feedbackRecovery"]) {
    assert.ok(grammar.patterns.some((pattern) => pattern.match && new RegExp(pattern.match).test(property)));
  }
});

test("language configuration uses hash comments and two-space-compatible indentation", async () => {
  const configuration = await readJson("../language-configuration.json");
  assert.equal(configuration.comments.lineComment, "#");
  assert.match(configuration.indentationRules.increaseIndentPattern, /structure/u);
});
