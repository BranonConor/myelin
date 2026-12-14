import assert from "node:assert/strict";
import test from "node:test";
import { parseMyelin } from "../src/parser.js";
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
  const document = parseMyelin(source, "validation.myl").document!;
  const validation = validateDocument(document);

  assert.equal(validation.valid, false);
  assert.ok(validation.diagnostics.some((diagnostic) => diagnostic.code === "MYL2100"));
});

test("accepts a complete resolution lock", async () => {
  const document = parseMyelin(source, "validation.myl").document!;
  const resolution = await createResolutionLock(document, new MockResolver(), {
    projectRoot: ".",
    targetIds: ["web"],
  });
  const validation = validateDocument(document, { resolution });

  assert.equal(validation.valid, true);
  assert.deepEqual(validation.diagnostics, []);
});

test("rejects a stale resolution lock after source changes", async () => {
  const original = parseMyelin(source, "validation.myl").document!;
  const resolution = await createResolutionLock(original, new MockResolver(), {
    projectRoot: ".",
    targetIds: ["web"],
  });
  const changed = parseMyelin(source.replace("quiet", "energetic"), "validation.myl").document!;
  const validation = validateDocument(changed, { resolution });

  assert.equal(validation.valid, false);
  assert.ok(validation.diagnostics.some((diagnostic) => diagnostic.code === "MYL2101"));
});

test("reports strict cross-reference errors independently of resolution", () => {
  const broken = source.replace("action submitForm", "action sendForm");
  const document = parseMyelin(broken, "broken.myl").document!;
  const validation = validateDocument(document, { allowUnresolved: true });

  assert.equal(validation.valid, false);
  assert.ok(validation.diagnostics.some((diagnostic) => diagnostic.code === "MYL2002"));
});
