import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { artifactArgs, assetFiles, assertRealPath, inspectArtifact, inspectOutput, selectArtifact } from "./artifacts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const artifact = selectArtifact();
const compiledRoot = path.join(root, artifact.sourceRoot);
const output = path.join(root, artifact.output);
const compilerPackageRoot = process.env.MYELIN_COMPILER_PACKAGE_ROOT
  ? path.resolve(process.env.MYELIN_COMPILER_PACKAGE_ROOT)
  : null;
const compilerOutput = compilerPackageRoot ? path.join(compilerPackageRoot, "dist") : path.join(root, "dist");
const packageRoot = compilerPackageRoot ?? root;
const typescriptRoot = compilerPackageRoot
  ? path.join(path.dirname(compilerPackageRoot), "typescript")
  : path.join(root, "node_modules/typescript");
const policyMarker = "MYELIN_COMPILED_BUILD_POLICY";
const inheritedEnvironment = Object.fromEntries(
  ["PATH", "HOME", "TMPDIR", "TMP", "TEMP", "SystemRoot", "COMSPEC"]
    .flatMap((name) => process.env[name] === undefined ? [] : [[name, process.env[name]]]),
);
const buildEnvironment = {
  ...inheritedEnvironment,
  CI: "1",
  NO_COLOR: "1",
  [policyMarker]: "1",
  ...(compilerPackageRoot ? { MYELIN_COMPILER_PACKAGE_ROOT: compilerPackageRoot } : {}),
};
const orchestrationReads = [
  fileURLToPath(import.meta.url),
  path.join(root, "site/scripts/artifacts.mjs"),
  path.join(root, "package.json"),
  path.join(root, "tsconfig.json"),
  compiledRoot, output,
  ...assetFiles.map((entry) => path.join(packageRoot, entry)),
  ...(artifact.id === "enhanced-local"
    ? ["site/compiled/components.myl", "site/compiled/presentation/contour.mjs"].map((entry) => path.join(root, entry))
    : []),
  ...(compilerPackageRoot
    ? [compilerOutput, path.join(packageRoot, "package.json"), typescriptRoot]
    : [path.join(root, "node_modules"), path.join(root, "src"), path.join(root, "dist")]),
];
const orchestrationFlags = [
  "--permission", "--allow-child-process",
  ...orchestrationReads.map((entry) => `--allow-fs-read=${entry}`),
  ...(compilerPackageRoot ? [] : [`--allow-fs-write=${path.join(root, "dist")}`]),
  `--allow-fs-write=${output}`,
];
assert.ok(!process.env.NODE_OPTIONS, "Inherited Node options are not an admitted build invocation.");

if (!process.permission) {
  assert.deepEqual(process.execArgv, [], "Build bootstrap does not admit extra Node options.");
  assert.notEqual(process.env[policyMarker], "1", "Build policy marker is not a permission boundary.");
  await assertRealPath(output, true);
  await assertRealPath(compiledRoot);
  await assertRealPath(packageRoot);
  if (!compilerPackageRoot) await mkdir(path.join(root, "dist"), { recursive: true });
  await mkdir(output, { recursive: true });
  const restricted = spawnSync(process.execPath, [
    ...orchestrationFlags,
    fileURLToPath(import.meta.url),
    ...artifactArgs(artifact),
  ], {
    cwd: root,
    encoding: "utf8",
    env: buildEnvironment,
  });
  process.stdout.write(restricted.stdout);
  process.stderr.write(restricted.stderr);
  process.exit(restricted.status ?? 1);
}

assert.equal(process.env[policyMarker], "1", "Restricted build requires the bootstrap policy.");
assert.deepEqual(process.execArgv, orchestrationFlags,
  "Restricted orchestration requires exactly the descriptor grants; surplus or inherited options are forbidden.");
for (const denied of ["site/src", "site/ARCHITECTURE.md", "site/parity"]) {
  assert.equal(process.permission.has("fs.read", path.join(root, denied)), false, `Forbidden grant: ${denied}`);
}
assert.equal(process.permission.has("fs.write", path.join(root, artifact.id === "legacy-parity"
  ? "site/local/dist/enhanced" : "site/dist/myelin-compiled")), false, "Cross-artifact output grant.");
const input = await inspectArtifact(artifact);
const forbidden = [
  path.join(root, "site/src/index.html"),
  path.join(root, "site/src/styles.css"),
  path.join(root, "site/src/main.js"),
];

const sourceFiles = [
  path.join(compiledRoot, "app.myl"),
  path.join(compiledRoot, "components.myl"),
  path.join(compiledRoot, "myelin.config.json"),
  path.join(compiledRoot, "presentation/contour.mjs"),
];
for (const sourceFile of sourceFiles) {
  const source = await readFile(sourceFile, "utf8");
  for (const forbiddenFile of forbidden) {
    if (source.includes(path.relative(root, forbiddenFile))) {
      throw new Error(`Compiled-site source references forbidden handcrafted input ${path.relative(root, forbiddenFile)}.`);
    }
  }
}

if (!compilerPackageRoot) {
  for (const entry of await readdir(path.join(root, "dist"))) {
    await rm(path.join(root, "dist", entry), { recursive: true, force: true });
  }
  const sourceFilesForCompiler = (await readdir(path.join(root, "src"), { recursive: true }))
    .filter((entry) => entry.endsWith(".ts"))
    .map((entry) => path.join(root, "src", entry))
    .sort();
  const restrictedTsconfig = path.join(root, "dist/.myelin-compiled-tsconfig.json");
  const baseTsconfig = JSON.parse(await readFile(path.join(root, "tsconfig.json"), "utf8"));
  await writeFile(restrictedTsconfig, `${JSON.stringify({
    compilerOptions: {
      ...baseTsconfig.compilerOptions,
      outDir: path.join(root, "dist"),
      rootDir: path.join(root, "src"),
      moduleDetection: "force",
    },
    files: sourceFilesForCompiler,
  }, null, 2)}\n`);
  const compiler = spawnSync(process.execPath, [
    "--permission",
    `--allow-fs-read=${path.join(root, "src")}`,
    `--allow-fs-read=${path.join(root, "node_modules")}`,
    `--allow-fs-read=${path.join(root, "package.json")}`,
    `--allow-fs-read=${path.join(root, "dist")}`,
    `--allow-fs-read=${restrictedTsconfig}`,
    `--allow-fs-write=${path.join(root, "dist")}`,
    path.join(root, "node_modules/typescript/bin/tsc"),
    "-p",
    restrictedTsconfig,
  ], {
    cwd: root,
    encoding: "utf8",
    env: buildEnvironment,
  });
  if (compiler.status !== 0) {
    process.stderr.write(compiler.stdout);
    process.stderr.write(compiler.stderr);
    process.exit(compiler.status ?? 1);
  }
  await rm(restrictedTsconfig);
}

const readable = [
  compilerOutput,
  compiledRoot,
  ...assetFiles.map((entry) => path.join(packageRoot, entry)),
  typescriptRoot,
  path.join(packageRoot, "package.json"),
  output,
];
const compile = spawnSync(process.execPath, [
  "--permission",
  ...readable.map((entry) => `--allow-fs-read=${entry}`),
  `--allow-fs-write=${output}`,
  path.join(compilerOutput, "cli.js"),
  "build",
  "app.myl",
  "--config",
  "myelin.config.json",
  "--allow-unresolved",
], {
  cwd: compiledRoot,
  encoding: "utf8",
  env: buildEnvironment,
});
if (compile.status !== 0) {
  process.stderr.write(compile.stdout);
  process.stderr.write(compile.stderr);
  process.exit(compile.status ?? 1);
}

assert.deepEqual(await inspectArtifact(artifact), input, "Artifact inputs changed during compilation.");
await inspectOutput(artifact);
console.log(`Built ${artifact.id} at ${artifact.output} under a filesystem policy that cannot read site/src.`);
