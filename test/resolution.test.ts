import assert from "node:assert/strict";
import test from "node:test";
import { parsePromptScript } from "../src/parser.js";
import { materializeResolvedDocument } from "../src/resolved.js";
import { createResolutionLock, MockResolver } from "../src/resolver.js";

test("mock resolution is deterministic and strict tokens override agent choices", async () => {
  const source = `app "Resolved" {
    feel "calm and editorial"
    structure {
      screen home {
        heading title "Resolved" level 1
      }
    }
    design {
      token color.accent = "#ff0000"
    }
  }`;
  const document = parsePromptScript(source, "resolved.ps").document!;
  const first = await createResolutionLock(document, new MockResolver(), { projectRoot: ".", targetIds: [] });
  const second = await createResolutionLock(document, new MockResolver(), { projectRoot: ".", targetIds: [] });
  const resolved = materializeResolvedDocument(document, first);

  assert.deepEqual(first, second);
  assert.equal(resolved.tokens["color.background"], "#f5f2ea");
  assert.equal(resolved.tokens["color.accent"], "#ff0000");
});
