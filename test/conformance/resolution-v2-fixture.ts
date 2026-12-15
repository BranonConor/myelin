import { createPrivateKey, createPublicKey, sign } from "node:crypto";
import { parseMyelin } from "../../src/parser.js";
import type { MyelinConfig } from "../../src/config.js";
import {
  attestationBytes, canonicalJson, rawDigest, resolutionDigest,
} from "../../src/resolution/canonical.js";
import {
  CATALOG_DIGEST, type Attestation, type BuildInputV2, type PreviewV1, type StageReceiptV1,
  type ResolutionDecisionV2, type ResolutionProposalV2, type TrustPolicy, type VerificationReceipt,
} from "../../src/resolution/contracts.js";
import { createIntentInventory, createSourceGraphV2 } from "../../src/resolution/identity.js";
import { decisionDigest } from "../../src/resolution/artifact.js";

export const projectId = "01234567-89ab-cdef-0123-456789abcdef";
export const fixtureSource = `app "Journal"
  feel "calm and editorial" id journal-palette
  prefer typography "readable serif" id journal-type
  structure
    screen home
      text greeting "Hello"
`;
export const fixtureConfig: MyelinConfig = {
  languageVersion: "0.5", entries: ["app.myl"],
  resolution: {
    artifactVersion: 2, projectId,
    identityRegistry: {
      profile: "myelin-intent-registry/1", projectId,
      entries: [
        { authoredId: "journal-palette", status: "active", predecessors: [] },
        { authoredId: "journal-type", status: "active", predecessors: [] },
      ],
    },
    provider: { adapter: "mock" }, harness: { mode: "cli" },
  },
};

const hash = (label: string) => rawDigest(Buffer.from(`RFC 0004 test-only fixture: ${label}`));
const impl = (id: string) => ({ id, version: "1", contentDigest: hash(id) });
const reference = (id: string) => ({ id, digest: hash(id) });
export const fixturePublicKeyHex = "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a";
// RFC 8032 section 7.1 TEST 1 seed. Public test data, never a production credential.
const fixtureSeedHex = "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60";
const fixtureKey = createPrivateKey({
  key: Buffer.from(`302e020100300506032b657004220420${fixtureSeedHex}`, "hex"), format: "der", type: "pkcs8",
});
export const fixturePublicKey = createPublicKey(fixtureKey);
const keyId = rawDigest(Buffer.from(fixturePublicKeyHex, "hex"));

export function fixtureAttestation(payload: Attestation["payload"]): Attestation {
  return {
    kind: "myelin-attestation", attestationVersion: 1, payload,
    signatures: [{ keyId, algorithm: "ed25519", signature: sign(null, attestationBytes(payload), fixtureKey).toString("base64url") }],
  };
}

export function resolutionFixtures() {
  const document = parseMyelin(fixtureSource, "app.myl", "0.5").document!;
  const graph = {
    entry: "app.myl", hash: "legacy-not-used", order: ["app.myl"],
    modules: [{ path: "app.myl", sourceHash: document.sourceHash, imports: [] }],
  };
  const project = { entry: document, graph, documents: new Map([["app.myl", document]]), diagnostics: [] };
  const node = { key: "source:app", kind: "strict-source" as const, payloadDigest: rawDigest(Buffer.from(fixtureSource)), dependencies: [] };
  const bindings = [{ key: node.key, nodeDigest: resolutionDigest("context-node", node) }];
  const directContextDigest = resolutionDigest("context-direct", bindings);
  const transitiveContextDigest = resolutionDigest("context-transitive", bindings);
  const intents = createIntentInventory(project, projectId).map((intent) => ({
    ...intent, contextRoots: [node.key], contextClosure: [node.key],
  }));
  const decisions: ResolutionDecisionV2[] = intents.map((intent) => ({
    intentKey: intent.intentKey, intentDigest: intent.intentDigest, schemaDigest: intent.schemaDigest,
    directContextDigest, transitiveContextDigest, rationale: "Fixed RFC fixture, not a trusted proposal.", lineage: [],
    ...(intent.kind === "feel" ? {
      schema: "presentation.palette/1" as const,
      values: { "color.background": "#f5f2ea", "color.surface": "#fffdf8", "color.text": "#24312b",
        "color.accent": "#365f4b", "radius.control": { unit: "px" as const, value: 10 } },
    } : {
      schema: "presentation.typography/1" as const, values: { "font.body": "system-serif" as const, "font.heading": "system-serif" as const },
    }),
  }));
  const policyDigests = {
    resolution: hash("resolution-policy"), context: hash("context-policy"), approval: hash("approval-policy"),
    capability: hash("capability-policy"), redaction: hash("redaction-policy"),
    accessibility: hash("accessibility-policy"), target: hash("target-policy"),
  };
  const toolchain: ResolutionProposalV2["toolchain"] = {
    profile: "myelin-toolchain/2", compiler: impl("compiler"), checker: impl("checker"), languageSupport: ["0.5"],
    schemas: [{ id: "proposal", digest: hash("proposal-schema-fixture") }],
    catalog: { id: "myelin.presentation/1", digest: CATALOG_DIGEST },
    materializer: impl("materializer"), contextExtractor: impl("whole-source"), targetRuntime: impl("runtime"),
    targetBackend: impl("vanilla"), capabilityAdapters: [], packageLockDigest: hash("package-lock"),
    dependencies: [], runtime: impl("node"), conformanceProfile: reference("slice-3-vectors"),
  };
  const proposal: ResolutionProposalV2 = {
    kind: "myelin-resolution-proposal", artifactVersion: 2, projectId, entry: "app.myl",
    languageVersion: "0.5", contextProfile: "whole-source/1", sourceGraph: createSourceGraphV2(graph),
    catalog: { id: "myelin.presentation/1", digest: CATALOG_DIGEST }, intents,
    context: { nodes: [node], inputs: [{ key: node.key, encoding: "raw", digest: node.payloadDigest,
      mediaType: "text/plain", storageId: "fixture:app" }] },
    decisions, policyDigests, toolchain, supersedes: [],
    provenance: [{
      profile: "myelin-provenance/1", invocationId: "11111111-2222-3333-4444-555555555555",
      initiatingActor: "fixture-author", harness: impl("harness"), resolverAdapter: impl("mock"),
      producerPrincipal: "fixture-producer", model: { kind: "not-applicable", implementationDigest: hash("mock") },
      parameters: { profile: "myelin-generation-settings/1", seed: null, temperature: null, topP: null, topK: null,
        maxOutputTokens: null, stop: [], publicConfigurationDigest: hash("generation-config") },
      instructions: { system: hash("system"), developer: hash("developer"), user: hash("user"), templates: [],
        messages: [{ role: "user", digest: hash("user") }] },
      intents: intents.map((intent) => ({ intentKey: intent.intentKey, directContextDigest, transitiveContextDigest })),
      observations: [], allowedReads: [node.key], policyDigests, tools: [], sandboxProfile: reference("sandbox"),
      redactionProfile: reference("redaction"), allowedDestinations: [],
      executionEnvironment: { profile: "myelin-execution-environment/1", runtime: impl("node"), inputs: [] },
      startedAt: "2026-01-01T00:00:00Z", endedAt: "2026-01-01T00:00:01Z",
      outputDecisionDigests: decisions.map(decisionDigest).sort(), attempt: 1, status: "succeeded", retainedOrigins: [],
    }],
  };
  const proposalDigest = resolutionDigest("proposal", proposal);
  const input: BuildInputV2 = {
    profile: "myelin-build-input/2", projectId, repositoryId: "fixture-repository", entry: proposal.entry,
    languageVersion: "0.5", sourceGraphDigest: resolutionDigest("source-graph", proposal.sourceGraph),
    proposalDigest, decisionSetDigest: resolutionDigest("decisions", decisions),
    configDigest: resolutionDigest("config", fixtureConfig), toolchainDigest: resolutionDigest("toolchain", toolchain),
    target: { id: "web", type: "vanilla", contractVersion: "1", implementationDigest: hash("vanilla"), optionsDigest: hash("target-options") },
    policyDigests, capabilityManifestDigest: hash("capability-manifest"), authorityDigest: hash("authority"), assets: [], environment: [],
  };
  const inputDigest = resolutionDigest("build-input", input);
  const output = [{
    path: "index.html", mediaType: "text/html", mode: 0o644,
    executable: false, encoding: "raw" as const, digest: hash("synthetic-output-not-a-build"),
  }];
  const outputDigest = resolutionDigest("output", output);
  const preview: PreviewV1 = {
    profile: "myelin-preview/1", harness: impl("preview-harness"), inputDigest, outputDigest,
    candidateOutputDigest: null, equivalenceReportDigest: null, mockScriptDigest: hash("mock-script"),
    viewport: { width: 1280, height: 720, deviceScaleFactor: 1 }, accessibilityReportDigest: hash("a11y"),
    conformanceReportDigest: hash("conformance"), browser: impl("browser"), manualObligations: ["keyboard-review"],
  };
  const previewDigest = resolutionDigest("preview", preview);
  const trust: TrustPolicy = {
    profile: "myelin-trust-policy/1", repositoryId: "fixture-repository", projectId, epoch: 1, parentPolicyDigest: null,
    validFrom: "2026-01-01T00:00:00Z", validUntil: "2026-02-01T00:00:00Z",
    allowedAlgorithms: ["ed25519"], allowedAttestationVersions: [1],
    keys: [{ keyId, algorithm: "ed25519", publicKey: Buffer.from(fixturePublicKeyHex, "hex").toString("base64url"),
      principal: "fixture-reviewer", validFrom: "2026-01-01T00:00:00Z", validUntil: "2026-02-01T00:00:00Z" }],
    principals: [{
      id: "fixture-reviewer", kind: "human", roles: ["design-reviewer"], delegatedBy: null,
      scopes: {
        repositories: ["fixture-repository"], projects: [projectId], entries: ["app.myl"],
        enforcementProfiles: ["production/1"],
      },
    }],
    producers: [], models: [], quorum: { design: 1, security: 1, release: 1, administrators: 1, distinctSensitiveHumans: 2 },
    approvalLifetime: { allowNonExpiring: false, maxSeconds: 86400 }, revokedKeys: [], revokedPrincipals: [], revokedApprovals: [],
  };
  const producer = fixtureAttestation({
    type: "proposal/1", projectId, repositoryId: "fixture-repository", proposalDigest,
    producerPrincipal: "fixture-producer", initiatingActor: "fixture-author",
    invocationIds: proposal.provenance.map((entry) => entry.invocationId), policyDigest: policyDigests.resolution,
    createdAt: "2026-01-01T00:00:02Z",
  });
  const approval = fixtureAttestation({
    type: "approval/1", projectId, repositoryId: "fixture-repository", proposalDigest,
    decisionSetDigest: input.decisionSetDigest, inputDigest,
    policyDigest: policyDigests.approval, trustEpoch: 1, baselineReceiptDigest: null,
    reviewedAuthorityDigest: input.authorityDigest, approverPrincipal: "fixture-reviewer", role: "design-reviewer",
    createdAt: "2026-01-01T00:01:00Z", expiresAt: "2026-01-02T00:01:00Z",
  });
  const verificationContext = {
    profile: "myelin-verification-context/1", evaluationTime: "2026-01-01T00:02:00Z",
    trustSnapshotDigest: resolutionDigest("trust", trust), minimumEpoch: 1, repositoryId: "fixture-repository",
    baselineReceiptDigest: null, enforcementProfile: "production/1",
  };
  const receipt: VerificationReceipt = {
    kind: "myelin-verification-receipt", version: 1, projectId, repositoryId: "fixture-repository",
    inputDigest, proposalDigest, outputDigest, previewDigest, approvalEnvelopeDigests: [resolutionDigest("attestation", approval)],
    trustSnapshotDigest: resolutionDigest("trust", trust), trustEpoch: 1,
    verificationContextDigest: resolutionDigest("verification-context", verificationContext),
    verifier: impl("verifier"), verifiedAt: "2026-01-01T00:02:00Z", authorityDigest: input.authorityDigest,
    result: "verified", baselineReceiptDigest: null, quorumClassification: "bootstrap",
  };
  const stageReceipt: StageReceiptV1 = {
    kind: "myelin-stage-receipt",
    version: 1,
    profile: "myelin-exact-stage-acceptance/1",
    stage: "build",
    status: "accepted",
    repositoryId: input.repositoryId,
    projectId: input.projectId,
    entry: input.entry,
    target: input.target,
    inputDigest,
    proposalDigest,
    decisionSetDigest: input.decisionSetDigest,
    approvalEnvelopeDigests: [resolutionDigest("attestation", approval)],
    trustSnapshotDigest: resolutionDigest("trust", trust),
    trustEpoch: trust.epoch,
    verificationContextDigest: resolutionDigest("verification-context", verificationContext),
    policyDigests,
    toolchainDigest: input.toolchainDigest,
    runtime: toolchain.runtime,
    backend: toolchain.targetBackend,
    materializationDigest: hash("materialization"),
    outputInventoryDigest: outputDigest,
    previewDigest,
  };
  return {
    proposal, producer, approval, trust, trustAttestation: fixtureAttestation({ type: "trust/1", policy: trust }),
    input, output, preview, receipt, receiptAttestation: fixtureAttestation({ type: "receipt/1", receipt }),
    verificationContext, stageReceipt,
  };
}

export function fixtureVectorValues() {
  const fixtures = resolutionFixtures();
  return Object.fromEntries(Object.entries(fixtures).map(([name, value]) => {
    const domain = name === "input" ? "build-input" : name === "verificationContext" ? "verification-context"
      : name === "stageReceipt" ? "receipt"
      : ["producer", "approval", "trustAttestation", "receiptAttestation"].includes(name) ? "attestation" : name;
    return [name, { domain, canonical: canonicalJson(value),
      digest: resolutionDigest(domain as Parameters<typeof resolutionDigest>[0], value) }];
  }));
}
