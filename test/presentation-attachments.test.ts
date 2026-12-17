import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { loadConfig } from "../src/config-loader.js";
import {
  preparePresentationAttachments,
  presentationAttachmentDigest,
  presentationAttachmentToolchainIdentity,
  renderPresentationAttachmentRuntime,
} from "../src/presentation-attachments.js";
import { loadProject } from "../src/project.js";
import { loadSemanticReview } from "../src/review/model.js";
import type { MyelinConfig, PresentationAttachmentBindingConfig } from "../src/config.js";

const source = `app "Attachment"
  presentation
    attachment field
      kind decorative-canvas
      region hero
      profile contour
      inputs viewport pointer time visibility motion data-saving capability
      lifecycle initialize resize render pause resume destroy
      fallback webgpu webgl css
      limits bounded
      accessibility hidden
      requires resources decorative

  structure
    screen main
      section hero
`;

const implementation = `export async function createAttachment() {
  return {
    renderer: "webgl",
    resize() {},
    render() {},
    pause() {},
    resume() {},
    destroy() {}
  };
}
`;

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-presentation-"));
  await writeFile(path.join(root, "app.myl"), source);
  await writeFile(path.join(root, "renderer.mjs"), implementation);
  const project = await loadProject("app.myl", root, "0.7");
  const declaration = project.entry.presentationAttachments[0]!;
  const binding: PresentationAttachmentBindingConfig = {
    profile: "contour",
    contract: {
      module: "app.myl",
      name: "field",
      digest: presentationAttachmentDigest("app.myl", declaration),
    },
    implementation: {
      module: "renderer.mjs",
      export: "createAttachment",
      integrity: `sha256-${createHash("sha256").update(implementation).digest("base64")}`,
      toolchain: presentationAttachmentToolchainIdentity(),
    },
  };
  const config: MyelinConfig = {
    languageVersion: "0.7",
    entries: ["app.myl"],
    targets: [{ id: "web", type: "vanilla", outDir: "dist" }],
    resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
    presentation: {
      profiles: {
        contour: {
          kind: "decorative-canvas",
          inputs: declaration.inputs,
          lifecycle: declaration.lifecycle,
          fallback: declaration.fallback,
          limitsProfile: "bounded",
          accessibility: "hidden",
          resourceProfile: "decorative",
          statusLabels: {
            static: "Static contour.",
            css: "CSS contour.",
            webgl: "WebGL contour.",
            webgpu: "WebGPU contour.",
            reducedMotion: "Static contour because reduced motion is enabled.",
          },
        },
      },
      limits: {
        bounded: {
          maxCssPixels: 5_000_000,
          maxDprDesktop: 1.8,
          maxDprMobile: 1.35,
          maxFpsDesktop: 60,
          maxFpsMobile: 30,
          initializationTimeoutMs: 3_000,
          renderTimeoutMs: 500,
          maxMessagesPerSecond: 120,
          maxMessageBytes: 4_096,
        },
      },
      resources: { decorative: { allowed: ["webgpu", "webgl", "offscreen-canvas", "animation-frame"] } },
      bindings: { field: binding },
    },
  };
  return { root, project, config, binding };
}

test("prepares exact attachment bytes and isolated worker protocol", async () => {
  const { root, project, config } = await fixture();
  try {
    const prepared = await preparePresentationAttachments(project, config, { id: "web", type: "vanilla", outDir: "dist" }, root);
    assert.deepEqual(prepared.diagnostics, []);
    assert.equal(prepared.manifest?.entries[0]?.contract.accessibility, "hidden");
    assert.deepEqual(prepared.manifest?.entries[0]?.contract.fallback, ["webgpu", "webgl", "css"]);
    assert.equal(prepared.manifest?.entries[0]?.contract.statusLabels?.webgl, "WebGL contour.");
    assert.ok(prepared.files.some((file) => file.path === "myelin-attachment-worker.js"
      && file.content.includes("dedicated") === false
      && file.content.includes('hardenChain("fetch")') === false
      && file.content.includes('"fetch", "XMLHttpRequest"')
      && file.content.includes("safeDefine(object, name")
      && file.content.includes('subtleDigest("SHA-256"')
      && file.content.includes("event.stopImmediatePropagation()")
      && file.content.includes("messageCount > (limits?.maxMessagesPerSecond ?? 240)")));
    assert.ok(prepared.files.some((file) => file.path.startsWith("attachments/")));
    const publicManifest = JSON.parse(prepared.files.find((file) => file.path === "myelin.attachments.json")!.content);
    assert.equal(publicManifest.entries[0].implementation.runtimeSource, undefined);
    assert.equal(typeof prepared.manifest?.entries[0]?.implementation.runtimeSource, "string");
    const runtime = renderPresentationAttachmentRuntime(prepared.manifest);
    assert.match(runtime, /runtime\.pending\.get\(message\.sequence\)/u);
    assert.match(runtime, /maxMessagesPerSecond/u);
    assert.match(runtime, /render-timeout/u);
    assert.match(runtime, /allowedKeys/u);
    assert.match(runtime, /source: entry\.implementation\.runtimeSource/u);
    assert.match(runtime, /integrity: entry\.implementation\.integrity/u);
    assert.match(runtime, /if \(!runtime\.ready\) return/u);
    assert.match(runtime, /runtime\.ready = true;[\s\S]*resize\(\);[\s\S]*start\(\);/u);
    assert.match(runtime, /entry\.contract\.statusLabels\?\.\[message\.renderer\]/u);
    assert.match(runtime, /myelin-visual-harness\/1/u);
    assert.match(runtime, /myelinPresentationState = "stable-frame"/u);
    assert.match(runtime, /frameDigest/u);
    assert.match(runtime, /paintedPixels/u);
    assert.match(runtime, /syncRootState/u);
    assert.match(runtime, /runtime\.destroyResolve/u);
    assert.doesNotMatch(runtime, /send\("destroy"\);\s*clearTimeout[\s\S]{0,200}worker\.terminate\(\)/u);
    assert.match(runtime, /myelinPixelWidth/u);
    assert.match(runtime, /document\.body\.prepend\(canvas\)/u);
    assert.match(runtime, /surface\.width = message\.input\.width/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects unknown fallback and project-root symlink escape", async (context) => {
  const built = await fixture();
  const outside = await mkdtemp(path.join(os.tmpdir(), "myelin-presentation-outside-"));
  try {
    built.project.entry.presentationAttachments[0]!.fallback = ["webgpu", "unknown", "css"] as never;
    let prepared = await preparePresentationAttachments(
      built.project,
      built.config,
      { id: "web", type: "vanilla", outDir: "dist" },
      built.root,
    );
    assert.ok(prepared.diagnostics.some((diagnostic) => diagnostic.code === "MYL7007"));

    if (process.platform === "win32") {
      context.skip("symlink creation is not reliably available without elevated privileges on Windows");
      return;
    }
    await writeFile(path.join(outside, "renderer.mjs"), implementation);
    await rm(path.join(built.root, "renderer.mjs"));
    await symlink(path.join(outside, "renderer.mjs"), path.join(built.root, "renderer.mjs"));
    built.project.entry.presentationAttachments[0]!.fallback = ["webgpu", "webgl", "css"];
    prepared = await preparePresentationAttachments(
      built.project,
      built.config,
      { id: "web", type: "vanilla", outDir: "dist" },
      built.root,
    );
    assert.ok(prepared.diagnostics.some((diagnostic) => diagnostic.code === "MYL7017"));
  } finally {
    await rm(built.root, { recursive: true, force: true });
    await rm(outside, { recursive: true, force: true });
  }
});

test("rejects stale bytes, profile broadening, and ambient worker APIs", async () => {
  const { root, project, config, binding } = await fixture();
  try {
    binding.implementation.integrity = `sha256-${Buffer.alloc(32).toString("base64")}`;
    let prepared = await preparePresentationAttachments(project, config, { id: "web", type: "vanilla", outDir: "dist" }, root);
    assert.ok(prepared.diagnostics.some((diagnostic) => diagnostic.code === "MYL7013"));

    binding.implementation.integrity = `sha256-${createHash("sha256").update(implementation).digest("base64")}`;
    binding.implementation.toolchain.buildDigest = `sha256:${"0".repeat(64)}`;
    prepared = await preparePresentationAttachments(project, config, { id: "web", type: "vanilla", outDir: "dist" }, root);
    assert.ok(prepared.diagnostics.some((diagnostic) => diagnostic.code === "MYL7020"));

    binding.implementation.toolchain = presentationAttachmentToolchainIdentity();
    binding.implementation.integrity = `sha256-${createHash("sha256").update("export const value = fetch('/leak');\n").digest("base64")}`;
    await writeFile(path.join(root, "renderer.mjs"), "export const value = fetch('/leak');\n");
    prepared = await preparePresentationAttachments(project, config, { id: "web", type: "vanilla", outDir: "dist" }, root);
    assert.ok(prepared.diagnostics.some((diagnostic) => diagnostic.code === "MYL7019"));

    const prototypeRecovery = `export const value = globalThis["f" + "etch"];\n`;
    binding.implementation.integrity = `sha256-${createHash("sha256").update(prototypeRecovery).digest("base64")}`;
    await writeFile(path.join(root, "renderer.mjs"), prototypeRecovery);
    prepared = await preparePresentationAttachments(project, config, { id: "web", type: "vanilla", outDir: "dist" }, root);
    assert.ok(prepared.diagnostics.some((diagnostic) => diagnostic.code === "MYL7019"));

    const constructorRecovery = `export const value = (() => {}).constructor("return this")();\n`;
    binding.implementation.integrity = `sha256-${createHash("sha256").update(constructorRecovery).digest("base64")}`;
    await writeFile(path.join(root, "renderer.mjs"), constructorRecovery);
    prepared = await preparePresentationAttachments(project, config, { id: "web", type: "vanilla", outDir: "dist" }, root);
    assert.ok(prepared.diagnostics.some((diagnostic) => diagnostic.code === "MYL7019"));

    const commentObfuscatedImport = `export const value = import/*comment*/([location.origin, "/mutable-helper.mjs"].join(""));\n`;
    binding.implementation.integrity = `sha256-${createHash("sha256").update(commentObfuscatedImport).digest("base64")}`;
    await writeFile(path.join(root, "renderer.mjs"), commentObfuscatedImport);
    prepared = await preparePresentationAttachments(project, config, { id: "web", type: "vanilla", outDir: "dist" }, root);
    assert.ok(prepared.diagnostics.some((diagnostic) => diagnostic.code === "MYL7019"));

    for (const ambient of [
      `export const value = Date.now();\n`,
      `export const value = performance.now();\n`,
      `export const value = Math["random"]();\n`,
      `export const value = crypto.getRandomValues(new Uint8Array(1));\n`,
    ]) {
      binding.implementation.integrity = `sha256-${createHash("sha256").update(ambient).digest("base64")}`;
      await writeFile(path.join(root, "renderer.mjs"), ambient);
      prepared = await preparePresentationAttachments(project, config, { id: "web", type: "vanilla", outDir: "dist" }, root);
      assert.ok(prepared.diagnostics.some((diagnostic) => diagnostic.code === "MYL7019"));
    }

    config.presentation!.profiles.contour.inputs = ["viewport"];
    prepared = await preparePresentationAttachments(project, config, { id: "web", type: "vanilla", outDir: "dist" }, root);
    assert.ok(prepared.diagnostics.some((diagnostic) => diagnostic.code === "MYL7012"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("trusted config rejects implementation traversal", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-presentation-config-"));
  const built = await fixture();
  try {
    const config = JSON.parse(JSON.stringify(built.config));
    config.presentation.bindings.field.implementation.module = "../renderer.mjs";
    const file = path.join(root, "myelin.config.json");
    await writeFile(file, JSON.stringify(config));
    await assert.rejects(() => loadConfig(file), (error: unknown) =>
      error instanceof Error
      && "diagnostics" in error
      && Array.isArray(error.diagnostics)
      && error.diagnostics.some((diagnostic) => String(diagnostic.message).includes("project-relative module")));
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(built.root, { recursive: true, force: true });
  }
});

test("semantic review performs exact attachment preflight and includes runtime evidence", async () => {
  const built = await fixture();
  const configFile = path.join(built.root, "myelin.config.json");
  try {
    await writeFile(configFile, JSON.stringify(built.config));
    const review = await loadSemanticReview({
      baseSource: path.join(built.root, "app.myl"),
      proposedSource: path.join(built.root, "app.myl"),
      baseConfig: configFile,
      proposedConfig: configFile,
      projectRoot: built.root,
    });
    assert.equal(review.proposed.preview.status, "ready");
    assert.ok(review.proposed.previewFiles["myelin.attachments.json"]);
    assert.ok(review.proposed.previewFiles["myelin-attachment-worker.js"]);
    assert.ok(Object.keys(review.proposed.previewFiles).some((file) => file.startsWith("attachments/")));

    built.config.presentation!.bindings.field.implementation.integrity = `sha256-${Buffer.alloc(32).toString("base64")}`;
    await writeFile(configFile, JSON.stringify(built.config));
    const stale = await loadSemanticReview({
      baseSource: path.join(built.root, "app.myl"),
      proposedSource: path.join(built.root, "app.myl"),
      baseConfig: configFile,
      proposedConfig: configFile,
      projectRoot: built.root,
    });
    assert.equal(stale.proposed.preview.status, "invalid");
    assert.ok(stale.proposed.diagnostics.some((diagnostic) => diagnostic.code === "MYL7013"));
  } finally {
    await rm(built.root, { recursive: true, force: true });
  }
});
