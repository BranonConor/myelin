import { array, boolean, type Infer, literal, nullable, number, object, schemaDocument, set, text, uint, union } from "./schema.js";
import { resolutionDigest } from "./canonical.js";

export const digestSchema = text("^sha256:[0-9a-f]{64}$", 71);
export const uuidSchema = text("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", 36);
export const authoredIdSchema = text("^[A-Za-z][A-Za-z0-9_-]{0,63}$", 64);
export const pathSchema = text("^(?!/)(?!.*\\\\)(?!.*(?:^|/)(?:\\.|\\.\\.)(?:/|$))(?!.*//)(?!.*[\\u0000-\\u001f:])[^/]+(?:/[^/]+)*$", 4096);
const name = text("^[A-Za-z_][A-Za-z0-9_-]*$", 256);
const opaque = text("^[A-Za-z0-9][A-Za-z0-9._:-]*$", 256);
const timestamp = text("^\\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](?:\\.\\d{1,3})?Z$", 24);
const language = union(literal("0.1"), literal("0.2"), literal("0.3"), literal("0.4"), literal("0.5"));
const role = union(literal("design-reviewer"), literal("security-reviewer"), literal("release-reviewer"),
  literal("producer"), literal("administrator"), literal("ci"));
const enforcementProfile = literal("production/1");
const implementation = object({ id: opaque, version: text("^.+$"), contentDigest: digestSchema });
const reference = object({ id: text("^[A-Za-z0-9][A-Za-z0-9._:-]*(?:/[1-9][0-9]*)?$", 256), digest: digestSchema });
const rawInput = object({ path: pathSchema, encoding: literal("raw"), digest: digestSchema });
const environment = array(object({ name, value: text() }), 10000, ["name"]);
export const intentKeySchema = object({ projectId: uuidSchema, authoredId: authoredIdSchema });
export const locatorSchema = object({ path: pathSchema, startOffset: uint, endOffset: uint });
export const sourceGraphSchema = object({
  profile: literal("myelin-source-graph/2"),
  entry: pathSchema,
  modules: array(object({
    path: pathSchema,
    sourceHash: digestSchema,
    imports: array(object({
      specifier: text("^\\.\\.?/[^\\\\\\u0000-\\u001f]+\\.myl$"),
      resolvedPath: pathSchema,
      names: array(object({ imported: name, local: name }), 10000, ["imported", "local"]),
    }), 1000000, ["resolvedPath", "specifier"]),
  }), 100000, ["path"]),
});

export const paletteValuesSchema = object({
  "color.background": text("^#[0-9a-f]{6}$", 7),
  "color.surface": text("^#[0-9a-f]{6}$", 7),
  "color.text": text("^#[0-9a-f]{6}$", 7),
  "color.accent": text("^#[0-9a-f]{6}$", 7),
  "radius.control": object({ unit: literal("px"), value: number(0, 24, true) }),
});
const font = union(literal("system-sans"), literal("system-serif"));
export const typographyValuesSchema = object({ "font.body": font, "font.heading": font });
export const decisionSchemaId = union(literal("presentation.palette/1"), literal("presentation.typography/1"));
export const PALETTE_SCHEMA = schemaDocument("presentation.palette/1", paletteValuesSchema);
export const TYPOGRAPHY_SCHEMA = schemaDocument("presentation.typography/1", typographyValuesSchema);
export const PRESENTATION_CATALOG = {
  id: "myelin.presentation/1",
  schemas: [
    { id: "presentation.palette/1", digest: resolutionDigest("schema", PALETTE_SCHEMA),
      kind: "feel", subject: null,
      authorizedTokens: ["color.accent", "color.background", "color.surface", "color.text", "radius.control"] },
    { id: "presentation.typography/1", digest: resolutionDigest("schema", TYPOGRAPHY_SCHEMA),
      kind: "prefer", subject: "typography", authorizedTokens: ["font.body", "font.heading"] },
  ],
} as const;
export const CATALOG_DIGEST = resolutionDigest("schema", PRESENTATION_CATALOG);

const intentFields = {
  intentKey: intentKeySchema,
  prompt: text(undefined, 65536),
  schemaDigest: digestSchema,
  authorizedTokens: set(text()),
  intentDigest: digestSchema,
  locator: locatorSchema,
  contextRoots: set(opaque, 100000),
  contextClosure: set(opaque, 100000),
};
export const intentSchema = union(
  object({ ...intentFields, kind: literal("feel"), subject: literal(null), schema: literal("presentation.palette/1") }),
  object({ ...intentFields, kind: literal("prefer"), subject: literal("typography"), schema: literal("presentation.typography/1") }),
);
export const lineageSchema = union(
  object({ proposalDigest: digestSchema, decisionDigest: digestSchema, reason: union(literal("retained"), literal("superseded")) }),
  object({ legacyArtifactDigest: digestSchema, legacyDecisionId: text(), reason: literal("migrated") }),
);
const decisionBindings = {
  intentKey: intentKeySchema, intentDigest: digestSchema,
  directContextDigest: digestSchema, transitiveContextDigest: digestSchema,
  schemaDigest: digestSchema, rationale: text(undefined, 4096), lineage: set(lineageSchema),
};
export const decisionSchema = union(
  object({ ...decisionBindings, schema: literal("presentation.palette/1"), values: paletteValuesSchema }),
  object({ ...decisionBindings, schema: literal("presentation.typography/1"), values: typographyValuesSchema }),
);
export const contextNodeSchema = object({
  key: opaque,
  kind: union(...(["strict-source", "imported-source", "import-edge", "external-context", "decision", "schema", "policy", "toolchain", "authority"] as const).map(literal)),
  payloadDigest: digestSchema,
  dependencies: set(opaque, 100000),
});
const input = object({
  key: opaque, encoding: union(literal("raw"), literal("jcs")), digest: digestSchema,
  mediaType: text("^[a-z0-9.+-]+/[a-z0-9.+-]+$", 128), storageId: opaque,
});
export const policyDigestsSchema = object({
  resolution: digestSchema, context: digestSchema, approval: digestSchema, capability: digestSchema,
  redaction: digestSchema, accessibility: digestSchema, target: digestSchema,
});
export const toolchainSchema = object({
  profile: literal("myelin-toolchain/2"),
  compiler: implementation, checker: implementation, languageSupport: set(language),
  schemas: array(reference, 10000, ["id"]), catalog: reference, materializer: implementation,
  contextExtractor: implementation, targetRuntime: implementation, targetBackend: implementation,
  capabilityAdapters: array(implementation, 10000, ["id"]),
  packageLockDigest: digestSchema,
  dependencies: array(object({ name: text("^.+$"), version: text("^.+$"), integrity: digestSchema }), 100000, ["name", "version"]),
  runtime: implementation, conformanceProfile: reference,
});
export const provenanceSchema = object({
  profile: literal("myelin-provenance/1"),
  invocationId: uuidSchema, initiatingActor: opaque, harness: implementation, resolverAdapter: implementation,
  producerPrincipal: opaque,
  model: union(
    object({ kind: literal("not-applicable"), implementationDigest: digestSchema }),
    object({ kind: literal("model"), provider: opaque, modelId: text("^.+$"), revision: text("^.+$"), apiContractVersion: text("^.+$") }),
  ),
  parameters: object({
    profile: literal("myelin-generation-settings/1"),
    seed: nullable(number(-Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, true)),
    temperature: nullable(number(0, 2)), topP: nullable(number(0, 1)),
    topK: nullable(uint), maxOutputTokens: nullable(uint), stop: array(text()),
    publicConfigurationDigest: digestSchema,
  }),
  instructions: object({
    system: digestSchema, developer: digestSchema, user: digestSchema, templates: set(digestSchema),
    messages: array(object({ role: union(literal("system"), literal("developer"), literal("user"), literal("assistant"), literal("tool")), digest: digestSchema })),
  }),
  intents: array(object({
    intentKey: intentKeySchema, directContextDigest: digestSchema, transitiveContextDigest: digestSchema,
  }), 10000, ["intentKey.projectId", "intentKey.authoredId"]),
  observations: array(object({
    kind: union(literal("request"), literal("response")), input,
    toolId: nullable(opaque), credentialReference: nullable(object({ id: opaque, scope: opaque })),
  }), 100000),
  allowedReads: set(opaque, 100000), policyDigests: policyDigestsSchema,
  tools: array(implementation, 10000, ["id"]),
  sandboxProfile: reference, redactionProfile: reference, allowedDestinations: set(opaque),
  executionEnvironment: object({ profile: literal("myelin-execution-environment/1"), runtime: implementation, inputs: environment }),
  startedAt: timestamp, endedAt: timestamp, outputDecisionDigests: set(digestSchema),
  attempt: number(1, Number.MAX_SAFE_INTEGER, true),
  status: union(literal("succeeded"), literal("rejected"), literal("cancelled"), literal("failed")),
  retainedOrigins: set(object({ proposalDigest: digestSchema, invocationId: uuidSchema, decisionDigest: digestSchema })),
});
export const proposalSchema = object({
  kind: literal("myelin-resolution-proposal"), artifactVersion: literal(2),
  projectId: uuidSchema, entry: pathSchema, languageVersion: literal("0.5"),
  contextProfile: union(literal("whole-source/1"), literal("conservative/1")),
  sourceGraph: sourceGraphSchema,
  catalog: object({ id: literal("myelin.presentation/1"), digest: digestSchema }),
  intents: array(intentSchema, 10000, ["intentKey.projectId", "intentKey.authoredId"]),
  context: object({
    nodes: array(contextNodeSchema, 100000, ["key"]),
    inputs: array(input, 100000, ["key"]),
  }),
  decisions: array(decisionSchema, 10000, ["intentKey.projectId", "intentKey.authoredId"]),
  provenance: array(provenanceSchema, 10000, ["invocationId"]),
  policyDigests: policyDigestsSchema, toolchain: toolchainSchema, supersedes: set(digestSchema),
});
export const identityRegistrySchema = object({
  profile: literal("myelin-intent-registry/1"), projectId: uuidSchema,
  entries: array(object({
    authoredId: authoredIdSchema, status: union(literal("active"), literal("retired")),
    predecessors: set(authoredIdSchema),
  }), 100000, ["authoredId"]),
});

export const buildInputSchema = object({
  profile: literal("myelin-build-input/2"), projectId: uuidSchema, repositoryId: opaque,
  entry: pathSchema, languageVersion: literal("0.5"), sourceGraphDigest: digestSchema,
  proposalDigest: nullable(digestSchema), decisionSetDigest: digestSchema,
  configDigest: digestSchema, toolchainDigest: digestSchema,
  target: object({ id: opaque, type: literal("vanilla"), contractVersion: text("^.+$"), implementationDigest: digestSchema, optionsDigest: digestSchema }),
  policyDigests: policyDigestsSchema, capabilityManifestDigest: digestSchema, authorityDigest: digestSchema,
  assets: array(rawInput, 100000, ["path"]), environment,
});
export const outputInventorySchema = array(object({
  path: pathSchema, mediaType: text("^[a-z0-9.+-]+/[a-z0-9.+-]+$", 128),
  mode: number(0, 511, true), executable: boolean, encoding: literal("raw"), digest: digestSchema,
}), 100000, ["path"]);
export const previewSchema = object({
  profile: literal("myelin-preview/1"), harness: implementation,
  inputDigest: digestSchema, outputDigest: digestSchema,
  candidateOutputDigest: nullable(digestSchema), equivalenceReportDigest: nullable(digestSchema),
  mockScriptDigest: digestSchema,
  viewport: object({ width: number(1, 16384, true), height: number(1, 16384, true), deviceScaleFactor: number(0.1, 16) }),
  accessibilityReportDigest: digestSchema, conformanceReportDigest: digestSchema,
  browser: implementation, manualObligations: set(opaque),
});
export const receiptSchema = object({
  kind: literal("myelin-verification-receipt"), version: literal(1),
  repositoryId: opaque, projectId: uuidSchema, inputDigest: digestSchema, proposalDigest: nullable(digestSchema),
  outputDigest: digestSchema, previewDigest: digestSchema, approvalEnvelopeDigests: set(digestSchema),
  trustSnapshotDigest: digestSchema, trustEpoch: uint, verificationContextDigest: digestSchema,
  verifier: implementation, verifiedAt: timestamp, authorityDigest: digestSchema,
  result: union(literal("verified"), literal("rejected")),
  baselineReceiptDigest: nullable(digestSchema),
  quorumClassification: union(literal("design"), literal("capability-sensitive"), literal("bootstrap")),
});
export const stageReceiptSchema = object({
  kind: literal("myelin-stage-receipt"), version: literal(1),
  profile: literal("myelin-exact-stage-acceptance/1"),
  stage: union(literal("preview"), literal("materialization"), literal("build")),
  status: union(literal("accepted"), literal("rejected")),
  repositoryId: opaque, projectId: uuidSchema, entry: pathSchema,
  target: object({
    id: opaque, type: literal("vanilla"), contractVersion: text("^.+$"),
    implementationDigest: digestSchema, optionsDigest: digestSchema,
  }),
  inputDigest: digestSchema, proposalDigest: nullable(digestSchema), decisionSetDigest: digestSchema,
  approvalEnvelopeDigests: set(digestSchema), trustSnapshotDigest: digestSchema, trustEpoch: uint,
  verificationContextDigest: digestSchema, policyDigests: policyDigestsSchema,
  toolchainDigest: digestSchema, runtime: implementation, backend: implementation,
  materializationDigest: digestSchema, outputInventoryDigest: nullable(digestSchema),
  previewDigest: nullable(digestSchema),
});
export const trustPolicySchema = object({
  profile: literal("myelin-trust-policy/1"), repositoryId: opaque, projectId: uuidSchema,
  epoch: uint, parentPolicyDigest: nullable(digestSchema), validFrom: timestamp, validUntil: timestamp,
  allowedAlgorithms: set(literal("ed25519")),
  allowedAttestationVersions: set(literal(1)),
  keys: array(object({
    keyId: digestSchema, algorithm: literal("ed25519"),
    publicKey: text("^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$", 43), principal: opaque,
    validFrom: timestamp, validUntil: timestamp,
  }), 10000, ["keyId"]),
  principals: array(object({
    id: opaque, kind: union(literal("human"), literal("service")), roles: set(role),
    delegatedBy: nullable(opaque),
    scopes: object({
      repositories: set(opaque), projects: set(uuidSchema), entries: set(pathSchema),
      enforcementProfiles: set(enforcementProfile),
    }),
  }), 10000, ["id"]),
  producers: array(object({ principal: opaque, harness: implementation, resolverAdapter: implementation }), 10000, ["principal"]),
  models: set(object({ provider: opaque, modelId: text("^.+$"), revision: text("^.+$"), apiContractVersion: text("^.+$") })),
  quorum: object({
    design: number(1, 10000, true), security: number(1, 10000, true), release: number(1, 10000, true),
    administrators: number(1, 10000, true), distinctSensitiveHumans: number(2, 10000, true),
  }),
  approvalLifetime: object({ allowNonExpiring: boolean, maxSeconds: number(1, Number.MAX_SAFE_INTEGER, true) }),
  revokedKeys: array(object({ keyId: digestSchema, effectiveAt: timestamp }), 10000, ["keyId"]),
  revokedPrincipals: array(object({ principal: opaque, effectiveAt: timestamp }), 10000, ["principal"]),
  revokedApprovals: array(object({ approvalDigest: digestSchema, effectiveAt: timestamp }), 10000, ["approvalDigest"]),
});
export const producerPayloadSchema = object({
  type: literal("proposal/1"), projectId: uuidSchema, repositoryId: opaque,
  proposalDigest: digestSchema, producerPrincipal: opaque, initiatingActor: opaque,
  invocationIds: set(uuidSchema), policyDigest: digestSchema, createdAt: timestamp,
});
export const approvalPayloadSchema = object({
  type: literal("approval/1"), projectId: uuidSchema, repositoryId: opaque,
  proposalDigest: nullable(digestSchema), decisionSetDigest: digestSchema,
  inputDigest: digestSchema,
  policyDigest: digestSchema, trustEpoch: uint, baselineReceiptDigest: nullable(digestSchema),
  reviewedAuthorityDigest: digestSchema, approverPrincipal: opaque, role, createdAt: timestamp, expiresAt: nullable(timestamp),
});
export const attestationSchema = object({
  kind: literal("myelin-attestation"), attestationVersion: literal(1),
  payload: union(producerPayloadSchema, approvalPayloadSchema,
    object({ type: literal("trust/1"), policy: trustPolicySchema }),
    object({ type: literal("receipt/1"), receipt: receiptSchema })),
  signatures: array(object({
    keyId: digestSchema, algorithm: literal("ed25519"), signature: text("^[A-Za-z0-9_-]{85}[AQgw]$", 86),
  }), 10000, ["keyId"]),
});
export const verificationContextSchema = object({
  profile: literal("myelin-verification-context/1"), evaluationTime: timestamp,
  trustSnapshotDigest: digestSchema, minimumEpoch: uint, repositoryId: opaque,
  baselineReceiptDigest: nullable(digestSchema), enforcementProfile,
});
export const approvalNoteSchema = object({
  profile: literal("myelin-approval-note/1"), approvalDigest: digestSchema,
  comment: nullable(text(undefined, 16384)), reason: nullable(text(undefined, 4096)),
});
export const wireArtifactSchema = union(proposalSchema, attestationSchema, receiptSchema);

export type IntentKey = Infer<typeof intentKeySchema>;
export type IntentRecord = Infer<typeof intentSchema>;
export type SourceGraphV2 = Infer<typeof sourceGraphSchema>;
export type ResolutionProposalV2 = Infer<typeof proposalSchema>;
export type ResolutionDecisionV2 = Infer<typeof decisionSchema>;
export type IdentityRegistry = Infer<typeof identityRegistrySchema>;
export type Attestation = Infer<typeof attestationSchema>;
export type TrustPolicy = Infer<typeof trustPolicySchema>;
export type BuildInputV2 = Infer<typeof buildInputSchema>;
export type PreviewV1 = Infer<typeof previewSchema>;
export type VerificationReceipt = Infer<typeof receiptSchema>;
export type WireArtifact = Infer<typeof wireArtifactSchema>;
export type ContextNodeV1 = Infer<typeof contextNodeSchema>;
export type PolicyDigests = Infer<typeof policyDigestsSchema>;
export type ProvenanceV1 = Infer<typeof provenanceSchema>;
export type ToolchainV2 = Infer<typeof toolchainSchema>;
export type ProducerPayloadV1 = Infer<typeof producerPayloadSchema>;
export type ApprovalPayloadV1 = Infer<typeof approvalPayloadSchema>;
export type VerificationContextV1 = Infer<typeof verificationContextSchema>;
export type OutputInventoryV1 = Infer<typeof outputInventorySchema>;
export type ApprovalNoteV1 = Infer<typeof approvalNoteSchema>;
export type StageReceiptV1 = Infer<typeof stageReceiptSchema>;

export const RESOLUTION_SCHEMAS = {
  "proposal/2": proposalSchema, "intent/1": intentSchema, "decision/1": decisionSchema,
  "source-graph/2": sourceGraphSchema, "context-node/1": contextNodeSchema,
  "provenance/1": provenanceSchema, "toolchain/2": toolchainSchema,
  "identity-registry/1": identityRegistrySchema,
  "presentation.palette/1": paletteValuesSchema, "presentation.typography/1": typographyValuesSchema,
  "attestation/1": attestationSchema, "producer-payload/1": producerPayloadSchema,
  "approval-payload/1": approvalPayloadSchema, "trust-policy/1": trustPolicySchema,
  "build-input/2": buildInputSchema, "preview/1": previewSchema,
  "receipt/1": receiptSchema, "output-inventory/1": outputInventorySchema,
  "stage-receipt/1": stageReceiptSchema,
  "verification-context/1": verificationContextSchema, "approval-note/1": approvalNoteSchema,
} as const;
