import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const site = path.join(root, "site");
const out = path.join(site, "dist");

await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, "assets"), { recursive: true });
await cp(path.join(site, "src"), out, { recursive: true });
await writeFile(path.join(out, ".nojekyll"), "");
for (const asset of ["favicon.svg", "myelin-icon.svg", "myelin-icon-white.svg", "myelin-lockup.svg"]) {
  await cp(path.join(root, "brand/assets", asset), path.join(out, "assets", asset));
}

const compile = spawnSync(process.execPath, [
  "--import", "tsx",
  path.join(root, "src/cli.ts"),
  "build",
  path.join(site, "app.myl"),
  "--config",
  path.join(site, "myelin.config.ts"),
  "--allow-unresolved",
], { cwd: root, encoding: "utf8" });
if (compile.status !== 0) {
  process.stderr.write(compile.stdout);
  process.stderr.write(compile.stderr);
  process.exit(compile.status ?? 1);
}

const compiledCandidate = spawnSync(process.execPath, [
  path.join(site, "scripts/build-compiled.mjs"),
], { cwd: root, encoding: "utf8" });
if (compiledCandidate.status !== 0) {
  process.stderr.write(compiledCandidate.stdout);
  process.stderr.write(compiledCandidate.stderr);
  process.exit(compiledCandidate.status ?? 1);
}

const architecture = await readFile(path.join(site, "ARCHITECTURE.md"), "utf8");
await writeFile(path.join(out, "architecture.txt"), architecture);
console.log("Built site/dist with the handcrafted oracle, semantic reference, and Myelin-compiled candidate.");
