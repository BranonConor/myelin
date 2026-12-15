import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";
import { Window } from "happy-dom";
import { loadSemanticReview } from "../src/review/model.js";

test("policy review reports the actual guard and control change and previews both outcomes", async () => {
  const root = "examples/policy-settings/";
  const review = await loadSemanticReview({
    projectRoot: process.cwd(),
    baseSource: `${root}base.myl`, proposedSource: `${root}proposed.myl`,
    baseConfig: `${root}myelin.config.ts`, proposedConfig: `${root}myelin.config.ts`,
  });

  assert.equal(review.base.preview.status, "ready");
  assert.equal(review.proposed.preview.status, "ready");
  assert.deepEqual(review.changes.map(({ category, title }) => [category, title]), [
    ["product-rules", "cannot savePolicy unless guard"],
    ["structure", "button save"],
    ["invariants", "cannot savePolicy unless guard"],
  ]);
  const rule = review.changes[0]!;
  assert.match(rule.summary, /cannot savePolicy unless ownerAssigned and reviewStatus = reviewed/);
  assert.ok(rule.baseMapping && rule.proposedMapping);

  function runtime(script: string) {
    const window = new Window({ url: "https://myelin.test/" });
    const rootElement = window.document.createElement("div");
    rootElement.dataset.myelinRoot = "";
    rootElement.dataset.myelinUnprerendered = "";
    window.document.body.append(rootElement);
    const context = vm.createContext({ document: window.document, CustomEvent: window.CustomEvent,
      Error, JSON, Math, Number, Object, Array, String, Boolean, Set, Map, BigInt, Promise,
      setTimeout, clearTimeout }) as vm.Context & { myelin: {
        invoke(name: string): void; getState(): Record<string, unknown>;
        getTrace(): Array<{ type: string }>;
      } };
    vm.runInContext(script, context);
    return { window, runtime: context.myelin };
  }
  const base = runtime(review.base.previewFiles["app.js"]!);
  const proposed = runtime(review.proposed.previewFiles["app.js"]!);
  try {
    base.runtime.invoke("savePolicy");
    assert.equal(base.runtime.getState().saveStatus, "saved");
    proposed.runtime.invoke("savePolicy");
    assert.equal(proposed.runtime.getState().saveStatus, "unchanged");
    assert.ok(proposed.runtime.getTrace().some((event) => event.type === "transaction-skip"));
    const saveButton = proposed.window.document.querySelector('[data-action="savePolicy"]');
    assert.ok(saveButton);
    assert.equal(saveButton.hasAttribute("disabled"), true);
    proposed.runtime.invoke("reviewChange");
    assert.equal(saveButton.hasAttribute("disabled"), false);
    proposed.runtime.invoke("savePolicy");
    assert.equal(proposed.runtime.getState().saveStatus, "saved");
    proposed.runtime.invoke("resetReview");
    assert.equal(proposed.runtime.getState().reviewStatus, "draft");
  } finally {
    base.window.close(); proposed.window.close();
  }
});

test("the published package includes the policy-settings flagship", async () => {
  const packageJson = JSON.parse(await readFile("package.json", "utf8")) as { files: string[] };
  for (const file of ["README.md", "base.myl", "myelin.config.ts", "proposed.myl"]) {
    assert.ok(packageJson.files.includes(`examples/policy-settings/${file}`));
  }
});
