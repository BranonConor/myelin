import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { buildDocument } from "../src/build.js";
import { validateProject } from "../src/component-checker.js";
import type { MyelinConfig } from "../src/config.js";
import { MyelinError } from "../src/diagnostics.js";
import { loadProject } from "../src/project.js";

const fixtures = path.resolve(import.meta.dirname, "fixtures/component-checker");

test("validates a positive multi-file component project", async () => {
  const project = await loadProject("app.myl", path.join(fixtures, "valid"), "0.3");
  assert.deepEqual(project.diagnostics, []);
  assert.deepEqual(validateProject(project).diagnostics, []);
});

test("validates component contracts with stable MYL4xxx diagnostics", async () => {
  const root = path.join(fixtures, "invalid");
  const project = await loadProject("app.myl", root, "0.3");
  const diagnostics = validateProject(project).diagnostics;
  const codes = new Set(diagnostics.map((diagnostic) => diagnostic.code));

  for (const code of [
    "MYL4002",
    "MYL4003",
    "MYL4004",
    "MYL4005",
    "MYL4007",
    "MYL4008",
    "MYL4009",
    "MYL4010",
    "MYL4011",
    "MYL4013",
    "MYL4014",
    "MYL4015",
    "MYL4016",
    "MYL4017",
    "MYL4018",
    "MYL4019",
    "MYL4028",
  ]) {
    assert.ok(codes.has(code), `expected ${code}; got ${[...codes].join(", ")}`);
  }
});

test("keeps statically valid 0.3 component projects fail-closed at build", async () => {
  const project = await loadProject("app.myl", path.join(fixtures, "valid"), "0.3");
  assert.deepEqual(validateProject(project).diagnostics, []);
  const root = await mkdtemp(path.join(tmpdir(), "myelin-component-build-"));
  const config: MyelinConfig = {
    languageVersion: "0.3",
    entries: ["app.myl"],
    targets: [{ id: "web", type: "vanilla", outDir: "dist" }],
    resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
  };
  try {
    await assert.rejects(
      buildDocument(project.entry, undefined, config, root, true),
      (error: unknown) => error instanceof MyelinError
        && error.diagnostics.some((diagnostic) =>
          diagnostic.code === "MYL4090"
          && diagnostic.message.includes("passed static component checking")),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
