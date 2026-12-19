import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { artifactArgs, fileDigests, reportFiles, selectArtifact } from "./artifacts.mjs";

const artifact = selectArtifact();
assert.equal(process.env.MYELIN_VISUAL_WIDTH, undefined, "Certification must cover the full viewport matrix.");
assert.equal(process.env.MYELIN_VISUAL_MODE, undefined, "Certification must cover the full renderer matrix.");
assert.ok(process.env.MYELIN_EVIDENCE_EXECUTOR?.trim(), "Explicit evidence executor is required.");
assert.ok(["author", "independent"].includes(process.env.MYELIN_EVIDENCE_ROLE), "Explicit executor role is required.");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const status = await run("git", ["status", "--porcelain=v1", "--untracked-files=all"], root);
assert.equal(status.stdout, "", "Visual certification requires a clean checkout.");
const commit = (await run("git", ["rev-parse", "HEAD"], root)).stdout;
const tree = (await run("git", ["rev-parse", "HEAD^{tree}"], root)).stdout;
const temporary = await mkdtemp(path.join(os.tmpdir(), "myelin-visual-certify-"));
const checkout = path.join(temporary, "checkout");
const installRoot = path.join(temporary, "compiler");
let worktreeAdded = false;
let receipt;
const reportNames = [...reportFiles, "certification.json",
  ...(artifact.id === "enhanced-local" ? ["enhancement-acceptance.json"] : [])];
assert.ok(reportNames.includes("semantic-diff.json"), "Certification must preserve semantic evidence.");
const reportDirectory = path.join(checkout, artifact.reports);
let reportsInitialized = false;

try {
  await run("git", ["worktree", "add", "--detach", checkout, commit], root);
  worktreeAdded = true;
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
  receipt = { ...receipt, commit, tree, artifact: receipt?.artifact ?? artifact,
    failure: { message: error.message, stack: error.stack }, completed: false };
  process.exitCode = 1;
  process.stderr.write(`${error.stack}\n`);
} finally {
  if (worktreeAdded) {
    await mkdir(reportDirectory, { recursive: true });
    if (!reportsInitialized) {
      for (const name of reportNames) await rm(path.join(reportDirectory, name), { force: true });
      await rm(path.join(reportDirectory, "cases"), { recursive: true, force: true });
    }
    const reports = {};
    for (const name of reportNames.filter((name) => name !== "certification.json")) {
      try { reports[name] = sha(await readFile(path.join(reportDirectory, name))); }
      catch (error) { if (error.code !== "ENOENT") throw error; reports[name] = null; }
    }
    await writeFile(path.join(reportDirectory, "certification.json"), JSON.stringify({ ...receipt, reports }, null, 2) + "\n");
    const destination = path.join(root, artifact.reports);
    await mkdir(destination, { recursive: true });
    for (const name of [...reportNames, "cases"]) {
      await rm(path.join(destination, name), { recursive: true, force: true });
      try { await cp(path.join(reportDirectory, name), path.join(destination, name), { recursive: true }); }
      catch (error) { if (error.code !== "ENOENT") throw error; }
    }
  }
  if (worktreeAdded) {
    await run("git", ["worktree", "remove", "--force", checkout], root, { allowFailure: true });
  }
  await rm(temporary, { recursive: true, force: true });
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
