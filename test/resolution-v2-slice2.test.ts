import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  ArtifactError,
  canonicalJson,
  DeterministicV2MockResolver,
  effectivePresentationValues,
  generateResolutionProposal,
  inspectProposalRetention,
  loadProject,
  materializePresentationDecision,
  resolutionDigest,
  validateContextGraph,
  validateResolutionArtifact,
} from "../src/index.js";
import { fixtureConfig, fixtureSource } from "./conformance/resolution-v2-fixture.js";

async function workspace(action: (root: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-v2-slice2-"));
  try {
    await writeFile(path.join(root, "app.myl"), fixtureSource);
    await action(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("deterministic mock emits byte-identical typed unapproved proposals", async () => workspace(async (root) => {
  const project = await loadProject("app.myl", root, "0.5");
  const first = await generateResolutionProposal(project, fixtureConfig, root, new DeterministicV2MockResolver());
  const second = await generateResolutionProposal(project, fixtureConfig, root, new DeterministicV2MockResolver());
  assert.equal(canonicalJson(first.proposal), canonicalJson(second.proposal));
  assert.doesNotThrow(() => validateResolutionArtifact(first.proposal));
  assert.equal(first.proposal.contextProfile, "conservative/1");
  assert.equal(resolutionDigest("proposal", first.proposal),
    "sha256:3d79833829fe2e63af4416f82cc303fc50a3b224567f0be38d76512384dfb306");
  assert.deepEqual(first.proposal.decisions.map((decision) => ({
    id: decision.intentKey.authoredId,
    direct: decision.directContextDigest,
    transitive: decision.transitiveContextDigest,
  })), [
    {
      id: "journal-palette",
      direct: "sha256:be0767f2380b307a3b9dad4099feda6b800edfa51aa0fe57ea57c7527a1ab3e7",
      transitive: "sha256:7074f15bcad3d814005c8503a9631649d84755a7a95c02b322d1dc1a4cdc628c",
    },
    {
      id: "journal-type",
      direct: "sha256:23f8ee6198ebf3d3922f035ed3cc8124f9d920e75f778ab2ee120b467f614df8",
      transitive: "sha256:fda7f05b71001b48ec7d45cf943cc2900560b16a1e4abb8bb0ca1bbd20d8dfce",
    },
  ]);
  assert.ok(first.proposal.context.nodes.some((node) => node.key === "strict:entry"));
  assert.ok(first.proposal.context.nodes.some((node) => node.key === "authority:entry"));
  assert.deepEqual(first.proposal.decisions.map((decision) => decision.schema), [
    "presentation.palette/1",
    "presentation.typography/1",
  ]);
  assert.deepEqual(materializePresentationDecision(first.proposal.decisions[0]!), {
    "color.background": "#f5f2ea",
    "color.surface": "#fffdf8",
    "color.text": "#24312b",
    "color.accent": "#365f4b",
    "radius.control": "10px",
  });
  assert.equal(first.proposal.provenance[0]!.model.kind, "not-applicable");
  assert.equal(first.proposal.provenance[0]!.outputDecisionDigests.length, 2);
}));

test("unrelated soft edits retain unaffected decisions without retaining approval", async () => workspace(async (root) => {
  const project = await loadProject("app.myl", root, "0.5");
  const first = await generateResolutionProposal(project, fixtureConfig, root, new DeterministicV2MockResolver());
  await writeFile(path.join(root, "app.myl"), fixtureSource.replace("calm and editorial", "bright and energetic"));
  const changed = await loadProject("app.myl", root, "0.5");
  const next = await generateResolutionProposal(changed, fixtureConfig, root, new DeterministicV2MockResolver(), {
    previous: first.proposal,
  });
  assert.deepEqual(next.plan.map(({ intentKey, disposition, reason }) => ({
    id: intentKey.authoredId, disposition, reason,
  })), [
    { id: "journal-palette", disposition: "re-elaborated", reason: "intent-changed" },
    { id: "journal-type", disposition: "retained", reason: "unchanged-context" },
  ]);
  const retained = next.proposal.decisions[1]!;
  assert.equal(retained.lineage.at(-1)?.reason, "retained");
  assert.equal(next.proposal.supersedes[0], resolutionDigest("proposal", first.proposal));
  assert.notEqual(resolutionDigest("proposal", next.proposal), resolutionDigest("proposal", first.proposal));
}));

test("declared decision dependencies propagate transitive invalidation with a path", async () => workspace(async (root) => {
  const config = structuredClone(fixtureConfig);
  config.resolution.context = { dependencies: { "journal-type": ["journal-palette"] } };
  const project = await loadProject("app.myl", root, "0.5");
  const first = await generateResolutionProposal(project, config, root, new DeterministicV2MockResolver());
  assert.ok(first.proposal.intents[1]!.contextRoots.includes("decision:journal-palette"));
  await writeFile(path.join(root, "app.myl"), fixtureSource.replace("calm and editorial", "bright and energetic"));
  const changed = await loadProject("app.myl", root, "0.5");
  const plan = await inspectProposalRetention(changed, config, root, first.proposal);
  assert.deepEqual(plan[1]!.dependencyPath, ["journal-type", "journal-palette"]);
  assert.equal(plan[1]!.reason, "dependency-changed");
  const next = await generateResolutionProposal(changed, config, root, new DeterministicV2MockResolver(), {
    previous: first.proposal,
  });
  assert.ok(next.plan.every((entry) => entry.disposition === "re-elaborated"));
}));

test("formatting refactors retain values while strict token and policy changes invalidate context", async () => workspace(async (root) => {
  const project = await loadProject("app.myl", root, "0.5");
  const first = await generateResolutionProposal(project, fixtureConfig, root, new DeterministicV2MockResolver());
  await writeFile(path.join(root, "app.myl"), fixtureSource.replace('  feel "', '  feel     "'));
  const formatted = await loadProject("app.myl", root, "0.5");
  assert.ok((await inspectProposalRetention(formatted, fixtureConfig, root, first.proposal))
    .every((entry) => entry.disposition === "retained"));

  await writeFile(path.join(root, "app.myl"), `${fixtureSource}  design\n    token color.accent = "#000000"\n`);
  const tokenProject = await loadProject("app.myl", root, "0.5");
  const tokenPlan = await inspectProposalRetention(tokenProject, fixtureConfig, root, first.proposal);
  assert.ok(tokenPlan.every((entry) => entry.reason === "context-changed"));
  const tokenProposal = await generateResolutionProposal(tokenProject, fixtureConfig, root, new DeterministicV2MockResolver());
  const effective = effectivePresentationValues(tokenProject.entry, tokenProposal.proposal.decisions);
  assert.deepEqual(effective.find((value) => value.token === "color.accent"), {
    token: "color.accent", proposed: "#365f4b", effective: "#000000", strictOverride: true,
  });

  const policyConfig = structuredClone(fixtureConfig);
  policyConfig.resolution.context = { policy: { reviewProfile: "changed" } };
  const policyPlan = await inspectProposalRetention(project, policyConfig, root, first.proposal);
  assert.ok(policyPlan.every((entry) => entry.reason === "policy-changed"));

  await writeFile(path.join(root, "package-lock.json"), '{"lockfileVersion":3}');
  const toolchainPlan = await inspectProposalRetention(project, fixtureConfig, root, first.proposal);
  assert.ok(toolchainPlan.every((entry) => entry.reason === "toolchain-changed"));
}));

test("authority-sensitive changes globally invalidate every presentation decision", async () => workspace(async (root) => {
  const source = fixtureSource.replace("  structure", `  accessibility
    standard "WCAG 2.2 AA"
    require "Keyboard navigation"
  structure`);
  await writeFile(path.join(root, "app.myl"), source);
  const project = await loadProject("app.myl", root, "0.5");
  const first = await generateResolutionProposal(project, fixtureConfig, root, new DeterministicV2MockResolver());
  await writeFile(path.join(root, "app.myl"), source.replace("Keyboard navigation", "Visible focus"));
  const changed = await loadProject("app.myl", root, "0.5");
  const plan = await inspectProposalRetention(changed, fixtureConfig, root, first.proposal);
  assert.ok(plan.every((entry) => entry.reason === "authority-changed"));
}));

test("context graphs reject unknown dependencies and cycles deterministically", () => {
  const digest = `sha256:${"0".repeat(64)}`;
  assert.throws(() => validateContextGraph([
    { key: "a", kind: "strict-source", payloadDigest: digest, dependencies: ["missing"] },
  ]), (error: unknown) => error instanceof ArtifactError && error.code === "MYL2205");
  assert.throws(() => validateContextGraph([
    { key: "a", kind: "decision", payloadDigest: digest, dependencies: ["b"] },
    { key: "b", kind: "decision", payloadDigest: digest, dependencies: ["c"] },
    { key: "c", kind: "decision", payloadDigest: digest, dependencies: ["a"] },
  ]), /a -> b -> c -> a/);
});

test("proposal parser rejects context digest tampering and closed decision smuggling", async () => workspace(async (root) => {
  const project = await loadProject("app.myl", root, "0.5");
  const { proposal } = await generateResolutionProposal(project, fixtureConfig, root, new DeterministicV2MockResolver());
  const tampered = structuredClone(proposal) as unknown as {
    decisions: Array<{ directContextDigest: string }>;
  };
  tampered.decisions[0]!.directContextDigest = `sha256:${"0".repeat(64)}`;
  assert.throws(() => validateResolutionArtifact(tampered), (error: unknown) =>
    error instanceof ArtifactError && error.code === "MYL2213");
  const smuggled = JSON.parse(canonicalJson(proposal));
  smuggled.decisions[0].values["permission.origin"] = "https://example.test";
  assert.throws(() => validateResolutionArtifact(smuggled), (error: unknown) =>
    error instanceof ArtifactError && error.code === "MYL2200");
  assert.doesNotMatch(await readFile(path.join(root, "app.myl"), "utf8"), /permission\.origin/u);
}));
