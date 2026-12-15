import assert from "node:assert/strict";
import { createHash, createPrivateKey, createPublicKey, type KeyObject } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  acceptResolutionV2,
  attestationBytes,
  canonicalJson,
  createApprovalBuildInput,
  createProducerPayload,
  generateResolutionProposalV2,
  inspectResolution,
  keyIdForPublicKey,
  loadProject,
  MockResolverV2,
  rawPublicKey,
  resolutionDigest,
  signAttestationWithKey,
  verifyProposalContext,
  type ApprovalPayloadV1,
  type Attestation,
  type MyelinConfig,
  type ResolutionProposalV2,
  type TrustPolicy,
  type VerificationContextV1,
  type VerificationReceipt,
} from "../src/index.js";
import { sign } from "node:crypto";
import { slice2Config, slice2Source } from "./conformance/resolution-v2-slice2-fixture.js";
import { resolutionFixtures } from "./conformance/resolution-v2-fixture.js";

interface FixtureKey {
  principal: string;
  key: KeyObject;
  keyId: string;
  publicKey: string;
}

interface AcceptanceFixture {
  root: string;
  config: MyelinConfig;
  project: Awaited<ReturnType<typeof loadProject>>;
  proposal: ResolutionProposalV2;
  policy: TrustPolicy;
  context: VerificationContextV1;
  baseline: VerificationReceipt;
}

const createdAt = "2026-01-01T00:01:00Z";
const evaluationTime = "2026-01-01T00:02:00Z";
const validFrom = "2025-12-01T00:00:00Z";
const validUntil = "2027-01-01T00:00:00Z";
const acceptanceSource = slice2Source.replace('heading title "Hello"', 'heading title "Hello" level 1');

function fixtureKey(principal: string): FixtureKey {
  const seed = createHash("sha256").update(`myelin acceptance test key: ${principal}`).digest();
  const key = createPrivateKey({
    key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]),
    format: "der",
    type: "pkcs8",
  });
  const raw = rawPublicKey(createPublicKey(key));
  return { principal, key, keyId: keyIdForPublicKey(raw), publicKey: raw.toString("base64url") };
}

const producer = fixtureKey("acceptance-producer");
const design = fixtureKey("acceptance-design");

async function createFixture(
  configure?: (config: MyelinConfig) => void,
): Promise<AcceptanceFixture> {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-v2-acceptance-"));
  const config = slice2Config();
  configure?.(config);
  await writeFile(path.join(root, "app.myl"), acceptanceSource);
  const project = await loadProject("app.myl", root, "0.5");
  const proposal = await generateResolutionProposalV2(project, config, new MockResolverV2(), {
    projectRoot: root,
    producerPrincipal: producer.principal,
    initiatingActor: "acceptance-author",
    timestamps: { startedAt: "2026-01-01T00:00:00Z", endedAt: "2026-01-01T00:00:01Z" },
  });
  const scope = {
    repositories: ["acceptance-repository"],
    projects: [proposal.projectId],
    entries: [proposal.entry],
    enforcementProfiles: ["production/1" as const],
  };
  const policy: TrustPolicy = {
    profile: "myelin-trust-policy/1",
    repositoryId: "acceptance-repository",
    projectId: proposal.projectId,
    epoch: 3,
    parentPolicyDigest: null,
    validFrom,
    validUntil,
    allowedAlgorithms: ["ed25519"],
    allowedAttestationVersions: [1],
    keys: [producer, design].map((entry) => ({
      keyId: entry.keyId,
      algorithm: "ed25519" as const,
      publicKey: entry.publicKey,
      principal: entry.principal,
      validFrom,
      validUntil,
    })).sort((a, b) => a.keyId.localeCompare(b.keyId)),
    principals: [
      { id: producer.principal, kind: "service" as const, roles: ["producer" as const], delegatedBy: null, scopes: scope },
      { id: design.principal, kind: "human" as const, roles: ["design-reviewer" as const], delegatedBy: null, scopes: scope },
    ].sort((a, b) => a.id.localeCompare(b.id)),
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
  const snapshot = await verifyProposalContext(proposal, project, config, root, new MockResolverV2());
  const input = createApprovalBuildInput(proposal, project, config, policy.repositoryId, snapshot, "web");
  const baseline: VerificationReceipt = {
    ...resolutionFixtures().receipt,
    repositoryId: policy.repositoryId,
    projectId: proposal.projectId,
    proposalDigest: resolutionDigest("proposal", proposal),
    inputDigest: resolutionDigest("build-input", input),
    trustSnapshotDigest: resolutionDigest("trust", policy),
    trustEpoch: policy.epoch,
    authorityDigest: input.authorityDigest,
    verifiedAt: "2026-01-01T00:01:30Z",
    result: "verified",
  };
  const context: VerificationContextV1 = {
    profile: "myelin-verification-context/1",
    evaluationTime,
    trustSnapshotDigest: resolutionDigest("trust", policy),
    minimumEpoch: policy.epoch,
    repositoryId: policy.repositoryId,
    baselineReceiptDigest: resolutionDigest("receipt", baseline),
    enforcementProfile: "production/1",
  };
  const producerEnvelope = signAttestationWithKey(createProducerPayload(
    proposal,
    policy.repositoryId,
    producer.principal,
    "acceptance-author",
    "2026-01-01T00:00:02Z",
  ), producer.key);
  const approvalPayload: ApprovalPayloadV1 = {
    type: "approval/1",
    projectId: proposal.projectId,
    repositoryId: policy.repositoryId,
    proposalDigest: resolutionDigest("proposal", proposal),
    decisionSetDigest: input.decisionSetDigest,
    inputDigest: resolutionDigest("build-input", input),
    policyDigest: proposal.policyDigests.approval,
    trustEpoch: policy.epoch,
    baselineReceiptDigest: context.baselineReceiptDigest,
    reviewedAuthorityDigest: input.authorityDigest,
    approverPrincipal: design.principal,
    role: "design-reviewer",
    createdAt,
    expiresAt: "2026-01-01T12:01:00Z",
  };
  const approval: Attestation = {
    kind: "myelin-attestation",
    attestationVersion: 1,
    payload: approvalPayload,
    signatures: [{
      keyId: design.keyId,
      algorithm: "ed25519",
      signature: sign(null, attestationBytes(approvalPayload), design.key).toString("base64url"),
    }],
  };
  await Promise.all([
    writeFile(path.join(root, "proposal.json"), canonicalJson(proposal)),
    writeFile(path.join(root, "producer.json"), canonicalJson(producerEnvelope)),
    writeFile(path.join(root, "approval.json"), canonicalJson(approval)),
  ]);
  config.resolution.trust = {
    producerAttestations: ["producer.json"],
    approvals: ["approval.json"],
  };
  return { root, config, project, proposal, policy, context, baseline };
}

function acceptanceOptions(fixture: AcceptanceFixture, stage: "preview" | "materialization" | "build") {
  return {
    proposal: fixture.proposal,
    proposalFile: "proposal.json",
    project: fixture.project,
    config: fixture.config,
    root: fixture.root,
    resolver: new MockResolverV2(),
    protectedVerification: {
      trustPolicy: fixture.policy,
      verificationContext: fixture.context,
      baselineReceipt: fixture.baseline,
    },
    stage,
  } as const;
}

test("exact preview, materialization, and build share deterministic bindings and inventories", async () => {
  const fixture = await createFixture();
  try {
    const preview = await acceptResolutionV2(acceptanceOptions(fixture, "preview"));
    const materialized = await acceptResolutionV2(acceptanceOptions(fixture, "materialization"));
    const built = await acceptResolutionV2(acceptanceOptions(fixture, "build"));
    const previewTarget = preview.targets[0]!;
    const materializedTarget = materialized.targets[0]!;
    const builtTarget = built.targets[0]!;
    assert.equal(previewTarget.inputDigest, materializedTarget.inputDigest);
    assert.equal(previewTarget.inputDigest, builtTarget.inputDigest);
    assert.equal(previewTarget.outputDigest, builtTarget.outputDigest);
    assert.equal(previewTarget.previewDigest, builtTarget.previewDigest);
    assert.equal(previewTarget.materializationDigest, builtTarget.materializationDigest);
    assert.deepEqual(previewTarget.inventory, [...previewTarget.inventory].sort((a, b) => a.path.localeCompare(b.path)));
    assert.ok(previewTarget.inventory.every((entry) => entry.mode === 0o644 && entry.mediaType.length > 0));
    const binding = JSON.parse(await readFile(path.join(fixture.root, "dist", "myelin.resolution.json"), "utf8"));
    assert.equal(binding.inputDigest, builtTarget.inputDigest);
    assert.equal(binding.materializationDigest, builtTarget.materializationDigest);
    assert.equal((await lstat(path.join(fixture.root, "dist", "index.html"))).isFile(), true);
    assert.deepEqual(previewTarget.receipt.stage, "preview");
    assert.deepEqual(materializedTarget.receipt.stage, "materialization");
    assert.deepEqual(builtTarget.receipt.stage, "build");
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("source, target, output, package lock, and revocation mutations invalidate exact approval", async () => {
  for (const mutation of ["source", "target", "output", "package-lock", "revocation"] as const) {
    const fixture = await createFixture();
    try {
      if (mutation === "source") {
        await writeFile(path.join(fixture.root, "app.myl"), acceptanceSource.replace("Hello", "Changed"));
        fixture.project = await loadProject("app.myl", fixture.root, "0.5");
      } else if (mutation === "target") {
        fixture.config.targets![0] = { ...fixture.config.targets![0]!, script: "classic" };
      } else if (mutation === "output") {
        fixture.config.targets![0] = { ...fixture.config.targets![0]!, outDir: ".github" };
      } else if (mutation === "package-lock") {
        await writeFile(path.join(fixture.root, "package-lock.json"), '{"lockfileVersion":3,"packages":{"":{"name":"changed"}}}');
      } else {
        fixture.policy = {
          ...fixture.policy,
          revokedApprovals: [{
            approvalDigest: resolutionDigest("approval",
              JSON.parse(await readFile(path.join(fixture.root, "approval.json"), "utf8")).payload),
            effectiveAt: "2026-01-01T00:01:30Z",
          }],
        };
        fixture.context = {
          ...fixture.context,
          trustSnapshotDigest: resolutionDigest("trust", fixture.policy),
        };
      }
      await assert.rejects(() => acceptResolutionV2(acceptanceOptions(fixture, "preview")));
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  }
});

test("publication reloads stale source and configuration before writing", async () => {
  for (const mutation of ["source", "config"] as const) {
    const fixture = await createFixture();
    try {
      const configFile = path.join(fixture.root, "myelin.config.json");
      await writeFile(configFile, JSON.stringify(fixture.config));
      if (mutation === "source") {
        await writeFile(path.join(fixture.root, "app.myl"), acceptanceSource.replace("Hello", "Changed"));
      } else {
        const changed = structuredClone(fixture.config);
        changed.targets![0] = { ...changed.targets![0]!, script: "classic" };
        await writeFile(configFile, JSON.stringify(changed));
      }
      await assert.rejects(() => acceptResolutionV2({
        ...acceptanceOptions(fixture, "build"),
        configFile: "myelin.config.json",
      }), /changed during generation|Digest mismatch|context differs/u);
      await assert.rejects(readFile(path.join(fixture.root, "dist", "index.html")), { code: "ENOENT" });
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  }
});

test("caller mutations after acceptance starts cannot change generated source or destination", async () => {
  const fixture = await createFixture();
  try {
    const acceptance = acceptResolutionV2(acceptanceOptions(fixture, "build"));
    queueMicrotask(() => {
      const heading = fixture.project.entry.structure[0]?.children[0];
      if (heading?.nodeKind === "element") heading.content = "Injected after approval";
      fixture.config.targets![0] = {
        ...fixture.config.targets![0]!,
        outDir: "redirected-output",
      };
    });
    const built = await acceptance;
    assert.equal(path.basename(built.targets[0]!.outputDirectory), "dist");
    const application = await readFile(path.join(fixture.root, "dist", "app.js"), "utf8");
    assert.match(application, /Hello/u);
    assert.doesNotMatch(application, /Injected after approval/u);
    await assert.rejects(readFile(path.join(fixture.root, "redirected-output", "index.html")), { code: "ENOENT" });
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("unpinned deterministic stage receipts cannot assert persistent build status", async () => {
  const fixture = await createFixture();
  try {
    const preview = await acceptResolutionV2(acceptanceOptions(fixture, "preview"));
    const forged = { ...preview.targets[0]!.receipt, stage: "build" as const };
    await mkdir(path.join(fixture.root, "receipts"));
    await writeFile(path.join(fixture.root, "receipts", "forged.json"), canonicalJson(forged));
    const inspection = await inspectResolution(
      "app.myl",
      fixture.config,
      fixture.root,
      "proposal.json",
      {
        trustPolicy: fixture.policy,
        verificationContext: fixture.context,
        baselineReceipt: fixture.baseline,
      },
    );
    assert.equal(inspection.stages.approved, true);
    assert.equal(inspection.stages.buildable, true);
    assert.equal(inspection.stages.built, false);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("output traversal, source overwrite, symlinks, and target aliasing fail before publication", async () => {
  const cases: Array<(fixture: AcceptanceFixture) => Promise<void> | void> = [
    (fixture) => { fixture.config.targets![0] = { ...fixture.config.targets![0]!, outDir: "../escape" }; },
    (fixture) => { fixture.config.targets![0] = { ...fixture.config.targets![0]!, outDir: "." }; },
    async (fixture) => {
      await symlink(path.join(fixture.root, "outside"), path.join(fixture.root, "linked-output"));
      fixture.config.targets![0] = { ...fixture.config.targets![0]!, outDir: "linked-output" };
    },
    (fixture) => {
      fixture.config.targets = [
        { ...fixture.config.targets![0]!, id: "one", outDir: "dist" },
        { ...fixture.config.targets![0]!, id: "two", outDir: "dist/nested" },
      ];
    },
  ];
  for (const mutate of cases) {
    const fixture = await createFixture();
    try {
      await mutate(fixture);
      await assert.rejects(() => acceptResolutionV2(acceptanceOptions(fixture, "build")));
      assert.equal(await readFile(path.join(fixture.root, "app.myl"), "utf8"), acceptanceSource);
    } finally {
      await rm(fixture.root, { recursive: true, force: true });
    }
  }
});

test("an approval copied to another target cannot authorize preview or build", async () => {
  const fixture = await createFixture((config) => {
    config.targets = [
      { id: "web", type: "vanilla", outDir: "dist-web", styling: "css-files", script: "module" },
      { id: "inline", type: "vanilla", outDir: "dist-inline", styling: "inline", script: "module" },
    ];
  });
  try {
    await assert.rejects(() => acceptResolutionV2({
      ...acceptanceOptions(fixture, "preview"),
      targetIds: ["inline"],
    }), /not approved|quorum/u);
    await assert.rejects(readFile(path.join(fixture.root, "dist-inline", "index.html")), { code: "ENOENT" });
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});
