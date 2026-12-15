import assert from "node:assert/strict";
import { createHash, createPrivateKey, createPublicKey, sign, type KeyObject } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  authorizeResolution,
  createApprovalNote,
  createProducerPayload,
  keyIdForPublicKey,
  loadPrivateSigningKey,
  parsePrivateKey,
  publicKeyFromRaw,
  rawPublicKey,
  signAttestationWithAgent,
  signAttestationWithKey,
  validateTrustPolicy,
  verifyTrustTransition,
} from "../src/resolution/trust.js";
import {
  generateResolutionProposalV2,
  MockResolverV2,
} from "../src/resolution/generation.js";
import { loadProject } from "../src/project.js";
import { attestationBytes, canonicalJson, resolutionDigest } from "../src/resolution/canonical.js";
import type {
  ApprovalPayloadV1,
  Attestation,
  ResolutionProposalV2,
  TrustPolicy,
  VerificationContextV1,
  VerificationReceipt,
} from "../src/resolution/contracts.js";
import {
  fixturePublicKeyHex,
  resolutionFixtures,
} from "./conformance/resolution-v2-fixture.js";
import {
  slice2Config,
  slice2Source,
} from "./conformance/resolution-v2-slice2-fixture.js";

interface FixtureKey {
  principal: string;
  key: KeyObject;
  keyId: string;
  publicKey: string;
}

const createdAt = "2026-01-01T00:01:00Z";
const evaluationTime = "2026-01-01T00:02:00Z";
const validFrom = "2025-12-01T00:00:00Z";
const validUntil = "2027-01-01T00:00:00Z";

function fixtureKey(principal: string): FixtureKey {
  const seed = createHash("sha256").update(`myelin deterministic test key: ${principal}`).digest();
  const key = createPrivateKey({
    key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]),
    format: "der",
    type: "pkcs8",
  });
  const raw = rawPublicKey(createPublicKey(key));
  return { principal, key, keyId: keyIdForPublicKey(raw), publicKey: raw.toString("base64url") };
}

const producer = fixtureKey("fixture-producer");
const design = fixtureKey("design-reviewer");
const security = fixtureKey("security-reviewer");
const release = fixtureKey("release-reviewer");
const administrator = fixtureKey("administrator");
const currentAuthorityDigest = resolutionFixtures().input.authorityDigest;

function currentInputDigest(proposal: ResolutionProposalV2, authorityDigest = currentAuthorityDigest): string {
  const fixture = resolutionFixtures().input;
  return resolutionDigest("build-input", {
    ...fixture,
    projectId: proposal.projectId,
    entry: proposal.entry,
    sourceGraphDigest: resolutionDigest("source-graph", proposal.sourceGraph),
    proposalDigest: resolutionDigest("proposal", proposal),
    decisionSetDigest: resolutionDigest("decisions", proposal.decisions),
    toolchainDigest: resolutionDigest("toolchain", proposal.toolchain),
    policyDigests: proposal.policyDigests,
    authorityDigest,
  });
}

function baselineReceipt(
  proposal: ResolutionProposalV2,
  policy: TrustPolicy,
  authorityDigest = currentAuthorityDigest,
): { receipt: VerificationReceipt; digest: string } {
  const receipt: VerificationReceipt = {
    ...resolutionFixtures().receipt,
    repositoryId: policy.repositoryId,
    projectId: proposal.projectId,
    proposalDigest: resolutionDigest("proposal", proposal),
    trustSnapshotDigest: resolutionDigest("trust", policy),
    trustEpoch: policy.epoch,
    authorityDigest,
    result: "verified",
  };
  return { receipt, digest: resolutionDigest("receipt", receipt) };
}

function scope(proposal: ResolutionProposalV2) {
  return {
    repositories: ["fixture-repository"],
    projects: [proposal.projectId],
    entries: [proposal.entry],
    enforcementProfiles: ["production/1" as const],
  };
}

function trustPolicy(proposal: ResolutionProposalV2): TrustPolicy {
  const keys = [producer, design, security, release, administrator];
  return {
    profile: "myelin-trust-policy/1",
    repositoryId: "fixture-repository",
    projectId: proposal.projectId,
    epoch: 7,
    parentPolicyDigest: null,
    validFrom,
    validUntil,
    allowedAlgorithms: ["ed25519"],
    allowedAttestationVersions: [1],
    keys: keys.map((entry) => ({
      keyId: entry.keyId,
      algorithm: "ed25519" as const,
      publicKey: entry.publicKey,
      principal: entry.principal,
      validFrom,
      validUntil,
    })).sort((left, right) => left.keyId.localeCompare(right.keyId)),
    principals: [
      { id: producer.principal, kind: "service" as const, roles: ["producer" as const], delegatedBy: null, scopes: scope(proposal) },
      { id: design.principal, kind: "human" as const, roles: ["design-reviewer" as const], delegatedBy: null, scopes: scope(proposal) },
      { id: security.principal, kind: "human" as const, roles: ["security-reviewer" as const], delegatedBy: null, scopes: scope(proposal) },
      { id: release.principal, kind: "human" as const, roles: ["release-reviewer" as const], delegatedBy: null, scopes: scope(proposal) },
      { id: administrator.principal, kind: "human" as const, roles: ["administrator" as const], delegatedBy: null, scopes: scope(proposal) },
    ].sort((left, right) => left.id.localeCompare(right.id)),
    producers: [{
      principal: producer.principal,
      harness: proposal.provenance[0]!.harness,
      resolverAdapter: proposal.provenance[0]!.resolverAdapter,
    }],
    models: [],
    quorum: { design: 1, security: 1, release: 1, administrators: 1, distinctSensitiveHumans: 2 },
    approvalLifetime: { allowNonExpiring: false, maxSeconds: 86400 },
    revokedKeys: [],
    revokedPrincipals: [],
    revokedApprovals: [],
  };
}

function verificationContext(policy: TrustPolicy, baselineReceiptDigest: string | null): VerificationContextV1 {
  return {
    profile: "myelin-verification-context/1",
    evaluationTime,
    trustSnapshotDigest: resolutionDigest("trust", policy),
    minimumEpoch: policy.epoch,
    repositoryId: policy.repositoryId,
    baselineReceiptDigest,
    enforcementProfile: "production/1",
  };
}

function producerAttestation(proposal: ResolutionProposalV2): Attestation {
  return signAttestationWithKey(createProducerPayload(
    proposal,
    "fixture-repository",
    producer.principal,
    proposal.provenance[0]!.initiatingActor,
    "2026-01-01T00:00:02Z",
  ), producer.key);
}

function approvalPayload(
  proposal: ResolutionProposalV2,
  policy: TrustPolicy,
  principal: string,
  role: ApprovalPayloadV1["role"],
  baselineReceiptDigest: string | null,
): ApprovalPayloadV1 {
  return {
    type: "approval/1",
    projectId: proposal.projectId,
    repositoryId: policy.repositoryId,
    proposalDigest: resolutionDigest("proposal", proposal),
    decisionSetDigest: resolutionDigest("decisions", proposal.decisions),
    inputDigest: currentInputDigest(proposal),
    policyDigest: proposal.policyDigests.approval,
    trustEpoch: policy.epoch,
    baselineReceiptDigest,
    reviewedAuthorityDigest: currentAuthorityDigest,
    approverPrincipal: principal,
    role,
    createdAt,
    expiresAt: "2026-01-01T12:01:00Z",
  };
}

function approval(
  proposal: ResolutionProposalV2,
  policy: TrustPolicy,
  signer: FixtureKey,
  role: ApprovalPayloadV1["role"],
  baselineReceiptDigest: string | null,
): Attestation {
  return signFixtureAttestation(
    approvalPayload(proposal, policy, signer.principal, role, baselineReceiptDigest),
    signer,
  );
}

function signFixtureAttestation(payload: ApprovalPayloadV1, signer: FixtureKey): Attestation {
  return {
    kind: "myelin-attestation",
    attestationVersion: 1,
    payload,
    signatures: [{
      keyId: signer.keyId,
      algorithm: "ed25519",
      signature: sign(null, attestationBytes(payload), signer.key).toString("base64url"),
    }],
  };
}

test("official RFC 8032 public vector imports as the exact Ed25519 key", () => {
  const raw = Buffer.from(fixturePublicKeyHex, "hex");
  assert.deepEqual(rawPublicKey(publicKeyFromRaw(raw)), raw);
  assert.equal(keyIdForPublicKey(raw), `sha256:${createHash("sha256").update(raw).digest("hex")}`);
});

test("producer provenance and independent design approval authorize offline but remain slice-4 fail-closed", () => {
  const proposal = resolutionFixtures().proposal;
  const policy = trustPolicy(proposal);
  const baseline = baselineReceipt(proposal, policy);
  const result = authorizeResolution({
    proposal,
    producerAttestations: [producerAttestation(proposal)],
    approvals: [approval(proposal, policy, design, "design-reviewer", baseline.digest)],
    trustPolicy: policy,
    verificationContext: verificationContext(policy, baseline.digest),
    baselineReceipt: baseline.receipt,
    currentAuthorityDigest,
    currentInputDigest: currentInputDigest(proposal),
  });
  assert.equal(result.disposition, "authorized");
  assert.equal(result.producer.verified, true);
  assert.equal(result.quorum.classification, "design");
  assert.equal(result.quorum.satisfied, true);
  assert.deepEqual(result.diagnostics.map((entry) => entry.reason), ["slice-4-required"]);
  assert.deepEqual(result.acceptance, {
    ready: false,
    diagnostic: "MYL2229",
    reason: "slice-4-required",
  });
  assert.equal(canonicalJson(result), canonicalJson(authorizeResolution({
    proposal,
    producerAttestations: [producerAttestation(proposal)],
    approvals: [approval(proposal, policy, design, "design-reviewer", baseline.digest)],
    trustPolicy: policy,
    verificationContext: verificationContext(policy, baseline.digest),
    baselineReceipt: baseline.receipt,
    currentAuthorityDigest,
    currentInputDigest: currentInputDigest(proposal),
  })));
});

test("bootstrap and capability-sensitive authorization require distinct design, security, and release humans", () => {
  const proposal = resolutionFixtures().proposal;
  const policy = trustPolicy(proposal);
  const context = verificationContext(policy, null);
  const incomplete = authorizeResolution({
    proposal,
    producerAttestations: [producerAttestation(proposal)],
    approvals: [
      approval(proposal, policy, design, "design-reviewer", null),
      approval(proposal, policy, security, "security-reviewer", null),
    ],
    trustPolicy: policy,
    verificationContext: context,
    currentAuthorityDigest,
    currentInputDigest: currentInputDigest(proposal),
  });
  assert.equal(incomplete.quorum.classification, "bootstrap");
  assert.equal(incomplete.quorum.satisfied, false);
  assert.ok(incomplete.diagnostics.some((entry) => entry.reason === "insufficient-quorum"));

  const complete = authorizeResolution({
    proposal,
    producerAttestations: [producerAttestation(proposal)],
    approvals: [
      approval(proposal, policy, design, "design-reviewer", null),
      approval(proposal, policy, security, "security-reviewer", null),
      approval(proposal, policy, release, "release-reviewer", null),
    ],
    trustPolicy: policy,
    verificationContext: context,
    currentAuthorityDigest,
    currentInputDigest: currentInputDigest(proposal),
  });
  assert.equal(complete.disposition, "authorized");
  assert.equal(complete.quorum.satisfied, true);
  assert.deepEqual(complete.quorum.principals, [
    "design-reviewer",
    "release-reviewer",
    "security-reviewer",
  ]);
});

test("delegated human aliases cannot multiply approval or administrator quorum", () => {
  const proposal = resolutionFixtures().proposal;
  const securityAlias = fixtureKey("security-reviewer-alias");
  const basePolicy = trustPolicy(proposal);
  const policy: TrustPolicy = {
    ...basePolicy,
    keys: [
      ...basePolicy.keys,
      {
        keyId: securityAlias.keyId,
        algorithm: "ed25519" as const,
        publicKey: securityAlias.publicKey,
        principal: securityAlias.principal,
        validFrom,
        validUntil,
      },
    ].sort((left, right) => left.keyId.localeCompare(right.keyId)),
    principals: [
      ...basePolicy.principals.map((principal) => principal.id === administrator.principal
        ? { ...principal, delegatedBy: security.principal }
        : principal),
      {
        id: securityAlias.principal,
        kind: "human" as const,
        roles: ["administrator" as const, "release-reviewer" as const],
        delegatedBy: administrator.principal,
        scopes: scope(proposal),
      },
    ].sort((left, right) => left.id.localeCompare(right.id)),
    quorum: { ...basePolicy.quorum, administrators: 2 },
  };
  const result = authorizeResolution({
    proposal,
    producerAttestations: [producerAttestation(proposal)],
    approvals: [
      approval(proposal, policy, design, "design-reviewer", null),
      approval(proposal, policy, security, "security-reviewer", null),
      approval(proposal, policy, securityAlias, "release-reviewer", null),
    ],
    trustPolicy: policy,
    verificationContext: verificationContext(policy, null),
    currentAuthorityDigest,
    currentInputDigest: currentInputDigest(proposal),
  });
  assert.equal(result.quorum.satisfied, false);
  assert.ok(result.diagnostics.some((entry) => entry.reason === "insufficient-quorum"));

  const next: TrustPolicy = {
    ...policy,
    epoch: policy.epoch + 1,
    parentPolicyDigest: resolutionDigest("trust", policy),
    validFrom: "2026-01-01T00:01:00Z",
  };
  const transition = signAttestationWithKey({ type: "trust/1", policy: next }, administrator.key);
  transition.signatures.push(
    signAttestationWithKey({ type: "trust/1", policy: next }, securityAlias.key).signatures[0]!,
  );
  transition.signatures.sort((left, right) => left.keyId.localeCompare(right.keyId));
  assert.throws(() => verifyTrustTransition(policy, transition, evaluationTime), /administrator quorum/u);
});

test("protected baseline authority comparison detects reductions, removals, and unverifiable baselines", () => {
  const proposal = resolutionFixtures().proposal;
  const policy = trustPolicy(proposal);
  const baseline = baselineReceipt(proposal, policy);
  const approvals = [
    approval(proposal, policy, design, "design-reviewer", baseline.digest),
    approval(proposal, policy, security, "security-reviewer", baseline.digest),
    approval(proposal, policy, release, "release-reviewer", baseline.digest),
  ];
  const unchanged = authorizeResolution({
    proposal,
    producerAttestations: [producerAttestation(proposal)],
    approvals: approvals.slice(0, 1),
    trustPolicy: policy,
    verificationContext: verificationContext(policy, baseline.digest),
    baselineReceipt: baseline.receipt,
    currentAuthorityDigest,
    currentInputDigest: currentInputDigest(proposal),
  });
  assert.equal(unchanged.quorum.classification, "design");

  const changedAuthority = `sha256:${"7".repeat(64)}`;
  const changedApprovals = approvals.map((envelope) => signFixtureAttestation({
    ...(envelope.payload as ApprovalPayloadV1),
    reviewedAuthorityDigest: changedAuthority,
    inputDigest: currentInputDigest(proposal, changedAuthority),
  }, envelope.payload.type === "approval/1" && envelope.payload.approverPrincipal === design.principal
    ? design
    : envelope.payload.type === "approval/1" && envelope.payload.approverPrincipal === security.principal
      ? security : release));
  const changed = authorizeResolution({
    proposal,
    producerAttestations: [producerAttestation(proposal)],
    approvals: changedApprovals,
    trustPolicy: policy,
    verificationContext: verificationContext(policy, baseline.digest),
    baselineReceipt: baseline.receipt,
    currentAuthorityDigest: changedAuthority,
    currentInputDigest: currentInputDigest(proposal, changedAuthority),
  });
  assert.equal(changed.quorum.classification, "capability-sensitive");
  assert.equal(changed.disposition, "authorized");
  assert.ok(changed.diagnostics.some((entry) => entry.reason === "authority-changed"));

  const missing = authorizeResolution({
    proposal,
    producerAttestations: [producerAttestation(proposal)],
    approvals,
    trustPolicy: policy,
    verificationContext: verificationContext(policy, baseline.digest),
    currentAuthorityDigest,
    currentInputDigest: currentInputDigest(proposal),
  });
  assert.equal(missing.quorum.classification, "capability-sensitive");
  assert.equal(missing.disposition, "authorized");
  assert.ok(missing.diagnostics.some((entry) => entry.reason === "baseline-unverified"));
});

test("tampering, replay, wrong project/scope/role, expiration, and revocation produce precise deterministic diagnostics", () => {
  const proposal = resolutionFixtures().proposal;
  const baseline = `sha256:${"b".repeat(64)}`;
  const policy = trustPolicy(proposal);
  const validProducer = producerAttestation(proposal);
  const validApproval = approval(proposal, policy, design, "design-reviewer", baseline);
  const tampered = {
    ...validApproval,
    signatures: validApproval.signatures.map((signature, index) => index === 0
      ? { ...signature, signature: `${signature.signature.slice(0, -1)}A` }
      : signature),
  };
  const wrongProjectPayload = {
    ...approvalPayload(proposal, policy, design.principal, "design-reviewer", baseline),
    projectId: "11111111-2222-3333-4444-555555555555",
    expiresAt: "2025-12-31T00:00:00Z",
  };
  const wrongProject = signFixtureAttestation(wrongProjectPayload, design);
  const revokedPolicy: TrustPolicy = {
    ...policy,
    revokedKeys: [{ keyId: design.keyId, effectiveAt: "2026-01-01T00:01:30Z" }],
  };
  const context = verificationContext(revokedPolicy, baseline);
  const result = authorizeResolution({
    proposal,
    producerAttestations: [validProducer],
    approvals: [validApproval, validApproval, tampered, wrongProject],
    trustPolicy: revokedPolicy,
    verificationContext: context,
    currentAuthorityDigest,
    currentInputDigest: currentInputDigest(proposal),
  });
  const reasons = result.diagnostics.map((entry) => entry.reason);
  for (const reason of [
    "replayed-artifact",
    "invalid-signature",
    "wrong-project",
    "expired-approval",
    "revoked-key",
    "insufficient-quorum",
    "slice-4-required",
  ] as const) assert.ok(reasons.includes(reason), reason);
  assert.deepEqual(result.diagnostics, [...result.diagnostics].sort((a, b) =>
    a.code.localeCompare(b.code)
    || a.reason.localeCompare(b.reason)
    || (a.attestationDigest ?? "").localeCompare(b.attestationDigest ?? "")));
});

test("producer self-approval and delegated service self-approval never count", () => {
  const proposal = resolutionFixtures().proposal;
  const baseline = `sha256:${"c".repeat(64)}`;
  const basePolicy = trustPolicy(proposal);
  const policy: TrustPolicy = {
    ...basePolicy,
    principals: basePolicy.principals.map((entry) => entry.id === producer.principal
      ? { ...entry, delegatedBy: design.principal }
      : entry),
  };
  const selfApproval = approval(proposal, policy, design, "design-reviewer", baseline);
  const result = authorizeResolution({
    proposal,
    producerAttestations: [producerAttestation(proposal)],
    approvals: [selfApproval],
    trustPolicy: policy,
    verificationContext: verificationContext(policy, baseline),
    currentAuthorityDigest,
    currentInputDigest: currentInputDigest(proposal),
  });
  assert.equal(result.quorum.satisfied, false);
  assert.ok(result.diagnostics.some((entry) => entry.reason === "producer-as-approver"));
});

test("self-asserted roles and out-of-bound repository entry scopes are rejected", () => {
  const proposal = resolutionFixtures().proposal;
  const baseline = `sha256:${"f".repeat(64)}`;
  const basePolicy = trustPolicy(proposal);
  const policy: TrustPolicy = {
    ...basePolicy,
    principals: basePolicy.principals.map((entry) => entry.id === design.principal
      ? {
          ...entry,
          scopes: { ...entry.scopes, entries: ["other.myl"] },
        }
      : entry),
  };
  const assertedRelease = approval(proposal, policy, design, "release-reviewer", baseline);
  const result = authorizeResolution({
    proposal,
    producerAttestations: [producerAttestation(proposal)],
    approvals: [assertedRelease],
    trustPolicy: policy,
    verificationContext: verificationContext(policy, baseline),
    currentAuthorityDigest,
    currentInputDigest: currentInputDigest(proposal),
  });
  assert.ok(result.diagnostics.some((entry) => entry.reason === "wrong-role"));
  assert.ok(result.diagnostics.some((entry) => entry.reason === "wrong-scope"));
  assert.equal(result.quorum.satisfied, false);
});

test("any signed proposal or decision change invalidates producer and approval evidence", () => {
  const proposal = resolutionFixtures().proposal;
  const baseline = `sha256:${"d".repeat(64)}`;
  const policy = trustPolicy(proposal);
  const producerEnvelope = producerAttestation(proposal);
  const approvalEnvelope = approval(proposal, policy, design, "design-reviewer", baseline);
  const changed: ResolutionProposalV2 = {
    ...proposal,
    decisions: proposal.decisions.map((decision, index) => index === 0
      ? { ...decision, rationale: "Changed signed proposal content requires fresh producer and approval attestations." }
      : decision),
  };
  const result = authorizeResolution({
    proposal: changed,
    producerAttestations: [producerEnvelope],
    approvals: [approvalEnvelope],
    trustPolicy: policy,
    verificationContext: verificationContext(policy, baseline),
    currentAuthorityDigest,
    currentInputDigest: currentInputDigest(changed),
  });
  assert.ok(result.diagnostics.some((entry) => entry.reason === "wrong-proposal"));
  assert.ok(result.diagnostics.some((entry) => entry.reason === "wrong-decision-set"));
  assert.equal(result.disposition, "rejected");
});

test("selectively retained decisions require current origin producer evidence and fresh approval", () => {
  const original = resolutionFixtures().proposal;
  const originalDigest = resolutionDigest("proposal", original);
  const retainedDecisionDigest = (() => {
    const { rationale: _rationale, lineage: _lineage, ...binding } = original.decisions[0]!;
    return resolutionDigest("decision", binding);
  })();
  const retained: ResolutionProposalV2 = {
    ...original,
    supersedes: [originalDigest],
    decisions: original.decisions.map((decision, index) => index === 0
      ? {
          ...decision,
          lineage: [{
            proposalDigest: originalDigest,
            decisionDigest: retainedDecisionDigest,
            reason: "retained" as const,
          }],
        }
      : decision),
    provenance: original.provenance.map((entry) => ({
      ...entry,
      retainedOrigins: [{
        proposalDigest: originalDigest,
        invocationId: original.provenance[0]!.invocationId,
        decisionDigest: retainedDecisionDigest,
      }],
    })),
  };
  const policy = trustPolicy(retained);
  const baseline = baselineReceipt(retained, policy);
  const currentProducer = producerAttestation(retained);
  const freshApproval = approval(retained, policy, design, "design-reviewer", baseline.digest);
  const missingOrigin = authorizeResolution({
    proposal: retained,
    producerAttestations: [currentProducer],
    approvals: [freshApproval],
    trustPolicy: policy,
    verificationContext: verificationContext(policy, baseline.digest),
    baselineReceipt: baseline.receipt,
    currentAuthorityDigest,
    currentInputDigest: currentInputDigest(retained),
  });
  assert.ok(missingOrigin.diagnostics.some((entry) => entry.reason === "missing-producer-attestation"));

  const verified = authorizeResolution({
    proposal: retained,
    producerAttestations: [currentProducer],
    approvals: [freshApproval],
    trustPolicy: policy,
    verificationContext: verificationContext(policy, baseline.digest),
    baselineReceipt: baseline.receipt,
    currentAuthorityDigest,
    currentInputDigest: currentInputDigest(retained),
    retainedOrigins: [{
      proposal: original,
      producerAttestations: [producerAttestation(original)],
    }],
  });
  assert.equal(verified.disposition, "authorized");
  assert.deepEqual(verified.diagnostics.map((entry) => entry.reason), ["slice-4-required"]);
});

test("retained-origin independence blocks every producer through deep A-to-B-to-C chains", () => {
  const producerB = fixtureKey("fixture-producer-b");
  const producerC = fixtureKey("fixture-producer-c");
  const producerD = fixtureKey("fixture-producer-d");
  const original = resolutionFixtures().proposal;
  const withProducer = (proposal: ResolutionProposalV2, signer: FixtureKey): ResolutionProposalV2 => ({
    ...proposal,
    provenance: proposal.provenance.map((entry) => ({
      ...entry,
      producerPrincipal: signer.principal,
      initiatingActor: `${signer.principal}-actor`,
    })),
  });
  const retainedFrom = (previous: ResolutionProposalV2, signer: FixtureKey): ResolutionProposalV2 => {
    const previousProposalDigest = resolutionDigest("proposal", previous);
    const { rationale: _rationale, lineage: _lineage, ...binding } = previous.decisions[0]!;
    const retainedDecisionDigest = resolutionDigest("decision", binding);
    return withProducer({
      ...previous,
      supersedes: [previousProposalDigest],
      decisions: previous.decisions.map((decision, index) => index === 0
        ? {
            ...decision,
            lineage: [{
              proposalDigest: previousProposalDigest,
              decisionDigest: retainedDecisionDigest,
              reason: "retained" as const,
            }],
          }
        : decision),
      provenance: previous.provenance.map((entry) => ({
        ...entry,
        retainedOrigins: [{
          proposalDigest: previousProposalDigest,
          invocationId: previous.provenance[0]!.invocationId,
          decisionDigest: retainedDecisionDigest,
        }],
      })),
    }, signer);
  };
  const proposalA = withProducer(original, producer);
  const proposalB = retainedFrom(proposalA, producerB);
  const proposalC = retainedFrom(proposalB, producerC);
  const proposalD = retainedFrom(proposalC, producerD);
  const basePolicy = trustPolicy(proposalD);
  const extraProducers = [producerB, producerC, producerD];
  const policy: TrustPolicy = {
    ...basePolicy,
    keys: [
      ...basePolicy.keys,
      ...extraProducers.map((entry) => ({
        keyId: entry.keyId,
        algorithm: "ed25519" as const,
        publicKey: entry.publicKey,
        principal: entry.principal,
        validFrom,
        validUntil,
      })),
    ].sort((left, right) => left.keyId.localeCompare(right.keyId)),
    principals: [
      ...basePolicy.principals.map((entry) => entry.id === producer.principal
        ? { ...entry, roles: ["design-reviewer" as const, "producer" as const] }
        : entry),
      ...extraProducers.map((entry) => ({
        id: entry.principal,
        kind: "service" as const,
        roles: ["design-reviewer" as const, "producer" as const],
        delegatedBy: null,
        scopes: scope(proposalD),
      })),
    ].sort((left, right) => left.id.localeCompare(right.id)),
    producers: [producer, ...extraProducers].map((entry) => ({
      principal: entry.principal,
      harness: proposalD.provenance[0]!.harness,
      resolverAdapter: proposalD.provenance[0]!.resolverAdapter,
    })).sort((left, right) => left.principal.localeCompare(right.principal)),
  };
  const attest = (proposal: ResolutionProposalV2, signer: FixtureKey) => signAttestationWithKey(
    createProducerPayload(
      proposal,
      policy.repositoryId,
      signer.principal,
      proposal.provenance[0]!.initiatingActor,
      "2026-01-01T00:00:02Z",
    ),
    signer.key,
  );
  const blockedApprovals = [producer, producerB, producerC].map((signer) =>
    approval(proposalD, policy, signer, "design-reviewer", null));
  const result = authorizeResolution({
    proposal: proposalD,
    producerAttestations: [attest(proposalD, producerD)],
    approvals: blockedApprovals,
    trustPolicy: policy,
    verificationContext: verificationContext(policy, null),
    currentAuthorityDigest,
    currentInputDigest: currentInputDigest(proposalD),
    retainedOrigins: [
      { proposal: proposalA, producerAttestations: [attest(proposalA, producer)] },
      { proposal: proposalB, producerAttestations: [attest(proposalB, producerB)] },
      { proposal: proposalC, producerAttestations: [attest(proposalC, producerC)] },
    ],
  });
  assert.deepEqual(result.independence.blockedPrincipals.filter((principal) =>
    [producer.principal, producerB.principal, producerC.principal, producerD.principal].includes(principal)), [
    producer.principal,
    producerB.principal,
    producerC.principal,
    producerD.principal,
  ].sort());
  assert.equal(result.diagnostics.filter((entry) => entry.reason === "producer-as-approver").length, 3);
});

test("approval notes are unsigned advisory metadata bound only by approval digest", () => {
  const proposal = resolutionFixtures().proposal;
  const policy = trustPolicy(proposal);
  const envelope = approval(proposal, policy, design, "design-reviewer", `sha256:${"e".repeat(64)}`);
  const before = canonicalJson(envelope);
  const note = createApprovalNote(envelope, "Looks good after design review.", "Approved palette and typography.");
  assert.equal(note.approvalDigest, resolutionDigest("approval", envelope.payload));
  assert.equal(canonicalJson(envelope), before);
  assert.ok(!attestationBytes(envelope.payload).includes(Buffer.from(note.comment!)));
});

test("production key and agent signers reject caller-supplied approval payloads before key access", async () => {
  const proposal = resolutionFixtures().proposal;
  const policy = trustPolicy(proposal);
  const payload = approvalPayload(proposal, policy, design.principal, "design-reviewer", null);
  assert.throws(() => signAttestationWithKey(payload, design.key), (error: unknown) =>
    error instanceof Error && "code" in error && error.code === "MYL2229");
  await assert.rejects(
    signAttestationWithAgent(payload, "/does/not/exist", design.keyId, design.publicKey),
    (error: unknown) => error instanceof Error && "code" in error && error.code === "MYL2229",
  );
});

test("private key inputs reject oversized bytes, permissive files, and symlink paths", async () => {
  assert.throws(() => parsePrivateKey(Buffer.alloc(65537)), /64 KiB/u);
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-v2-key-path-"));
  try {
    const keyFile = path.join(root, "reviewer.pk8");
    const linkFile = path.join(root, "reviewer-link.pk8");
    await writeFile(keyFile, design.key.export({ format: "der", type: "pkcs8" }));
    await chmod(keyFile, 0o644);
    await assert.rejects(loadPrivateSigningKey(keyFile), /permissions/u);
    await chmod(keyFile, 0o600);
    await symlink(keyFile, linkFile);
    await assert.rejects(loadPrivateSigningKey(linkFile), (error: unknown) =>
      error instanceof Error && "code" in error && error.code === "ELOOP");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("external signer agents receive only domain-separated bytes and return verified signatures", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-v2-signer-agent-"));
  try {
    const executable = path.join(root, "signer.mjs");
    await writeFile(executable, `#!/usr/bin/env node
import { createHash, createPrivateKey, sign } from "node:crypto";
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const seed = createHash("sha256").update("myelin deterministic test key: fixture-producer").digest();
const key = createPrivateKey({ key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]), format: "der", type: "pkcs8" });
process.stdout.write(sign(null, Buffer.concat(chunks), key).toString("base64url"));
`);
    await chmod(executable, 0o700);
    const proposal = resolutionFixtures().proposal;
    const payload = createProducerPayload(
      proposal,
      "fixture-repository",
      producer.principal,
      proposal.provenance[0]!.initiatingActor,
      "2026-01-01T00:00:02Z",
    );
    const agentSigned = await signAttestationWithAgent(payload, executable, producer.keyId, producer.publicKey);
    const locallySigned = signAttestationWithKey(payload, producer.key);
    assert.equal(canonicalJson(agentSigned), canonicalJson(locallySigned));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("trust key rotation requires prior-policy administrator quorum and preserves revocations", () => {
  const proposal = resolutionFixtures().proposal;
  const prior = trustPolicy(proposal);
  const next: TrustPolicy = {
    ...prior,
    epoch: prior.epoch + 1,
    parentPolicyDigest: resolutionDigest("trust", prior),
    validFrom: "2026-01-01T00:01:00Z",
    revokedKeys: [{ keyId: design.keyId, effectiveAt: "2026-01-01T00:01:30Z" }],
  };
  const envelope = signAttestationWithKey({ type: "trust/1", policy: next }, administrator.key);
  assert.deepEqual(verifyTrustTransition(prior, envelope, evaluationTime), validateTrustPolicy(next));

  const rollback: TrustPolicy = {
    ...next,
    revokedKeys: [],
    epoch: next.epoch + 1,
    parentPolicyDigest: resolutionDigest("trust", next),
  };
  const rollbackEnvelope = signAttestationWithKey({ type: "trust/1", policy: rollback }, administrator.key);
  assert.throws(() => verifyTrustTransition(next, rollbackEnvelope, evaluationTime), /revocation|administrator quorum|trust transition/u);
  assert.throws(() => validateTrustPolicy({ ...prior, validUntil: "2026-02-31T00:00:00Z" }), /calendar timestamp/u);
});

test("trust transitions require in-scope administrators and current predecessor and successor policies", () => {
  const proposal = resolutionFixtures().proposal;
  const prior = trustPolicy(proposal);
  const next: TrustPolicy = {
    ...prior,
    epoch: prior.epoch + 1,
    parentPolicyDigest: resolutionDigest("trust", prior),
    validFrom: "2026-01-01T00:01:00Z",
  };
  const transition = signAttestationWithKey({ type: "trust/1", policy: next }, administrator.key);
  const outOfScope: TrustPolicy = {
    ...prior,
    principals: prior.principals.map((principal) => principal.id === administrator.principal
      ? { ...principal, scopes: { ...principal.scopes, projects: ["11111111-2222-3333-4444-555555555555"] } }
      : principal),
  };
  const outOfScopeNext = {
    ...next,
    parentPolicyDigest: resolutionDigest("trust", outOfScope),
  };
  assert.throws(
    () => verifyTrustTransition(
      outOfScope,
      signAttestationWithKey({ type: "trust/1", policy: outOfScopeNext }, administrator.key),
      evaluationTime,
    ),
    /administrator quorum/u,
  );
  assert.throws(
    () => verifyTrustTransition(
      { ...prior, validUntil: "2026-01-01T00:01:59Z" },
      transition,
      evaluationTime,
    ),
    /not valid/u,
  );
  assert.throws(
    () => verifyTrustTransition(
      prior,
      signAttestationWithKey({
        type: "trust/1",
        policy: { ...next, validFrom: "2026-01-01T00:03:00Z" },
      }, administrator.key),
      evaluationTime,
    ),
    /not valid/u,
  );
  assert.deepEqual(
    verifyTrustTransition(prior, transition, prior.validUntil),
    validateTrustPolicy(next),
  );
});

test("CLI uses protected trust pins, reconstructs approval input, and verifies repository trust offline", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-v2-trust-cli-"));
  try {
    const config = slice2Config();
    const source = slice2Source.replace('heading title "Hello"', 'heading title "Hello" level 1');
    await writeFile(path.join(root, "app.myl"), source);
    const project = await loadProject("app.myl", root, "0.5");
    const proposal = await generateResolutionProposalV2(project, config, new MockResolverV2(), {
      projectRoot: root,
      producerPrincipal: producer.principal,
      initiatingActor: "fixture-author",
      timestamps: { startedAt: "2026-01-01T00:00:00Z", endedAt: "2026-01-01T00:00:01Z" },
    });
    const policy = trustPolicy(proposal);
    const generatedAuthorityDigest = proposal.context.inputs.find((entry) => entry.key === "authority:entry")!.digest;
    const baseline = baselineReceipt(proposal, policy, generatedAuthorityDigest);
    const context = verificationContext(policy, baseline.digest);
    const approvalEnvelope = signFixtureAttestation({
      ...approvalPayload(proposal, policy, design.principal, "design-reviewer", baseline.digest),
      reviewedAuthorityDigest: generatedAuthorityDigest,
    }, design);
    await Promise.all([
      writeFile(path.join(root, "proposal.json"), canonicalJson(proposal)),
      writeFile(path.join(root, "trust.json"), canonicalJson(policy)),
      writeFile(path.join(root, "verification-context.json"), canonicalJson(context)),
      writeFile(path.join(root, "baseline-receipt.json"), canonicalJson(baseline.receipt)),
      writeFile(path.join(root, "approval.json"), canonicalJson(approvalEnvelope)),
      writeFile(path.join(root, "producer.pk8"), producer.key.export({ format: "der", type: "pkcs8" })),
      writeFile(path.join(root, "design.pk8"), design.key.export({ format: "der", type: "pkcs8" })),
    ]);
    await chmod(path.join(root, "producer.pk8"), 0o600);
    await chmod(path.join(root, "design.pk8"), 0o600);
    const writeConfig = async (approvals: string[]) => writeFile(path.join(root, "myelin.config.json"), JSON.stringify({
      ...config,
      resolution: {
        ...config.resolution,
        trust: {
          producerAttestations: ["producer.json"],
          approvals,
        },
      },
    }));
    await writeConfig([]);
    const cli = path.resolve("src/cli.ts");
    const tsxLoader = path.resolve("node_modules/tsx/dist/loader.mjs");
    const protectedEnvironment = {
      MYELIN_PROTECTED_TRUST_POLICY: "trust.json",
      MYELIN_PROTECTED_TRUST_DIGEST: resolutionDigest("trust", policy),
      MYELIN_PROTECTED_VERIFICATION_CONTEXT: "verification-context.json",
      MYELIN_PROTECTED_VERIFICATION_CONTEXT_DIGEST: resolutionDigest("verification-context", context),
      MYELIN_PROTECTED_REPOSITORY_ID: policy.repositoryId,
      MYELIN_PROTECTED_MINIMUM_EPOCH: String(policy.epoch),
      MYELIN_PROTECTED_BASELINE_RECEIPT: "baseline-receipt.json",
    };
    const run = (...args: string[]) => spawnSync(process.execPath, ["--import", tsxLoader, cli, ...args], {
      cwd: root,
      encoding: "utf8",
      env: { ...process.env, ...protectedEnvironment },
    });
    await writeFile(path.join(root, "myelin.config.json"), JSON.stringify({
      ...config,
      resolution: {
        ...config.resolution,
        trust: {
          repositoryId: "attacker-controlled-repository",
          policy: "trust.json",
          verificationContext: "verification-context.json",
          producerAttestations: ["producer.json"],
          approvals: [],
        },
      },
    }));
    const selfEnrollment = run("resolution", "status", "app.myl", "--proposal", "proposal.json", "--json");
    assert.equal(selfEnrollment.status, 1);
    assert.match(selfEnrollment.stdout, /candidate evidence paths|never a trust root/u);
    await writeConfig([]);
    const attest = run(
      "resolution", "attest", "app.myl",
      "--proposal", "proposal.json",
      "--principal", producer.principal,
      "--actor", "fixture-author",
      "--created-at", "2026-01-01T00:00:02Z",
      "--confirm-actor", producer.principal,
      "--key-file", "producer.pk8",
      "--output", "producer.json",
      "--json",
    );
    assert.equal(attest.status, 0, attest.stderr || attest.stdout);
    assert.ok(JSON.parse(attest.stdout).attestationDigest);

    const attackerPayload = path.join(root, "attacker-approval.json");
    await writeFile(attackerPayload, canonicalJson(approvalEnvelope.payload));
    const rejectedPayload = run(
      "resolution", "approve", "app.myl",
      "--proposal", "proposal.json",
      "--payload", "attacker-approval.json",
      "--principal", design.principal,
      "--role", "design-reviewer",
      "--created-at", createdAt,
      "--expires-at", "2026-01-01T12:01:00Z",
      "--confirm-actor", design.principal,
      "--key-file", "design.pk8",
      "--output", "approval-created.json",
      "--json",
    );
    assert.equal(rejectedPayload.status, 1);
    assert.match(rejectedPayload.stdout, /Caller-supplied approval identities|reconstructed/u);
    await assert.rejects(readFile(path.join(root, "approval-created.json")), { code: "ENOENT" });
    assert.equal(canonicalJson(JSON.parse(await readFile(path.join(root, "approval.json"), "utf8"))), canonicalJson(approvalEnvelope));

    const approve = run(
      "resolution", "approve", "app.myl",
      "--proposal", "proposal.json",
      "--principal", design.principal,
      "--role", "design-reviewer",
      "--created-at", createdAt,
      "--expires-at", "2026-01-01T12:01:00Z",
      "--confirm-actor", design.principal,
      "--key-file", "design.pk8",
      "--output", "approval-created.json",
      "--json",
    );
    assert.equal(approve.status, 0, approve.stderr || approve.stdout);
    assert.ok(JSON.parse(approve.stdout).attestationDigest);

    await writeConfig(["approval-created.json"]);
    const verified = run(
      "resolution", "verify", "app.myl",
      "--proposal", "proposal.json",
      "--json",
    );
    assert.equal(verified.status, 0, verified.stderr || verified.stdout);
    const status = JSON.parse(verified.stdout) as {
      disposition: string;
      authorization: { disposition: string; acceptance: { ready: boolean; diagnostic: string } };
    };
    assert.equal(status.disposition, "trust-authorized", verified.stdout);
    assert.equal(status.authorization.disposition, "authorized");
    assert.deepEqual(status.authorization.acceptance, {
      ready: false,
      diagnostic: "MYL2229",
      reason: "slice-4-required",
    });

    await chmod(path.join(root, "producer.pk8"), 0o644);
    const insecure = run(
      "resolution", "attest", "app.myl",
      "--proposal", "proposal.json",
      "--principal", producer.principal,
      "--actor", "fixture-author",
      "--created-at", "2026-01-01T00:00:02Z",
      "--confirm-actor", producer.principal,
      "--key-file", "producer.pk8",
      "--output", "second-producer.json",
      "--json",
    );
    assert.equal(insecure.status, 1);
    assert.match(insecure.stdout, /permissions/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
