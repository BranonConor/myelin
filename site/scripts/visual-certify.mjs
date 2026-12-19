import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { artifactArgs, fileDigests, reportFiles, selectArtifact } from "./artifacts.mjs";
import { beginEvidenceRun } from "./evidence-run.mjs";
import { errorRecord } from "./case-ledger.mjs";

const artifact = selectArtifact();

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const sourceSnapshot = {};
let sourceError;
try {
  sourceSnapshot.status = (await run("git", ["status", "--porcelain=v1", "--untracked-files=all"], root)).stdout;
  sourceSnapshot.commit = (await run("git", ["rev-parse", "HEAD"], root)).stdout;
  sourceSnapshot.tree = (await run("git", ["rev-parse", "HEAD^{tree}"], root)).stdout;
  sourceSnapshot.clean = sourceSnapshot.status === "";
} catch (error) {
  sourceError = error;
  sourceSnapshot.failure = errorRecord(error, "source-identity-snapshot");
}
const { commit, tree } = sourceSnapshot;
let temporary, checkout, installRoot, reportDirectory;
let worktreeAdded = false;
let receipt;
const reportNames = [...reportFiles, "certification.json",
  ...(artifact.id === "enhanced-local" ? ["enhancement-acceptance.json"] : [])];
assert.ok(reportNames.includes("semantic-diff.json"), "Certification must preserve semantic evidence.");
let reportsInitialized = false;
let reportSourcesInitialized = false;
const publication = await beginEvidenceRun(path.join(root, artifact.reports), reportNames,
  { kind: "certification", artifact: artifact.id, commit, tree, sourceSnapshot });

try {
  for (const name of ["MYELIN_VISUAL_REPORT", "MYELIN_SEMANTIC_DIFF", "MYELIN_LAYOUT_DIFF"]) {
    assert.equal(process.env[name], undefined, "Report paths are selected by the closed artifact descriptor.");
  }
  assert.equal(process.env.MYELIN_VISUAL_WIDTH, undefined, "Certification must cover the full viewport matrix.");
  assert.equal(process.env.MYELIN_VISUAL_MODE, undefined, "Certification must cover the full renderer matrix.");
  assert.ok(process.env.MYELIN_EVIDENCE_EXECUTOR?.trim(), "Explicit evidence executor is required.");
  assert.ok(["author", "independent"].includes(process.env.MYELIN_EVIDENCE_ROLE), "Explicit executor role is required.");
  if (sourceError) throw sourceError;
  assert.equal(sourceSnapshot.status, "", "Visual certification requires a clean checkout.");
  temporary = await mkdtemp(path.join(os.tmpdir(), "myelin-visual-certify-"));
  checkout = path.join(temporary, "checkout");
  installRoot = path.join(temporary, "compiler");
  reportDirectory = path.join(checkout, artifact.reports);
  publication.state.recovery.push(temporary);
  await publication.save();
  await run("git", ["worktree", "add", "--detach", checkout, commit], root);
  worktreeAdded = true;
  await mkdir(reportDirectory, { recursive: true });
  for (const name of reportNames) await writeFile(path.join(reportDirectory, name),
    JSON.stringify(publication.unavailable(), null, 2) + "\n");
  await rm(path.join(reportDirectory, "cases"), { recursive: true, force: true });
  reportSourcesInitialized = true;
  const dependencyProbe = await run(process.execPath, ["node_modules/typescript/bin/tsc", "--version"], checkout, { allowFailure: true });
  assert.notEqual(dependencyProbe.code, 0, "Fresh detached checkout unexpectedly has dependencies.");
  await run("npm", ["ci", "--quiet"], checkout, { echo: true });
  await run("npm", ["run", "build"], checkout, { echo: true });
  const packed = await run("npm", ["pack", "--json", "--silent"], checkout, { echo: true });
  const packageResult = JSON.parse(packed.stdout).at(0);
  assert.equal(packageResult.name, "myelin");
  const packageDocument = JSON.parse(await readFile(path.join(checkout, "package.json"), "utf8"));
  assert.equal(packageResult.version, packageDocument.version);
  assert.ok(packageResult.files.every(({ path: name }) => !name.startsWith("site/")), "Local artifacts must not be packaged.");
  const tarball = path.join(checkout, packageResult.filename);
  const tarballDigest = sha(await readFile(tarball));
  await cp(tarball, path.join(publication.raw, packageResult.filename));

  await mkdir(installRoot);
  await writeFile(path.join(installRoot, "package.json"), `${JSON.stringify({
    private: true,
    name: "myelin-visual-certifier",
    version: "0.0.0",
  }, null, 2)}\n`);
  await run("npm", [
    "install",
    "--ignore-scripts",
    "--no-package-lock",
    "--silent",
    "--prefix",
    installRoot,
    tarball,
  ], checkout, { echo: true });
  const installedPackageRoot = await realpath(path.join(installRoot, "node_modules/myelin"));
  const installedPackage = JSON.parse(await readFile(path.join(installedPackageRoot, "package.json"), "utf8"));
  assert.equal(installedPackage.name, packageResult.name);
  assert.equal(installedPackage.version, packageResult.version);

  const environment = { ...process.env, MYELIN_COMPILER_PACKAGE_ROOT: installedPackageRoot };
  await run(process.execPath, ["site/scripts/build.mjs"], checkout, { echo: true, env: environment });
  if (artifact.id === "enhanced-local") {
    await run(process.execPath, ["site/scripts/build-compiled.mjs", ...artifactArgs(artifact)], checkout, { echo: true, env: environment });
  }
  const inspection = await import(pathToFileURL(path.join(checkout, "site/scripts/artifacts.mjs")));
  const input = await inspection.inspectArtifact(artifact);
  const output = await inspection.inspectOutput(artifact);
  const provenancePath = path.join(temporary, "provenance.json");
  receipt = {
    profile: "myelin-visual-build-provenance/1",
    commit,
    tree,
    cleanCheckout: true,
    cleanlinessScope: "source checkout before dependency installation, packing and report generation",
    executor: { name: process.env.MYELIN_EVIDENCE_EXECUTOR.trim(), role: process.env.MYELIN_EVIDENCE_ROLE },
    artifact: input,
    output: { files: output.files, digest: sha(JSON.stringify(output.files)),
      sourceGraph: output.manifest.project, compiler: output.manifest.compiler,
      attachments: output.manifest.presentationAttachmentManifest, assets: output.manifest.assetManifest },
    installed: { root: installedPackageRoot, files: await fileDigests(installedPackageRoot),
      sourceFallback: false },
    harness: await fileDigests(path.join(checkout, "site/scripts")),
    contracts: {
      profile: "myelin-web-visual-conformance/1",
      config: sha(await readFile(path.join(checkout, "site/parity/visual-conformance.json"))),
      baseline: sha(await readFile(path.join(checkout, "site/parity/visual-baseline.json"))),
      ...(artifact.id === "enhanced-local" ? { enhancement: sha(await readFile(path.join(checkout, "site/parity/enhancement-acceptance.json"))) } : {}),
    },
    lockfileDigest: sha(await readFile(path.join(checkout, "package-lock.json"))),
    package: {
      name: packageResult.name,
      version: packageResult.version,
      filename: packageResult.filename,
      integrity: packageResult.integrity,
      shasum: packageResult.shasum,
      sha256: tarballDigest,
    },
  };
  await writeFile(provenancePath, `${JSON.stringify(receipt, null, 2)}\n`);
  await mkdir(reportDirectory, { recursive: true });
  for (const name of reportNames) await rm(path.join(reportDirectory, name), { force: true });
  await rm(path.join(reportDirectory, "cases"), { recursive: true, force: true });
  reportsInitialized = true;
  const verification = await run(process.execPath, ["site/scripts/visual-conformance.mjs", "verify", ...artifactArgs(artifact)], checkout, {
    allowFailure: true,
    echo: true,
    env: {
      ...process.env,
      MYELIN_VISUAL_CERTIFY_PROVENANCE: provenancePath,
    },
  });
  let enhanced;
  if (artifact.id === "enhanced-local") {
    enhanced = await run(process.execPath, ["site/scripts/enhancement-acceptance.mjs", ...artifactArgs(artifact)], checkout, {
      allowFailure: true, echo: true,
      env: { ...environment, MYELIN_VISUAL_CERTIFY_PROVENANCE: provenancePath },
    });
  }
  receipt.legacyComparison = { exitCode: verification.code, stderr: verification.stderr };
  receipt.enhancementAcceptance = enhanced
    ? { exitCode: enhanced.code, stderr: enhanced.stderr } : null;
  receipt.replacementReady = false;
  receipt.independentAcceptance = "pending";
  receipt.routeReplacementApproved = false;
  process.exitCode = verification.code || enhanced?.code || 0;
} catch (error) {
  publication.state.errors.push(errorRecord(error, "certification"));
  receipt = { ...receipt, commit, tree, artifact: receipt?.artifact ?? artifact,
    failure: { message: error.message, stack: error.stack }, completed: false };
  process.exitCode = 1;
  process.stderr.write(`${error.stack}\n`);
} finally {
  const errors = [];
  const reports = {};
  let preserved = false;
  receipt = { ...receipt, runId: publication.runId, commit, tree,
    sourceSnapshot, worktreeAdded,
    completed: reportsInitialized && !receipt?.failure };
  const saveCertificate = async () => writeFile(path.join(publication.raw, "certification.json"),
    JSON.stringify({ ...receipt, reports, finalizationErrors: errors,
      publicationIndex: { path: "current-run.json", base: "artifact report directory", runId: publication.runId },
      recovery: publication.state.recovery }, null, 2) + "\n");
  try {
    await saveCertificate();
    if (reportSourcesInitialized) {
      for (const name of [...reportNames.filter((name) => name !== "certification.json"), "cases",
        "current-run.json", "runs"]) {
        const source = path.join(reportDirectory, name);
        const destinationName = name === "current-run.json" ? "comparison-current-run.json" : name;
        try {
          await stat(source);
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
          if (reportNames.includes(name)) reports[name] = null;
          continue;
        }
        await cp(source, path.join(publication.raw, destinationName), { recursive: true });
        if (reportNames.includes(name)) reports[name] = sha(await readFile(path.join(publication.raw, destinationName)));
        if (name === "current-run.json") receipt.comparisonIndex = {
          file: `runs/${publication.runId}/raw/${destinationName}`,
          sha256: sha(await readFile(path.join(publication.raw, destinationName))),
        };
      }
    }
    await saveCertificate();
    preserved = true;
  } catch (error) {
    errors.push(errorRecord(error, "preserve-evidence"));
    process.exitCode = 1;
  } finally {
    try {
      if (!preserved) {
        receipt.cleanup = { state: "retained-for-recovery", location: temporary };
      } else {
        if (worktreeAdded) await run("git", ["worktree", "remove", "--force", checkout], root);
        if (temporary) await rm(temporary, { recursive: true, force: true });
        receipt.cleanup = { state: temporary ? "complete" : "not-started" };
        publication.state.recovery = [publication.raw];
      }
    } catch (error) {
      errors.push(errorRecord(error, "cleanup"));
      receipt.cleanup = { state: "failed", location: temporary };
      process.exitCode = 1;
    }
  }
  try {
    await saveCertificate();
    if (errors.length) {
      publication.state.errors.push(...errors);
      await publication.fail(new Error("Certification finalization failed; recover raw evidence at the indexed locations."),
        "certification-finalization");
    } else {
      await publication.publish(process.exitCode === undefined || process.exitCode === 0);
    }
  } catch (error) {
    process.exitCode = 1;
    process.stderr.write(`${error.stack}\nRecovery: ${publication.raw}\n`);
    if (publication.state.publication !== "failed") await publication.fail(error, "certification-finalization");
  }
  if (errors.length) process.stderr.write(`${JSON.stringify(errors)}\nRecovery: ${publication.state.recovery.join(", ")}\n`);
}

async function run(executable, args, cwd, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      cwd,
      env: options.env ?? process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      if (options.echo) process.stdout.write(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
      if (options.echo) process.stderr.write(chunk);
    });
    child.once("error", reject);
    child.once("exit", (code) => {
      const result = { code: code ?? 1, stdout: stdout.trim(), stderr: stderr.trim() };
      if (result.code !== 0 && !options.allowFailure) {
        reject(new Error(`${executable} ${args.join(" ")} failed:\n${stderr || stdout}`));
      } else {
        resolve(result);
      }
    });
  });
}

function sha(value) {
  return createHash("sha256").update(value).digest("hex");
}
