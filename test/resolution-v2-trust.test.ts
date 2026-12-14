import assert from "node:assert/strict";
import { createHash, createPrivateKey, createPublicKey, type KeyObject } from "node:crypto";
import { spawnSync } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  authorizeResolution,
  createApprovalNote,
  createProducerPayload,
  keyIdForPublicKey,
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
  const fixtures = resolutionFixtures();
  return {
    type: "approval/1",
    projectId: proposal.projectId,
    repositoryId: policy.repositoryId,
    proposalDigest: resolutionDigest("proposal", proposal),
    decisionSetDigest: resolutionDigest("decisions", proposal.decisions),
    inputDigest: resolutionDigest("build-input", fixtures.input),
    outputDigest: resolutionDigest("output", fixtures.output),
    previewDigest: resolutionDigest("preview", fixtures.preview),
    policyDigest: proposal.policyDigests.approval,
    trustEpoch: policy.epoch,
    baselineReceiptDigest,
    reviewedAuthorityDigest: fixtures.input.authorityDigest,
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
  return signAttestationWithKey(
    approvalPayload(proposal, policy, signer.principal, role, baselineReceiptDigest),
    signer.key,
  );
}

test("official RFC 8032 public vector imports as the exact Ed25519 key", () => {
  const raw = Buffer.from(fixturePublicKeyHex, "hex");
  assert.deepEqual(rawPublicKey(publicKeyFromRaw(raw)), raw);
  assert.equal(keyIdForPublicKey(raw), `sha256:${createHash("sha256").update(raw).digest("hex")}`);
});

test("producer provenance and independent design approval authorize offline but remain slice-4 fail-closed", () => {
  const proposal = resolutionFixtures().proposal;
  const policy = trustPolicy(proposal);
  const baseline = `sha256:${"a".repeat(64)}`;
  const result = authorizeResolution({
    proposal,
    producerAttestations: [producerAttestation(proposal)],
    approvals: [approval(proposal, policy, design, "design-reviewer", baseline)],
    trustPolicy: policy,
    verificationContext: verificationContext(policy, baseline),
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
    approvals: [approval(proposal, policy, design, "design-reviewer", baseline)],
    trustPolicy: policy,
    verificationContext: verificationContext(policy, baseline),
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
  });
  assert.equal(complete.disposition, "authorized");
  assert.equal(complete.quorum.satisfied, true);
  assert.deepEqual(complete.quorum.principals, [
    "design-reviewer",
    "release-reviewer",
    "security-reviewer",
  ]);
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
  const wrongProject = signAttestationWithKey(wrongProjectPayload, design.key);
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
  const baseline = `sha256:${"9".repeat(64)}`;
  const currentProducer = producerAttestation(retained);
  const freshApproval = approval(retained, policy, design, "design-reviewer", baseline);
  const missingOrigin = authorizeResolution({
    proposal: retained,
    producerAttestations: [currentProducer],
    approvals: [freshApproval],
    trustPolicy: policy,
    verificationContext: verificationContext(policy, baseline),
  });
  assert.ok(missingOrigin.diagnostics.some((entry) => entry.reason === "missing-producer-attestation"));

  const verified = authorizeResolution({
    proposal: retained,
    producerAttestations: [currentProducer],
    approvals: [freshApproval],
    trustPolicy: policy,
    verificationContext: verificationContext(policy, baseline),
    retainedOrigins: [{
      proposal: original,
      producerAttestations: [producerAttestation(original)],
    }],
  });
  assert.equal(verified.disposition, "authorized");
  assert.deepEqual(verified.diagnostics.map((entry) => entry.reason), ["slice-4-required"]);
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

test("CLI signs with permission-restricted external keys and verifies repository trust offline", async () => {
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
    const baseline = `sha256:${"8".repeat(64)}`;
    const context = verificationContext(policy, baseline);
    const payload = approvalPayload(proposal, policy, design.principal, "design-reviewer", baseline);
    await Promise.all([
      writeFile(path.join(root, "proposal.json"), canonicalJson(proposal)),
      writeFile(path.join(root, "trust.json"), canonicalJson(policy)),
      writeFile(path.join(root, "verification-context.json"), canonicalJson(context)),
      writeFile(path.join(root, "approval-payload.json"), canonicalJson(payload)),
      writeFile(path.join(root, "producer.pk8"), producer.key.export({ format: "der", type: "pkcs8" })),
      writeFile(path.join(root, "design.pk8"), design.key.export({ format: "der", type: "pkcs8" })),
    ]);
    await Promise.all([
      chmod(path.join(root, "producer.pk8"), 0o600),
      chmod(path.join(root, "design.pk8"), 0o600),
    ]);
    const writeConfig = async (approvals: string[]) => writeFile(path.join(root, "myelin.config.json"), JSON.stringify({
      ...config,
      resolution: {
        ...config.resolution,
        trust: {
          repositoryId: policy.repositoryId,
          policy: "trust.json",
          verificationContext: "verification-context.json",
          producerAttestations: ["producer.json"],
          approvals,
        },
      },
    }));
    await writeConfig([]);
    const cli = path.resolve("src/cli.ts");
    const tsxLoader = path.resolve("node_modules/tsx/dist/loader.mjs");
    const run = (...args: string[]) => spawnSync(process.execPath, ["--import", tsxLoader, cli, ...args], {
      cwd: root,
      encoding: "utf8",
    });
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

    const approve = run(
      "resolution", "approve", "app.myl",
      "--proposal", "proposal.json",
      "--payload", "approval-payload.json",
      "--confirm-actor", design.principal,
      "--key-file", "design.pk8",
      "--output", "approval.json",
      "--comment", "Fixture review comment",
      "--reason", "Fixture approval reason",
      "--json",
    );
    assert.equal(approve.status, 0, approve.stderr || approve.stdout);
    assert.equal((await readFile(path.join(root, "approval.json.note.json"), "utf8")).includes("Fixture review comment"), true);

    await writeConfig(["approval.json"]);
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

    await chmod(path.join(root, "design.pk8"), 0o644);
    const insecure = run(
      "resolution", "approve", "app.myl",
      "--proposal", "proposal.json",
      "--payload", "approval-payload.json",
      "--confirm-actor", design.principal,
      "--key-file", "design.pk8",
      "--output", "second-approval.json",
      "--json",
    );
    assert.equal(insecure.status, 1);
    assert.match(insecure.stdout, /permissions/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
