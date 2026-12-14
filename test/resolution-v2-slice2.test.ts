import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  ArtifactError,
  MockResolverV2,
  buildDocument,
  canonicalJson,
  createIntentDependencyGraph,
  createDefaultToolchain,
  generateResolutionProposalV2,
  inspectResolution,
  loadProject,
  materializeResolutionV2,
  parseMyelin,
  rawDigest,
  validateResolutionArtifact,
  verifyProposalContext,
  type ResolutionResolverV2,
} from "../src/index.js";
import { slice2Config, slice2ProjectId, slice2Source } from "./conformance/resolution-v2-slice2-fixture.js";

async function workspace(
  source: string,
  action: (root: string) => Promise<void>,
): Promise<void> {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-v2-slice2-"));
  try {
    await writeFile(path.join(root, "app.myl"), source);
    await action(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("v2 mock proposals are schema-bounded, deterministic, and byte-identical across roots", async () => {
  const bytes: string[] = [];
  for (let index = 0; index < 2; index++) {
    await workspace(slice2Source, async (root) => {
      const project = await loadProject("app.myl", root, "0.5");
      const proposal = await generateResolutionProposalV2(project, slice2Config(), new MockResolverV2());
      validateResolutionArtifact(proposal);
      verifyProposalContext(proposal, project, slice2Config());
      bytes.push(canonicalJson(proposal));
      assert.equal(proposal.provenance[0]!.model.kind, "not-applicable");
      assert.equal(proposal.provenance[0]!.allowedDestinations.length, 0);
      assert.deepEqual(proposal.decisions.map((decision) => decision.schema),
        ["presentation.palette/1", "presentation.typography/1"]);
    });
  }
  assert.equal(bytes[0], bytes[1]);
});

test("selective retention keeps unrelated and stable-ID refactors but never reuses approval", async () => {
  await workspace(slice2Source, async (root) => {
    const config = slice2Config();
    const originalProject = await loadProject("app.myl", root, "0.5");
    const original = await generateResolutionProposalV2(originalProject, config, new MockResolverV2());

    await writeFile(path.join(root, "app.myl"), slice2Source.replace("calm editorial palette", "quiet editorial palette"));
    const editedProject = await loadProject("app.myl", root, "0.5");
    const edited = await generateResolutionProposalV2(editedProject, config, new MockResolverV2(), {
      previous: original,
      verifyRetentionOrigin: () => true,
    });

    const dispositions = Object.fromEntries(edited.decisions.map((decision) => [
      decision.intentKey.authoredId,
      decision.lineage.at(-1)?.reason ?? "generated",
    ]));
    assert.equal(dispositions.palette, "superseded");
    assert.equal(dispositions.typography, "retained");
    assert.notEqual(edited.sourceGraph.modules[0]!.sourceHash, original.sourceGraph.modules[0]!.sourceHash);
    assert.equal(edited.decisions[1]!.directContextDigest, original.decisions[1]!.directContextDigest);
    assert.equal(edited.decisions[1]!.transitiveContextDigest, original.decisions[1]!.transitiveContextDigest);
    assert.ok(!("approved" in edited));

    const reordered = slice2Source.replace(
      '  feel "calm editorial palette" id palette\n  prefer typography "readable serif" id typography',
      '  prefer typography "readable serif" id typography\n  feel     "calm editorial palette"   id palette',
    );
    await writeFile(path.join(root, "app.myl"), reordered);
    const refactoredProject = await loadProject("app.myl", root, "0.5");
    const refactored = await generateResolutionProposalV2(refactoredProject, config, new MockResolverV2(), {
      previous: original,
      verifyRetentionOrigin: () => true,
    });
    assert.ok(refactored.decisions.every((decision) => decision.lineage.at(-1)?.reason === "retained"));
    await assert.rejects(() => generateResolutionProposalV2(refactoredProject, config, new MockResolverV2(), {
      previous: original,
    }), /verified producer origin/);
  });
});

test("status exposes stale, retainable and reverse-dependency paths without accepting the proposal", async () => {
  await workspace(slice2Source, async (root) => {
    const config = slice2Config();
    const project = await loadProject("app.myl", root, "0.5");
    const proposal = await generateResolutionProposalV2(project, config, new MockResolverV2());
    await writeFile(path.join(root, "proposal.json"), canonicalJson(proposal));
    await writeFile(path.join(root, "app.myl"), slice2Source.replace("calm editorial palette", "quiet editorial palette"));
    const status = await inspectResolution("app.myl", config, root, "proposal.json");
    assert.equal(status.disposition, "invalid");
    assert.deepEqual(Object.fromEntries(status.decisions.map((decision) =>
      [decision.intentKey.authoredId, decision.staleness])), {
      palette: "stale",
      typography: "retainable",
    });

    await writeFile(path.join(root, "app.myl"), slice2Source);
    const dependencyConfig = slice2Config({ typography: ["palette"] });
    const dependencyProposal = await generateResolutionProposalV2(project, dependencyConfig, new MockResolverV2());
    await writeFile(path.join(root, "proposal.json"), canonicalJson(dependencyProposal));
    await writeFile(path.join(root, "app.myl"), slice2Source.replace("calm editorial palette", "quiet editorial palette"));
    const dependencyStatus = await inspectResolution("app.myl", dependencyConfig, root, "proposal.json");
    const typography = dependencyStatus.decisions.find((decision) => decision.intentKey.authoredId === "typography")!;
    assert.equal(typography.staleness, "stale");
    assert.deepEqual(typography.dependencyPath, ["typography", "palette"]);
    assert.ok(typography.invalidationReasons.includes("dependency-stale"));
  });
});

test("strict, toolchain, policy, capability and transitive dependency changes invalidate conservatively", async () => {
  await workspace(slice2Source, async (root) => {
    const dependencyConfig = slice2Config({ typography: ["palette"] });
    const project = await loadProject("app.myl", root, "0.5");
    const original = await generateResolutionProposalV2(project, dependencyConfig, new MockResolverV2());
    assert.deepEqual(original.intents[1]!.contextRoots.filter((key) => key.startsWith("decision:")), ["decision:palette"]);

    await writeFile(path.join(root, "app.myl"), slice2Source.replace("calm editorial palette", "quiet editorial palette"));
    const promptProject = await loadProject("app.myl", root, "0.5");
    const promptChanged = await generateResolutionProposalV2(promptProject, dependencyConfig, new MockResolverV2(), {
      previous: original,
      verifyRetentionOrigin: () => true,
    });
    assert.ok(promptChanged.decisions.every((decision) => decision.lineage.at(-1)?.reason === "superseded"));
    assert.notEqual(promptChanged.decisions[1]!.transitiveContextDigest, original.decisions[1]!.transitiveContextDigest);

    await writeFile(path.join(root, "app.myl"), `${slice2Source}  design\n    token color.background = "#ffffff"\n`);
    const strictProject = await loadProject("app.myl", root, "0.5");
    const strictChanged = await generateResolutionProposalV2(strictProject, slice2Config(), new MockResolverV2(), {
      previous: original,
      verifyRetentionOrigin: () => true,
    });
    assert.ok(strictChanged.decisions.every((decision) => decision.lineage.at(-1)?.reason === "superseded"));

    const targetChanged = slice2Config();
    targetChanged.targets![0] = { ...targetChanged.targets![0]!, styling: "inline" };
    const targetProposal = await generateResolutionProposalV2(project, targetChanged, new MockResolverV2(), {
      previous: original,
      verifyRetentionOrigin: () => true,
    });
    assert.ok(targetProposal.decisions.every((decision) => decision.lineage.at(-1)?.reason === "superseded"));

    const policyChanged = await generateResolutionProposalV2(project, slice2Config(), new MockResolverV2(), {
      previous: original,
      verifyRetentionOrigin: () => true,
      policyInputs: { resolution: { profile: "myelin-resolution-policy/1", revision: 2 } },
    });
    assert.ok(policyChanged.decisions.every((decision) => decision.lineage.at(-1)?.reason === "superseded"));

    const baseToolchain = createDefaultToolchain(new MockResolverV2());
    const toolchain = {
      ...baseToolchain,
      compiler: { ...baseToolchain.compiler, contentDigest: rawDigest(Buffer.from("changed-compiler")) },
    };
    const toolchainChanged = await generateResolutionProposalV2(project, slice2Config(), new MockResolverV2(), {
      previous: original,
      verifyRetentionOrigin: () => true,
      toolchain,
    });
    assert.ok(toolchainChanged.decisions.every((decision) => decision.lineage.at(-1)?.reason === "superseded"));

    const capabilityChanged = slice2Config();
    capabilityChanged.capabilities = { bindings: {}, grants: {} };
    const capabilityProposal = await generateResolutionProposalV2(project, capabilityChanged, new MockResolverV2(), {
      previous: original,
      verifyRetentionOrigin: () => true,
    });
    assert.ok(capabilityProposal.decisions.every((decision) => decision.lineage.at(-1)?.reason === "superseded"));
  });
});

test("unknown dependencies, cycles, unknown context nodes and resolver smuggling fail closed", async () => {
  const document = parseMyelin(slice2Source, "app.myl", "0.5").document!;
  const intents = document.softIntents.map((intent) => ({
    intentKey: { projectId: slice2ProjectId, authoredId: intent.authoredId! },
  })) as never;
  assert.throws(() => createIntentDependencyGraph(intents, { palette: ["missing"] }),
    (error: unknown) => error instanceof ArtifactError && error.code === "MYL2211");
  assert.throws(() => createIntentDependencyGraph(intents, { palette: ["typography"], typography: ["palette"] }),
    (error: unknown) => error instanceof ArtifactError && error.code === "MYL2212");

  await workspace(slice2Source, async (root) => {
    const project = await loadProject("app.myl", root, "0.5");
    const proposal = await generateResolutionProposalV2(project, slice2Config(), new MockResolverV2());
    const unknownNode = structuredClone(proposal);
    unknownNode.context.nodes[0]!.dependencies.push("missing:node");
    unknownNode.context.nodes[0]!.dependencies.sort();
    assert.throws(() => validateResolutionArtifact(unknownNode),
      (error: unknown) => error instanceof ArtifactError && error.code === "MYL2211");

    const smuggler: ResolutionResolverV2 = {
      id: "smuggler",
      version: "1",
      contentDigest: `sha256:${"1".repeat(64)}`,
      deterministic: true,
      async resolve(request) {
        if (request.intent.schema === "presentation.typography/1") {
          return { schema: "presentation.typography/1", values: {
            "font.body": "system-sans", "font.heading": "system-sans",
          }, rationale: "" };
        }
        return {
          schema: "presentation.palette/1",
          values: {
            "color.background": "url(https://attacker.test)",
            "color.surface": "#ffffff",
            "color.text": "#000000",
            "color.accent": "#000000",
            "radius.control": { unit: "px", value: 0 },
            "permission.route": "/admin",
          },
          rationale: "",
        } as never;
      },
    };
    await assert.rejects(() => generateResolutionProposalV2(project, slice2Config(), smuggler), ArtifactError);

    const leakingResolver: ResolutionResolverV2 = {
      ...new MockResolverV2(),
      async resolve(request) {
        const candidate = await new MockResolverV2().resolve(request);
        return { ...candidate, rationale: "Observed SENTINEL-PRIVATE-VALUE" };
      },
    };
    await assert.rejects(() => generateResolutionProposalV2(project, slice2Config(), leakingResolver, {
      sensitiveValues: ["SENTINEL-PRIVATE-VALUE"],
    }), /sensitive material/);
  });
});

test("closed materialization uses catalog mappings and strict values override proposals", async () => {
  await workspace(`${slice2Source}  design\n    token color.background = "#ffffff"\n`, async (root) => {
    const project = await loadProject("app.myl", root, "0.5");
    const proposal = await generateResolutionProposalV2(project, slice2Config(), new MockResolverV2());
    const materialized = materializeResolutionV2(project, proposal);
    assert.equal(materialized.tokens["color.background"], "#ffffff");
    assert.equal(materialized.tokens["radius.control"], "10px");
    assert.equal(materialized.tokens["font.body"], "Georgia, serif");
    assert.deepEqual(materialized.decisions.filter((value) => value.overridden).map((value) => value.token),
      ["color.background"]);
    await assert.rejects(() => buildDocument(project.entry, proposal, slice2Config(), root, false, project), /fail-closed/i);
    assert.equal(await readFile(path.join(root, "app.myl"), "utf8"),
      `${slice2Source}  design\n    token color.background = "#ffffff"\n`);
  });
});
