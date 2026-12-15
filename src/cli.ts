#!/usr/bin/env node
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { buildDocument } from "./build.js";
import { validateCapabilityBindings } from "./capability-checker.js";
import { validateProject } from "./component-checker.js";
import { findConfig, loadConfig } from "./config-loader.js";
import { getTargetConfigs, type MyelinConfig } from "./config.js";
import { formatDiagnostic, MyelinError, errorDiagnostic } from "./diagnostics.js";
import { formatMyelin } from "./formatter.js";
import { validateIntegrationBindings } from "./integration-lowering.js";
import { parseMyelin } from "./parser.js";
import { validateProductOperations } from "./product-lowering.js";
import { loadProject, sortProjectDiagnostics } from "./project.js";
import { loadSemanticReview } from "./review/model.js";
import { startReviewServer } from "./review/server.js";
import {
  createResolutionLock,
  MockResolver,
  type AgentResolver,
  type ResolverFactory,
} from "./resolver.js";
import type { LanguageVersion } from "./types.js";
import { validateDocument } from "./validate.js";
import { ArtifactError, canonicalJson, resolutionDigest } from "./resolution/canonical.js";
import { artifactDiagnostic, readResolutionArtifact, type ResolutionArtifact } from "./resolution/artifact.js";
import { analyzeProductMigration } from "./migration.js";
import { inspectResolution, type ProtectedResolutionVerification } from "./resolution/inspect.js";
import { type ApprovalPayloadV1, type Attestation, type ResolutionProposalV2 } from "./resolution/contracts.js";
import { verifyProposalContext } from "./resolution/context.js";
import { checkProposalSource } from "./resolution/identity.js";
import {
  authorizeResolution,
  createProducerPayload,
  loadPrivateSigningKey,
  parsePrivateKey,
  readAttestation,
  readTrustPolicySnapshot,
  readVerificationContext,
  readVerificationReceipt,
  signApprovalAttestationWithAgent,
  signApprovalAttestationWithKey,
  signAttestationWithAgent,
  signAttestationWithKey,
  verifyTrustTransition,
  verifyReceiptAttestation,
} from "./resolution/trust.js";
import {
  generateResolutionProposalV2,
  loadConfiguredResolutionResolver,
  MockResolverV2,
  reconstructConfiguredResolutionResolverIdentity,
  type ResolutionResolverV2,
} from "./resolution/generation.js";
import { acceptResolutionV2 } from "./resolution/acceptance.js";
import {
  analyzeLegacyResolutionMigration,
  applyLegacyResolutionMigrationPlan,
  readLegacyMigrationMapping,
  writeLegacyResolutionMigrationPlan,
} from "./resolution/migration.js";

interface Arguments {
  command?: string;
  positional: string[];
  flags: Map<string, string | boolean>;
}

async function readConfiguredAttestations(files: readonly string[], cwd: string): Promise<Attestation[]> {
  return Promise.all(files.map((file) => readAttestation(path.resolve(cwd, file))));
}

async function main(): Promise<void> {
  const args = parseArguments(process.argv.slice(2));
  if (!args.command || args.command === "--help" || args.flags.has("help") || args.command === "help") {
    printHelp();
    return;
  }

  const cwd = process.cwd();
  const explicitConfig = flagString(args, "config");
  const configPath = explicitConfig ? path.resolve(cwd, explicitConfig) : await findConfig(cwd);
  const config = configPath ? await loadConfig(configPath) : undefined;
  const artifactVersion = flagString(args, "artifact-version");
  if (args.flags.has("artifact-version") && artifactVersion !== "1" && artifactVersion !== "2") {
    throw new MyelinError("Invalid artifact version.", [errorDiagnostic("MYL2200", "`--artifact-version` must be 1 or 2.")]);
  }
  if ((args.flags.has("lock") && args.flags.has("proposal")) || (artifactVersion === "1" && config?.resolution.artifactVersion === 2)) {
    throw new MyelinError("Ambiguous artifact selection.", [errorDiagnostic("MYL2200", "Select one explicit artifact; v2 configuration cannot fall back to v1.")]);
  }
  const v2 = artifactVersion === "2" || config?.resolution.artifactVersion === 2 || args.flags.has("proposal");
  if (args.command === "resolution" || (v2 && ["check", "resolve", "build", "review"].includes(args.command))) {
    const operation = args.command === "resolution" ? args.positional.shift() : args.command;
    if (!operation || !["status", "attest", "approve", "verify", "migrate", "policy-verify", "receipt-sign", "receipt-verify", "check", "resolve", "build", "review", "preview", "materialize"].includes(operation)) {
      throw new MyelinError("Unknown resolution operation.", [errorDiagnostic("MYL0001", "Use `resolution status`, `resolution attest`, `resolution approve`, or `resolution verify`.")]);
    }
    if (operation === "policy-verify") {
      const prior = await readTrustPolicySnapshot(path.resolve(cwd,
        requiredFlag(args, "prior-policy", "Select the protected predecessor policy.")));
      const transition = await readAttestation(path.resolve(cwd,
        requiredFlag(args, "transition", "Select the signed trust transition attestation.")));
      const evaluationTime = requiredFlag(args, "evaluation-time", "Pin the protected evaluation time.");
      const next = verifyTrustTransition(prior, transition, evaluationTime);
      const result = {
        disposition: "verified",
        priorPolicyDigest: resolutionDigest("trust", prior),
        nextPolicyDigest: resolutionDigest("trust", next),
        epoch: next.epoch,
      };
      if (args.flags.has("json")) console.log(JSON.stringify(result, null, 2));
      else console.log(`Verified trust transition to epoch ${next.epoch}: ${result.nextPolicyDigest}`);
      return;
    }
    if (operation === "receipt-sign") {
      const protectedVerification = await loadProtectedVerificationInputs(cwd);
      const receipt = await readVerificationReceipt(path.resolve(cwd,
        requiredFlag(args, "receipt", "Select the exact verification receipt.")));
      if (receipt.repositoryId !== protectedVerification.verificationContext.repositoryId
        || receipt.trustSnapshotDigest !== protectedVerification.verificationContext.trustSnapshotDigest) {
        throw new MyelinError("Receipt differs from protected verification context.", [
          errorDiagnostic("MYL2226", "Receipt signing cannot accept caller-selected repository or trust identities."),
        ]);
      }
      const attestation = await signPayload(args, { type: "receipt/1", receipt }, cwd);
      const verified = verifyReceiptAttestation(
        attestation,
        protectedVerification.trustPolicy,
        protectedVerification.verificationContext,
      );
      const output = requiredFlag(args, "output", "Write the detached receipt attestation with --output <file>.");
      await writeCanonical(path.resolve(cwd, output), attestation);
      if (args.flags.has("json")) console.log(JSON.stringify(verified, null, 2));
      else console.log(`Wrote verified receipt attestation: ${output}`);
      return;
    }
    if (operation === "receipt-verify") {
      const protectedVerification = await loadProtectedVerificationInputs(cwd);
      const attestation = await readAttestation(path.resolve(cwd,
        requiredFlag(args, "attestation", "Select the detached receipt attestation.")));
      const verified = verifyReceiptAttestation(
        attestation,
        protectedVerification.trustPolicy,
        protectedVerification.verificationContext,
      );
      if (args.flags.has("json")) console.log(JSON.stringify({ disposition: "verified", ...verified }, null, 2));
      else console.log(`Verified receipt attestation ${verified.attestationDigest}`);
      return;
    }
    const file = args.positional[0] ?? config?.entries[0];
    if (!file) throw new MyelinError("Source required.", [errorDiagnostic("MYL0002", "Select a configured application entry.")]);
    if (operation === "resolve") {
      if (!config || config.languageVersion !== "0.5" || config.resolution.artifactVersion !== 2) {
        throw new MyelinError("V2 configuration required.", [
          errorDiagnostic("MYL2200", "V2 resolve requires languageVersion 0.5, artifactVersion 2, project ID, and identity registry."),
        ]);
      }
      const project = await loadProject(file, cwd, "0.5");
      const resolver = await loadConfiguredResolutionResolver(config, cwd);
      const proposal = await generateResolutionProposalV2(project, config, resolver, {
        projectRoot: cwd,
        producerPrincipal: flagString(args, "producer-principal"),
        initiatingActor: flagString(args, "initiating-actor"),
      });
      const proposalPath = flagString(args, "output")
        ? path.resolve(cwd, flagString(args, "output")!)
        : defaultProposalPath(project.graph.entry, config, cwd);
      await mkdir(path.dirname(proposalPath), { recursive: true });
      await writeFile(proposalPath, canonicalJson(proposal), "utf8");
      if (args.flags.has("json")) {
        console.log(JSON.stringify({
          artifactVersion: 2,
          disposition: "unapproved",
          proposalDigest: resolutionDigest("proposal", proposal),
          proposal: path.relative(cwd, proposalPath),
          decisions: proposal.decisions.map((decision) => ({
            intentKey: decision.intentKey,
            schema: decision.schema,
            directContextDigest: decision.directContextDigest,
            transitiveContextDigest: decision.transitiveContextDigest,
            lineage: decision.lineage,
          })),
        }, null, 2));
      } else {
        console.log(`Generated unapproved v2 proposal with ${proposal.decisions.length} decision(s).`);
        console.log(`Wrote ${path.relative(cwd, proposalPath)}`);
        console.log("Approval, preview acceptance, materialization for build, and build remain fail-closed.");
      }
      return;
    }
    if (operation === "attest") {
      await attestProposal(args, config, cwd);
      return;
    }
    if (operation === "approve") {
      await approveProposal(args, config, cwd);
      return;
    }
    if (operation === "migrate") {
      const legacyLock = requiredFlag(args, "legacy-lock", "Select the exact v1 lock with `--legacy-lock <file>`.");
      const mappingFile = requiredFlag(args, "mapping", "Provide explicit authored identity mapping with `--mapping <file>`.");
      const project = await loadProject(file, cwd, config?.languageVersion ?? "0.4");
      const artifact = await readResolutionArtifact(path.resolve(cwd, legacyLock));
      if (!("lockVersion" in artifact)) {
        throw new MyelinError("Legacy v1 lock required.", [
          errorDiagnostic("MYL2216", "Migration accepts only explicit lockVersion 1 input; v2 artifacts cannot be remigrated."),
        ]);
      }
      const [mapping, source] = await Promise.all([
        readLegacyMigrationMapping(path.resolve(cwd, mappingFile)),
        readFile(path.resolve(cwd, file), "utf8"),
      ]);
      const plan = analyzeLegacyResolutionMigration(project, artifact, mapping, source);
      const output = flagString(args, "output");
      const applyDirectory = flagString(args, "apply-dir");
      if (!output && !applyDirectory && !args.flags.has("json")) {
        throw new MyelinError("Migration output must be explicit.", [
          errorDiagnostic("MYL2216", "Use --json, --output <plan.json>, or --apply-dir <new-directory>; originals are never mutated."),
        ]);
      }
      if (output) await writeLegacyResolutionMigrationPlan(plan, cwd, output, [
        file,
        legacyLock,
        mappingFile,
        ...(configPath ? [path.relative(cwd, configPath)] : []),
      ]);
      const applied = applyDirectory
        ? await applyLegacyResolutionMigrationPlan(plan, cwd, applyDirectory)
        : [];
      const result = { ...plan, applied };
      if (args.flags.has("json")) console.log(JSON.stringify(result, null, 2));
      else {
        if (output) console.log(`Wrote migration plan ${output}`);
        if (applied.length) console.log(`Wrote isolated migration output:\n${applied.map((item) => `  ${item}`).join("\n")}`);
        console.log("Migration remains unapproved and requires fresh producer and independent approval attestations.");
      }
      return;
    }
    if (operation === "preview" || operation === "materialize" || operation === "build" || operation === "review") {
      if (!config || config.languageVersion !== "0.5" || config.resolution.artifactVersion !== 2) {
        throw new MyelinError("V2 configuration required.", [
          errorDiagnostic("MYL2200", "Exact preview, materialization, and build require resolution v2 configuration."),
        ]);
      }
      if (args.flags.has("allow-unresolved")) {
        throw new MyelinError("Unresolved v2 acceptance is forbidden.", [
          errorDiagnostic("MYL2210", "`--allow-unresolved` cannot bypass exact v2 approval acceptance."),
        ]);
      }
      const proposalPath = requiredFlag(args, "proposal", "Select the exact proposal with `--proposal <file>`.");
      const proposal = await readProposal(path.resolve(cwd, proposalPath));
      const project = await loadProject(file, cwd, "0.5");
      const resolver = await reconstructConfiguredResolutionResolverIdentity(config, cwd, proposal);
      const protectedVerification = await loadProtectedVerificationInputs(cwd);
      const targetFlags = flagStrings(args, "target");
      const stage = operation === "materialize" ? "materialization"
        : operation === "build" ? "build" : "preview";
      const acceptance = await acceptResolutionV2({
        proposal,
        proposalFile: proposalPath,
        configFile: configPath,
        project,
        config,
        root: cwd,
        resolver,
        protectedVerification,
        targetIds: targetFlags,
        stage,
      });
      const receiptDirectory = flagString(args, "receipt-dir")
        ? path.resolve(cwd, flagString(args, "receipt-dir")!)
        : path.join(path.dirname(path.resolve(cwd, proposalPath)), "receipts");
      const writtenReceipts: string[] = [];
      for (const target of acceptance.targets) {
        const digest = resolutionDigest("receipt", target.receipt);
        const receiptFile = path.join(receiptDirectory, `${digest.slice("sha256:".length)}.json`);
        await writeCanonical(receiptFile, target.receipt);
        writtenReceipts.push(path.relative(cwd, receiptFile));
      }
      const result = {
        profile: acceptance.profile,
        stage: acceptance.stage,
        disposition: stage === "build" ? "built" : stage === "preview" ? "previewed" : "materialized",
        proposalDigest: acceptance.proposalDigest,
        targets: acceptance.targets.map((target, index) => ({
          target: target.target.id,
          inputDigest: target.inputDigest,
          materializationDigest: target.materializationDigest,
          outputDigest: target.outputDigest,
          previewDigest: target.previewDigest,
          receipt: writtenReceipts[index],
          files: target.inventory.map((file) => file.path),
        })),
      };
      if (args.flags.has("json")) console.log(JSON.stringify(result, null, 2));
      else {
        console.log(`Resolution v2 ${result.disposition}: ${acceptance.proposalDigest}`);
        for (const target of result.targets) {
          console.log(`  ${target.target}: input ${target.inputDigest}`);
          console.log(`    output ${target.outputDigest}`);
          console.log(`    preview ${target.previewDigest}`);
          console.log(`    receipt ${target.receipt}`);
        }
      }
      return;
    }
    const protectedVerification = operation === "verify" || hasProtectedTrustInputs()
      ? await loadProtectedVerificationInputs(cwd)
      : undefined;
    const inspection = await inspectResolution(
      file,
      config,
      cwd,
      flagString(args, "proposal") ?? flagString(args, "lock"),
      protectedVerification,
    );
    if (args.flags.has("json")) console.log(JSON.stringify(inspection, null, 2));
    else {
      console.log(`Resolution artifact: ${inspection.artifactVersion ?? "none"}; ${inspection.disposition}`);
      if (inspection.authorization) {
        console.log(`  producer: ${inspection.authorization.producer.verified ? "verified" : "rejected"}`);
        console.log(`  quorum: ${inspection.authorization.quorum.satisfied ? "satisfied" : "missing"} (${inspection.authorization.quorum.classification})`);
        console.log(`  acceptance: fail-closed (${inspection.authorization.acceptance.diagnostic}; slice 4 required)`);
      }
      for (const intent of inspection.intents) console.log(`  ${intent.intentKey.authoredId}: ${intent.intentDigest} (${intent.locator.path}:${intent.locator.startOffset}-${intent.locator.endOffset})`);
      for (const decision of inspection.decisions) {
        console.log(`  decision ${decision.intentKey.authoredId}: ${decision.schema}; ${decision.retention}; ${decision.staleness}`);
        console.log(`    direct ${decision.directContextDigest}`);
        console.log(`    transitive ${decision.transitiveContextDigest}`);
        if (decision.dependencies.length) console.log(`    depends on ${decision.dependencies.join(", ")}`);
        if (decision.invalidationReasons.length) console.log(`    invalidated by ${decision.invalidationReasons.join(", ")}`);
        if (decision.dependencyPath.length) console.log(`    dependency path ${decision.dependencyPath.join(" -> ")}`);
        if (decision.overrides.length) console.log(`    strict overrides ${decision.overrides.join(", ")}`);
      }
      for (const diagnostic of inspection.diagnostics) console.error(formatDiagnostic(diagnostic));
    }
    if (operation === "verify") {
      process.exitCode = inspection.authorization?.disposition === "authorized"
        && inspection.disposition === "approved-current" ? 0 : 1;
      return;
    }
    process.exitCode = 1;
    return;
  }

  async function attestProposal(args: Arguments, config: MyelinConfig | undefined, cwd: string): Promise<void> {
    if (!config || config.languageVersion !== "0.5" || config.resolution.artifactVersion !== 2) {
      throw new MyelinError("V2 configuration required.", [
        errorDiagnostic("MYL2200", "Producer attestation requires the current v2 source, context, and toolchain configuration."),
      ]);
    }
    const proposalPath = requiredFlag(args, "proposal", "Select the immutable proposal with `--proposal <file>`.");
    const proposal = await readProposal(path.resolve(cwd, proposalPath));
    const sourceFile = args.positional[0] ?? config.entries[0];
    if (!sourceFile) throw new MyelinError("Source required.", [errorDiagnostic("MYL0002", "Select a configured application entry.")]);
    const project = await loadProject(sourceFile, cwd, "0.5");
    checkProposalSource(proposal, project, config.resolution.projectId ?? "");
    const resolver = await reconstructConfiguredResolutionResolverIdentity(config, cwd, proposal);
    const currentSnapshot = await verifyProposalContext(proposal, project, config, cwd, resolver);
    const protectedVerification = await loadProtectedVerificationInputs(cwd);
    const { trustPolicy: policy, verificationContext: context } = protectedVerification;
    const repositoryId = context.repositoryId;
    const principal = requiredFlag(args, "principal", "Declare the producer principal with `--principal <id>`.");
    const actor = requiredFlag(args, "actor", "Declare the initiating actor with `--actor <id>`.");
    confirmActor(args, principal);
    const createdAt = requiredFlag(args, "created-at", "Pin the producer attestation time with `--created-at <RFC3339>`.");
    const payload = createProducerPayload(proposal, repositoryId, principal, actor, createdAt);
    const attestation = await signPayload(args, payload, cwd);
    const retainedOrigins = await readRetainedOrigins(config, cwd);
    const authorization = authorizeResolution({
      proposal,
      producerAttestations: [attestation],
      approvals: [],
      trustPolicy: policy,
      verificationContext: context,
      baselineReceipt: protectedVerification.baselineReceipt,
      currentAuthorityDigest: currentSnapshot.authorityDigest,
      retainedOrigins,
    });
    if (!authorization.producer.verified) throw trustFailure("Producer attestation is not authorized.", authorization);
    const output = flagString(args, "output") ?? path.join(
      path.dirname(proposalPath),
      "proposal-attestations",
      `${resolutionDigest("attestation", attestation).slice("sha256:".length)}.json`,
    );
    await writeCanonical(path.resolve(cwd, output), attestation);
    printSignedResult(args, "producer attestation", output, attestation);
  }

  async function approveProposal(args: Arguments, config: MyelinConfig | undefined, cwd: string): Promise<void> {
    if (!config || config.languageVersion !== "0.5" || config.resolution.artifactVersion !== 2) {
      throw new MyelinError("V2 configuration required.", [
        errorDiagnostic("MYL2200", "Approval requires the current v2 source, declaration, context, toolchain, and target configuration."),
      ]);
    }
    const forbiddenDigestFlags = [
      "payload", "proposal-digest", "decision-set-digest", "input-digest", "output-digest",
      "preview-digest", "policy-digest", "authority-digest", "trust-epoch",
    ].filter((name) => args.flags.has(name));
    if (forbiddenDigestFlags.length) {
      throw new MyelinError("Caller-supplied approval identities are forbidden.", [
        errorDiagnostic("MYL2223",
          `Remove ${forbiddenDigestFlags.map((name) => `--${name}`).join(", ")}; approval identities are reconstructed from the protected project root.`),
      ]);
    }
    const proposalPath = requiredFlag(args, "proposal", "Select the immutable proposal with `--proposal <file>`.");
    const proposal = await readProposal(path.resolve(cwd, proposalPath));
    const sourceFile = args.positional[0] ?? config.entries[0];
    if (!sourceFile) throw new MyelinError("Source required.", [errorDiagnostic("MYL0002", "Select a configured application entry.")]);
    const project = await loadProject(sourceFile, cwd, "0.5");
    checkProposalSource(proposal, project, config.resolution.projectId ?? "");
    const resolver = await reconstructConfiguredResolutionResolverIdentity(config, cwd, proposal);
    const protectedVerification = await loadProtectedVerificationInputs(cwd);
    const principal = requiredFlag(args, "principal", "Declare the independent approver principal with `--principal <id>`.");
    confirmActor(args, principal);
    const role = requiredFlag(args, "role", "Declare the trusted approval role with `--role <role>`.") as ApprovalPayloadV1["role"];
    if (!["design-reviewer", "security-reviewer", "release-reviewer", "administrator"].includes(role)) {
      throw new MyelinError("Invalid approval role.", [errorDiagnostic("MYL2223", "Approval role is not recognized.")]);
    }
    const signingInputs = {
      proposal,
      project,
      config,
      root: cwd,
      resolver,
      repositoryId: protectedVerification.verificationContext.repositoryId,
      targetId: flagString(args, "target"),
      trustPolicy: protectedVerification.trustPolicy,
      verificationContext: protectedVerification.verificationContext,
      approverPrincipal: principal,
      role,
      createdAt: requiredFlag(args, "created-at", "Pin approval creation time with `--created-at <RFC3339>`."),
      expiresAt: flagString(args, "expires-at") ?? null,
    };
    const signed = await signApproval(args, signingInputs, cwd);
    const { attestation, buildInput } = signed;
    const [producerAttestations, existingApprovals, retainedOrigins] = await Promise.all([
      readConfiguredAttestations(config.resolution.trust?.producerAttestations ?? [], cwd),
      readConfiguredAttestations(config.resolution.trust?.approvals ?? [], cwd),
      readRetainedOrigins(config, cwd),
    ]);
    const authorization = authorizeResolution({
      proposal,
      producerAttestations,
      approvals: [...existingApprovals, attestation],
      trustPolicy: protectedVerification.trustPolicy,
      verificationContext: protectedVerification.verificationContext,
      baselineReceipt: protectedVerification.baselineReceipt,
      currentAuthorityDigest: buildInput.authorityDigest,
      currentInputDigest: resolutionDigest("build-input", buildInput),
      retainedOrigins,
    });
    const digest = resolutionDigest("attestation", attestation);
    const created = authorization.approvals.find((entry) => entry.attestationDigest === digest);
    if (!authorization.producer.verified || !created?.valid) {
      throw trustFailure("Approval is not independently authorized.", authorization);
    }
    const output = flagString(args, "output") ?? path.join(
      path.dirname(proposalPath),
      "approvals",
      `${digest.slice("sha256:".length)}.json`,
    );
    await writeCanonical(path.resolve(cwd, output), attestation);
    printSignedResult(args, "approval attestation", output, attestation);
  }

  async function signApproval(
    args: Arguments,
    inputs: Parameters<typeof signApprovalAttestationWithKey>[0],
    cwd: string,
  ): Promise<Awaited<ReturnType<typeof signApprovalAttestationWithKey>>> {
    const methods = ["key-file", "key-stdin", "signer"].filter((name) => args.flags.has(name));
    if (methods.length !== 1) {
      throw new MyelinError("Select exactly one signing method.", [
        errorDiagnostic("MYL2220", "Use one of --key-file, --key-stdin, or --signer. Private key material is never logged or stored."),
      ]);
    }
    if (methods[0] === "key-file") {
      return await signApprovalAttestationWithKey(
        inputs,
        await loadPrivateSigningKey(path.resolve(cwd, requiredFlag(args, "key-file", ""))),
      );
    }
    if (methods[0] === "key-stdin") {
      return await signApprovalAttestationWithKey(inputs, parsePrivateKey(await readStandardInput()));
    }
    return signApprovalAttestationWithAgent(
      inputs,
      path.resolve(cwd, requiredFlag(args, "signer", "")),
      requiredFlag(args, "key-id", "External signing requires --key-id."),
      requiredFlag(args, "public-key", "External signing requires the raw base64url --public-key."),
    );
  }

  async function loadProtectedVerificationInputs(
    cwd: string,
  ): Promise<ProtectedResolutionVerification> {
    const policyFile = process.env.MYELIN_PROTECTED_TRUST_POLICY;
    const contextFile = process.env.MYELIN_PROTECTED_VERIFICATION_CONTEXT;
    const repositoryId = process.env.MYELIN_PROTECTED_REPOSITORY_ID;
    const expectedPolicyDigest = process.env.MYELIN_PROTECTED_TRUST_DIGEST;
    const expectedContextDigest = process.env.MYELIN_PROTECTED_VERIFICATION_CONTEXT_DIGEST;
    const minimumEpochText = process.env.MYELIN_PROTECTED_MINIMUM_EPOCH;
    if (!policyFile || !contextFile || !repositoryId || !expectedPolicyDigest || !expectedContextDigest
      || minimumEpochText === undefined) {
      throw new MyelinError("Pinned trust inputs are required.", [
        errorDiagnostic("MYL2221",
          "Protected verification requires out-of-band MYELIN_PROTECTED_TRUST_POLICY, MYELIN_PROTECTED_TRUST_DIGEST, MYELIN_PROTECTED_VERIFICATION_CONTEXT, MYELIN_PROTECTED_VERIFICATION_CONTEXT_DIGEST, MYELIN_PROTECTED_REPOSITORY_ID, and MYELIN_PROTECTED_MINIMUM_EPOCH runner inputs; candidate configuration and CLI arguments are never a trust root."),
      ]);
    }
    if (!/^(0|[1-9][0-9]*)$/u.test(minimumEpochText)) {
      throw new MyelinError("Invalid protected minimum epoch.", [
        errorDiagnostic("MYL2221", "`MYELIN_PROTECTED_MINIMUM_EPOCH` must be a non-negative integer."),
      ]);
    }
    const minimumEpoch = Number(minimumEpochText);
    const [pinnedPolicy, context] = await Promise.all([
      readTrustPolicySnapshot(path.resolve(cwd, policyFile)),
      readVerificationContext(path.resolve(cwd, contextFile)),
    ]);
    if (resolutionDigest("trust", pinnedPolicy) !== expectedPolicyDigest) {
      throw new MyelinError("Protected trust-root mismatch.", [
        errorDiagnostic("MYL2221", "The protected predecessor/bootstrap trust snapshot does not match its out-of-band digest pin."),
      ]);
    }
    let policy = pinnedPolicy;
    for (const transitionFile of (process.env.MYELIN_PROTECTED_TRUST_TRANSITIONS ?? "").split(",").filter(Boolean)) {
      policy = verifyTrustTransition(
        policy,
        await readAttestation(path.resolve(cwd, transitionFile)),
        context.evaluationTime,
      );
    }
    if (resolutionDigest("verification-context", context) !== expectedContextDigest
      || resolutionDigest("trust", policy) !== context.trustSnapshotDigest
      || policy.repositoryId !== repositoryId
      || context.repositoryId !== repositoryId
      || policy.epoch < minimumEpoch
      || context.minimumEpoch < minimumEpoch) {
      throw new MyelinError("Repository trust boundary mismatch.", [
        errorDiagnostic("MYL2221",
          "Protected repository, verification-context digest, or minimum epoch does not match the verified trust chain."),
      ]);
    }
    const baselineReceipt = context.baselineReceiptDigest === null
      ? null
      : await readVerificationReceipt(path.resolve(cwd,
        requiredProtectedEnvironment("MYELIN_PROTECTED_BASELINE_RECEIPT")));
    if (baselineReceipt !== null && resolutionDigest("receipt", baselineReceipt) !== context.baselineReceiptDigest) {
      throw new MyelinError("Protected baseline receipt mismatch.", [
        errorDiagnostic("MYL2226", "Protected baseline receipt does not match the pinned verification context."),
      ]);
    }
    return { trustPolicy: policy, verificationContext: context, baselineReceipt };
  }

  async function signPayload(args: Arguments, payload: Attestation["payload"], cwd: string): Promise<Attestation> {
    const methods = ["key-file", "key-stdin", "signer"].filter((name) => args.flags.has(name));
    if (methods.length !== 1) {
      throw new MyelinError("Select exactly one signing method.", [
        errorDiagnostic("MYL2220", "Use one of --key-file, --key-stdin, or --signer. Private key material is never logged or stored."),
      ]);
    }
    if (methods[0] === "key-file") {
      const key = await loadPrivateSigningKey(path.resolve(cwd, requiredFlag(args, "key-file", "")));
      return signAttestationWithKey(payload, key);
    }
    if (methods[0] === "key-stdin") {
      const key = parsePrivateKey(await readStandardInput());
      return signAttestationWithKey(payload, key);
    }
    const signer = path.resolve(cwd, requiredFlag(args, "signer", ""));
    return signAttestationWithAgent(
      payload,
      signer,
      requiredFlag(args, "key-id", "External signing requires --key-id."),
      requiredFlag(args, "public-key", "External signing requires the raw base64url --public-key."),
    );
  }

  async function readRetainedOrigins(config: MyelinConfig | undefined, cwd: string) {
    return Promise.all((config?.resolution.trust?.retainedOrigins ?? []).map(async (origin) => {
      const proposal = await readProposal(path.resolve(cwd, origin.proposal));
      const producerAttestations = await Promise.all(origin.producerAttestations
        .map((file) => readAttestation(path.resolve(cwd, file))));
      return { proposal, producerAttestations };
    }));
  }

  async function readProposal(file: string): Promise<ResolutionProposalV2> {
    const artifact = await readResolutionArtifact(file);
    if ("lockVersion" in artifact) {
      throw new MyelinError("V2 proposal required.", [
        errorDiagnostic("MYL2216", "Legacy locks have no producer provenance or independent approval."),
      ]);
    }
    return artifact;
  }

  async function writeCanonical(file: string, value: unknown): Promise<void> {
    await mkdir(path.dirname(file), { recursive: true });
    const bytes = canonicalJson(value);
    try {
      await writeFile(file, bytes, { encoding: "utf8", mode: 0o600, flag: "wx" });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST"
        || await readFile(file, "utf8") !== bytes) throw error;
    }
  }

  function confirmActor(args: Arguments, principal: string): void {
    if (flagString(args, "confirm-actor") !== principal) {
      throw new MyelinError("Explicit actor confirmation is required.", [
        errorDiagnostic("MYL2223", `Pass --confirm-actor ${principal} after verifying the external signing identity and requested scope.`),
      ]);
    }
  }

  function trustFailure(message: string, authorization: ReturnType<typeof authorizeResolution>): MyelinError {
    return new MyelinError(message, authorization.diagnostics
      .filter((entry) => entry.reason !== "slice-4-required" && entry.reason !== "insufficient-quorum")
      .map((entry) => errorDiagnostic(entry.code, entry.message)));
  }

  function requiredFlag(args: Arguments, name: string, message: string): string {
    const value = flagString(args, name);
    if (value) return value;
    throw new MyelinError(`Missing --${name}.`, [errorDiagnostic("MYL0002", message || `Pass --${name} <value>.`)]);
  }

  async function readStandardInput(): Promise<Buffer> {
    const chunks: Buffer[] = [];
    let bytes = 0;
    for await (const chunk of process.stdin) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > 65536) {
        throw new MyelinError("Signing key input is too large.", [
          errorDiagnostic("MYL2220", "Standard-input signing keys are limited to 64 KiB."),
        ]);
      }
      chunks.push(buffer);
    }
    return Buffer.concat(chunks);
  }

  function printSignedResult(args: Arguments, label: string, output: string, attestation: Attestation): void {
    if (args.flags.has("json")) {
      console.log(JSON.stringify({
        kind: label,
        output,
        attestationDigest: resolutionDigest("attestation", attestation),
        keyIds: attestation.signatures.map((entry) => entry.keyId),
      }, null, 2));
    } else {
      console.log(`Wrote ${label}: ${output}`);
      console.log(`Attestation digest: ${resolutionDigest("attestation", attestation)}`);
    }
  }

  switch (args.command) {
    case "parse":
      await parseCommand(requiredFile(args), args.flags.has("json"), config?.languageVersion);
      break;
    case "check":
      await checkCommand(requiredFile(args), args.flags.has("allow-unresolved"), config, configPath, flagString(args, "lock"));
      break;
    case "format":
      await formatCommand(requiredFile(args), args.flags.has("write"), args.flags.has("check"), config?.languageVersion);
      break;
    case "resolve":
      await resolveCommand(requiredFile(args), config, cwd, flagString(args, "lock"));
      break;
    case "build":
      await buildCommand(args.positional[0] ?? config?.entries[0], config, cwd, {
        lock: flagString(args, "lock"),
        allowUnresolved: args.flags.has("allow-unresolved"),
      });
      break;
    case "review":
      await reviewCommand(args, cwd);
      break;
    case "migrate":
      await migrationCommand(args, cwd);
      break;
    default:
      throw new MyelinError(`Unknown command: ${args.command}`, [
        errorDiagnostic("MYL0001", `Unknown command \`${args.command}\`.`),
      ]);
  }

  async function reviewCommand(args: Arguments, cwd: string): Promise<void> {
    const baseSource = args.positional[0];
    const proposedSource = args.positional[1];
    if (!baseSource || !proposedSource) {
      throw new MyelinError("Base and proposed source files are required.", [
        errorDiagnostic("MYL0006", "Usage: myelin review <base.myl> <proposed.myl> [options]"),
      ]);
    }
    const review = await loadSemanticReview({
      baseSource: path.resolve(cwd, baseSource),
      proposedSource: path.resolve(cwd, proposedSource),
      baseLock: resolveFlagPath(args, cwd, "base-lock"),
      proposedLock: resolveFlagPath(args, cwd, "proposed-lock"),
      baseConfig: resolveFlagPath(args, cwd, "base-config"),
      proposedConfig: resolveFlagPath(args, cwd, "proposed-config"),
    });
    const portValue = flagString(args, "port");
    const port = portValue ? Number(portValue) : 4174;
    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      throw new MyelinError("Invalid review port.", [
        errorDiagnostic("MYL0007", "`--port` must be an integer from 0 to 65535."),
      ]);
    }
    const server = await startReviewServer(review, { port });
    console.log(`Myelin semantic review: ${server.url}`);
    console.log(`Comparing ${baseSource} → ${proposedSource}`);
    console.log("Press Ctrl+C to stop.");
  }

  async function migrationCommand(args: Arguments, cwd: string): Promise<void> {
    const file = requiredFile(args);
    const project = await loadProject(file, cwd, "0.4");
    const report = analyzeProductMigration(project);
    if (args.flags.has("apply")) {
      throw new MyelinError("Automatic product migration refused.", [
        errorDiagnostic(
          "MYL6061",
          "No migration was applied: product intent, integration identity, authority profiles, outcome language, and phase targets require explicit author decisions.",
          project.entry.span,
          "Write the reviewed 0.6 source to a separate path, then use semantic review and trace-equivalence checks before replacing 0.4 source.",
        ),
      ]);
    }
    const output = flagString(args, "output");
    if (output) {
      const destination = path.resolve(cwd, output);
      const sourceFiles = new Set(project.graph.modules.map((module) =>
        path.resolve(cwd, module.path)));
      if (sourceFiles.has(destination)) {
        throw new MyelinError("Migration report would overwrite source.", [
          errorDiagnostic(
            "MYL6063",
            "`--output` must name a separate report file and cannot replace any loaded Myelin source module.",
            project.entry.span,
          ),
        ]);
      }
      await mkdir(path.dirname(destination), { recursive: true });
      await writeFile(destination, `${JSON.stringify(report, null, 2)}\n`, "utf8");
      console.log(`Wrote migration analysis ${path.relative(cwd, destination)}`);
      return;
    }
    if (!args.flags.has("json")) {
      throw new MyelinError("Migration analysis output must be explicit.", [
        errorDiagnostic("MYL6062", "Use `--output <report.json>` or `--json`; source is never mutated implicitly.", project.entry.span),
      ]);
    }
    console.log(JSON.stringify(report, null, 2));
  }
}

async function parseCommand(file: string, json: boolean, languageVersion?: LanguageVersion): Promise<void> {
  const document = await readDocument(file, languageVersion);
  if (json) console.log(JSON.stringify(document, null, 2));
  else {
    console.log(`Parsed ${file}`);
    console.log(`  app: ${document.name}`);
    console.log(`  soft intents: ${document.softIntents.length}`);
    console.log(`  root elements: ${document.structure.length}`);
    console.log(`  information: ${document.information.length}`);
    console.log(`  state: ${document.state.length}`);
    console.log(`  actions: ${document.actions.length}`);
  }
}

async function checkCommand(
  file: string,
  allowUnresolved: boolean,
  config?: MyelinConfig,
  configPath?: string,
  explicitLock?: string,
): Promise<void> {
  const artifact = explicitLock ? await readLock(path.resolve(explicitLock)) : undefined;
  if (explicitLock && !artifact) throw new MyelinError("Selected artifact does not exist.", [
    errorDiagnostic("MYL2200", "Explicit `--lock` selection cannot silently fall back to source-only checking."),
  ]);
  if (artifact && "artifactVersion" in artifact) {
    const inspection = await inspectResolution(file, config, process.cwd(), explicitLock);
    throw new MyelinError("V2 acceptance unavailable.", inspection.diagnostics);
  }
  const languageVersion = config?.languageVersion;
  if (languageVersion === "0.3" || languageVersion === "0.4" || languageVersion === "0.6") {
    const project = await loadProject(file, process.cwd(), languageVersion);
    const diagnostics = [
      ...project.diagnostics,
      ...[...project.documents.values()].flatMap((document) =>
        validateDocument(document, { allowUnresolved, languageVersion, resolution: document === project.entry ? artifact : undefined }).diagnostics),
      ...validateProject(project).diagnostics,
      ...(languageVersion === "0.6" ? validateProductOperations(project) : []),
    ];
    if (languageVersion === "0.4" || languageVersion === "0.6") {
      if (!config) {
        diagnostics.push(errorDiagnostic("MYL5005", "Myelin 0.4 capability checking requires trusted project configuration.", project.entry.span));
      } else {
        for (const target of getTargetConfigs(config)) {
          diagnostics.push(...validateCapabilityBindings(project, config, target, configPath ?? "myelin.config").diagnostics);
          diagnostics.push(...validateIntegrationBindings(project, config, target, configPath ?? "myelin.config").diagnostics);
        }
      }
    }
    const ordered = sortProjectDiagnostics(diagnostics);
    if (ordered.some((diagnostic) => diagnostic.severity === "error")) {
      throw new MyelinError("Myelin project validation failed.", ordered);
    }
    console.log(`Checked ${file}: valid project graph ${project.graph.hash}`);
    return;
  }
  const document = await readDocument(file, languageVersion);
  const validation = validateDocument(document, { allowUnresolved, languageVersion, resolution: artifact });
  if (!validation.valid) throw new MyelinError("Myelin validation failed.", validation.diagnostics);
  console.log(`Checked ${file}: valid`);
}

async function formatCommand(file: string, write: boolean, check: boolean, languageVersion?: LanguageVersion): Promise<void> {
  if (write && check) {
    throw new MyelinError("Choose either --write or --check.", [
      errorDiagnostic("MYL0005", "`myelin format` cannot use `--write` and `--check` together."),
    ]);
  }
  const absolute = path.resolve(file);
  const source = await readFile(absolute, "utf8");
  const result = formatMyelin(source, file, languageVersion);
  if (!result.formatted) throw new MyelinError("Myelin formatting failed.", result.diagnostics);
  if (check) {
    if (result.changed) {
      throw new MyelinError("Myelin formatting check failed.", [
        errorDiagnostic("MYL4002", `${file} is not canonically formatted.`),
      ]);
    }
    console.log(`Checked formatting: ${file}`);
    return;
  }
  if (write) {
    if (result.changed) await writeFile(absolute, result.formatted, "utf8");
    console.log(`${result.changed ? "Formatted" : "Already formatted"} ${file}`);
    return;
  }
  process.stdout.write(result.formatted);
}

async function resolveCommand(
  file: string,
  config: MyelinConfig | undefined,
  cwd: string,
  explicitLock?: string,
): Promise<void> {
  const document = await readDocument(file, config?.languageVersion);
  const strictValidation = validateDocument(document, { allowUnresolved: true });
  if (!strictValidation.valid) {
    throw new MyelinError("Myelin validation failed.", strictValidation.diagnostics);
  }
  const resolver = await loadResolver(config, cwd);
  const lock = await createResolutionLock(document, resolver, {
    projectRoot: cwd,
    targetIds: config ? getTargetConfigs(config).map((target) => target.id) : [],
  });
  const lockPath = explicitLock
    ? path.resolve(cwd, explicitLock)
    : defaultLockPath(file, config, cwd);
  await mkdir(path.dirname(lockPath), { recursive: true });
  await writeFile(lockPath, `${JSON.stringify(lock, null, 2)}\n`, "utf8");
  console.log(`Resolved ${document.softIntents.length} soft intent(s) with ${resolver.id}@${resolver.version}`);
  console.log(`Wrote ${path.relative(cwd, lockPath)}`);
}

async function buildCommand(
  file: string | undefined,
  config: MyelinConfig | undefined,
  cwd: string,
  options: { lock?: string; allowUnresolved: boolean },
): Promise<void> {
  if (!file) {
    throw new MyelinError("No build entry was provided.", [
      errorDiagnostic("MYL0003", "Pass a source file or declare `entries` in myelin.config.ts."),
    ]);
  }
  if (!config) {
    throw new MyelinError("No Myelin configuration found.", [
      errorDiagnostic("MYL0004", "Create myelin.config.ts or pass `--config <path>`."),
    ]);
  }
  const project = config.languageVersion === "0.3" || config.languageVersion === "0.4" || config.languageVersion === "0.6"
    ? await readProject(file, cwd, config.languageVersion)
    : undefined;
  const document = project?.entry ?? await readDocument(file, config.languageVersion);
  const lockPath = options.lock
    ? path.resolve(cwd, options.lock)
    : defaultLockPath(file, config, cwd);
  const lock = await readLock(lockPath);
  const outputs = await buildDocument(document, lock, config, cwd, options.allowUnresolved, project);
  for (const output of outputs) {
    console.log(`Built target ${output.targetId}:`);
    for (const generated of output.files) console.log(`  ${path.relative(cwd, generated)}`);
  }

  async function readProject(file: string, cwd: string, languageVersion: LanguageVersion) {
    const project = await loadProject(file, cwd, languageVersion);
    const diagnostics = sortProjectDiagnostics([
      ...project.diagnostics,
      ...[...project.documents.values()].flatMap((document) =>
        validateDocument(document, { allowUnresolved: true, languageVersion }).diagnostics),
      ...validateProject(project).diagnostics,
    ]);
    if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
      throw new MyelinError("Myelin project graph failed.", diagnostics);
    }
    return project;
  }
}

async function readDocument(file: string, languageVersion: LanguageVersion = "0.1") {
  const absolute = path.resolve(file);
  const source = await readFile(absolute, "utf8");
  const relative = path.relative(process.cwd(), absolute);
  const sourceName = relative && !relative.startsWith("..") ? relative : absolute;
  const result = parseMyelin(source, sourceName, languageVersion);
  if (!result.document) throw new MyelinError("Myelin parsing failed.", result.diagnostics);
  return result.document;
}

async function readLock(file: string): Promise<ResolutionArtifact | undefined> {
  try {
    return await readResolutionArtifact(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

async function loadResolver(config: MyelinConfig | undefined, cwd: string): Promise<AgentResolver> {
  const provider = config?.resolution.provider;
  if (!provider || provider.adapter === "mock") return new MockResolver();
  if (!provider.module) {
    throw new MyelinError("Resolver module is missing.", [
      errorDiagnostic("MYL3100", `Provider \`${provider.adapter}\` requires a module path.`),
    ]);
  }

  const moduleUrl = pathToFileURL(path.resolve(cwd, provider.module)).href;
  const loaded = await import(moduleUrl) as { createResolver?: ResolverFactory; default?: ResolverFactory };
  const factory = loaded.createResolver ?? loaded.default;
  if (typeof factory !== "function") {
    throw new MyelinError("Resolver module is invalid.", [
      errorDiagnostic("MYL3101", "Resolver modules must export `createResolver(options)` or a default factory."),
    ]);
  }
  return factory(provider.options);
}

function defaultLockPath(file: string, config: MyelinConfig | undefined, cwd: string): string {
  const directory = config?.resolution.lockDirectory ?? ".myelin";
  const base = path.basename(file, path.extname(file));
  return path.resolve(cwd, directory, `${base}.lock.json`);
}

function defaultProposalPath(entry: string, config: MyelinConfig, cwd: string): string {
  const directory = config.resolution.lockDirectory ?? ".myelin";
  const entryKey = resolutionDigest("entry", { projectId: config.resolution.projectId, entry }).slice("sha256:".length);
  return path.resolve(cwd, directory, "resolutions", entryKey, "proposal.json");
}

function requiredFile(args: Arguments): string {
  const file = args.positional[0];
  if (!file) {
    throw new MyelinError("A source file is required.", [
      errorDiagnostic("MYL0002", `Usage: myelin ${args.command} <file>`),
    ]);
  }
  return file;
}

function parseArguments(values: string[]): Arguments {
  const [command, ...rest] = values;
  const positional: string[] = [];
  const flags = new Map<string, string | boolean>();
  for (let index = 0; index < rest.length; index += 1) {
    const value = rest[index]!;
    if (!value.startsWith("--")) {
      positional.push(value);
      continue;
    }
    const name = value.slice(2);
    const next = rest[index + 1];
    if (next && !next.startsWith("--")) {
      flags.set(name, next);
      index += 1;
    } else {
      flags.set(name, true);
    }
  }
  return { command, positional, flags };
}

function flagString(args: Arguments, name: string): string | undefined {
  const value = args.flags.get(name);
  return typeof value === "string" ? value : undefined;
}

function flagStrings(args: Arguments, name: string): string[] {
  const value = flagString(args, name);
  return value ? value.split(",").filter(Boolean) : [];
}

function resolveFlagPath(args: Arguments, cwd: string, name: string): string | undefined {
  const value = flagString(args, name);
  return value ? path.resolve(cwd, value) : undefined;
}

function hasProtectedTrustInputs(): boolean {
  return Object.keys(process.env).some((name) => name.startsWith("MYELIN_PROTECTED_"));
}

function requiredProtectedEnvironment(name: string): string {
  const value = process.env[name];
  if (value) return value;
  throw new MyelinError("Protected runner input required.", [
    errorDiagnostic("MYL2226", `The protected verification context requires ${name}.`),
  ]);
}

function printHelp(): void {
  console.log(`Myelin v0.1

Usage:
  myelin parse <file> [--json]
  myelin check <file> [--allow-unresolved]
  myelin format <file> [--check | --write]
  myelin resolve <file> --artifact-version 2 [--config <file>] [--output <proposal.json>]
    [--producer-principal <id>] [--initiating-actor <id>] [--json]
  myelin build [file] [--config <file>] [--lock <file>] [--allow-unresolved]
  myelin review <base.myl> <proposed.myl> [--base-lock <file>] [--proposed-lock <file>]
    [--base-config <file>] [--proposed-config <file>] [--port <number>]
  myelin migrate <0.4-entry.myl> (--output <report.json> | --json) [--apply]
  myelin resolution status <file> [--proposal <file>] [--json]
  myelin resolution migrate <legacy-entry.myl> --legacy-lock <v1-lock.json> --mapping <mapping.json>
    [--output <plan.json>] [--apply-dir <new-directory>] [--json]
  myelin resolution policy-verify --prior-policy <file> --transition <attestation.json>
    --evaluation-time <RFC3339> [--json]
  myelin resolution receipt-sign --receipt <receipt.json> --output <attestation.json>
    (--key-file <pkcs8> | --key-stdin | --signer <program>) with protected MYELIN_PROTECTED_* inputs
  myelin resolution receipt-verify --attestation <attestation.json> [--json]
    with protected MYELIN_PROTECTED_* inputs
  myelin resolution attest <file> --proposal <file> --principal <id> --actor <id>
    --created-at <RFC3339> --confirm-actor <principal> (--key-file <pkcs8> | --key-stdin | --signer <program>)
    with protected MYELIN_PROTECTED_* runner environment
  myelin resolution approve <file>
    (fails closed until slice 4 can independently recompute exact approval bindings)
  myelin resolution verify <file> --proposal <file> [--json]
  myelin resolution preview <file> --proposal <file> [--target <id[,id...]>] [--receipt-dir <dir>] [--json]
  myelin resolution materialize <file> --proposal <file> [--target <id[,id...]>] [--receipt-dir <dir>] [--json]
  myelin build <file> --artifact-version 2 --proposal <file> [--target <id[,id...]>] [--receipt-dir <dir>] [--json]
  myelin check <file> --artifact-version 2 [--proposal <file>] [--json]

Build rejects unresolved soft intent by default. The --allow-unresolved escape hatch
uses backend defaults only in legacy mode and should only be used for exploration.
V2/0.5 supports deterministic bounded proposal generation, detached producer
signing, offline trust/quorum verification, and context/status inspection.
Legacy migration is analysis-first, requires explicit authored identity and
predecessor mappings, preserves originals, and never translates a v1 lock into
producer provenance or approval.
Trust roots and evaluation context must be supplied through protected
MYELIN_PROTECTED_* runner environment and digest-pinned;
candidate repository configuration may identify evidence but never establishes trust.
Approval signing, preview, materialization, and build reconstruct exact inputs from
the trusted project root. V2 acceptance requires current producer trust, exact-input
approval quorum, deterministic inventory equality, and protected trust inputs.
--allow-unresolved never bypasses v2 acceptance. V1 is not approval.
If configuration omits targets, build uses the vanilla web target and writes to dist/.`);
}

main().catch((error: unknown) => {
  if (process.argv.includes("--json")) {
    const diagnostics = error instanceof MyelinError ? error.diagnostics
      : error instanceof ArtifactError ? [artifactDiagnostic(error)]
      : [errorDiagnostic("MYL0000", "Operation failed; no artifact was accepted.")];
    console.log(JSON.stringify({ diagnostics }, null, 2));
  } else if (error instanceof ArtifactError) {
    console.error(formatDiagnostic(artifactDiagnostic(error)));
  } else if (error instanceof MyelinError) {
    console.error(error.message);
    for (const diagnostic of error.diagnostics) console.error(formatDiagnostic(diagnostic));
  } else if (error instanceof Error) {
    console.error(error.stack ?? error.message);
  } else {
    console.error(String(error));
  }
  process.exitCode = 1;
});
