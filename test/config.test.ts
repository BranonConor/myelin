import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { getTargetConfigs } from "../src/config.js";
import { loadConfig } from "../src/config-loader.js";
import { MyelinError } from "../src/diagnostics.js";

const resolution = {
  provider: { adapter: "mock" },
  harness: { mode: "cli" },
};

test("defaults project configuration to the vanilla reference backend", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-config-"));
  const file = path.join(root, "myelin.config.json");
  await writeFile(file, JSON.stringify({ entries: ["app.myl"], resolution }), "utf8");

  const config = await loadConfig(file);

  assert.deepEqual(getTargetConfigs(config), [{
    id: "web",
    type: "vanilla",
    outDir: "dist",
    styling: "css-files",
    script: "module",
  }]);
});

test("rejects unsupported framework targets honestly", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-config-"));
  const file = path.join(root, "myelin.config.json");
  await writeFile(file, JSON.stringify({
    entries: ["app.myl"],
    targets: [{ id: "app", type: "react", outDir: "dist" }],
    resolution,
  }), "utf8");

  await assert.rejects(
    loadConfig(file),
    (error: unknown) => error instanceof MyelinError
      && error.diagnostics.some((diagnostic) =>
        diagnostic.message.includes("supports only the deterministic `vanilla` target")),
  );
});

test("accepts explicit language versions 0.2 through 0.6 and rejects unknown versions", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "myelin-config-version-"));
  try {
    const valid = path.join(directory, "valid.json");
    await writeFile(valid, JSON.stringify({
      languageVersion: "0.2",
      entries: ["app.myl"],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
    }), "utf8");
    assert.equal((await loadConfig(valid)).languageVersion, "0.2");

    const component = path.join(directory, "component.json");
    await writeFile(component, JSON.stringify({
      languageVersion: "0.3",
      entries: ["app.myl"],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
    }), "utf8");
    assert.equal((await loadConfig(component)).languageVersion, "0.3");

    const capability = path.join(directory, "capability.json");
    await writeFile(capability, JSON.stringify({
      languageVersion: "0.4",
      entries: ["app.myl"],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
    }), "utf8");
    assert.equal((await loadConfig(capability)).languageVersion, "0.4");

    const product = path.join(directory, "product.json");
    await writeFile(product, JSON.stringify({
      languageVersion: "0.6",
      entries: ["app.myl"],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
    }), "utf8");
    assert.equal((await loadConfig(product)).languageVersion, "0.6");

    const invalid = path.join(directory, "invalid.json");
    await writeFile(invalid, JSON.stringify({
      languageVersion: "0.7",
      entries: ["app.myl"],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
    }), "utf8");
    await assert.rejects(() => loadConfig(invalid), (error: unknown) =>
      error instanceof MyelinError && error.diagnostics.some((diagnostic) => diagnostic.code === "MYL3019"));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("validates trusted capability configuration and rejects secret-shaped public options", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "myelin-capability-config-"));
  try {
    const file = path.join(directory, "myelin.config.json");
    await writeFile(file, JSON.stringify({
      languageVersion: "0.4",
      entries: ["app.myl"],
      capabilities: {
        bindings: {
          service: {
            contract: { module: "service.myl", name: "Service", digest: "digest" },
            adapter: {
              id: "service",
              version: "1.0.0",
              integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
              targets: ["vanilla"],
            },
            publicOptions: { authorizationHeader: "Bearer must-not-leak" },
          },
        },
        grants: {
          service: { operations: ["read"], permissions: { origin: ["https://api.example.test"] } },
        },
      },
      resolution,
    }), "utf8");
    await assert.rejects(
      loadConfig(file),
      (error: unknown) => error instanceof MyelinError
        && error.diagnostics.some((diagnostic) => diagnostic.code === "MYL5017")
        && error.diagnostics.every((diagnostic) => !diagnostic.message.includes("Bearer must-not-leak")),
    );
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
