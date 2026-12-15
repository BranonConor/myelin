import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { lstat, readFile, readdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import ts from "typescript";
import {
  readAttestation,
  readTrustPolicySnapshot,
  resolutionDigest,
  verifyTrustTransition,
} from "../src/index.js";
import { verifyPackageArchives } from "./protected-package-verification.js";

interface ProtectedConfig {
  profile: "myelin-resolution-v2-protected-ci/1";
  protectedBranch: string;
  protectedPaths: Record<string, string[]>;
  reviewClasses: Record<string, {
    minimum: number;
    logins: string[];
    environmentVariable: string;
  }>;
  requiredManifestEntries: string[];
  packageInventory: string;
}

interface Review {
  user?: { login?: string };
  state?: string;
  submitted_at?: string;
  commit_id?: string;
}

interface PullRequestEvent {
  pull_request?: {
    base?: { sha?: string; ref?: string };
    head?: { sha?: string };
  };
}

interface TransitionEvidence {
  profile: "myelin-resolution-v2-protected-transition/1";
  baseSha: string;
  headSha: string;
  changedClasses: string[];
  priorPolicy: string | null;
  transitionAttestation: string | null;
  evaluationTime: string | null;
}

const args = parseArgs(process.argv.slice(2));
const trustedRoot = path.resolve(required(args, "trusted-root"));
const candidateRoot = path.resolve(required(args, "candidate-root"));
const baseSha = required(args, "base-sha");
const headSha = required(args, "head-sha");
const config = JSON.parse(await readFile(path.join(trustedRoot, ".github/resolution-v2-protected.json"), "utf8")) as ProtectedConfig;
assert.equal(config.profile, "myelin-resolution-v2-protected-ci/1");
const implementationVerification = await verifyImplementationManifest(candidateRoot, config.requiredManifestEntries);

const eventFile = args.get("event");
if (eventFile) {
  const event = JSON.parse(await readFile(path.resolve(eventFile), "utf8")) as PullRequestEvent;
  assert.equal(event.pull_request?.base?.sha, baseSha, "Base SHA must come from the trusted pull request event.");
  assert.equal(event.pull_request?.head?.sha, headSha, "Head SHA must come from the trusted pull request event.");
  assert.equal(event.pull_request?.base?.ref, config.protectedBranch, "Pull request must target the configured protected branch.");
}

git(candidateRoot, ["merge-base", "--is-ancestor", baseSha, headSha]);
const changedFiles = git(candidateRoot, ["diff", "--name-only", "--diff-filter=ACDMRTUXB", `${baseSha}...${headSha}`])
  .split("\n").filter(Boolean).sort(compareUtf8);
const changedClasses = Object.entries(config.protectedPaths)
  .filter(([, prefixes]) => changedFiles.some((file) => prefixes.some((prefix) => matchesProtectedPath(file, prefix))))
  .map(([name]) => name).sort(compareUtf8);

const reviewFile = args.get("reviews");
const reviews = reviewFile
  ? JSON.parse(await readFile(path.resolve(reviewFile), "utf8")) as Review[]
  : [];
const latestReviews = latestReviewStates(reviews);
const reviewResults: Record<string, string[]> = {};
if (changedClasses.length) {
  const enrollments = new Map<string, Set<string>>();
  for (const [name, rule] of Object.entries(config.reviewClasses)) {
    const external = (process.env[rule.environmentVariable] ?? "")
      .split(",").map((entry) => entry.trim()).filter(Boolean);
    const enrolled = new Set([...rule.logins, ...external]);
    if (enrolled.size === 0) {
      throw new Error(`Protected review class ${name} has no base-owned or repository-variable principal enrollment.`);
    }
    enrollments.set(name, enrolled);
    const approved = [...latestReviews.entries()]
      .filter(([login, review]) =>
        review.state === "APPROVED" && review.commitId === headSha && enrolled.has(login))
      .map(([login]) => login)
      .sort(compareUtf8);
    if (approved.length < rule.minimum) {
      throw new Error(`Protected changes require ${rule.minimum} approved ${name} reviewer(s) enrolled by the base branch.`);
    }
    reviewResults[name] = approved;
  }
  const names = Object.keys(reviewResults);
  for (let left = 0; left < names.length; left += 1) {
    for (let right = left + 1; right < names.length; right += 1) {
      const overlap = [...enrollments.get(names[left]!)!].filter((login) => enrollments.get(names[right]!)!.has(login));
      if (overlap.length) {
        throw new Error(`Protected review class enrollments must be disjoint; overlap: ${overlap.sort(compareUtf8).join(", ")}.`);
      }
    }
  }
}

const transitionFile = path.join(candidateRoot, ".myelin/protected-transition.json");
let transitionDigest: string | null = null;
if (changedClasses.includes("trust-policy")) {
  const evidence = JSON.parse(await readFile(transitionFile, "utf8")) as TransitionEvidence;
  assert.equal(evidence.profile, "myelin-resolution-v2-protected-transition/1");
  assert.equal(evidence.baseSha, baseSha);
  assert.equal(evidence.headSha, headSha);
  assert.deepEqual([...evidence.changedClasses].sort(compareUtf8), changedClasses);
  if (!evidence.priorPolicy || !evidence.transitionAttestation || !evidence.evaluationTime) {
    throw new Error("Trust-policy changes require prior-policy administrator transition evidence.");
  }
  const priorPath = await confinedRegularFile(trustedRoot, evidence.priorPolicy);
  const transitionPath = await confinedRegularFile(candidateRoot, evidence.transitionAttestation);
  const [prior, transition] = await Promise.all([
    readTrustPolicySnapshot(priorPath),
    readAttestation(transitionPath),
  ]);
  const next = verifyTrustTransition(prior, transition, evidence.evaluationTime);
  transitionDigest = resolutionDigest("trust", next);
}

const report = {
  profile: "myelin-resolution-v2-protected-ci-report/1",
  baseSha,
  headSha,
  trustedConfigurationDigest: sha256(await readFile(path.join(trustedRoot, ".github/resolution-v2-protected.json"))),
  changedFiles,
  changedClasses,
  reviewResults,
  transitionDigest,
  implementationManifestDigest: implementationVerification.manifestDigest,
  implementationArtifactsVerified: implementationVerification.artifactCount,
  lockedToolsVerified: implementationVerification.toolCount,
  candidateConfigurationTrusted: false,
  signingCredentialsAvailable: false,
  verificationUsesPublicTrustDataOnly: true,
};
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);

if (args.has("verify-packages")) {
  const archives = args.get("verify-packages")!.split(",").map((file) => path.resolve(file));
  assert.equal(archives.length, 4,
    "--verify-packages requires candidate npm, reproduction npm, candidate VSIX, reproduction VSIX.");
  await verifyPackageArchives(
    await confinedRegularFile(candidateRoot, config.packageInventory),
    [archives[0]!, archives[1]!],
    [archives[2]!, archives[3]!],
  );
}

if (args.has("inventory")) {
  const directories = args.get("inventory")!.split(",");
  assert.equal(directories.length, 2, "--inventory requires two comma-separated directories.");
  assert.deepEqual(await inventory(path.resolve(directories[0]!)), await inventory(path.resolve(directories[1]!)));
}

function parseArgs(values: string[]): Map<string, string> {
  const result = new Map<string, string>();
  for (let index = 0; index < values.length; index += 1) {
    const value = values[index]!;
    if (!value.startsWith("--")) throw new Error(`Unexpected argument ${value}`);
    const name = value.slice(2);
    const next = values[index + 1];
    if (next && !next.startsWith("--")) {
      result.set(name, next);
      index += 1;
    } else result.set(name, "true");
  }
  return result;
}

function required(values: Map<string, string>, name: string): string {
  const value = values.get(name);
  if (!value) throw new Error(`Missing --${name}`);
  return value;
}

function git(cwd: string, values: string[]): string {
  return execFileSync("git", ["--no-pager", ...values], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function matchesProtectedPath(file: string, protectedPath: string): boolean {
  return protectedPath.endsWith("/") ? file.startsWith(protectedPath) : file === protectedPath;
}

function latestReviewStates(reviews: Review[]): Map<string, { state: string; commitId: string | null }> {
  const sorted = [...reviews].sort((a, b) => String(a.submitted_at).localeCompare(String(b.submitted_at)));
  const states = new Map<string, { state: string; commitId: string | null }>();
  for (const review of sorted) {
    const login = review.user?.login;
    if (login && review.state) states.set(login, { state: review.state, commitId: review.commit_id ?? null });
  }
  return states;
}

function confined(root: string, relative: string): string {
  const candidate = path.resolve(root, relative);
  const difference = path.relative(root, candidate);
  if (difference.startsWith("..") || path.isAbsolute(difference)) throw new Error("Evidence path escapes its trusted root.");
  return candidate;
}

async function confinedRegularFile(root: string, relative: string): Promise<string> {
  const candidate = confined(root, relative);
  const info = await lstat(candidate);
  assert.ok(info.isFile() && !info.isSymbolicLink(), `Protected input must be a regular file: ${relative}`);
  const resolvedRoot = await realpath(root);
  const resolved = await realpath(candidate);
  const difference = path.relative(resolvedRoot, resolved);
  assert.ok(!difference.startsWith("..") && !path.isAbsolute(difference),
    `Protected input resolves outside its root: ${relative}`);
  return candidate;
}

function compareUtf8(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

function sha256(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

async function inventory(root: string): Promise<Array<{ path: string; digest: string; mode: number }>> {
  const output: Array<{ path: string; digest: string; mode: number }> = [];
  async function visit(directory: string): Promise<void> {
    for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => compareUtf8(a.name, b.name))) {
      const file = path.join(directory, entry.name);
      const relative = path.relative(root, file).split(path.sep).join("/");
      if (entry.isSymbolicLink()) throw new Error(`Reproduction inventory rejects symlink ${relative}`);
      if (entry.isDirectory()) await visit(file);
      else if (entry.isFile()) {
        const info = await stat(file);
        output.push({ path: relative, digest: sha256(await readFile(file)), mode: info.mode & 0o777 });
      } else throw new Error(`Unsupported reproduction entry ${relative}`);
    }
  }
  await visit(root);
  return output.sort((a, b) => compareUtf8(a.path, b.path));
}

async function verifyImplementationManifest(root: string, requiredEntries: readonly string[]): Promise<{
  manifestDigest: string;
  artifactCount: number;
  toolCount: number;
}> {
  const manifestPath = await confinedRegularFile(root, "src/resolution/implementation-manifest.ts");
  const manifestBytes = await readFile(manifestPath);
  const source = ts.createSourceFile(manifestPath, manifestBytes.toString("utf8"), ts.ScriptTarget.Latest, true);
  let initializer: ts.Expression | undefined;
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.name.text === "IMPLEMENTATION_MANIFEST") {
        initializer = declaration.initializer;
      }
    }
  }
  if (!initializer) throw new Error("Candidate implementation manifest declaration is missing.");
  const manifest = evaluateLiteral(initializer) as {
    build: {
      inputs: Record<string, string>;
      tools: Record<string, { version: string; integrity: string }>;
    };
    implementations: Record<string, { artifacts: Record<string, string> }>;
  };
  const artifacts = new Map<string, string>();
  for (const [file, digest] of Object.entries(manifest.build.inputs)) artifacts.set(file, digest);
  for (const implementation of Object.values(manifest.implementations)) {
    for (const [file, digest] of Object.entries(implementation.artifacts)) {
      const prior = artifacts.get(file);
      if (prior && prior !== digest) throw new Error(`Conflicting implementation digest claims for ${file}.`);
      artifacts.set(file, digest);
    }
  }
  for (const requiredEntry of requiredEntries) {
    assert.ok(artifacts.has(requiredEntry), `Implementation manifest omits protected entry ${requiredEntry}`);
  }
  for (const [file, expected] of artifacts) {
    const actual = sha256(await readFile(await confinedRegularFile(root, file)));
    assert.equal(actual, expected, `Implementation manifest digest mismatch for ${file}`);
  }
  const lock = JSON.parse(await readFile(await confinedRegularFile(root, "package-lock.json"), "utf8")) as {
    packages?: Record<string, { version?: string; integrity?: string }>;
  };
  for (const [name, expected] of Object.entries(manifest.build.tools)) {
    const locked = lock.packages?.[`node_modules/${name}`];
    assert.equal(locked?.version, expected.version, `Locked version mismatch for ${name}`);
    assert.equal(locked?.integrity, expected.integrity, `Locked integrity mismatch for ${name}`);
  }
  return {
    manifestDigest: sha256(manifestBytes),
    artifactCount: artifacts.size,
    toolCount: Object.keys(manifest.build.tools).length,
  };
}

function evaluateLiteral(input: ts.Expression): unknown {
  let node = input;
  while (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) {
    node = node.expression;
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (node.kind === ts.SyntaxKind.NullKeyword) return null;
  if (ts.isArrayLiteralExpression(node)) return node.elements.map((entry) => {
    if (ts.isSpreadElement(entry)) throw new Error("Implementation manifest may not contain spread elements.");
    return evaluateLiteral(entry);
  });
  if (ts.isObjectLiteralExpression(node)) {
    const output: Record<string, unknown> = {};
    for (const property of node.properties) {
      if (!ts.isPropertyAssignment(property)) throw new Error("Implementation manifest must contain literal property assignments only.");
      const name = ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)
        || ts.isNumericLiteral(property.name) ? property.name.text : undefined;
      if (!name || Object.hasOwn(output, name)) throw new Error("Implementation manifest contains an invalid or duplicate property.");
      output[name] = evaluateLiteral(property.initializer);
    }
    return output;
  }
  throw new Error(`Implementation manifest contains non-literal syntax: ${ts.SyntaxKind[node.kind]}`);
}
