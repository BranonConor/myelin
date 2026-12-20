import { readFile } from "node:fs/promises";
import path from "node:path";
import type { MyelinConfig, VanillaTargetConfig } from "../config.js";
import { errorDiagnostic } from "../diagnostics.js";
import { accessibleClipboard, accessibleMotion } from "../accessible-controls.js";
import { sourceIdentity } from "../source-map.js";
import { validateCapabilityBindings } from "../capability-checker.js";
import { validateProject } from "../component-checker.js";
import { loadConfig } from "../config-loader.js";
import { hashValue } from "../hash.js";
import { validateNeutralConfig } from "../neutral-presentation.js";
import { mergeCapabilityManifests, validateIntegrationBindings } from "../integration-lowering.js";
import { parseMyelin } from "../parser.js";
import { lowerProductProject, validateProductOperations } from "../product-lowering.js";
import { loadProject } from "../project.js";
import { materializeResolvedDocument } from "../resolved.js";
import { VanillaBackend } from "../targets/vanilla.js";
import type {
  LanguageVersion,
  Literal,
  ActionDeclaration,
  ActionStep,
  MyelinDocument,
  MyelinProject,
  ResolutionDecision,
  ResolutionLock,
  SourceSpan,
  StructuralNode,
  UiElement,
} from "../types.js";
import { validateDocument } from "../validate.js";
import {
  decisionDigest, readResolutionArtifact, validateResolutionArtifact, v2Unavailable, type ResolutionArtifact,
} from "../resolution/artifact.js";
import { resolutionDigest } from "../resolution/canonical.js";
import type { ResolutionProposalV2 } from "../resolution/contracts.js";
import { inspectResolution } from "../resolution/inspect.js";
import { validateTraceEquivalence } from "../trace-equivalence.js";
import type { ResolutionAuthorization } from "../resolution/trust.js";
import {
  preparePresentationAttachments,
  type PreparedPresentationAttachments,
} from "../presentation-attachments.js";

export type ReviewCategory =
  | "modules"
  | "product-information"
  | "integrations"
  | "presentation-attachments"
  | "product-operations"
  | "product-rules"
  | "capabilities"
  | "async-effects"
  | "components"
  | "composition"
  | "structure"
  | "state"
  | "behavior"
  | "invariants"
  | "accessibility"
  | "responsive"
  | "strict-tokens"
  | "intent";

export type ChangeKind = "added" | "removed" | "modified";

export interface ReviewSourceMapping {
  file: string;
  startLine: number;
  endLine: number;
  entity: string;
  previewElementId?: string;
}

export interface SemanticChange {
  id: string;
  category: ReviewCategory;
  kind: ChangeKind;
  title: string;
  summary: string;
  strictness: "strict" | "soft" | "resolved";
  risk: "none" | "authority-change" | "authority-expansion";
  baseMapping?: ReviewSourceMapping;
  proposedMapping?: ReviewSourceMapping;
}

export interface LockReview {
  artifactVersion: 1 | 2 | null;
  stableIds: string[];
  proposalDigest?: string;
  present: boolean;
  sourceStatus: "current" | "stale" | "not-required" | "missing";
  approval: string;
  provenance: string;
  producerVerification?: "verified" | "rejected" | "missing";
  quorum?: {
    classification: "design" | "capability-sensitive" | "bootstrap";
    satisfied: boolean;
    principals: string[];
  };
  trustDiagnostics?: string[];
  missingActions?: string[];
  unsupportedMetadata: string[];
  decisions: ResolutionDecision[];
  contextProfile?: string;
  dependencyGraph?: Array<{ intent: string; dependencies: string[] }>;
  v2Decisions?: Array<{
    intent: string;
    schema: string;
    directContextDigest: string;
    transitiveContextDigest: string;
    retention: "generated" | "retained" | "superseded";
    provenance: string[];
  }>;
}

export interface ReviewSide {
  label: string;
  sourceFile: string;
  source: string;
  sources: ReadonlyMap<string, string>;
  document: MyelinDocument;
  documents: ReadonlyMap<string, MyelinDocument>;
  lock?: ResolutionLock;
  proposal?: ResolutionProposalV2;
  lockReview: LockReview;
  diagnostics: ReturnType<typeof validateDocument>["diagnostics"];
  config?: ConfigReview;
  artifacts?: {
    manifest: GeneratedManifest;
    sourceMap: GeneratedSourceMap;
  };
  preview: {
    status: "ready" | "unavailable" | "stale" | "invalid";
    reason: string;
  };
  previewFiles: Record<string, string>;
}

export interface ConfigReview {
  sourceFile: string;
  languageVersion: LanguageVersion;
  targets: Array<{ id: string; type: string; styling: string; script: string }>;
  resolver: string;
  harness: string;
  capabilities: Array<{
    alias: string;
    contract: string;
    digest: string;
    adapter: string;
    operations: string[];
    permissions: Record<string, unknown>;
    permissionDigest: string;
  }>;
  integrations: Array<{
    name: string;
    contract: string;
    digest: string;
    effectClass: string;
    authorityProfile: string;
    requestedPermissions: Record<string, unknown>;
    effectivePermissions: Record<string, unknown>;
    requestedPermissionDigest: string;
    effectivePermissionDigest: string;
    adapter: string;
    implementation: string;
    credentialSource: string;
    operations: string[];
  }>;
  presentationAttachments: Array<{
    name: string;
    contract: string;
    digest: string;
    profile: string;
    implementation: string;
    implementationIntegrity: string;
    toolchain: string;
    inputs: string[];
    lifecycle: string[];
    fallback: string[];
    limits: Record<string, number>;
    resources: string[];
    accessibility: string;
  }>;
}

export interface AuthoritySummary {
  alias: string;
  contract: string;
  adapter: string;
  operations: string[];
  permissions: Record<string, unknown>;
}

export interface RelationshipNode {
  id: string;
  kind: "element" | "action" | "state";
  label: string;
  mapping?: ReviewSourceMapping;
}

export interface RelationshipEdge {
  from: string;
  to: string;
  label: string;
}

export interface ConformanceReview {
  strictValidation: "pass" | "fail";
  diagnosticCodes: string[];
  accessibilityStandard?: string;
  accessibilityRequirements: string[];
  invariantMode: "declarative-only" | "enforced";
  behaviorGuards: "unsupported" | "enforced";
  asyncRuntime?: {
    tasks: string;
    adapters: string;
    traces: string;
    mockScheduling: string;
  };
  structuredConcurrency?: Record<string, string>;
  browserCapabilities?: Record<string, unknown>;
  unsupported: string[];
}

export interface SemanticReview {
  version: 1;
  title: string;
  generatedAt: string;
  base: ReviewSide;
  proposed: ReviewSide;
  changes: SemanticChange[];
  counts: Record<ReviewCategory, number>;
  relationships: {
    nodes: RelationshipNode[];
    edges: RelationshipEdge[];
  };
  authority: {
    base: AuthoritySummary[];
    proposed: AuthoritySummary[];
    expansions: string[];
  };
  conformance: ConformanceReview;
}

export interface ReviewFileInputs {
  baseSource: string;
  proposedSource: string;
  projectRoot?: string;
  baseLock?: string;
  proposedLock?: string;
  baseConfig?: string;
  proposedConfig?: string;
}

export interface ReviewTextInputs {
  base: {
    source: string;
    sourceFile: string;
    lock?: ResolutionArtifact;
    config?: MyelinConfig;
    configFile?: string;
    proposalContextCurrent?: boolean;
    project?: MyelinProject;
    sources?: ReadonlyMap<string, string>;
    resolutionAuthorization?: ResolutionAuthorization;
    presentationPreflight?: PreparedPresentationAttachments;
  };
  proposed: {
    source: string;
    sourceFile: string;
    lock?: ResolutionArtifact;
    config?: MyelinConfig;
    configFile?: string;
    proposalContextCurrent?: boolean;
    project?: MyelinProject;
    sources?: ReadonlyMap<string, string>;
    resolutionAuthorization?: ResolutionAuthorization;
    presentationPreflight?: PreparedPresentationAttachments;
  };
}

interface Entity {
  key: string;
  title: string;
  value: unknown;
  span?: SourceSpan;
  previewElementId?: string;
  document?: MyelinDocument;
}

interface GeneratedManifest {
  semantics: {
    invariants?: { mode: "declarative-only" | "enforced" };
    behaviorGuards?: "unsupported" | "enforced";
    asyncRuntime?: {
      tasks: string;
      adapters: string;
      traces: string;
      mockScheduling: string;
    };
    structuredConcurrency?: Record<string, string>;
    browserCapabilities?: Record<string, unknown>;
    accessibility: {
      standard: string | null;
      requirements: string[];
    } | null;
  };
}

interface ArtifactSpan {
  start: { line: number; column: number; offset: number };
  end: { line: number; column: number; offset: number };
}

interface GeneratedSourceMap {
  elements?: Record<string, { kind: string; span: ArtifactSpan }>;
  state?: Record<string, { type: string; span: ArtifactSpan }>;
  actions?: Record<string, { span: ArtifactSpan }>;
  invariants?: Record<string, { declaration: ArtifactSpan; expression: ArtifactSpan }>;
}

const categories: ReviewCategory[] = [
  "modules",
  "product-information",
  "integrations",
  "presentation-attachments",
  "product-operations",
  "product-rules",
  "capabilities",
  "async-effects",
  "components",
  "composition",
  "structure",
  "state",
  "behavior",
  "invariants",
  "accessibility",
  "responsive",
  "strict-tokens",
  "intent",
];

export async function loadSemanticReview(inputs: ReviewFileInputs): Promise<SemanticReview> {
  const explicitProjectRoot = inputs.projectRoot ? path.resolve(inputs.projectRoot) : undefined;
  const [baseSource, proposedSource, baseLock, proposedLock, baseConfig, proposedConfig] = await Promise.all([
    readFile(inputs.baseSource, "utf8"),
    readFile(inputs.proposedSource, "utf8"),
    readOptionalArtifact(inputs.baseLock),
    readOptionalArtifact(inputs.proposedLock),
    inputs.baseConfig ? loadConfig(inputs.baseConfig) : undefined,
    inputs.proposedConfig ? loadConfig(inputs.proposedConfig) : undefined,
  ]);
  const inspectSide = async (
    sourceFile: string,
    lockFile: string | undefined,
    config: MyelinConfig | undefined,
    configFile: string | undefined,
  ) => {
    if (!lockFile || !config) return undefined;
    const root = explicitProjectRoot
      ?? (configFile ? path.dirname(path.resolve(configFile)) : path.dirname(path.resolve(sourceFile)));
    const entry = path.relative(root, path.resolve(sourceFile));
    const inspection = await inspectResolution(
      entry,
      config,
      root,
      path.relative(root, lockFile),
    );
    return inspection;
  };
  const projectFor = async (sourceFile: string, config: MyelinConfig | undefined, configFile: string | undefined) => {
    const root = explicitProjectRoot
      ?? (configFile ? path.dirname(path.resolve(configFile)) : path.dirname(path.resolve(sourceFile)));
    const project = await loadProject(
      path.relative(root, path.resolve(sourceFile)),
      root,
      config?.languageVersion ?? "0.1",
    );
    const sources = new Map(await Promise.all([...project.documents.keys()].map(async (modulePath) => [
      modulePath,
      await readFile(path.resolve(root, modulePath), "utf8"),
    ] as const)));
    return { project, sources, root };
  };
  const [baseInspection, proposedInspection, baseLoaded, proposedLoaded] = await Promise.all([
    inspectSide(inputs.baseSource, inputs.baseLock, baseConfig, inputs.baseConfig),
    inspectSide(inputs.proposedSource, inputs.proposedLock, proposedConfig, inputs.proposedConfig),
    projectFor(inputs.baseSource, baseConfig, inputs.baseConfig),
    projectFor(inputs.proposedSource, proposedConfig, inputs.proposedConfig),
  ]);
  const [basePresentation, proposedPresentation] = await Promise.all([
    baseConfig && baseLoaded.project.entry.languageVersion === "0.7"
      ? preparePresentationAttachments(baseLoaded.project, baseConfig, reviewTarget, baseLoaded.root, inputs.baseConfig ?? "myelin.config")
      : undefined,
    proposedConfig && proposedLoaded.project.entry.languageVersion === "0.7"
      ? preparePresentationAttachments(proposedLoaded.project, proposedConfig, reviewTarget, proposedLoaded.root, inputs.proposedConfig ?? "myelin.config")
      : undefined,
  ]);
  return createSemanticReview({
    base: {
      source: baseSource,
      sourceFile: inputs.baseSource,
      lock: baseLock,
      config: baseConfig,
      configFile: inputs.baseConfig,
      proposalContextCurrent: baseInspection?.contextValid === true,
      project: baseLoaded.project,
      sources: baseLoaded.sources,
      resolutionAuthorization: baseInspection?.authorization ?? undefined,
      presentationPreflight: basePresentation,
    },
    proposed: {
      source: proposedSource,
      sourceFile: inputs.proposedSource,
      lock: proposedLock,
      config: proposedConfig,
      configFile: inputs.proposedConfig,
      proposalContextCurrent: proposedInspection?.contextValid === true,
      project: proposedLoaded.project,
      sources: proposedLoaded.sources,
      resolutionAuthorization: proposedInspection?.authorization ?? undefined,
      presentationPreflight: proposedPresentation,
    },
  });
}

const reviewTarget: VanillaTargetConfig = {
  id: "review",
  type: "vanilla",
  outDir: ".",
  styling: "inline",
  script: "module",
};

export function createSemanticReview(inputs: ReviewTextInputs): SemanticReview {
  const base = createSide("Base", inputs.base);
  const proposed = createSide("Proposed", inputs.proposed);
  const changes = categories.flatMap((category) => diffCategory(category, base, proposed));
  const counts = Object.fromEntries(categories.map((category) => [
    category,
    changes.filter((change) => change.category === category).length,
  ])) as Record<ReviewCategory, number>;

  return {
    version: 1,
    title: `${base.document.name} → ${proposed.document.name}`,
    generatedAt: new Date().toISOString(),
    base,
    proposed,
    changes,
    counts,
    relationships: createRelationships(proposed.document),
    authority: createAuthorityReview(base, proposed, changes),
    conformance: createConformance(proposed),
  };
}

function createSide(
  label: string,
  input: ReviewTextInputs["base"],
): ReviewSide {
  const languageVersion = input.config?.languageVersion ?? "0.1";
  const parsed = parseMyelin(input.source, portableSourceName(input.sourceFile), languageVersion);
  if (!parsed.document) {
    const messages = parsed.diagnostics.map((diagnostic) => `${diagnostic.code}: ${diagnostic.message}`).join("\n");
    throw new Error(`Unable to parse ${input.sourceFile}:\n${messages}`);
  }
  const document = input.project?.entry ?? parsed.document;
  const documents = input.project?.documents ?? new Map([[portableSourceName(input.sourceFile), document]]);
  const sources = input.sources ?? new Map([[portableSourceName(input.sourceFile), input.source]]);
  const artifact = input.lock ? validateResolutionArtifact(input.lock) : undefined;
  const lock = artifact && "lockVersion" in artifact ? artifact : undefined;
  const proposal = artifact && "artifactVersion" in artifact ? artifact : undefined;
  const proposalSourceCurrent = proposal ? input.proposalContextCurrent === true : false;
  const validation = validateDocument(document, {
    resolution: lock,
    allowUnresolved: !lock,
    languageVersion,
  });
  if (proposal || languageVersion === "0.5") {
    const authorization = input.resolutionAuthorization;
    return {
      label, sourceFile: portableSourceName(input.sourceFile), source: input.source, sources, document, documents, proposal,
      lockReview: {
        present: Boolean(artifact), artifactVersion: proposal ? 2 : lock ? 1 : null,
        stableIds: document.softIntents.flatMap((intent) => intent.authoredId ? [intent.authoredId] : []),
        proposalDigest: proposal ? resolutionDigest("proposal", proposal) : undefined,
        sourceStatus: proposal ? proposalSourceCurrent ? "current" : "stale" : "missing",
        approval: authorization?.disposition === "authorized"
          ? "Producer trust and independent approval quorum verified; exact preview/build acceptance remains blocked on slice 4."
          : authorization
            ? "Trust authorization rejected; see precise diagnostics and missing actions."
            : "No repository-pinned trust authorization was verified.",
        provenance: proposal
          ? authorization?.producer.verified
            ? `${proposal.provenance.length} observed invocation record(s); detached producer provenance verified.`
            : `${proposal.provenance.length} observed invocation record(s); producer trust is missing or rejected.`
          : "No proposal provenance.",
        producerVerification: authorization
          ? authorization.producer.verified ? "verified" : "rejected"
          : "missing",
        quorum: authorization ? {
          classification: authorization.quorum.classification,
          satisfied: authorization.quorum.satisfied,
          principals: authorization.quorum.principals,
        } : undefined,
        trustDiagnostics: authorization?.diagnostics.map((entry) => `${entry.code}:${entry.reason}`) ?? [],
        missingActions: authorization?.disposition === "authorized"
          ? ["Run slice-4 exact input/output verification when implemented."]
          : ["Add a trusted producer attestation.", "Add independent approvals satisfying current role and quorum policy."],
        unsupportedMetadata: ["exact preview/build acceptance"], decisions: [],
        contextProfile: proposal?.contextProfile,
        dependencyGraph: proposal?.intents.map((intent) => ({
          intent: intent.intentKey.authoredId,
          dependencies: [...input.config?.resolution.dependencies?.[intent.intentKey.authoredId] ?? []].sort(),
        })),
        v2Decisions: proposal?.decisions.map((decision) => {
          const digest = decisionDigest(decision);
          return {
            intent: decision.intentKey.authoredId,
            schema: decision.schema,
            directContextDigest: decision.directContextDigest,
            transitiveContextDigest: decision.transitiveContextDigest,
            retention: decision.lineage.some((entry) => entry.reason === "retained") ? "retained"
              : decision.lineage.some((entry) => entry.reason === "superseded") ? "superseded" : "generated",
            provenance: proposal.provenance.filter((entry) =>
              entry.outputDecisionDigests.includes(digest)
              || entry.retainedOrigins.some((origin) => origin.decisionDigest === digest))
              .map((entry) => entry.invocationId),
          };
        }),
      },
      diagnostics: [...(input.project?.diagnostics ?? []), ...validation.diagnostics, v2Unavailable("preview")],
      config: input.config ? reviewConfig(input.config, input.configFile ?? "myelin.config") : undefined,
      preview: {
        status: proposalSourceCurrent ? "unavailable" : "stale",
        reason: proposalSourceCurrent
          ? "Resolution v2 preview materialization is unavailable and remains unapproved."
          : "The resolution proposal is stale or unverified; preview is withheld.",
      },
      previewFiles: {},
    };
  }
  const config = input.config ?? {
    languageVersion,
    entries: [portableSourceName(input.sourceFile)],
    resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
  };
  const project = input.project ?? singleDocumentReviewProject(document);
  const projectDiagnostics = languageVersion === "0.6" || languageVersion === "0.7" || languageVersion === "0.8"
    ? [
        ...validateProject(project).diagnostics,
        ...validateProductOperations(project),
      ]
    : [];
  const capabilityPreflight = languageVersion === "0.6" || languageVersion === "0.7" || languageVersion === "0.8"
    ? validateCapabilityBindings(project, config, reviewTarget, input.configFile ?? "myelin.config")
    : { diagnostics: [], manifest: undefined };
  const integrationPreflight = languageVersion === "0.6" || languageVersion === "0.7" || languageVersion === "0.8"
    ? validateIntegrationBindings(project, config, reviewTarget, input.configFile ?? "myelin.config")
    : { diagnostics: [], manifest: undefined };
  const missingPresentationPreflight = languageVersion === "0.7"
    && project.entry.presentationAttachments.length > 0
    && !input.presentationPreflight;
  const diagnostics = [
    ...parsed.diagnostics,
    ...validateNeutralConfig(document, config),
    ...(input.project?.diagnostics ?? []),
    ...validation.diagnostics,
    ...projectDiagnostics,
    ...capabilityPreflight.diagnostics,
    ...integrationPreflight.diagnostics,
    ...(input.presentationPreflight?.diagnostics ?? []),
    ...(missingPresentationPreflight
      ? [errorDiagnostic(
          "MYL7022",
          "Presentation attachment review requires exact implementation-byte preflight; preview is withheld.",
          project.entry.presentationAttachments[0]?.span,
        )]
      : []),
  ];
  const capabilityManifest = languageVersion === "0.6" || languageVersion === "0.7" || languageVersion === "0.8"
    ? mergeCapabilityManifests(
        project,
        reviewTarget,
        [capabilityPreflight.manifest, integrationPreflight.manifest],
      )
    : undefined;
  const lowered = languageVersion === "0.6" || languageVersion === "0.7" || languageVersion === "0.8" ? lowerProductProject(project, config) : { project, diagnostics: [] };
  diagnostics.push(...lowered.diagnostics);
  if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    return {
      label,
      sourceFile: portableSourceName(input.sourceFile),
      source: input.source,
      sources,
      document,
      documents,
      lock,
      lockReview: reviewLock(document, lock),
      diagnostics,
      config: input.config ? reviewConfig(input.config, input.configFile ?? "myelin.config") : undefined,
      preview: {
        status: "invalid",
        reason: "Strict checking or trusted binding validation failed; preview is withheld.",
      },
      previewFiles: {},
    };
  }
  const program = materializeResolvedDocument(
    lowered.project.entry,
    lock,
    languageVersion === "0.6" || languageVersion === "0.7" || languageVersion === "0.8" ? lowered.project : input.project,
  );
  const files = [
    ...new VanillaBackend().generate(
      program,
      reviewTarget,
      capabilityManifest,
      input.presentationPreflight?.manifest,
    ),
    ...(input.presentationPreflight?.files ?? []),
  ];
  const previewFiles = Object.fromEntries(files.map((file) => [file.path, file.content]));
  const manifest = JSON.parse(previewFiles["myelin.manifest.json"]!) as GeneratedManifest;
  const sourceMap = JSON.parse(previewFiles["myelin.sources.json"]!) as GeneratedSourceMap;
  if (languageVersion === "0.6" || languageVersion === "0.7" || languageVersion === "0.8") {
    const trace = validateTraceEquivalence(project, lowered.project, sourceMap);
    diagnostics.push(...trace.diagnostics);
    if (!trace.valid) {
      return {
        label,
        sourceFile: portableSourceName(input.sourceFile),
        source: input.source,
        sources,
        document,
        documents,
        lock,
        lockReview: reviewLock(document, lock),
        diagnostics,
        config: input.config ? reviewConfig(input.config, input.configFile ?? "myelin.config") : undefined,
        preview: {
          status: "invalid",
          reason: "Source/lowering/generated trace equivalence failed; a potentially misleading preview was withheld.",
        },
        previewFiles: {},
      };
    }
  }

  return {
    label,
    sourceFile: portableSourceName(input.sourceFile),
    source: input.source,
    sources,
    document,
    documents,
    lock,
    lockReview: reviewLock(document, lock),
    diagnostics,
    config: input.config ? reviewConfig(input.config, input.configFile ?? "myelin.config") : undefined,
    artifacts: { manifest, sourceMap },
    preview: {
      status: "ready",
      reason: "Deterministic checked output is available; review does not imply approval.",
    },
    previewFiles,
  };
}

function singleDocumentReviewProject(document: MyelinDocument): MyelinProject {
  const modulePath = portableSourceName(document.sourceFile);
  const graph = {
    entry: modulePath,
    modules: [{ path: modulePath, sourceHash: document.sourceHash, imports: [] }],
    order: [modulePath],
  };
  const hash = hashValue(graph);
  const entry = {
    ...document,
    project: document.project ?? {
      entryFile: modulePath,
      sourceGraphHash: hash,
      sources: [{ path: modulePath, sourceHash: document.sourceHash }],
    },
  };
  return {
    entry,
    documents: new Map([[modulePath, entry]]),
    graph: { ...graph, hash },
    diagnostics: [],
  };
}

function diffCategory(category: ReviewCategory, base: ReviewSide, proposed: ReviewSide): SemanticChange[] {
  const before = categoryEntities(category, base);
  const after = categoryEntities(category, proposed);
  const changes: SemanticChange[] = [];
  for (const key of [...new Set([...before.keys(), ...after.keys()])].sort()) {
    const previous = before.get(key);
    const next = after.get(key);
    if (previous && next && stableJson(semanticValue(previous.value)) === stableJson(semanticValue(next.value))) continue;
    const kind: ChangeKind = previous && next ? "modified" : previous ? "removed" : "added";
    const entity = next ?? previous!;
    const beforeLine = sourceLine(base, previous);
    const afterLine = sourceLine(proposed, next);
    const useStructureLines = category === "structure" && beforeLine !== afterLine
      && (!previous || beforeLine !== undefined) && (!next || afterLine !== undefined);
    changes.push({
      id: `${category}:${key}`,
      category,
      kind,
      title: entity.title,
      summary: category === "product-rules"
        ? describeChange(kind, sourceExcerpt(base, previous) ?? semanticValue(previous?.value), sourceExcerpt(proposed, next) ?? semanticValue(next?.value))
        : useStructureLines
          ? describeChange(kind, beforeLine, afterLine)
        : describeChange(kind, semanticValue(previous?.value), semanticValue(next?.value)),
      strictness: category === "intent"
        ? key.startsWith("resolution:") ? "resolved" : "soft"
        : "strict",
      risk: classifyRisk(category, kind, key, previous?.value, next?.value),
      baseMapping: previous?.span
        ? mapping(previous.document ?? base.document, previous.span, previous.key, previous.previewElementId)
        : undefined,
      proposedMapping: next?.span
        ? mapping(next.document ?? proposed.document, next.span, next.key, next.previewElementId)
        : undefined,
    });
  }
  return changes;
}

function sourceLine(side: ReviewSide, entity?: Entity): string | undefined {
  if (!entity?.span) return undefined;
  return sourceForEntity(side, entity)?.split("\n")[entity.span.start.line - 1]?.trim();
}

function sourceExcerpt(side: ReviewSide, entity?: Entity): string | undefined {
  if (!entity?.span) return undefined;
  return sourceForEntity(side, entity)?.split("\n")
    .slice(entity.span.start.line - 1, entity.span.end.line)
    .map((line) => line.trim())
    .join(" ");
}

function sourceForEntity(side: ReviewSide, entity: Entity): string | undefined {
  const document = entity.document ?? side.document;
  return side.sources.get(portableSourceName(document.sourceFile));
}

function productRuleTitle(rule: import("../types.js").ProductRuleDeclaration): string {
  if (rule.kind === "cannot") return `cannot ${rule.action} unless guard`;
  if (rule.kind === "after") return `after ${rule.action}${rule.phase ? ` phase ${rule.phase}` : ""}`;
  return "while product condition";
}

function productRuleReviewValue(rule: import("../types.js").ProductRuleDeclaration): unknown {
  return {
    kind: rule.kind,
    action: rule.action,
    phase: rule.phase,
    condition: rule.condition,
    assertions: rule.assertions,
    lowering: rule.kind === "cannot"
      ? "action-header-when"
      : rule.kind === "while"
        ? "always-not-condition-or-assertions"
        : "after-invariant",
  };
}

function categoryEntities(category: ReviewCategory, side: ReviewSide): Map<string, Entity> {
  const document = side.document;
  const projectDocuments = [...side.documents.entries()];
  const scopedKey = (modulePath: string, module: MyelinDocument, key: string) =>
    module === document ? key : `${modulePath}:${key}`;
  function reviewActionSteps(
    modulePath: string,
    module: MyelinDocument,
    owner: string,
    action: ActionDeclaration,
  ): Entity[] {
    return allReviewActionSteps(action.steps).filter((step) =>
      step.kind === "await" || step.kind === "cancel").map((step) => ({
      key: `${modulePath}:${owner}:${action.name}:${step.kind}:${step.kind === "await" ? step.site : `${step.action}.${step.site}`}`,
      title: step.kind === "await"
        ? step.product
          ? `${step.product.verb} ${step.product.operation} via ${step.product.integration}`
          : `await ${action.name}.${step.site}`
        : `cancel ${step.action}.${step.site}`,
      value: step,
      span: step.span,
      document: module,
    }));
  }

  function allReviewActionSteps(steps: ActionStep[]): ActionStep[] {
    return steps.flatMap((step) => {
      if (step.kind !== "await" || !step.outcome) return [step];
      return [
        step,
        ...(step.product?.waiting ? allReviewActionSteps(step.product.waiting.steps) : []),
        ...allReviewActionSteps(step.outcome.success.steps),
        ...step.outcome.failure.cases.flatMap((branch) => allReviewActionSteps(branch.steps)),
        ...(step.outcome.failure.otherwise ? allReviewActionSteps(step.outcome.failure.otherwise.steps) : []),
        ...(step.outcome.failure.finally ? allReviewActionSteps(step.outcome.failure.finally.steps) : []),
        ...allReviewActionSteps(step.outcome.cancelled.steps),
      ];
    });
  }

  function structureEntities(
    modulePath: string,
    module: MyelinDocument,
    owner: string,
    structure: StructuralNode[],
  ): Entity[] {
    return flattenElements(structure).map((element) => {
      const localKey = owner === "$app" ? element.id : `${owner}:${element.id}`;
      const entryApplication = module === document && owner === "$app";
      return {
        key: scopedKey(modulePath, module, localKey),
        title: `${element.kind} ${owner === "$app" ? element.id : `${owner}.${element.id}`}`,
        value: {
          kind: element.kind,
          ...(!side.diagnostics.some((diagnostic) => diagnostic.severity === "error")
            && element.properties.some((property) => property.name === "feedback" && property.value === "clipboard-status")
            ? { accessibleClipboard: accessibleClipboard(module, modulePath).find((pair) =>
              pair.control.source === sourceIdentity(element, modulePath)) } : {}),
          ...(!side.diagnostics.some((diagnostic) => diagnostic.severity === "error")
            && element.properties.some((property) => property.name === "motion" && property.value === "user-pause")
            ? { accessibleMotion: accessibleMotion(module, modulePath) } : {}),
          content: element.content,
          properties: Object.fromEntries(element.properties.map((property) => [
            property.name,
            property.expression ?? property.value,
          ])),
          parent: findParentId(structure, element.id),
          childOrder: element.children
            .filter((child): child is UiElement => child.nodeKind === "element")
            .map((child) => child.id),
        },
        span: entryApplication
          ? artifactSpan(side.artifacts?.sourceMap.elements?.[element.id]?.span, element.span)
          : element.span,
        previewElementId: entryApplication ? element.id : undefined,
        document: module,
      };
    });
  }

  function stateEntities(
    modulePath: string,
    module: MyelinDocument,
    owner: string,
    states: MyelinDocument["state"],
    derivedValues: MyelinDocument["derived"],
  ): Entity[] {
    const entryApplication = module === document && owner === "$app";
    return [
      ...states.map((state) => ({
        key: scopedKey(modulePath, module, owner === "$app" ? state.name : `${owner}:${state.name}`),
        title: `state ${owner === "$app" ? state.name : `${owner}.${state.name}`}`,
        value: { type: state.valueType, initial: state.initial },
        span: entryApplication
          ? artifactSpan(side.artifacts?.sourceMap.state?.[state.name]?.span, state.span)
          : state.span,
        document: module,
      })),
      ...derivedValues.map((derived) => ({
        key: scopedKey(
          modulePath,
          module,
          owner === "$app" ? `derived:${derived.name}` : `${owner}:derived:${derived.name}`,
        ),
        title: `derived ${owner === "$app" ? derived.name : `${owner}.${derived.name}`}`,
        value: { type: derived.valueType, expression: derived.expression },
        span: derived.span,
        document: module,
      })),
    ];
  }

  function behaviorEntities(
    modulePath: string,
    module: MyelinDocument,
    owner: string,
    actions: ActionDeclaration[],
  ): Entity[] {
    const entryApplication = module === document && owner === "$app";
    return actions.map((action) => ({
      key: scopedKey(modulePath, module, owner === "$app" ? action.name : `${owner}:${action.name}`),
      title: `action ${owner === "$app" ? action.name : `${owner}.${action.name}`}`,
      value: { guard: action.guard, steps: action.steps },
      span: entryApplication
        ? artifactSpan(side.artifacts?.sourceMap.actions?.[action.name]?.span, action.span)
        : action.span,
      document: module,
    }));
  }

  function invariantEntities(
    modulePath: string,
    module: MyelinDocument,
    owner: string,
    invariants: MyelinDocument["invariants"],
  ): Entity[] {
    const entryApplication = module === document && owner === "$app";
    return invariants.map((invariant, index) => ({
      key: scopedKey(
        modulePath,
        module,
        owner === "$app"
          ? `${index}:${invariant.description}`
          : `${owner}:${index}:${invariant.description}`,
      ),
      title: owner === "$app" ? invariant.description : `${owner}: ${invariant.description}`,
      value: {
        class: invariant.class ?? "legacy",
        action: invariant.action,
        expression: invariant.expression ?? invariant.legacyExpression,
      },
      span: entryApplication
        ? artifactSpan(side.artifacts?.sourceMap.invariants?.[invariant.id]?.declaration, invariant.span)
        : invariant.span,
      document: module,
    }));
  }

  function accessibilityEntities(
    modulePath: string,
    module: MyelinDocument,
    owner: string,
    accessibility: MyelinDocument["accessibility"],
  ): Entity[] {
    if (!accessibility) return [];
    return [{
      key: scopedKey(modulePath, module, owner === "$app" ? "declaration" : `${owner}:declaration`),
      title: owner === "$app" ? "accessibility contract" : `${owner} accessibility contract`,
      value: {
        standard: accessibility.standard,
        requirements: accessibility.requirements,
      },
      span: accessibility.span,
      document: module,
    }];
  }

  switch (category) {
    case "modules":
      return mapEntities(projectDocuments.flatMap(([modulePath, module]) =>
        module.imports.map((declaration) => ({
          key: module === document ? declaration.specifier : `${modulePath}:${declaration.specifier}`,
          title: module === document
            ? `import ${declaration.specifier}`
            : `import ${declaration.specifier} from ${modulePath}`,
          value: declaration.items.map(({ imported, local }) => ({ imported, local })),
          span: declaration.span,
          document: module,
        }))));
    case "product-information":
      return mapEntities(projectDocuments.flatMap(([modulePath, module]) => {
        const owner = module === document ? "$entry" : modulePath;
        return [
        ...module.information.map((information) => ({
          key: `${owner}:$app:${information.name}`,
          title: `${information.kind === "status" ? "status" : information.category} ${information.name}`,
          value: information,
          span: information.span,
          document: module,
        })),
        ...module.components.flatMap((component) => component.information.map((information) => ({
          key: `${owner}:${component.name}:${information.name}`,
          title: `${component.name} ${information.kind === "status" ? "status" : information.category} ${information.name}`,
          value: information,
          span: information.span,
          document: module,
        }))),
      ];
      }));
    case "integrations":
      return mapEntities([
        ...projectDocuments.flatMap(([modulePath, module]) => module.integrations.map((integration) => ({
          key: `${module === document ? "$entry" : modulePath}:${integration.name}`,
          title: `integration ${integration.name}`,
          value: {
            effectClass: integration.effectClass,
            authorityProfile: integration.authorityProfile,
            operations: integration.operations,
            trusted: side.config?.integrations.find((candidate) => candidate.name === integration.name),
          },
          span: integration.span,
          document: module,
        }))),
        ...(side.config?.integrations ?? []).filter((integration) =>
          !projectDocuments.some(([, module]) => module.integrations.some((candidate) => candidate.name === integration.name)))
          .map((integration) => ({
            key: `trusted:${integration.name}`,
            title: `trusted integration binding ${integration.name}`,
            value: integration,
          })),
      ]);
    case "presentation-attachments":
      return mapEntities([
        ...projectDocuments.flatMap(([modulePath, module]) => module.presentationAttachments.map((attachment) => ({
          key: `${module === document ? "$entry" : modulePath}:${attachment.name}`,
          title: `presentation attachment ${attachment.name}`,
          value: {
            kind: attachment.kind,
            region: attachment.region,
            status: attachment.status ?? null,
            profile: attachment.profile,
            inputs: attachment.inputs,
            lifecycle: attachment.lifecycle,
            fallback: attachment.fallback,
            limitsProfile: attachment.limitsProfile,
            accessibility: attachment.accessibility,
            resourceProfile: attachment.resourceProfile,
            trusted: side.config?.presentationAttachments.find((candidate) => candidate.name === attachment.name),
          },
          span: attachment.span,
          document: module,
        }))),
        ...(side.config?.presentationAttachments ?? []).filter((attachment) =>
          !projectDocuments.some(([, module]) =>
            module.presentationAttachments.some((candidate) => candidate.name === attachment.name)))
          .map((attachment) => ({
            key: `trusted:${attachment.name}`,
            title: `trusted presentation binding ${attachment.name}`,
            value: attachment,
          })),
      ]);
    case "product-operations":
      return mapEntities(projectDocuments.flatMap(([modulePath, module]) => [
        ...module.actions.flatMap((action) => reviewActionSteps(module === document ? "$entry" : modulePath, module, "$app", action)
          .filter((entity) => entity.title !== undefined && String(entity.title).includes(" via "))),
        ...module.components.flatMap((component) => component.actions.flatMap((action) =>
          reviewActionSteps(module === document ? "$entry" : modulePath, module, component.name, action)
            .filter((entity) => entity.title !== undefined && String(entity.title).includes(" via ")))),
      ]));
    case "product-rules":
      return mapEntities(projectDocuments.flatMap(([modulePath, module]) => {
        const owner = module === document ? "$entry" : modulePath;
        return [
        ...module.rules.map((rule) => ({
          key: `${owner}:$app:${rule.id}`,
          title: productRuleTitle(rule),
          value: productRuleReviewValue(rule),
          span: rule.span,
          document: module,
        })),
        ...module.components.flatMap((component) => component.rules.map((rule) => ({
          key: `${owner}:${component.name}:${rule.id}`,
          title: `${component.name}: ${productRuleTitle(rule)}`,
          value: productRuleReviewValue(rule),
          span: rule.span,
          document: module,
        }))),
      ];
      }));
    case "capabilities":
      return mapEntities([
        ...projectDocuments.flatMap(([modulePath, module]) => [
          ...module.capabilities.map((capability) => ({
            key: scopedKey(modulePath, module, `contract:${capability.name}`),
            title: `capability ${capability.name}`,
            value: {
              exported: capability.exported,
              effectClass: capability.effectClass,
              permissions: capability.permissions,
              effects: capability.effects,
            },
            span: capability.span,
            document: module,
          })),
          ...module.capabilityRequirements.map((requirement) => ({
            key: scopedKey(modulePath, module, `application:${requirement.alias}`),
            title: `application capability ${requirement.alias}`,
            value: requirement,
            span: requirement.span,
            document: module,
          })),
          ...module.components.flatMap((component) => component.capabilityRequirements.map((requirement) => ({
            key: scopedKey(modulePath, module, `component:${component.name}:${requirement.alias}`),
            title: `${component.name} capability ${requirement.alias}`,
            value: requirement,
            span: requirement.span,
            document: module,
          }))),
        ]),
        ...projectDocuments.flatMap(([modulePath, module]) => module.integrations.map((integration) => ({
          key: module === document
            ? `integration:${integration.name}`
            : `module:${modulePath}:integration:${integration.name}`,
          title: module === document
            ? `integration ${integration.name}`
            : `integration ${integration.name} in ${modulePath}`,
          value: {
            module: modulePath,
            effectClass: integration.effectClass,
            authorityProfile: integration.authorityProfile,
            operations: integration.operations.map((operation) => ({
              verb: operation.verb,
              name: operation.name,
              inputType: operation.inputType,
              resultType: operation.resultType,
              failures: operation.failures,
              safeToRetry: operation.safeToRetry,
            })),
          },
          span: integration.span,
          document: module,
        }))),
        ...(side.config?.capabilities ?? []).map((capability) => ({
          key: `project:${capability.alias}`,
          title: `project grant ${capability.alias}`,
          value: capability,
        })),
        ...(side.config?.integrations ?? []).map((integration) => ({
          key: `project:integration:${integration.name}`,
          title: `project integration grant ${integration.name}`,
          value: integration,
        })),
      ]);
    case "async-effects":
      return mapEntities([
        ...projectDocuments.flatMap(([modulePath, module]) => [
          ...module.actions.flatMap((action) => reviewActionSteps(modulePath, module, "$app", action)),
          ...module.components.flatMap((component) =>
            component.actions.flatMap((action) => reviewActionSteps(modulePath, module, component.name, action))),
          ...module.invariants.filter((invariant) => invariant.phase).map((invariant) => ({
            key: scopedKey(modulePath, module, `phase:${invariant.action}:${invariant.phase}`),
            title: `phase invariant ${invariant.action}.${invariant.phase}`,
            value: invariant,
            span: invariant.span,
            document: module,
          })),
          ...module.components.flatMap((component) => component.invariants
            .filter((invariant) => invariant.phase)
            .map((invariant) => ({
              key: scopedKey(modulePath, module, `phase:${component.name}:${invariant.action}:${invariant.phase}`),
              title: `${component.name} phase invariant ${invariant.action}.${invariant.phase}`,
              value: invariant,
              span: invariant.span,
              document: module,
            }))),
        ]),
      ]);
    case "components":
      return mapEntities(projectDocuments.flatMap(([modulePath, module]) => module.components.map((component) => ({
        key: scopedKey(modulePath, module, component.name),
        title: `component ${component.name}`,
        value: {
          exported: component.exported,
          inputs: component.inputs.map(({ name, valueType, defaultValue }) => ({ name, valueType, defaultValue })),
          slots: component.slots.map(({ name, cardinality }) => ({ name, cardinality })),
          events: component.events.map(({ name, payloadType }) => ({ name, payloadType })),
          state: component.state.map(({ name, valueType, initial }) => ({ name, valueType, initial })),
        },
        span: component.span,
        document: module,
      }))));
    case "composition": {
      const nodes = projectDocuments.flatMap(([modulePath, module]) => [
        ...flattenComposition(
          module.structure,
          module === document ? "application" : `${modulePath}:application`,
        ).map((entity) => ({ ...entity, document: module })),
        ...module.components.flatMap((component) => flattenComposition(
          component.structure,
          module === document ? component.name : `${modulePath}:${component.name}`,
        ).map((entity) => ({ ...entity, document: module }))),
      ]);
      return mapEntities(nodes);
    }

    case "structure":
      return mapEntities(projectDocuments.flatMap(([modulePath, module]) => [
        ...structureEntities(modulePath, module, "$app", module.structure),
        ...module.components.flatMap((component) =>
          structureEntities(modulePath, module, component.name, component.structure)),
      ]));
    case "state":
      return mapEntities(projectDocuments.flatMap(([modulePath, module]) => [
        ...stateEntities(modulePath, module, "$app", module.state, module.derived),
        ...module.components.flatMap((component) =>
          stateEntities(modulePath, module, component.name, component.state, component.derived)),
      ]));
    case "behavior":
      return mapEntities(projectDocuments.flatMap(([modulePath, module]) => [
        ...behaviorEntities(modulePath, module, "$app", module.actions),
        ...module.components.flatMap((component) =>
          behaviorEntities(modulePath, module, component.name, component.actions)),
      ]));
    case "invariants":
      return mapEntities([
        ...projectDocuments.flatMap(([modulePath, module]) => [
          ...invariantEntities(modulePath, module, "$app", module.invariants),
          ...module.components.flatMap((component) =>
            invariantEntities(modulePath, module, component.name, component.invariants)),
        ]),
        ...projectDocuments.flatMap(([modulePath, module]) => [
          ...module.rules.map((rule) => ({
            key: `product-rule:${module === document ? "$entry" : modulePath}:$app:${rule.id}`,
            title: productRuleTitle(rule),
            value: productRuleReviewValue(rule),
            span: rule.span,
            document: module,
          })),
          ...module.components.flatMap((component) => component.rules.map((rule) => ({
            key: `product-rule:${module === document ? "$entry" : modulePath}:${component.name}:${rule.id}`,
            title: productRuleTitle(rule),
            value: productRuleReviewValue(rule),
            span: rule.span,
            document: module,
          }))),
        ]),
      ]);
    case "accessibility":
      return mapEntities(projectDocuments.flatMap(([modulePath, module]) => [
        ...accessibilityEntities(modulePath, module, "$app", module.accessibility),
        ...module.components.flatMap((component) =>
          accessibilityEntities(modulePath, module, component.name, component.accessibility)),
      ]));
    case "responsive":
      return mapEntities(projectDocuments.flatMap(([modulePath, module]) => [
        ...module.responsive.map((breakpoint) => ({ owner: "$app", breakpoint })),
        ...module.components.flatMap((component) => (component.responsive ?? []).map((breakpoint) => ({ owner: component.name, breakpoint }))),
      ].map(({ owner, breakpoint }) => ({
        key: scopedKey(modulePath, module, owner === "$app" ? breakpoint.name : `${owner}:${breakpoint.name}`),
        title: `${owner === "$app" ? "" : `${owner}: `}breakpoint ${breakpoint.name}`,
        value: {
          maxWidth: breakpoint.maxWidth,
          rules: breakpoint.rules.map(({ element, operation }) => ({ element, operation })),
        },
        span: breakpoint.span,
        document: module,
      }))));
    case "strict-tokens":
      return mapEntities(projectDocuments.flatMap(([modulePath, module]) => module.designTokens.map((token) => ({
        key: scopedKey(modulePath, module, token.name),
        title: `strict token ${token.name}`,
        value: token.value,
        span: token.span,
        document: module,
      }))));
    case "intent": {
      const soft = projectDocuments.flatMap(([modulePath, module]) => module.softIntents.map((intent) => ({
        key: scopedKey(modulePath, module, `soft:${intent.id}`),
        title: `${intent.kind} ${intent.subject ?? "application"}`,
        value: intent.prompt,
        span: intent.span,
        document: module,
      })));
      const resolved = (side.lock?.decisions ?? []).map((decision) => ({
        key: `resolution:${decision.softIntentId}`,
        title: `resolved ${decision.softIntentId}`,
        value: {
          values: decision.values,
          rationale: decision.rationale,
          resolver: side.lock?.resolver,
        },
        span: document.softIntents.find((intent) => intent.id === decision.softIntentId)?.span,
      }));
      return mapEntities([...soft, ...resolved]);
    }

  }
}

function flattenComposition(nodes: StructuralNode[], owner: string): Entity[] {
  return nodes.flatMap((node): Entity[] => {
    const nested = flattenComposition(node.children, owner);
    if (node.nodeKind === "use") {
      return [{
        key: `${owner}:use:${node.id}`,
        title: `use ${node.component} ${node.id}`,
        value: {
          component: node.component,
          inputs: node.inputs.map(({ name, value }) => ({ name, value })),
          handlers: node.handlers.map(({ event, action }) => ({ event, action })),
          capabilities: node.capabilities.map(({ requirement, capability }) => ({ requirement, capability })),
          slots: node.slots.map(({ name, children }) => ({ name, count: children.length })),
        },
        span: node.span,
      }, ...nested];
    }
    if (node.nodeKind === "for") {
      return [{
        key: `${owner}:for:${node.span.start.offset}`,
        title: `keyed list ${node.item}`,
        value: { source: node.source, key: node.key },
        span: node.span,
      }, ...nested];
    }
    if (node.nodeKind === "slot") {
      return [{
        key: `${owner}:slot:${node.name}:${node.span.start.offset}`,
        title: `slot outlet ${node.name}`,
        value: node.name,
        span: node.span,
      }, ...nested];
    }
    return nested;
  });
}

function createRelationships(document: MyelinDocument): SemanticReview["relationships"] {
  const nodes: RelationshipNode[] = [];
  const edges: RelationshipEdge[] = [];
  for (const state of document.state) {
    nodes.push({
      id: `state:${state.name}`,
      kind: "state",
      label: state.name,
      mapping: mapping(document, state.span, state.name),
    });
  }
  for (const action of document.actions) {
    nodes.push({
      id: `action:${action.name}`,
      kind: "action",
      label: action.name,
      mapping: mapping(document, action.span, action.name),
    });
    for (const operation of action.operations) {
      edges.push({
        from: `action:${action.name}`,
        to: `state:${operation.state}`,
        label: operation.kind,
      });
    }
  }
  for (const element of flattenElements(document.structure)) {
    const action = element.properties.find((property) => property.name === "action");
    if (typeof action?.value !== "string") continue;
    nodes.push({
      id: `element:${element.id}`,
      kind: "element",
      label: element.id,
      mapping: mapping(document, element.span, element.id, element.id),
    });
    edges.push({
      from: `element:${element.id}`,
      to: `action:${action.value}`,
      label: "triggers",
    });
  }
  return { nodes, edges };
}

function createConformance(side: ReviewSide): ConformanceReview {
  if (!side.artifacts) return {
    strictValidation: "fail", diagnosticCodes: side.diagnostics.map((diagnostic) => diagnostic.code),
    accessibilityRequirements: side.document.accessibility?.requirements ?? [],
    invariantMode: "declarative-only", behaviorGuards: "unsupported",
    unsupported: ["V2 preview/build is unavailable; schema inspection never proves conformance or approval."],
  };
  const semantics = side.artifacts.manifest.semantics;
  return {
    strictValidation: side.diagnostics.some((diagnostic) => diagnostic.severity === "error") ? "fail" : "pass",
    diagnosticCodes: [...new Set(side.diagnostics.map((diagnostic) => diagnostic.code))],
    accessibilityStandard: semantics.accessibility?.standard ?? undefined,
    accessibilityRequirements: semantics.accessibility?.requirements ?? [],
    invariantMode: semantics.invariants?.mode ?? "declarative-only",
    behaviorGuards: semantics.behaviorGuards ?? "unsupported",
    asyncRuntime: semantics.asyncRuntime,
    structuredConcurrency: semantics.structuredConcurrency,
    browserCapabilities: semantics.browserCapabilities,
    unsupported: [
      ...(side.document.languageVersion === "0.1" ? [
        "Behavior guards are not part of Myelin v0.1.",
        "Invariants are preserved and reported but are not runtime-enforced.",
      ] : []),
      ...(side.document.languageVersion === "0.4" ? [
        "Preview capability outcomes run only through reviewer-provided deterministic mock scripts.",
        "Preview remains sandboxed on checker-approved deterministic mock adapters; it never performs real analytics, authentication, payments, file access, or custom authority.",
        "Production vanilla builds may bind trusted standard adapters; custom adapters still require exact project registration and host installation.",
      ] : []),
      "Lock v1 has resolver provenance but no reviewer identity, signature, or approval timestamp.",
      "Preview state can be inspected after supported click actions; arbitrary state editing is not implemented.",
    ],
  };
}

function artifactSpan(span: ArtifactSpan | undefined, fallback: SourceSpan): SourceSpan {
  if (!span) return fallback;
  return {
    start: { ...fallback.start, ...span.start },
    end: { ...fallback.end, ...span.end },
  };
}

function reviewLock(document: MyelinDocument, lock?: ResolutionLock): LockReview {
  if (!lock) {
    return {
      artifactVersion: null,
      stableIds: [],
      present: false,
      sourceStatus: document.softIntents.length > 0 ? "missing" : "not-required",
      approval: document.softIntents.length > 0
        ? "No accepted resolution lock is present."
        : "No soft intent requires approval.",
      provenance: "No resolver provenance.",
      unsupportedMetadata: ["reviewer identity", "signature", "approval timestamp"],
      decisions: [],
    };
  }
  const current = lock.sourceHash === document.sourceHash;
  return {
    artifactVersion: 1,
    stableIds: [],
    present: true,
    sourceStatus: current ? "current" : "stale",
    approval: current
      ? "Legacy v1 lock present; no independent approval is verified."
      : "Lock is stale and cannot approve this source.",
    provenance: `${lock.resolver.id}@${lock.resolver.version}`,
    unsupportedMetadata: ["reviewer identity", "signature", "approval timestamp"],
    decisions: lock.decisions,
  };
}

function reviewConfig(config: MyelinConfig, sourceFile: string): ConfigReview {
  const targets = config.targets ?? [{
    id: "web",
    type: "vanilla" as const,
    outDir: "dist",
    styling: "css-files" as const,
    script: "module" as const,
  }];
  return {
    sourceFile: portableSourceName(sourceFile),
    languageVersion: config.languageVersion ?? "0.1",
    targets: targets.map((target) => ({
      id: target.id,
      type: target.type,
      styling: target.styling ?? "css-files",
      script: target.script ?? "module",
    })),
    resolver: config.resolution.provider.adapter,
    harness: config.resolution.harness.mode,
    capabilities: Object.keys(config.capabilities?.bindings ?? {}).sort().map((alias) => {
      const binding = config.capabilities!.bindings[alias]!;
      const grant = config.capabilities!.grants[alias];
      return {
        alias,
        contract: `${binding.contract.module}#${binding.contract.name}`,
        digest: binding.contract.digest,
        adapter: `${binding.adapter.id}@${binding.adapter.version}`,
        operations: [...(grant?.operations ?? [])].sort(),
        permissions: redactPermissionShape(grant?.permissions ?? {}),
        permissionDigest: hashValue(sortValue(grant?.permissions ?? {})),
      };
    }),
    integrations: Object.keys(config.integrations?.bindings ?? {}).sort().map((name) => {
      const binding = config.integrations!.bindings[name]!;
      const profile = config.integrations!.authorityProfiles[binding.authorityProfile];
      return {
        name,
        contract: `${binding.contract.module}#${binding.contract.name}`,
        digest: binding.contract.digest,
        effectClass: profile?.effectClass ?? "missing",
        authorityProfile: binding.authorityProfile,
        requestedPermissions: redactPermissionShape(profile?.permissions ?? {}),
        effectivePermissions: redactPermissionShape(binding.grant.permissions),
        requestedPermissionDigest: hashValue(sortValue(profile?.permissions ?? {})),
        effectivePermissionDigest: hashValue(sortValue(binding.grant.permissions)),
        adapter: `${binding.adapter.id}@${binding.adapter.version}`,
        implementation: "configured trusted implementation",
        credentialSource: "configured credential reference",
        operations: [...binding.grant.operations].sort(),
      };
    }),
    presentationAttachments: Object.keys(config.presentation?.bindings ?? {}).sort().map((name) => {
      const binding = config.presentation!.bindings[name]!;
      const profile = config.presentation!.profiles[binding.profile];
      return {
        name,
        contract: `${binding.contract.module}#${binding.contract.name}`,
        digest: binding.contract.digest,
        profile: binding.profile,
        implementation: "configured exact worker module",
        implementationIntegrity: binding.implementation.integrity,
        toolchain: `${binding.implementation.toolchain.id}@${binding.implementation.toolchain.version} (${binding.implementation.toolchain.buildDigest})`,
        inputs: [...(profile?.inputs ?? [])],
        lifecycle: [...(profile?.lifecycle ?? [])],
        fallback: [...(profile?.fallback ?? [])],
        limits: { ...(profile ? config.presentation!.limits[profile.limitsProfile] : {}) },
        resources: [...(profile ? config.presentation!.resources[profile.resourceProfile]?.allowed ?? [] : [])],
        accessibility: profile?.accessibility ?? "missing",
      };
    }),
  };
}

function createAuthorityReview(
  base: ReviewSide,
  proposed: ReviewSide,
  changes: SemanticChange[],
): SemanticReview["authority"] {
  const summarize = (side: ReviewSide): AuthoritySummary[] =>
    [
      ...(side.config?.capabilities ?? []).map(({ alias, contract, adapter, operations, permissions }) => ({
        alias,
        contract,
        adapter,
        operations,
        permissions,
      })),
      ...(side.config?.integrations ?? []).map((integration) => ({
        alias: integration.name,
        contract: integration.contract,
        adapter: `${integration.adapter}; ${integration.implementation}; authority ${integration.authorityProfile}`,
        operations: integration.operations,
        permissions: integration.effectivePermissions,
      })),
      ...(side.config?.presentationAttachments ?? []).map((attachment) => ({
        alias: attachment.name,
        contract: attachment.contract,
        adapter: `${attachment.implementation}; ${attachment.toolchain}; profile ${attachment.profile}`,
        operations: attachment.lifecycle,
        permissions: {
          resources: attachment.resources,
          limits: attachment.limits,
          inputs: attachment.inputs,
          fallback: attachment.fallback,
          accessibility: attachment.accessibility,
        },
      })),
    ];
  return {
    base: summarize(base),
    proposed: summarize(proposed),
    expansions: changes
      .filter((change) => change.risk === "authority-expansion")
      .map((change) => `${change.title}: ${change.summary}`),
  };
}

function classifyRisk(
  category: ReviewCategory,
  kind: ChangeKind,
  key: string,
  before: unknown,
  after: unknown,
): SemanticChange["risk"] {
  if (category !== "capabilities" && !(category === "composition" && key.includes(":use:"))) return "none";
  if (category === "composition") {
    const previous = authorityStrings(compositionCapabilities(before));
    const next = authorityStrings(compositionCapabilities(after));
    if (previous.length === 0 && next.length === 0) return "none";
    if (kind === "removed") return "authority-change";
    return next.some((entry) => !previous.includes(entry)) ? "authority-expansion" : "authority-change";
  }
  if (kind === "added") return "authority-expansion";
  if (kind === "removed") return "authority-change";
  if (key.startsWith("project:")) {
    const previous = authorityStrings(projectAuthority(before));
    const next = authorityStrings(projectAuthority(after));
    return next.some((entry) => !previous.includes(entry)) ? "authority-expansion" : "authority-change";
  }
  const previous = authorityStrings(before);
  const next = authorityStrings(after);
  return next.some((entry) => !previous.includes(entry)) ? "authority-expansion" : "authority-change";
}

function compositionCapabilities(value: unknown): unknown {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>).capabilities
    : undefined;
}

function projectAuthority(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  const record = value as Record<string, unknown>;
  return {
    contract: record.contract,
    effectClass: record.effectClass,
    authorityProfile: record.authorityProfile,
    adapter: record.adapter,
    implementation: record.implementation,
    credentialSource: record.credentialSource,
    operations: record.operations,
    permissions: record.permissions ?? record.effectivePermissions,
  };
}

function authorityStrings(value: unknown): string[] {
  if (value === undefined) return [];
  if (Array.isArray(value)) return value.flatMap(authorityStrings);
  if (typeof value !== "object" || value === null) return [stableJson(value)];
  return Object.entries(value as Record<string, unknown>)
    .filter(([name]) => name !== "span")
    .flatMap(([name, child]) => authorityStrings(child).map((entry) => `${name}:${entry}`));
}

function redactPermissionShape(value: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.keys(value).sort().map((name) => [name, "configured"]));
}

function mapEntities(entities: Entity[]): Map<string, Entity> {
  return new Map(entities.map((entity) => [entity.key, entity]));
}

function mapping(
  document: MyelinDocument,
  span: SourceSpan,
  entity: string,
  previewElementId?: string,
): ReviewSourceMapping {
  return {
    file: portableSourceName(document.sourceFile),
    startLine: span.start.line,
    endLine: span.end.line,
    entity,
    previewElementId,
  };
}

function flattenElements(elements: StructuralNode[]): UiElement[] {
  return elements.flatMap((node) => node.nodeKind === "element"
    ? [node, ...flattenElements(node.children)]
    : flattenElements(node.children));
}

function findParentId(elements: StructuralNode[], target: string, parent?: string): string | undefined {
  for (const node of elements) {
    if (node.nodeKind === "element" && node.id === target) return parent;
    const found = findParentId(node.children, target, node.nodeKind === "element" ? node.id : parent);
    if (found) return found;
  }
  return undefined;
}

function describeChange(kind: ChangeKind, before: unknown, after: unknown): string {
  if (kind === "added") return `Added ${formatValue(after)}.`;
  if (kind === "removed") return `Removed ${formatValue(before)}.`;
  return `Changed from ${formatValue(before)} to ${formatValue(after)}.`;
}

function semanticValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(semanticValue);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .filter(([key]) => key !== "span" && !key.endsWith("Span"))
    .map(([key, child]) => [key, semanticValue(child)]));
}

function formatValue(value: unknown): string {
  const json = stableJson(value);
  return json.length > 180 ? `${json.slice(0, 177)}…` : json;
}

function stableJson(value: unknown): string {
  return JSON.stringify(sortValue(value)) ?? "undefined";
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, child]) => [key, sortValue(child)]),
  );
}

async function readOptionalArtifact(file?: string): Promise<ResolutionArtifact | undefined> {
  if (!file) return undefined;
  return readResolutionArtifact(file);
}

function portableSourceName(file: string): string {
  if (path.isAbsolute(file)) return path.basename(file);
  if (path.win32.isAbsolute(file)) return path.win32.basename(file);
  return file.replaceAll("\\", "/");
}
