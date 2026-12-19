import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const sha = (value) => createHash("sha256").update(value).digest("hex");
export const sourceFiles = Object.freeze([
  "app.myl", "components.myl", "myelin.config.json", "presentation/contour.mjs",
]);
export const assetFiles = Object.freeze(["brand/assets/favicon.svg", "brand/assets/myelin-icon.svg"]);
export const reportFiles = Object.freeze([
  "visual-report.json", "semantic-diff.json", "visual-layout-diff.json", "case-ledger.json",
]);
const descriptors = Object.freeze({
  "legacy-parity": Object.freeze({
    id: "legacy-parity", sourceRoot: "site/compiled", entry: "app.myl",
    config: "myelin.config.json", target: "marketing-compiled-candidate",
    outDir: "../dist/myelin-compiled", output: "site/dist/myelin-compiled",
    reports: "site/parity", route: "myelin-compiled/",
  }),
  "enhanced-local": Object.freeze({
    id: "enhanced-local", sourceRoot: "site/enhanced", entry: "app.myl",
    config: "myelin.config.json", target: "marketing-enhanced-local",
    outDir: "../local/dist/enhanced", output: "site/local/dist/enhanced",
    reports: "site/parity/enhanced-local", route: "enhanced-local/",
  }),
});

export function selectArtifact(args = process.argv.slice(2)) {
  assert.ok(args.length === 0 || (args.length === 2 && args[0] === "--artifact"),
    "Usage: [--artifact legacy-parity|enhanced-local]; arbitrary paths and extra arguments are forbidden.");
  const id = args.length ? args[1] : "legacy-parity";
  assert.ok(Object.hasOwn(descriptors, id), `Unknown artifact: ${id}`);
  return descriptors[id];
}

export function artifactArgs(artifact) {
  return ["--artifact", artifact.id];
}

export async function assertRealPath(file, allowMissing = false) {
  try {
    assert.equal(await realpath(file), path.resolve(file), `Symlink path is not allowed: ${file}`);
  } catch (error) {
    if (!allowMissing || error.code !== "ENOENT") throw error;
    const parent = path.dirname(file);
    assert.notEqual(parent, file);
    await assertRealPath(parent, true);
  }
}

export async function fileDigests(directory) {
  const files = {};
  async function visit(current, relative = "") {
    for (const entry of (await readdir(current, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const name = relative ? `${relative}/${entry.name}` : entry.name;
      assert.ok(!entry.isSymbolicLink(), `Symlink is not allowed: ${name}`);
      if (entry.isDirectory()) await visit(path.join(current, entry.name), name);
      else {
        assert.ok(entry.isFile(), `Not an ordinary file: ${name}`);
        files[name] = sha(await readFile(path.join(current, entry.name)));
      }
    }
  }
  await visit(directory);
  return files;
}

export async function inspectArtifact(artifact) {
  const directory = path.join(root, artifact.sourceRoot);
  await assertRealPath(directory);
  const files = await fileDigests(directory);
  assert.deepEqual(Object.keys(files).sort(), [...sourceFiles].sort(), "Artifact source inventory is closed.");
  for (const [name, digest] of Object.entries({
    "components.myl": "eede392417c9781e6b26c4ff6bad0622b8df60b06c4d45dbb33906b3d4a1312a",
    "presentation/contour.mjs": "e70ddf38b4dbbea280752f34ca3d5801b88b02913f39b1d5e0dc75a6617e5552",
  })) assert.equal(files[name], digest, `Reviewed integration input changed: ${name}`);
  const config = JSON.parse(await readFile(path.join(directory, artifact.config), "utf8"));
  assert.equal(config.languageVersion, "0.7");
  assert.deepEqual(config.entries, [artifact.entry]);
  assert.deepEqual(config.targets, [{
    id: artifact.target, type: "vanilla", outDir: artifact.outDir, styling: "css-files", script: "module",
  }], "Artifact target/output does not match its descriptor.");
  assert.equal(path.resolve(directory, config.targets[0].outDir), path.join(root, artifact.output));
  assert.deepEqual(Object.keys(config).sort(), ["assets", "entries", "languageVersion", "presentation", "resolution", "targets"]);
  assert.deepEqual(config.resolution, { provider: { adapter: "mock" }, harness: { mode: "cli" } });
  assert.deepEqual(Object.keys(config.assets.bindings).sort(), ["favicon", "myelin-icon"]);
  assert.equal(config.assets.favicon, "favicon");
  for (const [name, integrity, size] of [
    ["favicon", "sha256-w5aQegPWChTaYKJI9w1pu2Y+a/pTH1vnatE19QVLlRI=", 32],
    ["myelin-icon", "sha256-xhadxs9SnzefDHxqUJPtS93zsV+Ws9+gS+yo+jSZ9iY=", 64],
  ]) {
    assert.deepEqual(config.assets.bindings[name], {
      source: { authority: "package", path: `brand/assets/${name}.svg`, integrity,
        mediaType: "image/svg+xml", dimensions: { width: size, height: size } },
      roles: name === "favicon" ? ["decorative"] : ["decorative", "content"],
      fit: name === "favicon" ? "contain" : "fill",
    });
  }
  assert.deepEqual(Object.keys(config.presentation.bindings), ["signalField"]);
  assert.equal(sha(JSON.stringify(config.presentation)), "a3bf66941a7b8bb3916ee50d0b840b654fdd096cddd85164afca1499b50b3921",
    "The reviewed attachment configuration, limits and toolchain must not drift.");
  const binding = config.presentation.bindings.signalField;
  assert.equal(binding.profile, "contourField");
  assert.deepEqual(binding.contract, {
    module: "app.myl", name: "signalField",
    digest: "87ea269066dcc714df5e98e362c0e0da25c474a85c0b6b4258233f52f42d6b38",
  });
  assert.equal(binding.implementation.module, "presentation/contour.mjs");
  assert.equal(binding.implementation.export, "createContourAttachment");
  assert.equal(binding.implementation.integrity, "sha256-5w3fOLTbvqKAdS80yj1YAbiLApE/ObHV4Nx1pmF+VVI=");
  const copies = [];
  if (artifact.id === "enhanced-local") {
    for (const name of ["components.myl", "presentation/contour.mjs"]) {
      const from = `site/compiled/${name}`;
      assert.equal(files[name], sha(await readFile(path.join(root, from))), `Copied authored source drift: ${name}`);
      copies.push({ from, to: `${artifact.sourceRoot}/${name}`, sha256: files[name],
        originCommit: "8ff87fc21ebab823806832f550299505a06bab34", scope: "integration-slice-byte-equality" });
    }
  }
  return { profile: "myelin-site-artifact/1", ...artifact, files, copies,
    descriptorFile: "site/scripts/artifacts.mjs", descriptorFileDigest: sha(await readFile(fileURLToPath(import.meta.url))),
    descriptorDigest: sha(JSON.stringify(artifact)), configDigest: files[artifact.config] };
}

export async function inspectOutput(artifact) {
  const directory = path.join(root, artifact.output);
  await assertRealPath(directory);
  const manifest = JSON.parse(await readFile(path.join(directory, "myelin.manifest.json"), "utf8"));
  const sources = JSON.parse(await readFile(path.join(directory, "myelin.sources.json"), "utf8"));
  assert.equal(manifest.target, artifact.target);
  assert.deepEqual(sources.modules.map(({ path: name }) => name).sort(), ["app.myl", "components.myl"]);
  assert.deepEqual(sources.project, manifest.project);
  assert.equal(sources.project.entryFile, artifact.entry);
  assert.match(sources.project.sourceGraphHash, /^[a-f0-9]{64}$/u);
  assert.deepEqual(sources.modules.map((module) => ({
    path: module.path,
    imports: module.imports.map(({ specifier, names }) => ({
      specifier, names: names.map(({ imported, local }) => ({ imported, local })),
    })),
  })), [
    { path: "app.myl", imports: [{ specifier: "./components.myl",
      names: [{ imported: "SectionHeading", local: "SectionHeading" }] }] },
    { path: "components.myl", imports: [] },
  ]);
  return { manifest, sources, files: await fileDigests(directory) };
}
