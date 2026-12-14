import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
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
