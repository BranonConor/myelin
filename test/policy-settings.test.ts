import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { Window } from "happy-dom";
import { loadSemanticReview } from "../src/review/model.js";

test("policy review reports the actual guard and control change and previews both outcomes", async () => {
  const root = "examples/policy-settings/";
  const review = await loadSemanticReview({
    baseSource: `${root}base.myl`, proposedSource: `${root}proposed.myl`,
    baseConfig: `${root}myelin.config.ts`, proposedConfig: `${root}myelin.config.ts`,
  });
  assert.equal(review.base.preview.status, "ready");
  assert.equal(review.proposed.preview.status, "ready");
  assert.deepEqual(review.changes.map(({ category, title }) => [category, title]), [
    ["product-rules", "cannot save unless guard"],
    ["structure", "button save"],
    ["invariants", "cannot save unless guard"],
  ]);
  const rule = review.changes[0]!;
  assert.match(rule.summary, /cannot save unless manager and verified/);
  assert.ok(rule.baseMapping && rule.proposedMapping);

  function runtime(script: string) {
    const window = new Window({ url: "https://myelin.test/" });
    const rootElement = window.document.createElement("div");
    rootElement.dataset.myelinRoot = "";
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
    base.runtime.invoke("save");
    assert.equal(base.runtime.getState().saved, true);
    proposed.runtime.invoke("save");
    assert.equal(proposed.runtime.getState().saved, false);
    assert.ok(proposed.runtime.getTrace().some((event) => event.type === "transaction-skip"));
    proposed.runtime.invoke("verify");
    proposed.runtime.invoke("save");
    assert.equal(proposed.runtime.getState().saved, true);
  } finally {
    base.window.close(); proposed.window.close();
  }
});
