import assert from "node:assert/strict";
import { createHash, createPrivateKey, createPublicKey } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  keyIdForPublicKey,
  rawPublicKey,
  resolutionDigest,
  signAttestationWithKey,
  verifyReceiptAttestation,
  type TrustPolicy,
  type VerificationContextV1,
  type VerificationReceipt,
} from "../src/index.js";

const root = path.resolve(import.meta.dirname, "..");

test("RFC 0004 conformance matrix is machine-readable and every clause has evidence", async () => {
  const matrix = JSON.parse(await readFile(path.join(root, "conformance/resolution-v2.json"), "utf8")) as {
    profile: string;
    status: string;
    clauses: Array<{ id: string; status: string; evidence: string[] }>;
  };
  assert.equal(matrix.profile, "myelin-resolution-v2-conformance/1");
  assert.equal(matrix.status, "current");
  assert.equal(new Set(matrix.clauses.map((clause) => clause.id)).size, matrix.clauses.length);
  assert.ok(matrix.clauses.length >= 20);
  for (const clause of matrix.clauses) {
    assert.ok(["supported", "unsupported-fail-closed"].includes(clause.status));
    assert.ok(clause.evidence.length > 0);
  }
});

test("layer 8c adversarial vector catalog covers required closure families", async () => {
  const catalog = JSON.parse(await readFile(
    path.join(root, "test/fixtures/resolution-v2/layer8c-vectors.json"),
    "utf8",
  )) as { vectors: Array<{ id: string }> };
  const ids = new Set(catalog.vectors.map((vector) => vector.id));
  for (const required of [
    "migration-duplicate-prompts",
    "protected-base-fork-replay",
    "workflow-tampering",
    "candidate-policy-downgrade",
    "stale-approval",
    "stale-receipt",
    "cross-project-copy",
    "cross-stage-copy",
    "cross-target-copy",
    "revocation-after-approval",
    "packaging-drift",
    "clean-checkout-reproduction",
    "ci-locale-timezone-difference",
  ]) assert.ok(ids.has(required), `Missing adversarial vector ${required}`);
});

test("receipt verification requires a current in-scope CI or release signature", () => {
  const key = createPrivateKey({
    key: Buffer.concat([
      Buffer.from("302e020100300506032b657004220420", "hex"),
      createHash("sha256").update("layer8c receipt signer").digest(),
    ]),
    format: "der",
    type: "pkcs8",
  });
  const raw = rawPublicKey(createPublicKey(key));
  const keyId = keyIdForPublicKey(raw);
  const projectId = "01234567-89ab-cdef-0123-456789abcdef";
  const scope = {
    repositories: ["repo"],
    projects: [projectId],
    entries: ["app.myl"],
    enforcementProfiles: ["production/1" as const],
  };
  const policy: TrustPolicy = {
    profile: "myelin-trust-policy/1",
    repositoryId: "repo",
    projectId,
    epoch: 1,
    parentPolicyDigest: null,
    validFrom: "2026-01-01T00:00:00Z",
    validUntil: "2027-01-01T00:00:00Z",
    allowedAlgorithms: ["ed25519"],
    allowedAttestationVersions: [1],
    keys: [{
      keyId,
      algorithm: "ed25519",
      publicKey: raw.toString("base64url"),
      principal: "ci-service",
      validFrom: "2026-01-01T00:00:00Z",
      validUntil: "2027-01-01T00:00:00Z",
    }],
    principals: [{
      id: "ci-service",
      kind: "service",
      roles: ["ci"],
      delegatedBy: null,
      scopes: scope,
    }],
    producers: [],
    models: [],
    quorum: { design: 1, security: 1, release: 1, administrators: 1, distinctSensitiveHumans: 2 },
    approvalLifetime: { allowNonExpiring: false, maxSeconds: 86400 },
    revokedKeys: [],
    revokedPrincipals: [],
    revokedApprovals: [],
  };
  const context: VerificationContextV1 = {
    profile: "myelin-verification-context/1",
    evaluationTime: "2026-06-01T00:00:00Z",
    trustSnapshotDigest: resolutionDigest("trust", policy),
    minimumEpoch: 1,
    repositoryId: "repo",
    baselineReceiptDigest: null,
    enforcementProfile: "production/1",
  };
  const digest = `sha256:${"0".repeat(64)}`;
  const receipt: VerificationReceipt = {
    kind: "myelin-verification-receipt",
    version: 1,
    repositoryId: "repo",
    projectId,
    inputDigest: digest,
    proposalDigest: digest,
    outputDigest: digest,
    previewDigest: digest,
    approvalEnvelopeDigests: [],
    trustSnapshotDigest: context.trustSnapshotDigest,
    trustEpoch: 1,
    verificationContextDigest: resolutionDigest("verification-context", context),
    verifier: { id: "ci", version: "1", contentDigest: digest },
    verifiedAt: "2026-05-01T00:00:00Z",
    authorityDigest: digest,
    result: "verified",
    baselineReceiptDigest: null,
    quorumClassification: "design",
  };
  const attestation = signAttestationWithKey({ type: "receipt/1", receipt }, key);
  assert.deepEqual(verifyReceiptAttestation(attestation, policy, context).principals, ["ci-service"]);
  const revoked = {
    ...policy,
    revokedPrincipals: [{ principal: "ci-service", effectiveAt: "2026-05-15T00:00:00Z" }],
  };
  assert.throws(() => verifyReceiptAttestation(attestation, revoked, {
    ...context,
    trustSnapshotDigest: resolutionDigest("trust", revoked),
  }), /Receipt does not match|No current trusted/u);
});
