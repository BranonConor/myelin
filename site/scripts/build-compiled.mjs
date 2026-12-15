import { access, readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const compiledRoot = path.join(root, "site/compiled");
const forbidden = [
  path.join(root, "site/src/index.html"),
  path.join(root, "site/src/styles.css"),
  path.join(root, "site/src/main.js"),
];

const sourceFiles = [
  path.join(compiledRoot, "app.myl"),
  path.join(compiledRoot, "components.myl"),
  path.join(compiledRoot, "myelin.config.json"),
];
for (const sourceFile of sourceFiles) {
  const source = await readFile(sourceFile, "utf8");
  for (const forbiddenFile of forbidden) {
    if (source.includes(path.relative(root, forbiddenFile))) {
      throw new Error(`Compiled-site source references forbidden handcrafted input ${path.relative(root, forbiddenFile)}.`);
    }
  }
}

const compiler = spawnSync("npm", ["run", "build", "--silent"], { cwd: root, encoding: "utf8" });
if (compiler.status !== 0) {
  process.stderr.write(compiler.stdout);
  process.stderr.write(compiler.stderr);
  process.exit(compiler.status ?? 1);
}

const readable = [
  path.join(root, "dist"),
  compiledRoot,
  path.join(root, "node_modules/typescript"),
  path.join(root, "package.json"),
];
const output = path.join(root, "site/dist/myelin-compiled");
const compile = spawnSync(process.execPath, [
  "--permission",
  ...readable.map((entry) => `--allow-fs-read=${entry}`),
  `--allow-fs-write=${path.dirname(output)}`,
  path.join(root, "dist/cli.js"),
  "build",
  "app.myl",
  "--config",
  "myelin.config.json",
  "--allow-unresolved",
], { cwd: compiledRoot, encoding: "utf8" });
if (compile.status !== 0) {
  process.stderr.write(compile.stdout);
  process.stderr.write(compile.stderr);
  process.exit(compile.status ?? 1);
}

for (const artifact of ["index.html", "styles.css", "app.js", "myelin.manifest.json", "myelin.sources.json"]) {
  await access(path.join(output, artifact));
}
console.log("Built site/dist/myelin-compiled under a filesystem policy that cannot read site/src.");
