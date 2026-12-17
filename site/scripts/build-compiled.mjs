import { mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const compiledRoot = path.join(root, "site/compiled");
const output = path.join(root, "site/dist/myelin-compiled");
const compilerPackageRoot = process.env.MYELIN_COMPILER_PACKAGE_ROOT
  ? path.resolve(process.env.MYELIN_COMPILER_PACKAGE_ROOT)
  : null;
const compilerNodeModules = compilerPackageRoot ? path.dirname(compilerPackageRoot) : null;
const compilerOutput = compilerPackageRoot ? path.join(compilerPackageRoot, "dist") : path.join(root, "dist");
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

if (process.env[policyMarker] !== "1") {
  if (!compilerPackageRoot) await mkdir(path.join(root, "dist"), { recursive: true });
  await mkdir(output, { recursive: true });
  const readable = [
    fileURLToPath(import.meta.url),
    path.join(root, "node_modules"),
    path.join(root, "package.json"),
    path.join(root, "tsconfig.json"),
    compiledRoot,
    output,
    ...(compilerPackageRoot
      ? [compilerNodeModules]
      : [path.join(root, "src"), path.join(root, "dist")]),
  ];
  const restricted = spawnSync(process.execPath, [
    "--permission",
    "--allow-child-process",
    ...readable.map((entry) => `--allow-fs-read=${entry}`),
    ...(compilerPackageRoot ? [] : [`--allow-fs-write=${path.join(root, "dist")}`]),
    `--allow-fs-write=${output}`,
    fileURLToPath(import.meta.url),
  ], {
    cwd: root,
    encoding: "utf8",
    env: buildEnvironment,
  });
  process.stdout.write(restricted.stdout);
  process.stderr.write(restricted.stderr);
  process.exit(restricted.status ?? 1);
}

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
  compilerNodeModules ?? compilerOutput,
  compiledRoot,
  ...(compilerPackageRoot ? [] : [path.join(root, "brand")]),
  path.join(root, "node_modules/typescript"),
  path.join(root, "package.json"),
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

console.log("Built site/dist/myelin-compiled under a filesystem policy that cannot read site/src.");
