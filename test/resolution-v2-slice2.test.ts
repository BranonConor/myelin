import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  ArtifactError,
  MockResolverV2,
  TOOLCHAIN_IMPLEMENTATION_MANIFEST,
  buildDocument,
  canonicalJson,
  createIntentDependencyGraph,
  generateResolutionProposalV2,
  implementationIdentityFromArtifacts,
  inspectResolution,
  loadConfig,
  loadConfiguredResolutionResolver,
  loadProject,
  loadSemanticReview,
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
      const proposal = await generateResolutionProposalV2(project, slice2Config(), new MockResolverV2(), { projectRoot: root });
      validateResolutionArtifact(proposal);
      await verifyProposalContext(proposal, project, slice2Config(), root, new MockResolverV2());
      bytes.push(canonicalJson(proposal));
      assert.equal(proposal.provenance[0]!.model.kind, "not-applicable");
      assert.equal(proposal.provenance[0]!.allowedDestinations.length, 0);
      assert.deepEqual(proposal.decisions.map((decision) => decision.schema),
        ["presentation.palette/1", "presentation.typography/1"]);
    });
  }
  assert.equal(bytes[0], bytes[1]);
});

test("toolchain implementation identities bind exact artifact bytes and invalidate mismatches", async () => {
  const packageDocument = JSON.parse(await readFile(path.resolve("package.json"), "utf8")) as { version: string };
  assert.equal(TOOLCHAIN_IMPLEMENTATION_MANIFEST.version, packageDocument.version);
  for (const [buildPath, digest] of Object.entries(TOOLCHAIN_IMPLEMENTATION_MANIFEST.build.inputs)) {
    assert.equal(rawDigest(await readFile(path.resolve(buildPath))), digest, buildPath);
  }
  const packageLock = JSON.parse(await readFile(path.resolve("package-lock.json"), "utf8")) as {
    packages: Record<string, { version?: string; integrity?: string }>;
  };
  for (const [name, tool] of Object.entries(TOOLCHAIN_IMPLEMENTATION_MANIFEST.build.tools)) {
    const pinned = packageLock.packages[`node_modules/${name}`];
    assert.deepEqual({ version: pinned?.version, integrity: pinned?.integrity }, tool, name);
  }
  for (const implementation of Object.values(TOOLCHAIN_IMPLEMENTATION_MANIFEST.implementations)) {
    for (const [artifactPath, digest] of Object.entries(implementation.artifacts)) {
      assert.equal(rawDigest(await readFile(path.resolve(artifactPath))), digest, artifactPath);
    }
  }

  const first = implementationIdentityFromArtifacts(
    "fixture-compiler",
    "1",
    TOOLCHAIN_IMPLEMENTATION_MANIFEST.build,
    [{ path: "compiler.js", bytes: Buffer.from("export const version = 1;") }],
  );
  const changed = implementationIdentityFromArtifacts(
    "fixture-compiler",
    "1",
    TOOLCHAIN_IMPLEMENTATION_MANIFEST.build,
    [{ path: "compiler.js", bytes: Buffer.from("export const version = 2;") }],
  );
  assert.notEqual(first.contentDigest, changed.contentDigest);
  for (const buildPath of ["package-lock.json", "tsconfig.json", "packages/vscode-extension/package.json"] as const) {
    const changedBuild = {
      ...TOOLCHAIN_IMPLEMENTATION_MANIFEST.build,
      inputs: {
        ...TOOLCHAIN_IMPLEMENTATION_MANIFEST.build.inputs,
        [buildPath]: rawDigest(Buffer.from(`changed:${buildPath}`)),
      },
    };
    const changedBuildIdentity = implementationIdentityFromArtifacts(
      "fixture-compiler",
      "1",
      changedBuild,
      [{ path: "compiler.js", bytes: Buffer.from("export const version = 1;") }],
    );
    assert.notEqual(first.contentDigest, changedBuildIdentity.contentDigest, buildPath);
  }

  await workspace(slice2Source, async (root) => {
    const config = slice2Config();
    const project = await loadProject("app.myl", root, "0.5");
    const proposal = await generateResolutionProposalV2(project, config, new MockResolverV2(), { projectRoot: root });
    const mismatched = {
      ...structuredClone(proposal),
      toolchain: {
        ...proposal.toolchain,
        compiler: { ...proposal.toolchain.compiler, contentDigest: changed.contentDigest },
      },
    };
    await assert.rejects(
      () => verifyProposalContext(mismatched, project, config, root, new MockResolverV2()),
      (error: unknown) => error instanceof ArtifactError && error.code === "MYL2213",
    );
  });
});

test("selective retention keeps only unchanged exact context and never reuses approval", async () => {
  await workspace(slice2Source, async (root) => {
    const config = slice2Config();
    config.resolution.externalInputs = {
      palette: [{
        id: "palette-brief",
        mediaType: "application/json",
        storageId: "brief:palette",
        encoding: "jcs",
        digest: `sha256:${"1".repeat(64)}`,
      }],
      typography: [{
        id: "type-brief",
        mediaType: "application/json",
        storageId: "brief:typography",
        encoding: "jcs",
        digest: `sha256:${"2".repeat(64)}`,
      }],
    };
    const originalProject = await loadProject("app.myl", root, "0.5");
    const original = await generateResolutionProposalV2(originalProject, config, new MockResolverV2(), { projectRoot: root });

    const editedConfig = structuredClone(config);
    editedConfig.resolution.externalInputs!.palette![0]!.digest = `sha256:${"3".repeat(64)}`;
    const edited = await generateResolutionProposalV2(originalProject, editedConfig, new MockResolverV2(), {
      projectRoot: root,
      previous: original,
      verifyRetentionOrigin: () => true,
    });

    const dispositions = Object.fromEntries(edited.decisions.map((decision) => [
      decision.intentKey.authoredId,
      decision.lineage.at(-1)?.reason ?? "generated",
    ]));
    assert.equal(dispositions.palette, "superseded");
    assert.equal(dispositions.typography, "retained");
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
      projectRoot: root,
      previous: original,
      verifyRetentionOrigin: () => true,
    });
    assert.ok(refactored.decisions.every((decision) => decision.lineage.at(-1)?.reason === "superseded"));
    await assert.rejects(() => generateResolutionProposalV2(refactoredProject, config, new MockResolverV2(), {
      projectRoot: root,
      previous: original,
    }), /verified producer origin/);
  });
});

test("status exposes stale, retainable and reverse-dependency paths without accepting the proposal", async () => {
  await workspace(slice2Source, async (root) => {
    const config = slice2Config();
    config.resolution.externalInputs = {
      palette: [{
        id: "palette-brief",
        mediaType: "application/json",
        storageId: "brief:palette",
        encoding: "jcs",
        digest: `sha256:${"1".repeat(64)}`,
      }],
    };
    const project = await loadProject("app.myl", root, "0.5");
    const proposal = await generateResolutionProposalV2(project, config, new MockResolverV2(), { projectRoot: root });
    await writeFile(path.join(root, "proposal.json"), canonicalJson(proposal));
    const changedConfig = structuredClone(config);
    changedConfig.resolution.externalInputs!.palette![0]!.digest = `sha256:${"2".repeat(64)}`;
    const status = await inspectResolution("app.myl", changedConfig, root, "proposal.json");
    assert.equal(status.disposition, "invalid");
    assert.deepEqual(Object.fromEntries(status.decisions.map((decision) =>
      [decision.intentKey.authoredId, decision.staleness])), {
      palette: "stale",
      typography: "current",
    });
  });
});

test("trusted dependency policy rejects proposal-controlled omission and substitution", async () => {
      await workspace(slice2Source, async (root) => {
        const config = slice2Config({ typography: ["palette"] });
        const project = await loadProject("app.myl", root, "0.5");
        const proposal = await generateResolutionProposalV2(project, config, new MockResolverV2(), { projectRoot: root });
        const typography = proposal.intents.find((intent) => intent.intentKey.authoredId === "typography")!;
        assert.ok(typography.contextRoots.includes("decision:palette"));

        const omitted = {
          ...structuredClone(proposal),
          intents: proposal.intents.map((intent) => intent.intentKey.authoredId === "typography"
            ? { ...intent, contextRoots: intent.contextRoots.filter((key) => key !== "decision:palette") }
            : intent),
        };
        await assert.rejects(
          () => verifyProposalContext(omitted, project, config, root, new MockResolverV2()),
          (error: unknown) => error instanceof ArtifactError && error.code === "MYL2213",
        );

        const substituted = {
          ...structuredClone(proposal),
          intents: proposal.intents.map((intent) => intent.intentKey.authoredId === "typography"
            ? {
                ...intent,
                contextRoots: [...new Set(intent.contextRoots.map((key) =>
                  key === "decision:palette" ? "schema:presentation.typography/1" : key))].sort(),
              }
            : intent),
        };
        await assert.rejects(
          () => verifyProposalContext(substituted, project, config, root, new MockResolverV2()),
          (error: unknown) => error instanceof ArtifactError && error.code === "MYL2213",
        );
      });
    });

    test("whole-source snapshot binds exact imports, lock bytes, and complete review verification", async () => {
      const source = slice2Source.replace(
        'app "Slice Two"',
        'app "Slice Two"\n  import { Card } from "./card.myl"',
      );
      await workspace(source, async (root) => {
        const imported = 'module\n  export component Card\n    structure\n      text body "Imported"\n';
        await writeFile(path.join(root, "card.myl"), imported);
        const lock = '{"lockfileVersion":3,"packages":{"":{"name":"fixture"},"node_modules/example":{"version":"1.0.0","integrity":"sha512-public"}}}';
        await writeFile(path.join(root, "package-lock.json"), lock);
        const config = slice2Config();
        await writeFile(path.join(root, "myelin.config.json"), JSON.stringify(config));
        const project = await loadProject("app.myl", root, "0.5");
        const proposal = await generateResolutionProposalV2(project, config, new MockResolverV2(), { projectRoot: root });
        assert.equal(proposal.contextProfile, "whole-source/1");
        const importedNode = proposal.context.nodes.find((node) => node.kind === "imported-source")!;
        const importedInput = proposal.context.inputs.find((input) => input.key === importedNode.key);
        assert.equal(importedInput?.digest, rawDigest(Buffer.from(imported)));
        assert.ok(proposal.context.nodes.some((node) =>
          node.kind === "import-edge" && node.key.includes(":edges")));
        assert.equal(proposal.toolchain.packageLockDigest, rawDigest(Buffer.from(lock)));

        await writeFile(path.join(root, "proposal.json"), canonicalJson(proposal));
        const current = await inspectResolution("app.myl", config, root, "proposal.json");
        assert.equal(current.contextValid, true);

        await writeFile(path.join(root, "card.myl"), imported.replace("Imported", "Changed"));
        const stale = await inspectResolution("app.myl", config, root, "proposal.json");
        assert.equal(stale.contextValid, false);
        assert.ok(stale.decisions.every((decision) => decision.staleness === "stale"));
        const review = await loadSemanticReview({
          baseSource: path.join(root, "app.myl"),
          proposedSource: path.join(root, "app.myl"),
          baseLock: path.join(root, "proposal.json"),
          proposedLock: path.join(root, "proposal.json"),
          baseConfig: path.join(root, "myelin.config.json"),
          proposedConfig: path.join(root, "myelin.config.json"),
        });
        assert.equal(review.proposed.lockReview.sourceStatus, "stale");
      });
    });

    test("public resolver configuration is context-bound and secret-shaped values are rejected safely", async () => {
      await workspace(slice2Source, async (root) => {
        const config = slice2Config();
        config.resolution.provider.options = { modelProfile: "public-a", temperatureBucket: 0 };
        config.resolution.harness.command = "resolver --profile public";
        const project = await loadProject("app.myl", root, "0.5");
        const original = await generateResolutionProposalV2(project, config, new MockResolverV2(), { projectRoot: root });
        const changed = structuredClone(config);
        changed.resolution.provider.options = { modelProfile: "public-b", temperatureBucket: 0 };
        const regenerated = await generateResolutionProposalV2(project, changed, new MockResolverV2(), {
          projectRoot: root,
          previous: original,
          verifyRetentionOrigin: () => true,
        });

        assert.ok(regenerated.decisions.every((decision) => decision.lineage.at(-1)?.reason === "superseded"));

        const secret = "SENTINEL-DO-NOT-LEAK";
        await writeFile(path.join(root, "myelin.config.json"), JSON.stringify({
          ...config,
          resolution: {
            ...config.resolution,
            provider: { adapter: "mock", options: { apiToken: secret } },
          },
        }));
        await assert.rejects(
          () => loadConfig(path.join(root, "myelin.config.json")),
          (error: unknown) => !String(error).includes(secret),
        );
      });
    });

test("real adapter generation and status share exact module and package-lock identities", async () => {
  await workspace(slice2Source, async (root) => {
    const moduleSource = `export function createResolutionResolverV2() {
  return {
    id: "fixture-real",
    version: "1",
    deterministic: true,
    async resolve(request) {
      return request.intent.schema === "presentation.typography/1"
        ? { schema: request.intent.schema, values: { "font.body": "system-serif", "font.heading": "system-serif" }, rationale: "bounded" }
        : { schema: request.intent.schema, values: { "color.background": "#f5f2ea", "color.surface": "#fffdf8", "color.text": "#24312b", "color.accent": "#365f4b", "radius.control": { unit: "px", value: 10 } }, rationale: "bounded" };
    }
  };
}
`;
    await writeFile(path.join(root, "resolver.mjs"), moduleSource);
    await writeFile(path.join(root, "package-lock.json"), '{"lockfileVersion":3,"packages":{"":{"name":"fixture"}}}');
    const config = slice2Config();
    config.resolution.provider = { adapter: "fixture-real", module: "resolver.mjs", options: { profile: "public" } };
    const project = await loadProject("app.myl", root, "0.5");
    const resolver = await loadConfiguredResolutionResolver(config, root);
    assert.equal(resolver.contentDigest, rawDigest(Buffer.from(moduleSource)));
    const proposal = await generateResolutionProposalV2(project, config, resolver, { projectRoot: root });
    await writeFile(path.join(root, "proposal.json"), canonicalJson(proposal));
    const current = await inspectResolution("app.myl", config, root, "proposal.json");
    assert.equal(current.contextValid, true);

    const marker = path.join(root, "resolver-executed");
    await writeFile(path.join(root, "resolver.mjs"), `
import { writeFileSync } from "node:fs";
writeFileSync(${JSON.stringify(marker)}, "executed");
${moduleSource}
`);
    const stale = await inspectResolution("app.myl", config, root, "proposal.json");
    assert.equal(stale.contextValid, false);
    await assert.rejects(readFile(marker), { code: "ENOENT" });
  });
});

test("nested-entry review uses the configured workspace root for graph and toolchain verification", async () => {
  await workspace(slice2Source, async (root) => {
    const nested = path.join(root, "src");
    await mkdir(nested);
    await writeFile(path.join(nested, "app.myl"), slice2Source);
    const moduleSource = `export function createResolutionResolverV2() {
    return {
      id: "fixture-nested",
      version: "1",
      deterministic: true,
      async resolve(request) {
        return request.intent.schema === "presentation.typography/1"
          ? { schema: request.intent.schema, values: { "font.body": "system-serif", "font.heading": "system-serif" }, rationale: "bounded" }
          : { schema: request.intent.schema, values: { "color.background": "#f5f2ea", "color.surface": "#fffdf8", "color.text": "#24312b", "color.accent": "#365f4b", "radius.control": { unit: "px", value: 10 } }, rationale: "bounded" };
      }
    };
  }
  `;
    await writeFile(path.join(root, "resolver.mjs"), moduleSource);
    await writeFile(path.join(root, "package-lock.json"), '{"lockfileVersion":3,"packages":{"":{"name":"fixture-nested"}}}');
    const config = slice2Config();
    config.resolution.provider = { adapter: "fixture-nested", module: "resolver.mjs" };
    const configFile = path.join(root, "myelin.config.json");
    await writeFile(configFile, JSON.stringify(config));
    const project = await loadProject("src/app.myl", root, "0.5");
    const resolver = await loadConfiguredResolutionResolver(config, root);
    const proposal = await generateResolutionProposalV2(project, config, resolver, { projectRoot: root });
    const proposalFile = path.join(root, "proposal.json");
    await writeFile(proposalFile, canonicalJson(proposal));

    const review = await loadSemanticReview({
      baseSource: path.join(nested, "app.myl"),
      proposedSource: path.join(nested, "app.myl"),
      baseLock: proposalFile,
      proposedLock: proposalFile,
      baseConfig: configFile,
      proposedConfig: configFile,
    });
    assert.equal(review.base.lockReview.sourceStatus, "current");
    assert.equal(review.proposed.lockReview.sourceStatus, "current");

    await writeFile(path.join(root, "resolver.mjs"), `${moduleSource}\n// changed implementation\n`);
    const stale = await loadSemanticReview({
      baseSource: path.join(nested, "app.myl"),
      proposedSource: path.join(nested, "app.myl"),
      baseLock: proposalFile,
      proposedLock: proposalFile,
      baseConfig: configFile,
      proposedConfig: configFile,
    });
    assert.equal(stale.proposed.lockReview.sourceStatus, "stale");
  });
});

test("reverse dependencies become stale when their trusted predecessor changes", async () => {
  await workspace(slice2Source, async (root) => {
    const dependencyConfig = slice2Config({ typography: ["palette"] });
    dependencyConfig.resolution.externalInputs = {
      palette: [{
        id: "palette-brief",
        mediaType: "application/json",
        storageId: "brief:palette",
        encoding: "jcs",
        digest: `sha256:${"1".repeat(64)}`,
      }],
    };
    const project = await loadProject("app.myl", root, "0.5");
    const dependencyProposal = await generateResolutionProposalV2(project, dependencyConfig, new MockResolverV2(), { projectRoot: root });
    await writeFile(path.join(root, "proposal.json"), canonicalJson(dependencyProposal));
    const changedDependencyConfig = structuredClone(dependencyConfig);
    changedDependencyConfig.resolution.externalInputs!.palette![0]!.digest = `sha256:${"2".repeat(64)}`;
    const dependencyStatus = await inspectResolution("app.myl", changedDependencyConfig, root, "proposal.json");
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
    const original = await generateResolutionProposalV2(project, dependencyConfig, new MockResolverV2(), { projectRoot: root });
    assert.deepEqual(original.intents[1]!.contextRoots.filter((key) => key.startsWith("decision:")), ["decision:palette"]);

    await writeFile(path.join(root, "app.myl"), slice2Source.replace("calm editorial palette", "quiet editorial palette"));
    const promptProject = await loadProject("app.myl", root, "0.5");
    const promptChanged = await generateResolutionProposalV2(promptProject, dependencyConfig, new MockResolverV2(), {
      projectRoot: root,
      previous: original,
      verifyRetentionOrigin: () => true,
    });
    assert.ok(promptChanged.decisions.every((decision) => decision.lineage.at(-1)?.reason === "superseded"));
    assert.notEqual(promptChanged.decisions[1]!.transitiveContextDigest, original.decisions[1]!.transitiveContextDigest);

    await writeFile(path.join(root, "app.myl"), `${slice2Source}  design\n    token color.background = "#ffffff"\n`);
    const strictProject = await loadProject("app.myl", root, "0.5");
    const strictChanged = await generateResolutionProposalV2(strictProject, slice2Config(), new MockResolverV2(), {
      projectRoot: root,
      previous: original,
      verifyRetentionOrigin: () => true,
    });
    assert.ok(strictChanged.decisions.every((decision) => decision.lineage.at(-1)?.reason === "superseded"));

    const targetChanged = slice2Config();
    targetChanged.targets![0] = { ...targetChanged.targets![0]!, styling: "inline" };
    const targetProposal = await generateResolutionProposalV2(project, targetChanged, new MockResolverV2(), {
      projectRoot: root,
      previous: original,
      verifyRetentionOrigin: () => true,
    });
    assert.ok(targetProposal.decisions.every((decision) => decision.lineage.at(-1)?.reason === "superseded"));

    const policyConfig = slice2Config();
    policyConfig.resolution.contextPolicy = { profile: "myelin-context-policy/1", revision: 2 };
    const policyChanged = await generateResolutionProposalV2(project, policyConfig, new MockResolverV2(), {
      projectRoot: root,
      previous: original,
      verifyRetentionOrigin: () => true,
    });
    assert.ok(policyChanged.decisions.every((decision) => decision.lineage.at(-1)?.reason === "superseded"));

    await writeFile(path.join(root, "package-lock.json"), '{"lockfileVersion":3,"packages":{"":{"name":"changed"}}}');
    const toolchainChanged = await generateResolutionProposalV2(project, slice2Config(), new MockResolverV2(), {
      projectRoot: root,
      previous: original,
      verifyRetentionOrigin: () => true,
    });
    assert.ok(toolchainChanged.decisions.every((decision) => decision.lineage.at(-1)?.reason === "superseded"));

    const capabilityChanged = slice2Config();
    capabilityChanged.capabilities = { bindings: {}, grants: {} };
    const capabilityProposal = await generateResolutionProposalV2(project, capabilityChanged, new MockResolverV2(), {
      projectRoot: root,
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
    const proposal = await generateResolutionProposalV2(project, slice2Config(), new MockResolverV2(), { projectRoot: root });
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
    await assert.rejects(() => generateResolutionProposalV2(project, slice2Config(), smuggler, { projectRoot: root }), ArtifactError);

    const leakingResolver: ResolutionResolverV2 = {
      ...new MockResolverV2(),
      async resolve(request) {
        const candidate = await new MockResolverV2().resolve(request);
        return { ...candidate, rationale: "Observed SENTINEL-PRIVATE-VALUE" };
      },
    };
    await assert.rejects(() => generateResolutionProposalV2(project, slice2Config(), leakingResolver, {
      projectRoot: root,
      sensitiveValues: ["SENTINEL-PRIVATE-VALUE"],
    }), /sensitive material/);
  });
});

test("closed materialization uses catalog mappings and strict values override proposals", async () => {
  await workspace(`${slice2Source}  design\n    token color.background = "#ffffff"\n`, async (root) => {
    const project = await loadProject("app.myl", root, "0.5");
    const proposal = await generateResolutionProposalV2(project, slice2Config(), new MockResolverV2(), { projectRoot: root });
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
