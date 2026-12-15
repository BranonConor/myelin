import {
  createPrivateKey,
  createPublicKey,
  sign,
  verify,
  type KeyObject,
} from "node:crypto";
import { open, readFile } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { spawn } from "node:child_process";
import type { MyelinConfig } from "../config.js";
import type { MyelinProject } from "../types.js";
import {
  ArtifactError,
  attestationBytes,
  canonicalJson,
  compareUtf8,
  parseStrictJson,
  rawDigest,
  resolutionDigest,
} from "./canonical.js";
import {
  approvalNoteSchema,
  approvalPayloadSchema,
  attestationSchema,
  producerPayloadSchema,
  receiptSchema,
  trustPolicySchema,
  verificationContextSchema,
  type ApprovalNoteV1,
  type ApprovalPayloadV1,
  type Attestation,
  type BuildInputV2,
  type ProducerPayloadV1,
  type ResolutionProposalV2,
  type TrustPolicy,
  type VerificationContextV1,
  type VerificationReceipt,
} from "./contracts.js";
import {
  createApprovalBuildInput,
  verifyProposalContext,
  type ResolverImplementationIdentity,
} from "./context.js";
import { reconstructConfiguredResolutionResolverIdentity } from "./generation.js";
import { parseSchema } from "./schema.js";

export type TrustDiagnosticReason =
  | "malformed-key"
  | "unknown-key"
  | "untrusted-key"
  | "invalid-signature"
  | "revoked-key"
  | "revoked-principal"
  | "revoked-approval"
  | "expired-key"
  | "expired-approval"
  | "expired-trust"
  | "future-signature"
  | "wrong-project"
  | "wrong-repository"
  | "wrong-scope"
  | "wrong-role"
  | "wrong-policy"
  | "wrong-proposal"
  | "wrong-decision-set"
  | "wrong-input"
  | "wrong-epoch"
  | "producer-untrusted"
  | "model-untrusted"
  | "missing-producer-attestation"
  | "invocation-mismatch"
  | "producer-as-approver"
  | "baseline-unverified"
  | "authority-changed"
  | "insufficient-quorum"
  | "replayed-artifact"
  | "slice-4-required";

export interface TrustDiagnostic {
  code: string;
  reason: TrustDiagnosticReason;
  message: string;
  attestationDigest: string | null;
  principal: string | null;
  keyId: string | null;
}

export interface ResolutionAuthorization {
  profile: "myelin-resolution-authorization/1";
  disposition: "authorized" | "rejected";
  proposalDigest: string;
  decisionSetDigest: string;
  producer: {
    verified: boolean;
    principals: string[];
    attestationDigests: string[];
  };
  approvals: Array<{
    approvalDigest: string;
    attestationDigest: string;
    principal: string;
    role: ApprovalPayloadV1["role"];
    valid: boolean;
  }>;
  quorum: {
    classification: "design" | "capability-sensitive" | "bootstrap";
    required: { design: number; security: number; release: number; distinctSensitiveHumans: number };
    satisfied: boolean;
    principals: string[];
  };
  independence: {
    blockedPrincipals: string[];
  };
  acceptance: {
    ready: boolean;
    diagnostic: "MYL2210" | null;
    reason: "stage-validation-required" | "trust-rejected";
  };
  diagnostics: TrustDiagnostic[];
}

export interface AuthorizationInputs {
  proposal: ResolutionProposalV2;
  producerAttestations: readonly Attestation[];
  approvals: readonly Attestation[];
  trustPolicy: TrustPolicy;
  verificationContext: VerificationContextV1;
  baselineReceipt?: VerificationReceipt | null;
  currentAuthorityDigest: string;
  currentInputDigest?: string;
  retainedOrigins?: readonly {
    proposal: ResolutionProposalV2;
    producerAttestations: readonly Attestation[];
  }[];
}

interface VerifiedSignature {
  keyId: string;
  principal: string;
}

const ed25519SpkiPrefix = Buffer.from("302a300506032b6570032100", "hex");

export function publicKeyFromRaw(raw: Uint8Array): KeyObject {
  if (raw.byteLength !== 32) throw new ArtifactError("/publicKey", "Ed25519 public key must be 32 bytes.", "MYL2220");
  return createPublicKey({ key: Buffer.concat([ed25519SpkiPrefix, Buffer.from(raw)]), format: "der", type: "spki" });
}

export function rawPublicKey(key: KeyObject): Buffer {
  const der = key.export({ format: "der", type: "spki" });
  if (!Buffer.isBuffer(der) || der.length !== ed25519SpkiPrefix.length + 32
    || !der.subarray(0, ed25519SpkiPrefix.length).equals(ed25519SpkiPrefix)) {
    throw new ArtifactError("/publicKey", "Expected an Ed25519 public key.", "MYL2220");
  }
  return der.subarray(ed25519SpkiPrefix.length);
}

export function keyIdForPublicKey(raw: Uint8Array): string {
  return rawDigest(raw);
}

export function validateTrustPolicy(policy: TrustPolicy): TrustPolicy {
  const parsed = parseSchema(trustPolicySchema, policy);
  if (!parsed.allowedAlgorithms.includes("ed25519") || !parsed.allowedAttestationVersions.includes(1)) {
    throw new ArtifactError("", "Trust policy must permit the mandatory Ed25519 attestation v1 profile.", "MYL2220");
  }
  if (parseTimestamp(parsed.validFrom) >= parseTimestamp(parsed.validUntil)) {
    throw new ArtifactError("/validUntil", "Trust snapshot validity interval is empty.", "MYL2220");
  }
  const principals = new Map(parsed.principals.map((principal) => [principal.id, principal]));
  for (const [index, principal] of parsed.principals.entries()) {
    if (principal.delegatedBy !== null && (!principals.has(principal.delegatedBy) || principal.delegatedBy === principal.id)) {
      throw new ArtifactError(`/principals/${index}/delegatedBy`, "Delegation must name a distinct trusted principal.", "MYL2220");
    }
  }
  for (const principal of parsed.principals) {
    const seen = new Set<string>();
    let current: typeof principal | undefined = principal;
    while (current && current.delegatedBy !== null) {
      if (seen.has(current.id)) throw new ArtifactError("/principals", "Principal delegation cycle.", "MYL2220");
      seen.add(current.id);
      current = principals.get(current.delegatedBy);
    }
  }
  for (const [index, key] of parsed.keys.entries()) {
    const raw = decodePublicKey(key.publicKey, `/keys/${index}/publicKey`);
    if (key.keyId !== keyIdForPublicKey(raw)) {
      throw new ArtifactError(`/keys/${index}/keyId`, "Key ID does not match the raw Ed25519 public key.", "MYL2220");
    }
    if (!principals.has(key.principal)) {
      throw new ArtifactError(`/keys/${index}/principal`, "Key maps to an unknown principal.", "MYL2220");
    }
    if (parseTimestamp(key.validFrom) >= parseTimestamp(key.validUntil)) {
      throw new ArtifactError(`/keys/${index}/validUntil`, "Key validity interval is empty.", "MYL2220");
    }
  }
  for (const [index, producer] of parsed.producers.entries()) {
    const principal = principals.get(producer.principal);
    if (!principal?.roles.includes("producer")) {
      throw new ArtifactError(`/producers/${index}/principal`, "Producer allowlist entries require the producer role.", "MYL2220");
    }
  }
  return parsed;
}

export function authorizeResolution(inputs: AuthorizationInputs): ResolutionAuthorization {
  return authorizeResolutionInternal(inputs, new Set());
}

function authorizeResolutionInternal(
  inputs: AuthorizationInputs,
  visitedProposals: Set<string>,
): ResolutionAuthorization {
  const proposal = inputs.proposal;
  const policy = validateTrustPolicy(inputs.trustPolicy);
  const context = parseSchema(verificationContextSchema, inputs.verificationContext);
  const diagnostics: TrustDiagnostic[] = [];
  const proposalDigest = resolutionDigest("proposal", proposal);
  const decisionSetDigest = resolutionDigest("decisions", proposal.decisions);
  const evaluationTime = parseTimestamp(context.evaluationTime);
  const policyDigest = resolutionDigest("trust", policy);
  visitedProposals.add(proposalDigest);
  if (policyDigest !== context.trustSnapshotDigest) {
    diagnostics.push(diagnostic("MYL2221", "wrong-policy", "Verification context does not pin this trust snapshot."));
  }
  if (policy.epoch < context.minimumEpoch) {
    diagnostics.push(diagnostic("MYL2221", "wrong-epoch", "Trust snapshot epoch is below the protected minimum."));
  }
  if (policy.repositoryId !== context.repositoryId) {
    diagnostics.push(diagnostic("MYL2221", "wrong-repository", "Trust snapshot repository does not match verification context."));
  }
  if (evaluationTime < parseTimestamp(policy.validFrom) || evaluationTime > parseTimestamp(policy.validUntil)) {
    diagnostics.push(diagnostic("MYL2221", "expired-trust", "Trust snapshot is not valid at the trusted evaluation time."));
  }
  let baselineVerified = false;
  if (context.baselineReceiptDigest !== null) {
    try {
      const receipt = parseSchema(receiptSchema, inputs.baselineReceipt);
      baselineVerified = resolutionDigest("receipt", receipt) === context.baselineReceiptDigest
        && receipt.result === "verified"
        && receipt.repositoryId === context.repositoryId
        && receipt.projectId === proposal.projectId
        && receipt.trustSnapshotDigest === context.trustSnapshotDigest
        && receipt.trustEpoch >= context.minimumEpoch
        && parseTimestamp(receipt.verifiedAt) <= evaluationTime;
    } catch {
      baselineVerified = false;
    }
    if (!baselineVerified) {
      diagnostics.push(diagnostic("MYL2226", "baseline-unverified",
        "Protected baseline receipt is missing, malformed, rejected, or does not match the protected repository/project/digest."));
    }
  }

  const producerPrincipals = new Set<string>();
  const producerDigests: string[] = [];
  const coveredInvocations = new Set<string>();
  for (const envelope of inputs.producerAttestations) {
    const attestation = parseSchema(attestationSchema, envelope);
    if (attestation.payload.type !== "proposal/1") continue;
    const digest = resolutionDigest("attestation", attestation);
    const payload = attestation.payload;
    const before = diagnostics.length;
    checkCommonPayload(payload, proposal.projectId, policy, context, digest, diagnostics);
    if (payload.proposalDigest !== proposalDigest) {
      diagnostics.push(diagnostic("MYL2222", "wrong-proposal", "Producer attestation names a different proposal.", digest, payload.producerPrincipal));
    }
    if (payload.policyDigest !== proposal.policyDigests.resolution) {
      diagnostics.push(diagnostic("MYL2222", "wrong-policy", "Producer attestation names a different resolution policy.", digest, payload.producerPrincipal));
    }
    const referencedInvocations = payload.invocationIds.map((id) =>
      proposal.provenance.find((entry) => entry.invocationId === id));
    if (payload.invocationIds.length === 0 || referencedInvocations.some((entry) => !entry)
      || referencedInvocations.some((entry) =>
        entry!.producerPrincipal !== payload.producerPrincipal || entry!.initiatingActor !== payload.initiatingActor)) {
      diagnostics.push(diagnostic("MYL2222", "invocation-mismatch", "Producer attestation does not cover the exact observed invocation set and actors.", digest, payload.producerPrincipal));
    }
    const signature = verifyPrincipalSignatures(attestation, payload.producerPrincipal, policy, context, digest, diagnostics);
    const producerPrincipal = policy.principals.find((entry) => entry.id === payload.producerPrincipal);
    if (!producerPrincipal?.roles.includes("producer")) {
      diagnostics.push(diagnostic("MYL2222", "wrong-role", "Producer principal does not currently hold the producer role.", digest, payload.producerPrincipal));
    } else if (!scopeAllows(producerPrincipal.scopes, proposal, context)) {
      diagnostics.push(diagnostic("MYL2222", "wrong-scope", "Producer principal is outside the repository/project/entry/enforcement scope.", digest, payload.producerPrincipal));
    }
    for (const provenance of referencedInvocations.filter((entry): entry is ResolutionProposalV2["provenance"][number] => Boolean(entry))) {
      const allowed = policy.producers.some((entry) =>
        entry.principal === provenance.producerPrincipal
        && canonicalJson(entry.harness) === canonicalJson(provenance.harness)
        && canonicalJson(entry.resolverAdapter) === canonicalJson(provenance.resolverAdapter));
      if (!allowed) {
        diagnostics.push(diagnostic("MYL2222", "producer-untrusted", "Observed producer harness or resolver is not allowlisted.", digest, provenance.producerPrincipal));
      }
      if (provenance.model.kind === "model" && !policy.models.some((model) => canonicalJson(model) === canonicalJson(provenance.model))) {
        diagnostics.push(diagnostic("MYL2222", "model-untrusted", "Observed immutable model identity is not allowlisted.", digest, provenance.producerPrincipal));
      }
    }
    if (signature && diagnostics.length === before) {
      producerPrincipals.add(payload.producerPrincipal);
      producerDigests.push(digest);
      payload.invocationIds.forEach((id) => coveredInvocations.add(id));
    }
  }
  const missingInvocations = proposal.provenance.filter((entry) => !coveredInvocations.has(entry.invocationId));
  if (missingInvocations.length) {
    diagnostics.push(diagnostic("MYL2222", "missing-producer-attestation", "Every producing invocation requires a current authorized producer attestation."));
  }

  const retainedAuthorPrincipals = new Set<string>();
  const retainedReferences = proposal.provenance.flatMap((entry) => entry.retainedOrigins);
  for (const origin of retainedReferences) {
    const evidence = inputs.retainedOrigins?.find((entry) =>
      resolutionDigest("proposal", entry.proposal) === origin.proposalDigest);
    if (!evidence || visitedProposals.has(origin.proposalDigest)) {
      diagnostics.push(diagnostic("MYL2222", "missing-producer-attestation",
        "Retained decision origin is missing current trusted proposal/provenance evidence."));
      continue;
    }
    const originDecision = evidence.proposal.decisions.some((decision) => decisionDigestForTrust(decision) === origin.decisionDigest);
    const originInvocation = evidence.proposal.provenance.some((entry) => entry.invocationId === origin.invocationId
      && (entry.outputDecisionDigests.includes(origin.decisionDigest)
        || entry.retainedOrigins.some((retained) => retained.decisionDigest === origin.decisionDigest)));
    if (!originDecision || !originInvocation) {
      diagnostics.push(diagnostic("MYL2222", "invocation-mismatch",
        "Retained origin reference does not match the retained proposal decision and invocation."));
      continue;
    }
    const retained = authorizeResolutionInternal({
      proposal: evidence.proposal,
      producerAttestations: evidence.producerAttestations,
      approvals: [],
      trustPolicy: policy,
      verificationContext: context,
      baselineReceipt: inputs.baselineReceipt,
      currentAuthorityDigest: inputs.currentAuthorityDigest,
      currentInputDigest: undefined,
      retainedOrigins: inputs.retainedOrigins,
    }, new Set(visitedProposals));
    if (!retained.producer.verified) {
      diagnostics.push(diagnostic("MYL2222", "producer-untrusted",
        "Retained origin producer evidence is not authorized under current trust policy."));
    }
    for (const entry of retained.diagnostics) {
      if (!["insufficient-quorum", "slice-4-required"].includes(entry.reason)) diagnostics.push(entry);
    }
    retained.independence.blockedPrincipals.forEach((principal) => retainedAuthorPrincipals.add(principal));
  }

  const baselineAuthorityMatches = baselineVerified
    && inputs.baselineReceipt!.authorityDigest === inputs.currentAuthorityDigest;
  const classification = context.baselineReceiptDigest === null
    ? "bootstrap" as const
    : baselineAuthorityMatches ? "design" as const : "capability-sensitive" as const;
  if (baselineVerified && !baselineAuthorityMatches) {
    diagnostics.push(diagnostic("MYL2226", "authority-changed",
      "Current independently derived authority differs from the protected baseline receipt."));
  }
  const producerVerified = missingInvocations.length === 0
    && producerDigests.length > 0
    && !diagnostics.some((entry) =>
      entry.reason !== "baseline-unverified" && entry.reason !== "authority-changed");
  const sensitive = classification !== "design";
  const approvalResults: ResolutionAuthorization["approvals"] = [];
  const validByPrincipalRole = new Map<string, Set<ApprovalPayloadV1["role"]>>();
  const seenApprovalDigests = new Set<string>();
  const seenAttestationDigests = new Set<string>();
  const blockedApprovers = proposalAuthorPrincipals(proposal, policy);
  retainedAuthorPrincipals.forEach((principal) => blockedApprovers.add(principal));
  for (const envelope of inputs.approvals) {
    const attestation = parseSchema(attestationSchema, envelope);
    if (attestation.payload.type !== "approval/1") continue;
    const attestationDigest = resolutionDigest("attestation", attestation);
    const approvalDigest = resolutionDigest("approval", attestation.payload);
    const payload = attestation.payload;
    const before = diagnostics.length;
    if (seenApprovalDigests.has(approvalDigest) || seenAttestationDigests.has(attestationDigest)) {
      diagnostics.push(diagnostic("MYL2223", "replayed-artifact", "Duplicate approval evidence does not add quorum.", attestationDigest, payload.approverPrincipal));
    }
    seenApprovalDigests.add(approvalDigest);
    seenAttestationDigests.add(attestationDigest);
    checkCommonPayload(payload, proposal.projectId, policy, context, attestationDigest, diagnostics);
    if (payload.proposalDigest !== proposalDigest) {
      diagnostics.push(diagnostic("MYL2223", "wrong-proposal", "Approval names a different proposal.", attestationDigest, payload.approverPrincipal));
    }
    if (payload.decisionSetDigest !== decisionSetDigest) {
      diagnostics.push(diagnostic("MYL2223", "wrong-decision-set", "Approval names a different complete decision set.", attestationDigest, payload.approverPrincipal));
    }
    if (!inputs.currentInputDigest || payload.inputDigest !== inputs.currentInputDigest) {
      diagnostics.push(diagnostic("MYL2223", "wrong-input",
        "Approval does not name the independently reconstructed current build input.", attestationDigest, payload.approverPrincipal));
    }
    if (payload.policyDigest !== proposal.policyDigests.approval) {
      diagnostics.push(diagnostic("MYL2223", "wrong-policy", "Approval names a different approval policy.", attestationDigest, payload.approverPrincipal));
    }
    if (payload.trustEpoch > policy.epoch || payload.trustEpoch < context.minimumEpoch) {
      diagnostics.push(diagnostic("MYL2223", "wrong-epoch", "Approval trust epoch is unavailable or below the protected floor.", attestationDigest, payload.approverPrincipal));
    }
    if (payload.baselineReceiptDigest !== context.baselineReceiptDigest) {
      diagnostics.push(diagnostic("MYL2223", "wrong-policy", "Approval names a different protected baseline receipt.", attestationDigest, payload.approverPrincipal));
    }
    if (payload.reviewedAuthorityDigest !== inputs.currentAuthorityDigest) {
      diagnostics.push(diagnostic("MYL2223", "authority-changed", "Approval names a different current authority snapshot.", attestationDigest, payload.approverPrincipal));
    }
    const created = parseTimestamp(payload.createdAt);
    if (created > evaluationTime) {
      diagnostics.push(diagnostic("MYL2223", "future-signature", "Approval creation time is after the trusted evaluation time.", attestationDigest, payload.approverPrincipal));
    }
    if (payload.expiresAt === null) {
      if (!policy.approvalLifetime.allowNonExpiring) {
        diagnostics.push(diagnostic("MYL2223", "expired-approval", "Non-expiring approvals are forbidden by policy.", attestationDigest, payload.approverPrincipal));
      }
    } else {
      const expires = parseTimestamp(payload.expiresAt);
      if (expires < created || expires < evaluationTime
        || expires - created > policy.approvalLifetime.maxSeconds * 1000) {
        diagnostics.push(diagnostic("MYL2223", "expired-approval", "Approval lifetime is invalid or expired.", attestationDigest, payload.approverPrincipal));
      }
    }
    if (isRevoked(policy.revokedApprovals, "approvalDigest", approvalDigest, evaluationTime)) {
      diagnostics.push(diagnostic("MYL2223", "revoked-approval", "Approval is revoked at the trusted evaluation time.", attestationDigest, payload.approverPrincipal));
    }
    const principal = policy.principals.find((entry) => entry.id === payload.approverPrincipal);
    if (!principal?.roles.includes(payload.role)) {
      diagnostics.push(diagnostic("MYL2223", "wrong-role", "Approval role is not currently assigned to the approver principal.", attestationDigest, payload.approverPrincipal));
    }
    if (principal && !scopeAllows(principal.scopes, proposal, context)) {
      diagnostics.push(diagnostic("MYL2223", "wrong-scope", "Approver principal is outside the repository/project/entry/enforcement scope.", attestationDigest, payload.approverPrincipal));
    }
    if (blockedApprovers.has(payload.approverPrincipal)) {
      diagnostics.push(diagnostic("MYL2223", "producer-as-approver", "Proposal producers, initiating actors, resolver services, and their delegated identities cannot approve this proposal.", attestationDigest, payload.approverPrincipal));
    }
    verifyPrincipalSignatures(attestation, payload.approverPrincipal, policy, context, attestationDigest, diagnostics);
    const valid = diagnostics.length === before;
    approvalResults.push({
      approvalDigest, attestationDigest, principal: payload.approverPrincipal, role: payload.role, valid,
    });
    if (valid) {
      const roles = validByPrincipalRole.get(payload.approverPrincipal) ?? new Set();
      roles.add(payload.role);
      validByPrincipalRole.set(payload.approverPrincipal, roles);
    }
  }

  const humans = new Set(policy.principals.filter((entry) => entry.kind === "human").map((entry) => entry.id));
  const rolePrincipals = (role: ApprovalPayloadV1["role"]) => [...validByPrincipalRole]
    .filter(([principal, roles]) => humans.has(principal) && roles.has(role))
    .map(([principal]) => principalIdentity(policy, principal))
    .filter((principal, index, entries) => entries.indexOf(principal) === index);
  const design = rolePrincipals("design-reviewer");
  const security = rolePrincipals("security-reviewer");
  const release = rolePrincipals("release-reviewer");
  const distinctSensitive = new Set([...security, ...release]).size;
  const required = {
    design: Math.max(1, policy.quorum.design),
    security: sensitive ? Math.max(1, policy.quorum.security) : 0,
    release: sensitive ? Math.max(1, policy.quorum.release) : 0,
    distinctSensitiveHumans: sensitive ? Math.max(2, policy.quorum.distinctSensitiveHumans) : 0,
  };
  const quorumSatisfied = design.length >= required.design
    && security.length >= required.security
    && release.length >= required.release
    && distinctSensitive >= required.distinctSensitiveHumans;
  if (!quorumSatisfied) {
    diagnostics.push(diagnostic("MYL2224", "insufficient-quorum", "Independent approval quorum is not satisfied."));
  }
  diagnostics.sort(compareDiagnostics);
  const trustFailures = diagnostics.some((entry) =>
    !["baseline-unverified", "authority-changed"].includes(entry.reason));
  const authorized = !trustFailures && producerVerified && quorumSatisfied;
  return {
    profile: "myelin-resolution-authorization/1",
    disposition: authorized ? "authorized" : "rejected",
    proposalDigest,
    decisionSetDigest,
    producer: {
      verified: producerVerified,
      principals: [...producerPrincipals].sort(compareUtf8),
      attestationDigests: producerDigests.sort(compareUtf8),
    },
    approvals: approvalResults.sort((a, b) => compareUtf8(a.approvalDigest, b.approvalDigest)),
    quorum: {
      classification, required, satisfied: quorumSatisfied,
      principals: [...validByPrincipalRole.keys()].sort(compareUtf8),
    },
    independence: { blockedPrincipals: [...blockedApprovers].sort(compareUtf8) },
    acceptance: authorized
      ? { ready: false, diagnostic: "MYL2210", reason: "stage-validation-required" }
      : { ready: false, diagnostic: "MYL2210", reason: "trust-rejected" },
    diagnostics,
  };
}

export function verifyTrustTransition(
  priorPolicy: TrustPolicy,
  nextEnvelope: Attestation,
  evaluationTime: string,
): TrustPolicy {
  const prior = validateTrustPolicy(priorPolicy);
  const envelope = parseSchema(attestationSchema, nextEnvelope);
  if (envelope.payload.type !== "trust/1") throw new ArtifactError("/payload/type", "Expected trust transition.", "MYL2225");
  const next = validateTrustPolicy(envelope.payload.policy);
  const evaluation = parseTimestamp(evaluationTime);
  if (evaluation < parseTimestamp(prior.validFrom) || evaluation > parseTimestamp(prior.validUntil)) {
    throw new ArtifactError("/evaluationTime", "Prior trust policy is not valid at the protected evaluation time.", "MYL2225");
  }
  if (evaluation < parseTimestamp(next.validFrom) || evaluation > parseTimestamp(next.validUntil)) {
    throw new ArtifactError("/payload/policy", "Successor trust policy is not valid at the protected evaluation time.", "MYL2225");
  }
  if (next.parentPolicyDigest !== resolutionDigest("trust", prior) || next.epoch <= prior.epoch
    || next.repositoryId !== prior.repositoryId || next.projectId !== prior.projectId) {
    throw new ArtifactError("/payload/policy", "Trust transition does not extend the pinned prior policy.", "MYL2225");
  }
  for (const [field, identity] of [
    ["revokedKeys", "keyId"],
    ["revokedPrincipals", "principal"],
    ["revokedApprovals", "approvalDigest"],
  ] as const) {
    const previousEntries = prior[field] as readonly Record<string, string>[];
    const nextEntries = next[field] as readonly Record<string, string>[];
    for (const revoked of previousEntries) {
      const retained = nextEntries.find((entry) => entry[identity] === revoked[identity]);
      if (!retained || parseTimestamp(retained.effectiveAt) > parseTimestamp(revoked.effectiveAt)) {
        throw new ArtifactError(`/payload/policy/${field}`, "Trust transitions cannot remove or postpone revocation.", "MYL2225");
      }
    }
  }
  const context: VerificationContextV1 = {
    profile: "myelin-verification-context/1",
    evaluationTime,
    trustSnapshotDigest: resolutionDigest("trust", prior),
    minimumEpoch: prior.epoch,
    repositoryId: prior.repositoryId,
    baselineReceiptDigest: null,
    enforcementProfile: "production/1",
  };
  const diagnostics: TrustDiagnostic[] = [];
  const validAdministrators = new Set<string>();
  for (const signature of envelope.signatures) {
    const verified = verifyOneSignature(envelope, signature.keyId, prior, context, diagnostics);
    const principal = verified && prior.principals.find((entry) => entry.id === verified.principal);
    if (principal?.kind === "human" && principal.roles.includes("administrator")
      && trustAdministrationScopeAllows(principal.scopes, prior, context)) {
      validAdministrators.add(principalIdentity(prior, principal.id));
    }
  }
  if (diagnostics.length || validAdministrators.size < prior.quorum.administrators) {
    throw new ArtifactError("/signatures", "Prior-policy administrator quorum did not authorize the trust transition.", "MYL2225");
  }
  return next;
}

export function verifyReceiptAttestation(
  envelopeInput: Attestation,
  policyInput: TrustPolicy,
  contextInput: VerificationContextV1,
): { receipt: VerificationReceipt; principals: string[]; attestationDigest: string } {
  const policy = validateTrustPolicy(policyInput);
  const context = parseSchema(verificationContextSchema, contextInput);
  const envelope = parseSchema(attestationSchema, envelopeInput);
  if (envelope.payload.type !== "receipt/1") {
    throw new ArtifactError("/payload/type", "Expected signed verification receipt.", "MYL2220");
  }
  const receipt = parseSchema(receiptSchema, envelope.payload.receipt);
  if (receipt.repositoryId !== context.repositoryId
    || receipt.projectId !== policy.projectId
    || receipt.trustSnapshotDigest !== context.trustSnapshotDigest
    || receipt.trustEpoch < context.minimumEpoch
    || receipt.trustEpoch > policy.epoch
    || receipt.verificationContextDigest !== resolutionDigest("verification-context", context)
    || receipt.baselineReceiptDigest !== context.baselineReceiptDigest
    || receipt.result !== "verified") {
    throw new ArtifactError("/payload/receipt", "Receipt does not match the protected verification context.", "MYL2226");
  }
  const diagnostics: TrustDiagnostic[] = [];
  const principals = new Set<string>();
  for (const signature of envelope.signatures) {
    const verified = verifyOneSignature(envelope, signature.keyId, policy, context, diagnostics);
    if (!verified) continue;
    const principal = policy.principals.find((entry) => entry.id === verified.principal);
    if (!principal || (!principal.roles.includes("ci") && !principal.roles.includes("release-reviewer"))
      || !principal.scopes.repositories.includes(receipt.repositoryId)
      || !principal.scopes.projects.includes(receipt.projectId)
      || !principal.scopes.enforcementProfiles.includes(context.enforcementProfile)) {
      diagnostics.push(diagnostic("MYL2220", "wrong-role",
        "Receipt signer is not an in-scope trusted CI or release principal.",
        resolutionDigest("attestation", envelope), verified.principal, signature.keyId));
      continue;
    }
    principals.add(principalIdentity(policy, principal.id));
  }
  if (diagnostics.length || principals.size === 0) {
    throw new ArtifactError("/signatures", "No current trusted CI/release signature verifies this receipt.", "MYL2220");
  }
  return {
    receipt,
    principals: [...principals].sort(compareUtf8),
    attestationDigest: resolutionDigest("attestation", envelope),
  };
}

export function createApprovalNote(
  approval: Attestation,
  comment: string | null,
  reason: string | null,
): ApprovalNoteV1 {
  if (approval.payload.type !== "approval/1") throw new ArtifactError("/payload/type", "Expected approval attestation.", "MYL2220");
  return parseSchema(approvalNoteSchema, {
    profile: "myelin-approval-note/1",
    approvalDigest: resolutionDigest("approval", approval.payload),
    comment,
    reason,
  });
}

export function signAttestationWithKey(payload: Attestation["payload"], privateKey: KeyObject): Attestation {
  rejectUnsafeApprovalSigning(payload);
  return signParsedPayloadWithKey(parsePayload(payload), privateKey);
}

export async function signApprovalAttestationWithKey(
  inputs: ApprovalSigningInputs,
  privateKey: KeyObject,
): Promise<ApprovalSigningResult> {
  const prepared = await prepareApprovalPayload(inputs);
  const keyId = keyIdForPublicKey(rawPublicKey(createPublicKey(privateKey)));
  assertApprovalSigningKey(keyId, inputs);
  return {
    attestation: signParsedPayloadWithKey(prepared.payload, privateKey),
    buildInput: prepared.buildInput,
  };
}

function signParsedPayloadWithKey(payload: Attestation["payload"], privateKey: KeyObject): Attestation {
  const parsedPayload = parsePayload(payload);
  const publicKey = createPublicKey(privateKey);
  const raw = rawPublicKey(publicKey);
  const signature = sign(null, attestationBytes(parsedPayload), privateKey);
  return parseSchema(attestationSchema, {
    kind: "myelin-attestation",
    attestationVersion: 1,
    payload: parsedPayload,
    signatures: [{
      keyId: keyIdForPublicKey(raw),
      algorithm: "ed25519",
      signature: signature.toString("base64url"),
    }],
  });
}

export async function loadPrivateSigningKey(file: string): Promise<KeyObject> {
  const handle = await open(file, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW);
  try {
    const metadata = await handle.stat();
    if (!metadata.isFile()) throw new ArtifactError("", "Signing key path is not a regular file.", "MYL2220");
    if (metadata.size > 65536) throw new ArtifactError("", "Signing key file exceeds the 64 KiB input limit.", "MYL2220");
    if ((metadata.mode & 0o077) !== 0) {
      throw new ArtifactError("", "Signing key file permissions must not grant group or other access.", "MYL2220");
    }
    return parsePrivateKey(await handle.readFile());
  } finally {
    await handle.close();
  }
}

export function parsePrivateKey(bytes: Uint8Array): KeyObject {
  if (bytes.byteLength > 65536) {
    throw new ArtifactError("", "Signing key input exceeds the 64 KiB limit.", "MYL2220");
  }
  try {
    const text = Buffer.from(bytes).toString("utf8");
    const key = text.includes("BEGIN") ? createPrivateKey(text) : createPrivateKey({
      key: Buffer.from(bytes), format: "der", type: "pkcs8",
    });
    rawPublicKey(createPublicKey(key));
    return key;
  } catch {
    throw new ArtifactError("", "Expected an Ed25519 PKCS#8 private key.", "MYL2220");
  }
}

export async function signAttestationWithAgent(
  payload: Attestation["payload"],
  executable: string,
  expectedKeyId: string,
  publicKey: string,
): Promise<Attestation> {
  rejectUnsafeApprovalSigning(payload);
  return signParsedPayloadWithAgent(parsePayload(payload), executable, expectedKeyId, publicKey);
}

export async function signApprovalAttestationWithAgent(
  inputs: ApprovalSigningInputs,
  executable: string,
  expectedKeyId: string,
  publicKey: string,
): Promise<ApprovalSigningResult> {
  const prepared = await prepareApprovalPayload(inputs);
  assertApprovalSigningKey(expectedKeyId, inputs);
  return {
    attestation: await signParsedPayloadWithAgent(prepared.payload, executable, expectedKeyId, publicKey),
    buildInput: prepared.buildInput,
  };
}

async function signParsedPayloadWithAgent(
  parsedPayload: Attestation["payload"],
  executable: string,
  expectedKeyId: string,
  publicKey: string,
): Promise<Attestation> {
  const bytes = attestationBytes(parsedPayload);
  const signature = await new Promise<string>((resolve, reject) => {
    const child = spawn(executable, [], { stdio: ["pipe", "pipe", "pipe"], shell: false });
    const chunks: Buffer[] = [];
    let outputBytes = 0;
    let errorBytes = 0;
    let settled = false;
    let timer: NodeJS.Timeout;
    const finish = (action: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      action();
    };
    timer = setTimeout(() => {
      child.kill("SIGKILL");
      finish(() => reject(new ArtifactError("", "External signer exceeded the 30 second time limit.", "MYL2220")));
    }, 30000);
    timer.unref();
    child.stdout.on("data", (chunk: Buffer) => {
      outputBytes += chunk.length;
      if (outputBytes > 4096) {
        child.kill("SIGKILL");
        finish(() => reject(new ArtifactError("", "External signer output exceeds the 4 KiB limit.", "MYL2220")));
        return;
      }
      chunks.push(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      errorBytes += chunk.length;
      if (errorBytes > 16384) {
        child.kill("SIGKILL");
        finish(() => reject(new ArtifactError("", "External signer diagnostic output exceeds the 16 KiB limit.", "MYL2220")));
      }
    });
    child.once("error", (error) => finish(() => reject(error)));
    child.once("close", (code) => finish(() => code === 0
      ? resolve(Buffer.concat(chunks).toString("utf8").trim())
      : reject(new ArtifactError("", `External signer exited with status ${code ?? "unknown"}.`, "MYL2220"))));
    child.stdin.end(bytes);
  });
  const envelope = parseSchema(attestationSchema, {
    kind: "myelin-attestation", attestationVersion: 1, payload: parsedPayload,
    signatures: [{ keyId: expectedKeyId, algorithm: "ed25519", signature }],
  });
  const raw = decodePublicKey(publicKey, "/publicKey");
  if (keyIdForPublicKey(raw) !== expectedKeyId
    || !verify(null, bytes, publicKeyFromRaw(raw), Buffer.from(signature, "base64url"))) {
    throw new ArtifactError("/signature", "External signer returned an invalid signature.", "MYL2220");
  }

  return envelope;
}

export interface ApprovalSigningInputs {
  proposal: ResolutionProposalV2;
  project: MyelinProject;
  config: MyelinConfig;
  root: string;
  resolver: ResolverImplementationIdentity;
  repositoryId: string;
  targetId?: string;
  trustPolicy: TrustPolicy;
  verificationContext: VerificationContextV1;
  approverPrincipal: string;
  role: ApprovalPayloadV1["role"];
  createdAt: string;
  expiresAt: string | null;
}

export interface ApprovalSigningResult {
  attestation: Attestation;
  buildInput: BuildInputV2;
}

async function prepareApprovalPayload(
  inputs: ApprovalSigningInputs,
): Promise<{ payload: ApprovalPayloadV1; buildInput: BuildInputV2 }> {
  const { proposal, trustPolicy, verificationContext } = inputs;
  const resolver = await reconstructConfiguredResolutionResolverIdentity(
    inputs.config,
    inputs.root,
    proposal,
  );
  const snapshot = await verifyProposalContext(
    proposal,
    inputs.project,
    inputs.config,
    inputs.root,
    resolver,
  );
  const buildInput = createApprovalBuildInput(
    proposal,
    inputs.project,
    inputs.config,
    inputs.repositoryId,
    snapshot,
    inputs.targetId,
  );
  const proposalDigest = resolutionDigest("proposal", proposal);
  const principal = trustPolicy.principals.find((entry) => entry.id === inputs.approverPrincipal);
  if (buildInput.projectId !== proposal.projectId
    || buildInput.repositoryId !== trustPolicy.repositoryId
    || buildInput.proposalDigest !== proposalDigest
    || buildInput.decisionSetDigest !== resolutionDigest("decisions", proposal.decisions)
    || buildInput.sourceGraphDigest !== resolutionDigest("source-graph", proposal.sourceGraph)
    || buildInput.toolchainDigest !== resolutionDigest("toolchain", proposal.toolchain)
    || buildInput.policyDigests.approval !== proposal.policyDigests.approval
    || trustPolicy.projectId !== proposal.projectId
    || verificationContext.repositoryId !== trustPolicy.repositoryId
    || verificationContext.trustSnapshotDigest !== resolutionDigest("trust", trustPolicy)
    || trustPolicy.epoch < verificationContext.minimumEpoch) {
    throw new ArtifactError("/payload", "Approval inputs do not match the reconstructed proposal and protected trust boundary.", "MYL2223");
  }
  if (principal?.kind !== "human" || !principal.roles.includes(inputs.role)
    || !scopeAllows(principal.scopes, proposal, verificationContext)) {
    throw new ArtifactError("/approverPrincipal",
      "Approver must be a currently trusted human with the requested role and exact repository/project/entry scope.",
      "MYL2223");
  }
  if (proposalAuthorPrincipals(proposal, trustPolicy).has(inputs.approverPrincipal)) {
    throw new ArtifactError("/approverPrincipal",
      "Proposal producers, initiating actors, resolver services, harness services, and delegated identities cannot sign approval.",
      "MYL2223");
  }
  const created = parseTimestamp(inputs.createdAt);
  const evaluation = parseTimestamp(verificationContext.evaluationTime);
  if (created > evaluation) {
    throw new ArtifactError("/createdAt", "Approval creation time cannot be after the protected evaluation time.", "MYL2223");
  }
  if (inputs.expiresAt === null) {
    if (!trustPolicy.approvalLifetime.allowNonExpiring) {
      throw new ArtifactError("/expiresAt", "Current trust policy requires approval expiration.", "MYL2223");
    }
  } else {
    const expires = parseTimestamp(inputs.expiresAt);
    if (expires < evaluation || expires < created
      || expires - created > trustPolicy.approvalLifetime.maxSeconds * 1000) {
      throw new ArtifactError("/expiresAt", "Approval expiration is invalid under the protected trust policy.", "MYL2223");
    }
  }
  const payload = parseSchema(approvalPayloadSchema, {
    type: "approval/1",
    projectId: proposal.projectId,
    repositoryId: trustPolicy.repositoryId,
    proposalDigest,
    decisionSetDigest: buildInput.decisionSetDigest,
    inputDigest: resolutionDigest("build-input", buildInput),
    policyDigest: proposal.policyDigests.approval,
    trustEpoch: trustPolicy.epoch,
    baselineReceiptDigest: verificationContext.baselineReceiptDigest,
    reviewedAuthorityDigest: buildInput.authorityDigest,
    approverPrincipal: inputs.approverPrincipal,
    role: inputs.role,
    createdAt: inputs.createdAt,
    expiresAt: inputs.expiresAt,
  });
  return { payload, buildInput };
}

function assertApprovalSigningKey(keyId: string, inputs: ApprovalSigningInputs): void {
  const key = inputs.trustPolicy.keys.find((entry) => entry.keyId === keyId);
  const created = parseTimestamp(inputs.createdAt);
  const evaluation = parseTimestamp(inputs.verificationContext.evaluationTime);
  if (!key || key.principal !== inputs.approverPrincipal
    || isRevoked(inputs.trustPolicy.revokedKeys, "keyId", keyId, evaluation)
    || isRevoked(inputs.trustPolicy.revokedPrincipals, "principal", inputs.approverPrincipal, evaluation)
    || created < parseTimestamp(key.validFrom) || created > parseTimestamp(key.validUntil)
    || evaluation < parseTimestamp(key.validFrom) || evaluation > parseTimestamp(key.validUntil)) {
    throw new ArtifactError("/signatures",
      "Selected signing key is not a current trusted key for the declared approver.",
      "MYL2223");
  }
}

function rejectUnsafeApprovalSigning(payload: Attestation["payload"]): void {
  if (payload.type === "approval/1") {
    throw new ArtifactError("/payload/type",
      "Approval signing requires slice 4 to independently recompute exact input, output, preview, authority, source, context, toolchain and policy identities.",
      "MYL2229");
  }
}

export async function readAttestation(file: string): Promise<Attestation> {
  return parseSchema(attestationSchema, parseStrictJson(await readFile(file)));
}

export async function readTrustPolicySnapshot(file: string): Promise<TrustPolicy> {
  const value = parseStrictJson(await readFile(file));
  try {
    return validateTrustPolicy(parseSchema(trustPolicySchema, value));
  } catch (policyError) {
    try {
      const envelope = parseSchema(attestationSchema, value);
      if (envelope.payload.type !== "trust/1") throw policyError;
      return validateTrustPolicy(envelope.payload.policy);
    } catch {
      throw policyError;
    }
  }
}

export async function readVerificationContext(file: string): Promise<VerificationContextV1> {
  return parseSchema(verificationContextSchema, parseStrictJson(await readFile(file)));
}

export async function readVerificationReceipt(file: string): Promise<VerificationReceipt> {
  return parseSchema(receiptSchema, parseStrictJson(await readFile(file)));
}

export function createProducerPayload(
  proposal: ResolutionProposalV2,
  repositoryId: string,
  producerPrincipal: string,
  initiatingActor: string,
  createdAt: string,
): ProducerPayloadV1 {
  return parseSchema(producerPayloadSchema, {
    type: "proposal/1",
    projectId: proposal.projectId,
    repositoryId,
    proposalDigest: resolutionDigest("proposal", proposal),
    producerPrincipal,
    initiatingActor,
    invocationIds: proposal.provenance.map((entry) => entry.invocationId),
    policyDigest: proposal.policyDigests.resolution,
    createdAt,
  });
}

function parsePayload(payload: Attestation["payload"]): Attestation["payload"] {
  if (payload.type === "proposal/1") return parseSchema(producerPayloadSchema, payload);
  if (payload.type === "approval/1") return parseSchema(approvalPayloadSchema, payload);
  return parseSchema(attestationSchema, {
    kind: "myelin-attestation", attestationVersion: 1, payload, signatures: [],
  }).payload;
}

function verifyPrincipalSignatures(
  envelope: Attestation,
  declaredPrincipal: string,
  policy: TrustPolicy,
  context: VerificationContextV1,
  attestationDigest: string,
  diagnostics: TrustDiagnostic[],
): VerifiedSignature | undefined {
  let valid: VerifiedSignature | undefined;
  for (const signature of envelope.signatures) {
    const verified = verifyOneSignature(envelope, signature.keyId, policy, context, diagnostics, attestationDigest);
    if (!verified) continue;
    if (verified.principal !== declaredPrincipal) {
      diagnostics.push(diagnostic("MYL2220", "untrusted-key", "Signature key maps to a different principal.", attestationDigest, declaredPrincipal, signature.keyId));
      continue;
    }
    valid = verified;
  }
  if (!valid) diagnostics.push(diagnostic("MYL2220", "invalid-signature", "No current trusted signature verifies the declared principal.", attestationDigest, declaredPrincipal));
  return valid;
}

function verifyOneSignature(
  envelope: Attestation,
  keyId: string,
  policy: TrustPolicy,
  context: VerificationContextV1,
  diagnostics: TrustDiagnostic[],
  attestationDigest = resolutionDigest("attestation", envelope),
): VerifiedSignature | undefined {
  const signature = envelope.signatures.find((entry) => entry.keyId === keyId);
  const key = policy.keys.find((entry) => entry.keyId === keyId);
  if (!signature || !key) {
    diagnostics.push(diagnostic("MYL2220", "unknown-key", "Signature key is not present in the pinned trust policy.", attestationDigest, null, keyId));
    return undefined;
  }
  const evaluation = parseTimestamp(context.evaluationTime);
  const createdAt = envelope.payload.type === "trust/1" ? parseTimestamp(envelope.payload.policy.validFrom)
    : envelope.payload.type === "receipt/1" ? parseTimestamp(envelope.payload.receipt.verifiedAt)
      : parseTimestamp(envelope.payload.createdAt);
  if (isRevoked(policy.revokedKeys, "keyId", keyId, evaluation)) {
    diagnostics.push(diagnostic("MYL2220", "revoked-key", "Signature key is revoked at the trusted evaluation time.", attestationDigest, key.principal, keyId));
    return undefined;
  }
  if (isRevoked(policy.revokedPrincipals, "principal", key.principal, evaluation)) {
    diagnostics.push(diagnostic("MYL2220", "revoked-principal", "Signing principal is revoked at the trusted evaluation time.", attestationDigest, key.principal, keyId));
    return undefined;
  }
  if (createdAt > evaluation) {
    diagnostics.push(diagnostic("MYL2220", "future-signature", "Attestation creation time is after the trusted evaluation time.", attestationDigest, key.principal, keyId));
    return undefined;
  }
  if (createdAt < parseTimestamp(key.validFrom) || createdAt > parseTimestamp(key.validUntil)
    || evaluation < parseTimestamp(key.validFrom) || evaluation > parseTimestamp(key.validUntil)) {
    diagnostics.push(diagnostic("MYL2220", "expired-key", "Signing and evaluation times must both be inside key validity.", attestationDigest, key.principal, keyId));
    return undefined;
  }
  let publicKey: KeyObject;
  try {
    publicKey = publicKeyFromRaw(decodePublicKey(key.publicKey, "/keys/publicKey"));
  } catch {
    diagnostics.push(diagnostic("MYL2220", "malformed-key", "Trusted public key is malformed.", attestationDigest, key.principal, keyId));
    return undefined;
  }
  const signatureBytes = Buffer.from(signature.signature, "base64url");
  if (signatureBytes.length !== 64 || !verify(null, attestationBytes(envelope.payload), publicKey, signatureBytes)) {
    diagnostics.push(diagnostic("MYL2220", "invalid-signature", "Ed25519 signature does not verify the domain-separated canonical payload.", attestationDigest, key.principal, keyId));
    return undefined;
  }
  return { keyId, principal: key.principal };
}

function checkCommonPayload(
  payload: ProducerPayloadV1 | ApprovalPayloadV1,
  projectId: string,
  policy: TrustPolicy,
  context: VerificationContextV1,
  digest: string,
  diagnostics: TrustDiagnostic[],
): void {
  const principal = payload.type === "proposal/1" ? payload.producerPrincipal : payload.approverPrincipal;
  if (payload.projectId !== projectId || payload.projectId !== policy.projectId) {
    diagnostics.push(diagnostic("MYL2221", "wrong-project", "Attestation project does not match proposal and trust policy.", digest, principal));
  }
  if (payload.repositoryId !== policy.repositoryId || payload.repositoryId !== context.repositoryId) {
    diagnostics.push(diagnostic("MYL2221", "wrong-repository", "Attestation repository does not match the pinned verification boundary.", digest, principal));
  }
}

function scopeAllows(
  scopes: TrustPolicy["principals"][number]["scopes"],
  proposal: ResolutionProposalV2,
  context: VerificationContextV1,
): boolean {
  return scopes.repositories.includes(context.repositoryId)
    && scopes.projects.includes(proposal.projectId)
    && scopes.entries.includes(proposal.entry)
    && scopes.enforcementProfiles.includes(context.enforcementProfile);
}

function trustAdministrationScopeAllows(
  scopes: TrustPolicy["principals"][number]["scopes"],
  policy: TrustPolicy,
  context: VerificationContextV1,
): boolean {
  return scopes.repositories.includes(policy.repositoryId)
    && scopes.projects.includes(policy.projectId)
    && scopes.enforcementProfiles.includes(context.enforcementProfile);
}

function principalIdentity(policy: TrustPolicy, principalId: string): string {
  const principals = new Map(policy.principals.map((principal) => [principal.id, principal]));
  let current = principals.get(principalId);
  while (current && current.delegatedBy !== null) {
    current = principals.get(current.delegatedBy);
  }
  return current?.id ?? principalId;
}

function proposalAuthorPrincipals(proposal: ResolutionProposalV2, policy: TrustPolicy): Set<string> {
  const blocked = new Set(proposal.provenance.flatMap((entry) => [
    entry.producerPrincipal,
    entry.initiatingActor,
    entry.harness.id,
    entry.resolverAdapter.id,
  ]));
  let changed = true;
  while (changed) {
    changed = false;
    for (const principal of policy.principals) {
      if (blocked.has(principal.id) && principal.delegatedBy !== null && !blocked.has(principal.delegatedBy)) {
        blocked.add(principal.delegatedBy);
        changed = true;
      }
      if (principal.delegatedBy !== null && blocked.has(principal.delegatedBy) && !blocked.has(principal.id)) {
        blocked.add(principal.id);
        changed = true;
      }
    }
  }
  return blocked;
}

function isRevoked<T extends Record<string, string>>(
  entries: readonly T[],
  field: keyof T,
  value: string,
  evaluationTime: number,
): boolean {
  return entries.some((entry) => entry[field] === value && parseTimestamp(entry.effectiveAt) <= evaluationTime);
}

function decodePublicKey(value: string, pointer: string): Buffer {
  const raw = Buffer.from(value, "base64url");
  if (raw.length !== 32 || raw.toString("base64url") !== value) {
    throw new ArtifactError(pointer, "Malformed unpadded base64url Ed25519 public key.", "MYL2220");
  }
  return raw;
}

function diagnostic(
  code: string,
  reason: TrustDiagnosticReason,
  message: string,
  attestationDigest: string | null = null,
  principal: string | null = null,
  keyId: string | null = null,
): TrustDiagnostic {
  return { code, reason, message, attestationDigest, principal, keyId };
}

function compareDiagnostics(left: TrustDiagnostic, right: TrustDiagnostic): number {
  return compareUtf8(left.code, right.code)
    || compareUtf8(left.reason, right.reason)
    || compareUtf8(left.attestationDigest ?? "", right.attestationDigest ?? "")
    || compareUtf8(left.principal ?? "", right.principal ?? "")
    || compareUtf8(left.keyId ?? "", right.keyId ?? "");
}

function decisionDigestForTrust(
  decision: ResolutionProposalV2["decisions"][number],
): string {
  const { rationale: _rationale, lineage: _lineage, ...binding } = decision;
  return resolutionDigest("decision", binding);
}

function parseTimestamp(value: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/u.exec(value);
  if (!match) throw new ArtifactError("", "Malformed UTC RFC 3339 timestamp.", "MYL2220");
  const parts = match.slice(1, 7).map(Number);
  const milliseconds = Number((match[7] ?? "").padEnd(3, "0"));
  const time = Date.UTC(parts[0]!, parts[1]! - 1, parts[2]!, parts[3]!, parts[4]!, parts[5]!, milliseconds);
  const date = new Date(time);
  if (date.getUTCFullYear() !== parts[0]
    || date.getUTCMonth() + 1 !== parts[1]
    || date.getUTCDate() !== parts[2]
    || date.getUTCHours() !== parts[3]
    || date.getUTCMinutes() !== parts[4]
    || date.getUTCSeconds() !== parts[5]
    || date.getUTCMilliseconds() !== milliseconds) {
    throw new ArtifactError("", "Invalid UTC calendar timestamp.", "MYL2220");
  }
  return time;
}
