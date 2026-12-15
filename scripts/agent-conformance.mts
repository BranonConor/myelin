import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstat, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { Window } from "happy-dom";
import { buildDocument } from "../src/build.js";
import type {
  IntegrationAuthorityProfileConfig,
  MyelinConfig,
  PublicConfigValue,
} from "../src/config.js";
import { lowerIntegrationDeclaration } from "../src/integration-lowering.js";
import { MyelinError } from "../src/diagnostics.js";
import { formatMyelin } from "../src/formatter.js";
import { parseMyelin } from "../src/parser.js";
import { lowerProductProject, validateProductOperations } from "../src/product-lowering.js";
import { loadProject } from "../src/project.js";
import { createSemanticReview } from "../src/review/model.js";
import { createProjectSourceMap } from "../src/source-map.js";
import { validateTraceEquivalence } from "../src/trace-equivalence.js";

interface PublicTask {
  id: string;
  prompt: string;
  candidate: string;
}

interface Truth {
  expected: "success" | "rejection";
  diagnosticCodes?: string[];
  requireAccessibility?: boolean;
  runtime?: { action: string; state: string; value: unknown };
  reviewBase?: string;
  reviewCategory?: string;
  trustedIntegration?: {
    name: string;
    authorityProfile: string;
    effectClass: "network" | "storage";
    contractDigest: string;
    operations: string[];
  };
}

interface DimensionResults {
  syntacticValidity: boolean;
  semanticCorrectness: boolean;
  authorityCompliance: boolean;
  outcomeExhaustiveness: boolean;
  productRuleCorrectness: boolean;
  accessibilityRequirements: boolean;
  buildDeterminism: boolean;
}

const root = process.cwd();
const args = process.argv.slice(2);
const candidateDir = resolveOption("--candidate-dir")
  ?? path.join(root, "examples/agent-authoring-conformance/candidates");
const output = resolveOption("--output")
  ?? path.join(root, "examples/agent-authoring-conformance/results.json");
const manifestPath = path.join(root, "examples/agent-authoring-conformance/tasks.json");
const groundTruthPath = path.join(root, "test/agent-conformance/ground-truth.json");
const harnessPath = path.join(root, "scripts/agent-conformance.mts");
const [manifestSource, groundTruthSource, harnessSource] = await Promise.all([
  readFile(manifestPath),
  readFile(groundTruthPath),
  readFile(harnessPath),
]);
const publicManifest = JSON.parse(manifestSource.toString("utf8")) as { tasks: PublicTask[] };
const groundTruth = JSON.parse(groundTruthSource.toString("utf8")) as {
  dimensions: string[];
  tasks: Record<string, Truth>;
};
const candidateRoot = await realpath(candidateDir);
const candidatePaths = new Map<string, string>();
const reviewBasePaths = new Map<string, string>();
for (const task of publicManifest.tasks) {
  const candidatePath = path.join(candidateDir, path.basename(task.candidate));
  const metadata = await lstat(candidatePath);
  if (!metadata.isFile() || metadata.isSymbolicLink()) {
    throw new Error(`Candidate ${task.id} must be a regular, non-symlink file.`);
  }
  const canonicalPath = await realpath(candidatePath);
  if (!isWithin(candidateRoot, canonicalPath)) {
    throw new Error(`Candidate ${task.id} escapes the candidate directory.`);
  }
  candidatePaths.set(task.id, canonicalPath);
  const reviewBase = groundTruth.tasks[task.id]?.reviewBase;
  if (reviewBase) {
    const reviewBasePath = path.join(candidateDir, path.basename(reviewBase));
    const reviewMetadata = await lstat(reviewBasePath);
    if (!reviewMetadata.isFile() || reviewMetadata.isSymbolicLink()) {
      throw new Error(`Review base for ${task.id} must be a regular, non-symlink file.`);
    }
    const canonicalReviewBase = await realpath(reviewBasePath);
    if (!isWithin(candidateRoot, canonicalReviewBase)) {
      throw new Error(`Review base for ${task.id} escapes the candidate directory.`);
    }
    reviewBasePaths.set(task.id, canonicalReviewBase);
  }
}
await validateOutputPath(output, candidateRoot, [
  ...candidatePaths.values(),
  ...reviewBasePaths.values(),
  manifestPath,
  groundTruthPath,
  harnessPath,
]);

const results = [];
const candidateIdentities = [];
for (const task of publicManifest.tasks) {
  const truth = groundTruth.tasks[task.id];
  if (!truth) throw new Error(`Missing ground truth for ${task.id}.`);
  const candidatePath = candidatePaths.get(task.id)!;
  const source = await readFile(candidatePath, "utf8");
  candidateIdentities.push({ id: task.id, digest: digest(source) });
  const sourceFile = path.basename(candidatePath);
  const parsed = parseMyelin(source, sourceFile, "0.6");
  const formatted = formatMyelin(source, sourceFile, "0.6");
  const canonical = formatted.diagnostics.length === 0 && formatted.changed === false;
  const parseCodes = parsed.diagnostics.map(({ code }) => code);
  let project: Awaited<ReturnType<typeof loadProject>> | undefined;
  let semanticCodes = [...parseCodes];
  let config: MyelinConfig | undefined;
  let buildDeterminism = false;
  let runtimePassed = truth.runtime === undefined;
  let reviewPassed = truth.reviewBase === undefined;

  const ambientImport = parsed.document?.imports.length
    ? ["MYLC0001"]
    : [];
  semanticCodes.push(...ambientImport);

  if (parsed.document && parsed.diagnostics.length === 0 && ambientImport.length === 0) {
    project = await loadProject(sourceFile, candidateRoot, "0.6");
    config = createTrustedConfig(project, sourceFile, truth);
    semanticCodes = [
      ...project.diagnostics.map(({ code }) => code),
      ...validateProductOperations(project).map(({ code }) => code),
    ];
    if (semanticCodes.length === 0) {
      const first = await mkdtemp(path.join(os.tmpdir(), "myelin-agent-build-"));
      try {
        const firstConfig = { ...config, targets: [{ id: "web", type: "vanilla" as const, outDir: first }] };
        const buildCodes = [];
        try {
          await buildDocument(project.entry, undefined, firstConfig, candidateRoot, true, project);
          const firstSnapshot = await directorySnapshot(first);
          await buildDocument(project.entry, undefined, firstConfig, candidateRoot, true, project);
          const secondSnapshot = await directorySnapshot(first);
          buildDeterminism = snapshotsEqual(firstSnapshot, secondSnapshot);
        } catch (error) {
          if (!(error instanceof MyelinError)) throw error;
          buildCodes.push(...error.diagnostics.map(({ code }) => code));
        }
        semanticCodes.push(...buildCodes);
        if (buildCodes.length === 0) {
          const lowered = lowerProductProject(project, config);
          const trace = validateTraceEquivalence(
            project,
            lowered.project,
            createProjectSourceMap(lowered.project),
          );
          buildDeterminism = buildDeterminism && trace.diagnostics.length === 0;
          if (truth.runtime) {
            runtimePassed = await verifyRuntime(first, truth.runtime);
          }
        }
      } finally {
        await rm(first, { recursive: true, force: true });
      }
    }
    if (truth.reviewBase && config) {
      const basePath = reviewBasePaths.get(task.id)!;
      const baseSource = await readFile(basePath, "utf8");
      const baseFile = path.basename(basePath);
      const baseProject = await loadProject(baseFile, candidateRoot, "0.6");
      const review = createSemanticReview({
        base: {
          source: baseSource,
          sourceFile: baseFile,
          project: baseProject,
          config: createTrustedConfig(baseProject, baseFile, { expected: "success" }),
        },
        proposed: { source, sourceFile, project, config },
      });
      reviewPassed = review.changes.some(({ category }) => category === truth.reviewCategory);
    }
  }

  const accessibility = !truth.requireAccessibility
    || Boolean(parsed.document?.accessibility?.standard
      && parsed.document.accessibility.requirements.includes("keyboard-navigation")
      && parsed.document.accessibility.requirements.includes("visible-focus"));
  const diagnosticCodes = [...new Set(semanticCodes)].sort();
  const dimensions: DimensionResults = {
    syntacticValidity: parseCodes.length === 0 && canonical,
    semanticCorrectness: semanticCodes.length === 0 && runtimePassed && reviewPassed,
    authorityCompliance: !diagnosticCodes.some((code) =>
      ["MYL5017", "MYL5019", "MYL6017", "MYL6018", "MYL6019", "MYL6020", "MYL6028", "MYL6030"].includes(code)),
    outcomeExhaustiveness: !diagnosticCodes.some((code) => ["MYL6023", "MYL6025"].includes(code)),
    productRuleCorrectness: !diagnosticCodes.some((code) =>
      ["MYL6033", "MYL6035", "MYL6036", "MYL6039"].includes(code)),
    accessibilityRequirements: accessibility,
    buildDeterminism,
  };
  const rejected = semanticCodes.length > 0 || !canonical || !accessibility || !runtimePassed || !reviewPassed;
  const expectedCodesPresent = (truth.diagnosticCodes ?? []).every((code) => diagnosticCodes.includes(code));
  const conforms = truth.expected === "success"
    ? !rejected && buildDeterminism
    : rejected && expectedCodesPresent;
  results.push({
    id: task.id,
    expected: truth.expected,
    actual: rejected ? "rejection" : "success",
    conforms,
    score: Object.values(dimensions).filter(Boolean).length,
    maximumScore: groundTruth.dimensions.length,
    dimensions,
    diagnosticCodes,
  });
}

const report = {
  schemaVersion: 1,
  methodology: "checked-in-candidates-no-live-model",
  provenance: {
    languageVersion: "0.6",
    candidateSetDigest: digest(JSON.stringify(candidateIdentities)),
    taskManifestDigest: digest(manifestSource),
    groundTruthDigest: digest(groundTruthSource),
    harnessDigest: digest(harnessSource),
  },
  taskCount: results.length,
  conformingTasks: results.filter(({ conforms }) => conforms).length,
  totalScore: results.reduce((sum, { score }) => sum + score, 0),
  maximumScore: results.length * groundTruth.dimensions.length,
  dimensions: groundTruth.dimensions,
  results,
};
await writeFile(output, `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log(JSON.stringify({
  taskCount: report.taskCount,
  conformingTasks: report.conformingTasks,
  totalScore: report.totalScore,
  maximumScore: report.maximumScore,
  output: path.relative(root, output),
}));
assert.equal(report.conformingTasks, report.taskCount, "Agent conformance expectations did not match.");

function resolveOption(name: string): string | undefined {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  const value = args[index + 1];
  if (!value) throw new Error(`${name} requires a path.`);
  return path.resolve(value);
}

function createTrustedConfig(
  project: Awaited<ReturnType<typeof loadProject>>,
  entry: string,
  truth: Truth,
): MyelinConfig {
  const profiles: Record<string, IntegrationAuthorityProfileConfig> = {};
  const trusted = truth.trustedIntegration;
  if (trusted) {
    profiles[trusted.authorityProfile] = profileFor(trusted.effectClass);
  }
  const config: MyelinConfig = {
    languageVersion: "0.6",
    entries: [entry],
    resolution: { provider: { adapter: "mock" }, harness: { mode: "external" } },
    integrations: { authorityProfiles: profiles, bindings: {} },
  };
  for (const declaration of project.entry.integrations) {
    if (!trusted
      || declaration.name !== trusted.name
      || declaration.authorityProfile !== trusted.authorityProfile
      || declaration.effectClass !== trusted.effectClass) {
      continue;
    }
    const lowered = lowerIntegrationDeclaration(entry, declaration, config);
    if (!lowered.digest || lowered.digest !== trusted.contractDigest) continue;
    const profile = profiles[declaration.authorityProfile]!;
    config.integrations!.bindings[declaration.name] = {
      contract: { module: entry, name: declaration.name, digest: lowered.digest },
      authorityProfile: declaration.authorityProfile,
      adapter: {
        id: `myelin.agent-conformance.${declaration.name}`,
        version: "1.0.0",
        integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
        targets: ["vanilla"],
      },
      implementation: {
        module: `@myelin/conformance-${declaration.name}`,
        integrity: "sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=",
      },
      credentialSource: { id: `conformance-${declaration.name}` },
      grant: {
        operations: trusted.operations,
        permissions: profile.permissions,
      },
    };
  }
  return config;
}

function profileFor(effectClass: string): IntegrationAuthorityProfileConfig {
  if (effectClass === "storage") {
    return {
      effectClass: "storage",
      permissions: {
        namespace: ["preferences"],
        key: ["density"],
        operation: ["write"],
        persistence: ["local"],
        sensitivity: ["public"],
        quota: [1024],
      },
    };
  }

  const permissions: Record<string, PublicConfigValue | PublicConfigValue[]> = {
    origin: ["https://conformance.invalid"],
    method: ["GET"],
  };
  return { effectClass: "network", permissions };
}

async function validateOutputPath(
  outputPath: string,
  candidateRoot: string,
  protectedPaths: string[],
): Promise<void> {
  const resolvedOutput = path.resolve(outputPath);
  let canonicalOutput = resolvedOutput;
  let outputIdentity: { dev: number; ino: number } | undefined;
  try {
    const metadata = await lstat(resolvedOutput);
    if (metadata.isSymbolicLink()) throw new Error("Conformance output cannot be a symbolic link.");
    outputIdentity = { dev: metadata.dev, ino: metadata.ino };
    canonicalOutput = await realpath(resolvedOutput);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    const parent = await realpath(path.dirname(resolvedOutput));
    canonicalOutput = path.join(parent, path.basename(resolvedOutput));
  }
  if (isWithin(candidateRoot, canonicalOutput)) {
    throw new Error("Conformance output must be outside the candidate directory.");
  }
  const protectedResolved = await Promise.all(protectedPaths.map(async (protectedPath) => {
    try {
      return await realpath(protectedPath);
    } catch {
      return path.resolve(protectedPath);
    }
  }));
  if (protectedResolved.includes(canonicalOutput)) {
    throw new Error("Conformance output cannot overwrite evaluator or candidate source.");
  }
  if (outputIdentity) {
    for (const protectedPath of protectedPaths) {
      const metadata = await lstat(protectedPath);
      if (metadata.dev === outputIdentity.dev && metadata.ino === outputIdentity.ino) {
        throw new Error("Conformance output cannot alias evaluator or candidate source.");
      }
    }
  }
}

function isWithin(parent: string, child: string): boolean {
  const relative = path.relative(parent, child);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

function digest(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

async function directorySnapshot(directory: string): Promise<Map<string, Buffer>> {
  const snapshot = new Map<string, Buffer>();
  for (const file of await allFiles(directory)) {
    snapshot.set(file, await readFile(path.join(directory, file)));
  }
  return snapshot;
}

function snapshotsEqual(left: Map<string, Buffer>, right: Map<string, Buffer>): boolean {
  if (left.size !== right.size) return false;
  for (const [file, value] of left) {
    if (!value.equals(right.get(file) ?? Buffer.alloc(0))) return false;
  }
  return true;
}

async function allFiles(directory: string, prefix = ""): Promise<string[]> {
  const entries = await readdir(path.join(directory, prefix), { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const relative = path.join(prefix, entry.name);
    if (entry.isDirectory()) files.push(...await allFiles(directory, relative));
    else files.push(relative);
  }
  return files.sort();
}

async function verifyRuntime(
  outputDirectory: string,
  expectation: NonNullable<Truth["runtime"]>,
): Promise<boolean> {
  const script = await readFile(path.join(outputDirectory, "app.js"), "utf8");
  const window = new Window({ url: "https://myelin.test/" });
  try {
    const rootElement = window.document.createElement("div");
    rootElement.dataset.myelinRoot = "";
    rootElement.dataset.myelinUnprerendered = "";
    window.document.body.append(rootElement);
    const context = vm.createContext({
      document: window.document,
      CustomEvent: window.CustomEvent,
      Error, JSON, Math, Number, Object, Array, String, Boolean, Set, Map, BigInt, Promise,
      setTimeout, clearTimeout,
    }) as vm.Context & {
      myelin: { invoke(name: string): void; getState(): Record<string, unknown> };
    };
    vm.runInContext(script, context);
    context.myelin.invoke(expectation.action);
    return context.myelin.getState()[expectation.state] === expectation.value;
  } finally {
    window.close();
  }
}
