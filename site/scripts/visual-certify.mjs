import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

assert.equal(process.env.MYELIN_VISUAL_WIDTH, undefined, "Certification must cover the full viewport matrix.");
assert.equal(process.env.MYELIN_VISUAL_MODE, undefined, "Certification must cover the full renderer matrix.");

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const status = await run("git", ["status", "--porcelain=v1", "--untracked-files=all"], root);
assert.equal(status.stdout, "", "Visual certification requires a clean checkout.");
const commit = (await run("git", ["rev-parse", "HEAD"], root)).stdout;
const temporary = await mkdtemp(path.join(os.tmpdir(), "myelin-visual-certify-"));
const checkout = path.join(temporary, "checkout");
const installRoot = path.join(temporary, "compiler");
let worktreeAdded = false;

try {
  await run("git", ["worktree", "add", "--detach", checkout, commit], root);
  worktreeAdded = true;
  await run("npm", ["ci", "--quiet"], checkout, { echo: true });
  const packed = await run("npm", ["pack", "--json", "--silent"], checkout, { echo: true });
  const packageResult = JSON.parse(packed.stdout).at(0);
  assert.equal(packageResult.name, "myelin");
  const packageDocument = JSON.parse(await readFile(path.join(checkout, "package.json"), "utf8"));
  assert.equal(packageResult.version, packageDocument.version);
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

  const provenancePath = path.join(temporary, "provenance.json");
  await writeFile(provenancePath, `${JSON.stringify({
    profile: "myelin-visual-build-provenance/1",
    commit,
    cleanCheckout: true,
    lockfileDigest: sha(await readFile(path.join(checkout, "package-lock.json"))),
    package: {
      name: packageResult.name,
      version: packageResult.version,
      filename: packageResult.filename,
      integrity: packageResult.integrity,
      shasum: packageResult.shasum,
      sha256: tarballDigest,
    },
  }, null, 2)}\n`);

  await run(process.execPath, ["site/scripts/build.mjs"], checkout, {
    echo: true,
    env: {
      ...process.env,
      MYELIN_COMPILER_PACKAGE_ROOT: installedPackageRoot,
    },
  });
  const verification = await run(process.execPath, ["site/scripts/visual-conformance.mjs", "verify"], checkout, {
    allowFailure: true,
    echo: true,
    env: {
      ...process.env,
      MYELIN_VISUAL_CERTIFY_PROVENANCE: provenancePath,
    },
  });
  await cp(
    path.join(checkout, "site/parity/visual-report.json"),
    path.join(root, "site/parity/visual-report.json"),
  );
  await cp(
    path.join(checkout, "site/parity/semantic-diff.json"),
    path.join(root, "site/parity/semantic-diff.json"),
  );
  await cp(
    path.join(checkout, "site/parity/visual-layout-diff.json"),
    path.join(root, "site/parity/visual-layout-diff.json"),
  );
  process.exitCode = verification.code;
} finally {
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
