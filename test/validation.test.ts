import assert from "node:assert/strict";
import test from "node:test";
import { parsePromptScript } from "../src/parser.js";
import { createResolutionLock, MockResolver } from "../src/resolver.js";
import { validateDocument } from "../src/validate.js";

const source = `app "Validation" {
  feel "quiet"
  structure {
    screen home {
      heading title "Hello" level 1
      input email "Email" label "Email"
      button submit "Submit" action submitForm
    }
  }
  state {
    submitted: boolean = false
  }
  behavior {
    action submitForm {
      set submitted = true
    }
  }
  responsive {
    breakpoint compact max 600 {
      stack home
    }
  }
}`;

test("rejects unresolved intent for deterministic validation", () => {
  const document = parsePromptScript(source, "validation.ps").document!;
  const validation = validateDocument(document);

  assert.equal(validation.valid, false);
  assert.ok(validation.diagnostics.some((diagnostic) => diagnostic.code === "PS2100"));
});

test("accepts a complete resolution lock", async () => {
  const document = parsePromptScript(source, "validation.ps").document!;
  const resolution = await createResolutionLock(document, new MockResolver(), {
    projectRoot: ".",
    targetIds: ["web"],
  });
  const validation = validateDocument(document, { resolution });

  assert.equal(validation.valid, true);
  assert.deepEqual(validation.diagnostics, []);
});

test("rejects a stale resolution lock after source changes", async () => {
  const original = parsePromptScript(source, "validation.ps").document!;
  const resolution = await createResolutionLock(original, new MockResolver(), {
    projectRoot: ".",
    targetIds: ["web"],
  });
  const changed = parsePromptScript(source.replace("quiet", "energetic"), "validation.ps").document!;
  const validation = validateDocument(changed, { resolution });

  assert.equal(validation.valid, false);
  assert.ok(validation.diagnostics.some((diagnostic) => diagnostic.code === "PS2101"));
});

test("reports strict cross-reference errors independently of resolution", () => {
  const broken = source.replace("action submitForm", "action sendForm");
  const document = parsePromptScript(broken, "broken.ps").document!;
  const validation = validateDocument(document, { allowUnresolved: true });

  assert.equal(validation.valid, false);
  assert.ok(validation.diagnostics.some((diagnostic) => diagnostic.code === "PS2002"));
});
