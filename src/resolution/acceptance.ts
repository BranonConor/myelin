import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { validateCapabilityBindings, type CapabilityManifest } from "../capability-checker.js";
import { validateProject } from "../component-checker.js";
import { getTargetConfigs, type MyelinConfig, type TargetConfig } from "../config.js";
import { loadConfig } from "../config-loader.js";
import { errorDiagnostic, MyelinError } from "../diagnostics.js";
import { mergeCapabilityManifests, validateIntegrationBindings } from "../integration-lowering.js";
import { loadProject } from "../project.js";
import { materializeAcceptedResolutionV2 } from "../resolved.js";
import { validateTraceEquivalence } from "../trace-equivalence.js";
import { generateAcceptedVanilla } from "../targets/vanilla.js";
import type { GeneratedFile } from "../targets/types.js";
import type { MyelinProject } from "../types.js";
import { validateDocument } from "../validate.js";
import { ArtifactError, canonicalJson, compareUtf8, rawDigest, resolutionDigest } from "./canonical.js";
import {
  outputInventorySchema,
  previewSchema,
  stageReceiptSchema,
  type Attestation,
  type BuildInputV2,
  type OutputInventoryV1,
  type PreviewV1,
  type ResolutionProposalV2,
  type StageReceiptV1,
  type TrustPolicy,
  type VerificationContextV1,
  type VerificationReceipt,
} from "./contracts.js";
import {
  createApprovalBuildInput,
  verifyProposalContext,
  type ResolverImplementationIdentity,
} from "./context.js";
import { checkProposalSource } from "./identity.js";
import { reconstructConfiguredResolutionResolverIdentity } from "./generation.js";
import { parseSchema } from "./schema.js";
import {
  authorizeResolution,
  readAttestation,
  type ResolutionAuthorization,
} from "./trust.js";

export interface ProtectedAcceptanceInputs {
  trustPolicy: TrustPolicy;
  verificationContext: VerificationContextV1;
  baselineReceipt: VerificationReceipt | null;
}

export interface ResolutionAcceptanceOptions {
  proposal: ResolutionProposalV2;
  proposalFile?: string;
  configFile?: string;
  project: MyelinProject;
  config: MyelinConfig;
  root: string;
  resolver: ResolverImplementationIdentity;
  protectedVerification: ProtectedAcceptanceInputs;
  targetIds?: readonly string[];
  stage: "preview" | "materialization" | "build";
}

export interface AcceptedTarget {
  target: TargetConfig;
  outputDirectory: string;
  buildInput: BuildInputV2;
  inputDigest: string;
  materializationDigest: string;
  files: GeneratedFile[];
  inventory: OutputInventoryV1;
  outputDigest: string;
  preview: PreviewV1;
  previewDigest: string;
  receipt: StageReceiptV1;
  authorization: ResolutionAuthorization;
}

export interface ResolutionAcceptance {
  profile: "myelin-resolution-acceptance/1";
  stage: ResolutionAcceptanceOptions["stage"];
  proposalDigest: string;
  targets: AcceptedTarget[];
}

export async function acceptResolutionV2(
  options: ResolutionAcceptanceOptions,
): Promise<ResolutionAcceptance> {
  const entry = options.project.graph.entry;
  const languageVersion = options.project.entry.languageVersion;
  const stage = options.stage;
  const proposalFile = options.proposalFile;
  const configFile = options.configFile;
  const configuredRoot = options.root;
  const proposal = structuredClone(options.proposal);
  const protectedVerification = structuredClone(options.protectedVerification);
  const configuredConfig = structuredClone(options.config);
  const targetIds = options.targetIds ? [...options.targetIds] : undefined;
  const root = await realpath(path.resolve(configuredRoot));
  const [project, config] = await Promise.all([
    loadProject(entry, root, languageVersion),
    configFile
      ? loadConfig(path.resolve(root, configFile))
      : Promise.resolve(configuredConfig),
  ]);
  const resolver = await reconstructConfiguredResolutionResolverIdentity(config, root, proposal);
  checkProposalSource(proposal, project, config.resolution.projectId ?? "");
  const snapshot = await verifyProposalContext(proposal, project, config, root, resolver);
  const targets = selectedTargets(config, targetIds);
  const validationDiagnostics = [
    ...project.diagnostics,
    ...[...project.documents.values()].flatMap((document) =>
      validateDocument(document, { allowUnresolved: true, languageVersion: document.languageVersion }).diagnostics),
    ...validateProject(project).diagnostics,
  ];
  if (validationDiagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    throw new MyelinError("Resolution v2 source validation failed.", validationDiagnostics);
  }

  const producerAttestations = await readEvidence(config.resolution.trust?.producerAttestations ?? [], root);
  const configuredApprovals = await readEvidence(config.resolution.trust?.approvals ?? [], root);
  const retainedOrigins = await Promise.all((config.resolution.trust?.retainedOrigins ?? []).map(async (origin) => {
    const { readResolutionArtifact } = await import("./artifact.js");
    const retained = await readResolutionArtifact(path.resolve(root, origin.proposal));
    if ("lockVersion" in retained) throw new ArtifactError("", "Retained origin must be a v2 proposal.", "MYL2216");
    return {
      proposal: retained,
      producerAttestations: await readEvidence(origin.producerAttestations, root),
    };
  }));
  const program = materializeAcceptedResolutionV2(project.entry, proposal, project);
  const materializationDigest = resolutionDigest("output", {
    profile: "myelin-closed-materialization/1",
    proposalDigest: resolutionDigest("proposal", proposal),
    tokens: program.tokens,
  });
  const accepted: AcceptedTarget[] = [];

  for (const target of targets) {
    const outputDirectory = resolveOutputDirectory(root, target.outDir);
    const capability = validateCapabilityBindings(project, config, target);
    const integration = validateIntegrationBindings(project, config, target);
    const diagnostics = [...capability.diagnostics, ...integration.diagnostics];
    if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
      throw new MyelinError(`Target ${target.id} authority validation failed.`, diagnostics);
    }
    const manifest = mergeCapabilityManifests(project, target, [capability.manifest, integration.manifest]);
    const buildInput = createApprovalBuildInput(
      proposal,
      project,
      config,
      protectedVerification.verificationContext.repositoryId,
      snapshot,
      target.id,
    );
    const inputDigest = resolutionDigest("build-input", buildInput);
    const approvals = configuredApprovals.filter((attestation) =>
      attestation.payload.type === "approval/1" && attestation.payload.inputDigest === inputDigest);
    const authorization = authorizeResolution({
      proposal,
      producerAttestations,
      approvals,
      trustPolicy: protectedVerification.trustPolicy,
      verificationContext: protectedVerification.verificationContext,
      baselineReceipt: protectedVerification.baselineReceipt,
      currentAuthorityDigest: buildInput.authorityDigest,
      currentInputDigest: inputDigest,
      retainedOrigins,
    });
    const blocking = authorization.diagnostics.filter((diagnostic) =>
      !["baseline-unverified", "authority-changed"].includes(diagnostic.reason));
    if (authorization.disposition !== "authorized"
      || !authorization.producer.verified
      || !authorization.quorum.satisfied
      || blocking.length > 0) {
      throw new MyelinError(`Target ${target.id} is not approved for the exact current input.`, blocking.map((diagnostic) =>
        errorDiagnostic(diagnostic.code, diagnostic.message)));
    }

    const generated = generateTarget(program, target, manifest);
    const files = bindGeneratedManifest(generated, buildInput, inputDigest, materializationDigest);
    validateGeneratedFiles(files);
    if (project.entry.languageVersion === "0.6" || project.entry.languageVersion === "0.7") validateGeneratedTrace(project, files);
    const inventory = createOutputInventory(files);
    const outputDigest = resolutionDigest("output", inventory);
    const preview = createPreview(buildInput, inputDigest, outputDigest);
    const previewDigest = resolutionDigest("preview", preview);
    const approvalEnvelopeDigests = authorization.approvals
      .filter((approval) => approval.valid)
      .map((approval) => approval.attestationDigest)
      .sort(compareUtf8);
    const receipt = parseSchema(stageReceiptSchema, {
      kind: "myelin-stage-receipt",
      version: 1,
      profile: "myelin-exact-stage-acceptance/1",
      stage,
      status: "accepted",
      repositoryId: buildInput.repositoryId,
      projectId: buildInput.projectId,
      entry: buildInput.entry,
      target: buildInput.target,
      inputDigest,
      proposalDigest: buildInput.proposalDigest,
      decisionSetDigest: buildInput.decisionSetDigest,
      approvalEnvelopeDigests,
      trustSnapshotDigest: protectedVerification.verificationContext.trustSnapshotDigest,
      trustEpoch: protectedVerification.trustPolicy.epoch,
      verificationContextDigest: resolutionDigest("verification-context", protectedVerification.verificationContext),
      policyDigests: buildInput.policyDigests,
      toolchainDigest: buildInput.toolchainDigest,
      runtime: proposal.toolchain.runtime,
      backend: proposal.toolchain.targetBackend,
      materializationDigest,
      outputInventoryDigest: outputDigest,
      previewDigest,
    });
    accepted.push({
      target,
      outputDirectory,
      buildInput,
      inputDigest,
      materializationDigest,
      files,
      inventory,
      outputDigest,
      preview,
      previewDigest,
      receipt,
      authorization,
    });
  }

  const proposalDigest = resolutionDigest("proposal", proposal);
  if (stage === "build") {
    await publishAcceptedTargets(accepted, {
      root,
      project,
      config,
      proposalFile,
      configFile,
    }, async () => {
      const currentProject = await loadProject(entry, root, languageVersion);
      const currentConfig = configFile
        ? await loadConfig(path.resolve(root, configFile))
        : config;
      checkProposalSource(proposal, currentProject, currentConfig.resolution.projectId ?? "");
      const current = await verifyProposalContext(proposal, currentProject, currentConfig, root, resolver);
      const currentProgram = materializeAcceptedResolutionV2(currentProject.entry, proposal, currentProject);
      const currentMaterializationDigest = resolutionDigest("output", {
        profile: "myelin-closed-materialization/1",
        proposalDigest,
        tokens: currentProgram.tokens,
      });
      for (const target of accepted) {
        const currentTarget = selectedTargets(currentConfig, [target.target.id])[0]!;
        const reconstructed = createApprovalBuildInput(
          proposal,
          currentProject,
          currentConfig,
          protectedVerification.verificationContext.repositoryId,
          current,
          target.target.id,
        );
        if (canonicalJson(reconstructed) !== canonicalJson(target.buildInput)) {
          throw new ArtifactError("/buildInput", "Build input changed during generation.", "MYL2206");
        }
        if (resolveOutputDirectory(root, currentTarget.outDir) !== target.outputDirectory) {
          throw new ArtifactError("/targets/outDir", "Output directory changed during generation.", "MYL2206");
        }
        const capability = validateCapabilityBindings(currentProject, currentConfig, currentTarget);
        const integration = validateIntegrationBindings(currentProject, currentConfig, currentTarget);
        const diagnostics = [...capability.diagnostics, ...integration.diagnostics];
        if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
          throw new MyelinError(`Target ${currentTarget.id} authority changed during generation.`, diagnostics);
        }
        const manifest = mergeCapabilityManifests(
          currentProject,
          currentTarget,
          [capability.manifest, integration.manifest],
        );
        const currentFiles = bindGeneratedManifest(
          generateTarget(currentProgram, currentTarget, manifest),
          reconstructed,
          target.inputDigest,
          currentMaterializationDigest,
        );
        validateGeneratedFiles(currentFiles);
        if (currentProject.entry.languageVersion === "0.6" || currentProject.entry.languageVersion === "0.7") validateGeneratedTrace(currentProject, currentFiles);
        if (currentMaterializationDigest !== target.materializationDigest
          || canonicalJson(createOutputInventory(currentFiles)) !== canonicalJson(target.inventory)) {
          throw new ArtifactError("/outputs", "Generated output changed during generation.", "MYL2206");
        }
      }
    });
  }
  return {
    profile: "myelin-resolution-acceptance/1",
    stage,
    proposalDigest,
    targets: accepted,
  };
}

function selectedTargets(config: MyelinConfig, ids: readonly string[] | undefined): TargetConfig[] {
  const configured = getTargetConfigs(config);
  const selected = ids?.length
    ? ids.map((id) => configured.find((target) => target.id === id)
      ?? (() => { throw new ArtifactError("/target", `Unknown target '${id}'.`, "MYL2223"); })())
    : configured;
  if (new Set(selected.map((target) => target.id)).size !== selected.length) {
    throw new ArtifactError("/target", "Duplicate target selection.", "MYL2200");
  }
  return selected;
}

function generateTarget(
  program: ReturnType<typeof materializeAcceptedResolutionV2>,
  target: TargetConfig,
  capabilityManifest: CapabilityManifest,
): GeneratedFile[] {
  if (target.type !== "vanilla") {
    throw new ArtifactError("/target/type", "Resolution v2 currently certifies only the vanilla backend.", "MYL2207");
  }
  return generateAcceptedVanilla(program, target, capabilityManifest);
}

function bindGeneratedManifest(
  files: readonly GeneratedFile[],
  input: BuildInputV2,
  inputDigest: string,
  materializationDigest: string,
): GeneratedFile[] {
  const result = files.map((file) => ({ ...file }));
  const manifest = result.find((file) => file.path === "myelin.manifest.json");
  if (!manifest) throw new ArtifactError("/outputs", "Vanilla output omitted myelin.manifest.json.", "MYL2214");
  let value: Record<string, unknown>;
  try {
    value = JSON.parse(manifest.content) as Record<string, unknown>;
  } catch {
    throw new ArtifactError("/outputs/myelin.manifest.json", "Generated manifest is not valid JSON.", "MYL2214");
  }
  value.resolutionV2 = {
    profile: input.profile,
    inputDigest,
    proposalDigest: input.proposalDigest,
    decisionSetDigest: input.decisionSetDigest,
    materializationDigest,
    target: input.target,
    toolchainDigest: input.toolchainDigest,
  };
  manifest.content = `${JSON.stringify(value, null, 2)}\n`;
  result.push({
    path: "myelin.resolution.json",
    content: `${JSON.stringify({
      profile: "myelin-generated-resolution-binding/1",
      inputDigest,
      proposalDigest: input.proposalDigest,
      decisionSetDigest: input.decisionSetDigest,
      materializationDigest,
      authorityDigest: input.authorityDigest,
      capabilityManifestDigest: input.capabilityManifestDigest,
      target: input.target,
    }, null, 2)}\n`,
  });
  return result.sort((a, b) => compareUtf8(a.path, b.path));
}

function validateGeneratedFiles(files: readonly GeneratedFile[]): void {
  const seen = new Set<string>();
  for (const file of files) {
    if (!isPortableRelativePath(file.path)) {
      throw new ArtifactError("/outputs/path", `Unsafe generated output path '${file.path}'.`, "MYL2214");
    }
    if (seen.has(file.path)) throw new ArtifactError("/outputs/path", `Duplicate generated output '${file.path}'.`, "MYL2214");
    seen.add(file.path);
    if (file.content.includes("\u0000")) throw new ArtifactError("/outputs", "Generated text contains a NUL byte.", "MYL2214");
  }
}

function createOutputInventory(files: readonly GeneratedFile[]): OutputInventoryV1 {
  return parseSchema(outputInventorySchema, files.map((file) => ({
    path: file.path,
    mediaType: mediaType(file.path),
    mode: 0o644,
    executable: false,
    encoding: "raw" as const,
    digest: rawDigest(Buffer.from(file.content, "utf8")),
  })).sort((a, b) => compareUtf8(a.path, b.path)));
}

function createPreview(input: BuildInputV2, inputDigest: string, outputDigest: string): PreviewV1 {
  const implementation = (id: string, value: unknown) => ({
    id,
    version: "1",
    contentDigest: resolutionDigest("toolchain", value),
  });
  return parseSchema(previewSchema, {
    profile: "myelin-preview/1",
    harness: implementation("myelin-static-preview", {
      profile: "myelin-static-preview/1",
      backend: input.target.implementationDigest,
    }),
    inputDigest,
    outputDigest,
    candidateOutputDigest: null,
    equivalenceReportDigest: null,
    mockScriptDigest: resolutionDigest("preview", {
      profile: "myelin-capability-mock/1",
      behavior: "deny-real-authority",
    }),
    viewport: { width: 1280, height: 720, deviceScaleFactor: 1 },
    accessibilityReportDigest: resolutionDigest("preview", {
      profile: "myelin-accessibility-review/1",
      status: "manual-obligations-retained",
    }),
    conformanceReportDigest: resolutionDigest("preview", {
      profile: "myelin-preview-conformance/1",
      inputDigest,
      outputDigest,
    }),
    browser: implementation("not-executed-static-preview", {
      profile: "myelin-static-preview-browser/1",
    }),
    manualObligations: ["browser-accessibility-review"],
  });
}

async function publishAcceptedTargets(
  targets: readonly AcceptedTarget[],
  options: Pick<ResolutionAcceptanceOptions, "proposalFile" | "configFile" | "project" | "config">
    & { root: string },
  revalidate: () => Promise<void>,
): Promise<void> {
  const root = options.root;
  const protectedPaths = new Set([
    ...options.project.graph.modules.map((module) => path.resolve(root, module.path)),
    path.resolve(root, "package-lock.json"),
    ...(options.proposalFile ? [path.resolve(root, options.proposalFile)] : []),
    ...(options.configFile ? [path.resolve(root, options.configFile)] : []),
    ...(options.config.resolution.trust?.producerAttestations ?? []).map((file) => path.resolve(root, file)),
    ...(options.config.resolution.trust?.approvals ?? []).map((file) => path.resolve(root, file)),
  ]);
  const destinations = targets.map((target) => ({
    target,
    output: target.outputDirectory,
  }));
  for (const left of destinations) {
    for (const right of destinations) {
      if (left === right) continue;
      if (left.output === right.output
        || left.output.startsWith(`${right.output}${path.sep}`)
        || right.output.startsWith(`${left.output}${path.sep}`)) {
        throw new ArtifactError("/targets/outDir", "Multi-target output directories alias or overlap.", "MYL2214");
      }
    }
    for (const protectedPath of protectedPaths) {
      if (protectedPath === left.output || protectedPath.startsWith(`${left.output}${path.sep}`)) {
        throw new ArtifactError("/targets/outDir", "Output directory would overwrite source, config, lock, approval, or key material.", "MYL2214");
      }
    }
    await assertNoSymlinkAncestors(root, path.dirname(left.output));
    try {
      const metadata = await lstat(left.output);
      if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
        throw new ArtifactError("/targets/outDir", "Existing output path must be a real directory.", "MYL2214");
      }
      const generatedPaths = new Set(left.target.inventory.map((entry) => entry.path));
      const existing = await inventoryDirectory(left.output);
      if (existing.some((entry) => !generatedPaths.has(entry.path))) {
        throw new ArtifactError("/targets/outDir",
          "Existing output directory contains files outside the exact generated output set.",
          "MYL2214");
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }

  const transactionRoot = await mkdtemp(path.join(root, ".myelin-resolution-build-"));
  const staged: Array<{ output: string; staging: string; backup: string; published: boolean; backedUp: boolean }> = [];
  try {
    for (const [index, destination] of destinations.entries()) {
      const staging = path.join(transactionRoot, `target-${index}`);
      await mkdir(staging, { recursive: false, mode: 0o700 });
      for (const file of destination.target.files) {
        const target = path.resolve(staging, file.path);
        if (!target.startsWith(`${staging}${path.sep}`)) {
          throw new ArtifactError("/outputs/path", "Generated output escaped the staging directory.", "MYL2214");
        }
        await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
        await writeFile(target, file.content, { encoding: "utf8", mode: 0o600, flag: "wx" });
        await chmod(target, 0o644);
      }
      const stagedInventory = await inventoryDirectory(staging);
      if (canonicalJson(stagedInventory) !== canonicalJson(destination.target.inventory)) {
        throw new ArtifactError("/outputs", "Staged output inventory differs from generated inventory.", "MYL2214");
      }
      staged.push({
        output: destination.output,
        staging,
        backup: `${destination.output}.myelin-backup-${process.pid}-${index}`,
        published: false,
        backedUp: false,
      });
    }
    await revalidate();
    for (const item of staged) {
      await assertNoSymlinkAncestors(root, path.dirname(item.output));
      try {
        const metadata = await lstat(item.output);
        if (metadata.isSymbolicLink() || !metadata.isDirectory()) {
          throw new ArtifactError("/targets/outDir", "Existing output path must remain a real directory.", "MYL2214");
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      try {
        await rename(item.output, item.backup);
        item.backedUp = true;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      await rename(item.staging, item.output);
      item.published = true;
    }
    for (const item of staged) if (item.backedUp) await rm(item.backup, { recursive: true, force: true });
  } catch (error) {
    const rollbackErrors: unknown[] = [];
    for (const item of [...staged].reverse()) {
      if (item.published) {
        try {
          await rm(item.output, { recursive: true, force: true });
        } catch (rollbackError) {
          rollbackErrors.push(rollbackError);
        }
      }
      if (item.backedUp) {
        try {
          await rename(item.backup, item.output);
        } catch (rollbackError) {
          rollbackErrors.push(rollbackError);
        }
      }
    }
    if (rollbackErrors.length > 0) {
      throw new AggregateError(
        [error, ...rollbackErrors],
        "Resolution publication failed and rollback was incomplete.",
      );
    }
    throw error;
  } finally {
    await rm(transactionRoot, { recursive: true, force: true });
  }
}

async function inventoryDirectory(root: string): Promise<OutputInventoryV1> {
  const { readdir } = await import("node:fs/promises");
  const entries: OutputInventoryV1 = [];
  const visit = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      const relative = path.relative(root, absolute).split(path.sep).join("/");
      if (entry.isSymbolicLink()) throw new ArtifactError("/outputs", "Staged output contains a symlink.", "MYL2214");
      if (entry.isDirectory()) await visit(absolute);
      else if (entry.isFile()) {
        const metadata = await lstat(absolute);
        if (metadata.nlink !== 1) throw new ArtifactError("/outputs", "Staged output contains a hard-linked file.", "MYL2214");
        entries.push({
          path: relative,
          mediaType: mediaType(relative),
          mode: metadata.mode & 0o777,
          executable: (metadata.mode & 0o111) !== 0,
          encoding: "raw",
          digest: rawDigest(await readFile(absolute)),
        });
      } else throw new ArtifactError("/outputs", "Staged output contains a non-file entry.", "MYL2214");
    }
  };
  await visit(root);
  entries.sort((a, b) => compareUtf8(a.path, b.path));
  return parseSchema(outputInventorySchema, entries);
}

async function assertNoSymlinkAncestors(root: string, destination: string): Promise<void> {
  const relative = path.relative(root, destination);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new ArtifactError("/targets/outDir", "Output directory escapes the project root.", "MYL2214");
  }
  let current = root;
  for (const segment of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    try {
      const metadata = await lstat(current);
      if (metadata.isSymbolicLink()) throw new ArtifactError("/targets/outDir", "Output path traverses a symlink.", "MYL2214");
      if (!metadata.isDirectory()) throw new ArtifactError("/targets/outDir", "Output path ancestor is not a directory.", "MYL2214");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
  }
}

function resolveOutputDirectory(root: string, configured: string): string {
  if (!isPortableRelativePath(configured)) {
    throw new ArtifactError("/targets/outDir", "Resolution v2 output directories must be portable project-relative paths.", "MYL2214");
  }
  if (configured.split("/").length !== 1) {
    throw new ArtifactError("/targets/outDir",
      "Resolution v2 output directories must be direct children of the trusted project root.",
      "MYL2214");
  }
  const output = path.resolve(root, configured);
  if (output === root || !output.startsWith(`${root}${path.sep}`)) {
    throw new ArtifactError("/targets/outDir", "Output directory must remain below the project root.", "MYL2214");
  }
  return output;
}

function isPortableRelativePath(value: string): boolean {
  return value.length > 0
    && !path.posix.isAbsolute(value)
    && !path.win32.isAbsolute(value)
    && !value.includes("\\")
    && !value.includes("\u0000")
    && !value.split("/").some((segment) => segment === "" || segment === "." || segment === "..");
}

function mediaType(file: string): string {
  if (file.endsWith(".html")) return "text/html";
  if (file.endsWith(".css")) return "text/css";
  if (file.endsWith(".js") || file.endsWith(".mjs")) return "text/javascript";
  if (file.endsWith(".map")) return "application/json";
  if (file.endsWith(".json")) return "application/json";
  if (file.endsWith(".svg")) return "image/svg+xml";
  return "application/octet-stream";
}

function validateGeneratedTrace(project: MyelinProject, files: readonly GeneratedFile[]): void {
  const sourceMap = files.find((file) => file.path === "myelin.sources.json");
  let generated: unknown;
  try { generated = sourceMap ? JSON.parse(sourceMap.content) : undefined; } catch { generated = undefined; }
  const trace = validateTraceEquivalence(project, project, generated);
  if (!trace.valid) throw new MyelinError("Myelin trace equivalence failed.", trace.diagnostics);
}

async function readEvidence(files: readonly string[], root: string): Promise<Attestation[]> {
  return Promise.all(files.map((file) => readAttestation(path.resolve(root, file))));
}
