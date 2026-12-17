import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { prepareAssets } from "../src/assets.js";
import { buildDocument } from "../src/build.js";
import type { AssetBindingConfig, MyelinConfig } from "../src/config.js";
import { loadConfig } from "../src/config-loader.js";
import { loadProject } from "../src/project.js";

const source = `app "Assets"
  structure
    screen main
      image logo src "asset:logo" alt "" width 64 height 64
`;
const safeSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path d="M0 0h64v64H0z"/></svg>\n`;

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-assets-"));
  await writeFile(path.join(root, "app.myl"), source);
  await writeFile(path.join(root, "logo.svg"), safeSvg);
  const project = await loadProject("app.myl", root, "0.7");
  const binding: AssetBindingConfig = {
    source: {
      authority: "project",
      path: "logo.svg",
      integrity: `sha256-${createHash("sha256").update(safeSvg).digest("base64")}`,
      mediaType: "image/svg+xml",
      dimensions: { width: 64, height: 64 },
    },
    roles: ["decorative"],
    fit: "contain",
  };
  const config: MyelinConfig = {
    languageVersion: "0.7",
    entries: ["app.myl"],
    targets: [{ id: "web", type: "vanilla", outDir: "dist" }],
    resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
    assets: { bindings: { logo: binding }, favicon: "logo" },
  };
  return { root, project, config, binding };
}

test("emits exact content-addressed asset bytes and reviewable reference evidence", async () => {
  const built = await fixture();
  try {
    const prepared = await prepareAssets(
      built.project,
      built.config,
      { id: "web", type: "vanilla", outDir: "dist" },
      built.root,
    );
    assert.deepEqual(prepared.diagnostics, []);
    assert.equal(prepared.manifest?.favicon, "logo");
    const entry = prepared.manifest?.entries.logo;
    assert.equal(entry?.mediaType, "image/svg+xml");
    assert.deepEqual(entry?.dimensions, { width: 64, height: 64 });
    assert.deepEqual(entry?.references, [{
      module: "app.myl",
      element: "logo",
      role: "decorative",
      alt: "",
      width: 64,
      height: 64,
      fit: "contain",
    }]);
    const emitted = prepared.files.find((file) => file.path === entry?.emittedFile);
    assert.deepEqual(Buffer.from(emitted?.bytes ?? []), Buffer.from(safeSvg));
    await buildDocument(built.project.entry, undefined, built.config, built.root, true, built.project);
    const [html, runtime] = await Promise.all([
      readFile(path.join(built.root, "dist/index.html"), "utf8"),
      readFile(path.join(built.root, "dist/app.js"), "utf8"),
    ]);
    assert.match(html, /<img[^>]+width="64"[^>]+height="64"[^>]+style="object-fit:contain"/u);
    assert.match(runtime, /object-fit:/u);
  } finally {
    await rm(built.root, { recursive: true, force: true });
  }
});

test("rejects stale bytes, dimension spoofing, unsafe SVG, and decode failure", async () => {
  const built = await fixture();
  try {
    built.binding.source.integrity = `sha256-${Buffer.alloc(32).toString("base64")}`;
    let prepared = await prepareAssets(built.project, built.config, { id: "web", type: "vanilla", outDir: "dist" }, built.root);
    assert.ok(prepared.diagnostics.some(({ code }) => code === "MYL7037"));

    built.binding.source.integrity = `sha256-${createHash("sha256").update(safeSvg).digest("base64")}`;
    built.binding.source.dimensions.width = 32;
    prepared = await prepareAssets(built.project, built.config, { id: "web", type: "vanilla", outDir: "dist" }, built.root);
    assert.ok(prepared.diagnostics.some(({ code }) => code === "MYL7038"));

    const unsafe = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><script>alert(1)</script></svg>`;
    await writeFile(path.join(built.root, "logo.svg"), unsafe);
    built.binding.source.dimensions.width = 64;
    built.binding.source.integrity = `sha256-${createHash("sha256").update(unsafe).digest("base64")}`;
    prepared = await prepareAssets(built.project, built.config, { id: "web", type: "vanilla", outDir: "dist" }, built.root);
    assert.ok(prepared.diagnostics.some(({ code }) => code === "MYL7039"));

    const unsafeStyle = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><style>@import url("https://example.test/a.css");</style><path d="M0 0h64v64H0z"/></svg>`;
    await writeFile(path.join(built.root, "logo.svg"), unsafeStyle);
    built.binding.source.integrity = `sha256-${createHash("sha256").update(unsafeStyle).digest("base64")}`;
    prepared = await prepareAssets(built.project, built.config, { id: "web", type: "vanilla", outDir: "dist" }, built.root);
    assert.ok(prepared.diagnostics.some(({ code }) => code === "MYL7039"));

    const invalidPng = Buffer.from("not-a-png");
    await writeFile(path.join(built.root, "logo.png"), invalidPng);
    built.binding.source = {
      authority: "project",
      path: "logo.png",
      integrity: `sha256-${createHash("sha256").update(invalidPng).digest("base64")}`,
      mediaType: "image/png",
      dimensions: { width: 64, height: 64 },
    };
    prepared = await prepareAssets(built.project, built.config, { id: "web", type: "vanilla", outDir: "dist" }, built.root);
    assert.ok(prepared.diagnostics.some(({ code }) => code === "MYL7038"));

    const truncatedPng = Buffer.alloc(24);
    Buffer.from("89504e470d0a1a0a", "hex").copy(truncatedPng);
    truncatedPng.writeUInt32BE(64, 16);
    truncatedPng.writeUInt32BE(64, 20);
    await writeFile(path.join(built.root, "logo.png"), truncatedPng);
    built.binding.source.integrity = `sha256-${createHash("sha256").update(truncatedPng).digest("base64")}`;
    prepared = await prepareAssets(built.project, built.config, { id: "web", type: "vanilla", outDir: "dist" }, built.root);
    assert.ok(prepared.diagnostics.some(({ code }) => code === "MYL7038"));

    const validPng = await readFile(path.resolve("site/screenshots/mobile.png"));
    await writeFile(path.join(built.root, "logo.png"), validPng);
    built.binding.source.integrity = `sha256-${createHash("sha256").update(validPng).digest("base64")}`;
    built.binding.source.dimensions = {
      width: validPng.readUInt32BE(16),
      height: validPng.readUInt32BE(20),
    };
    prepared = await prepareAssets(built.project, built.config, { id: "web", type: "vanilla", outDir: "dist" }, built.root);
    assert.deepEqual(prepared.diagnostics, []);
  } finally {
    await rm(built.root, { recursive: true, force: true });
  }
});

test("rejects requested variants that are absent from the trusted binding", async () => {
  const built = await fixture();
  try {
    await writeFile(path.join(built.root, "app.myl"), source.replace("asset:logo", "asset:logo@dark"));
    const project = await loadProject("app.myl", built.root, "0.7");
    const prepared = await prepareAssets(
      project,
      built.config,
      { id: "web", type: "vanilla", outDir: "dist" },
      built.root,
    );
    assert.ok(prepared.diagnostics.some(({ code }) => code === "MYL7041"));
    assert.equal(prepared.manifest, undefined);
  } finally {
    await rm(built.root, { recursive: true, force: true });
  }
});

test("rejects asset path traversal and symlink escape", async (context) => {
  const configRoot = await mkdtemp(path.join(os.tmpdir(), "myelin-assets-config-"));
  const built = await fixture();
  const outside = await mkdtemp(path.join(os.tmpdir(), "myelin-assets-outside-"));
  try {
    const config = structuredClone(built.config);
    config.assets!.bindings.logo.source.path = "../logo.svg";
    const configFile = path.join(configRoot, "myelin.config.json");
    await writeFile(configFile, JSON.stringify(config));
    await assert.rejects(() => loadConfig(configFile), (error: unknown) =>
      error instanceof Error && error.message.includes("Invalid Myelin configuration"));

    if (process.platform === "win32") {
      context.skip("symlink creation is not reliably available without elevated privileges on Windows");
      return;
    }
    await writeFile(path.join(outside, "logo.svg"), safeSvg);
    await rm(path.join(built.root, "logo.svg"));
    await symlink(path.join(outside, "logo.svg"), path.join(built.root, "logo.svg"));
    const prepared = await prepareAssets(
      built.project,
      built.config,
      { id: "web", type: "vanilla", outDir: "dist" },
      built.root,
    );
    assert.ok(prepared.diagnostics.some(({ code }) => code === "MYL7036"));
  } finally {
    await rm(configRoot, { recursive: true, force: true });
    await rm(built.root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});
