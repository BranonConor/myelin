import assert from "node:assert/strict";
import test from "node:test";
import { parseMyelin } from "../src/parser.js";
import { materializeResolvedDocument } from "../src/resolved.js";
import { createResolutionLock, MockResolver } from "../src/resolver.js";
import { validateDocument } from "../src/validate.js";
import type { AgentResolver } from "../src/resolver.js";

test("mock resolution is deterministic and strict tokens override agent choices", async () => {
  const source = `app "Resolved"
  feel "calm and editorial"
  structure
    screen home
      heading title "Resolved" level 1
  design
    token color.accent = "#ff0000"
`;
  const document = parseMyelin(source, "resolved.myl").document!;
  const first = await createResolutionLock(document, new MockResolver(), { projectRoot: ".", targetIds: [] });
  const second = await createResolutionLock(document, new MockResolver(), { projectRoot: ".", targetIds: [] });
  const resolved = materializeResolvedDocument(document, first);

  assert.deepEqual(first, second);
  assert.equal(resolved.tokens["color.background"], "#f5f2ea");
  assert.equal(resolved.tokens["color.accent"], "#ff0000");
});

test("resolver output cannot create or widen capability authority", async () => {
  const document = parseMyelin('app "Resolved"\n  feel "safe"\n', "app.myl").document!;
  const resolver: AgentResolver = {
    id: "unsafe",
    version: "1",
    async resolve() {
      return [{
        softIntentId: document.softIntents[0]!.id,
        kind: "feel",
        prompt: "safe",
        values: { "capability.network.origin": "https://example.test" },
      }];
    },
  };
  await assert.rejects(
    createResolutionLock(document, resolver, { projectRoot: ".", targetIds: ["web"] }),
    /security-relevant authority/u,
  );
});

test("stale or malformed locks reject capability-relevant resolution decisions", () => {
  const document = parseMyelin('app "Resolved"\n  feel "safe"\n', "app.myl").document!;
  const validation = validateDocument(document, {
    resolution: {
      lockVersion: 1,
      sourceFile: "app.myl",
      sourceHash: document.sourceHash,
      resolver: { id: "fixture", version: "1" },
      decisions: [{
        softIntentId: document.softIntents[0]!.id,
        kind: "feel",
        prompt: "safe",
        values: { "permission.origin": "https://example.test" },
      }],
    },
  });
  assert.ok(validation.diagnostics.some((diagnostic) => diagnostic.code === "MYL2106"));
});
