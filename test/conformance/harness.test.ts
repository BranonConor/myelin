import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { buildDocument } from "../../src/build.js";
import { compilerIdentity } from "../../src/compiler.js";
import type { MyelinConfig } from "../../src/config.js";
import { parseMyelin } from "../../src/parser.js";
import { createResolutionLock, MockResolver } from "../../src/resolver.js";
import type { ResolutionLock } from "../../src/types.js";
import { validateDocument } from "../../src/validate.js";
import { conformanceFixtures } from "./fixtures.js";

const baseConfig: MyelinConfig = {
  entries: ["fixture.myl"],
  targets: [{ id: "web", type: "vanilla", outDir: "dist", styling: "css-files", script: "module" }],
  resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
};

for (const fixture of conformanceFixtures) {
  test(`semantic conformance: ${fixture.name}`, async () => {
    const languageVersion = fixture.languageVersion ?? "0.1";
    const parsed = parseMyelin(fixture.source, fixture.sourceFile ?? "fixture.myl", languageVersion);
    if (fixture.parseCodes) {
      assert.equal(parsed.document, undefined);
      assertCodes(parsed.diagnostics.map(({ code }) => code), fixture.parseCodes);
      return;
    }

    assert.deepEqual(parsed.diagnostics, []);
    const document = parsed.document!;
    const resolution = await fixtureResolution(fixture.resolution, document.sourceHash, document);
    const validation = validateDocument(document, { resolution, languageVersion });
    assert.equal(validation.valid, fixture.validation.valid);
    assertCodes(validation.diagnostics.map(({ code }) => code), fixture.validation.codes ?? []);
    if (!fixture.validation.valid) return;

    const firstRoot = await mkdtemp(path.join(os.tmpdir(), "myelin-conformance-a-"));
    const secondRoot = await mkdtemp(path.join(os.tmpdir(), "myelin-conformance-b-"));
    const config = { ...baseConfig, languageVersion };
    await buildDocument(document, resolution, config, firstRoot);
    await buildDocument(document, resolution, config, secondRoot);
    const first = await readGenerated(path.join(firstRoot, "dist"));
    const second = await readGenerated(path.join(secondRoot, "dist"));
    await Promise.all([
      rm(firstRoot, { recursive: true, force: true }),
      rm(secondRoot, { recursive: true, force: true }),
    ]);

    assert.deepEqual(first, second, "identical source, lock, config, and compiler must produce byte-identical files");
    for (const [file, fragments] of Object.entries(fixture.generated ?? {})) {
      const content = first[file];
      assert.ok(content, `expected generated file ${file}`);
      for (const fragment of fragments) assert.ok(content.includes(fragment), `${file} must contain ${fragment}`);
    }
    for (const [file, fragments] of Object.entries(fixture.absent ?? {})) {
      const content = first[file];
      assert.ok(content, `expected generated file ${file}`);
      for (const fragment of fragments) assert.ok(!content.includes(fragment), `${file} must not contain ${fragment}`);
    }
    for (const [file, assertions] of Object.entries(fixture.json ?? {})) {
      const value = JSON.parse(first[file]!) as unknown;
      for (const [property, expected] of Object.entries(assertions)) {
        assert.deepEqual(readProperty(value, property), expected, `${file}:${property}`);
      }
    }
    if (fixture.runtime) runRuntime(first["app.js"]!, fixture.runtime.initial, fixture.runtime.steps);
  });
}

test("manifest compiler identity stays pinned to the package version", async () => {
  const packageJson = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8")) as {
    name: string;
    version: string;
  };
  assert.equal(compilerIdentity.name, packageJson.name);
  assert.equal(compilerIdentity.version, packageJson.version);
});

async function fixtureResolution(
  fixture: "mock" | ((sourceHash: string) => ResolutionLock) | undefined,
  sourceHash: string,
  document: Parameters<typeof createResolutionLock>[0],
): Promise<ResolutionLock | undefined> {
  if (!fixture) return undefined;
  if (fixture === "mock") {
    return createResolutionLock(document, new MockResolver(), { projectRoot: ".", targetIds: ["web"] });
  }
  return fixture(sourceHash);
}

async function readGenerated(directory: string): Promise<Record<string, string>> {
  const files = (await readdir(directory)).sort();
  return Object.fromEntries(await Promise.all(files.map(async (file) => [
    file,
    await readFile(path.join(directory, file), "utf8"),
  ])));
}

function assertCodes(actual: string[], expected: string[]): void {
  for (const code of expected) assert.ok(actual.includes(code), `expected diagnostic ${code}; received ${actual.join(", ")}`);
}

function readProperty(value: unknown, property: string): unknown {
  return property.split(".").reduce<unknown>((current, segment) => {
    if (Array.isArray(current)) return current[Number(segment)];
    if (current && typeof current === "object") return (current as Record<string, unknown>)[segment];
    return undefined;
  }, value);
}

function runRuntime(
  script: string,
  initial: Record<string, unknown>,
  steps: Array<{ action: string; state: Record<string, unknown> }>,
): void {
  let clickHandler: ((event: { target: { closest(): { dataset: { action: string } } } }) => void) | undefined;
  const appRoot = {
    dataset: {} as Record<string, string>,
    innerHTML: "",
    focus() {},
    dispatchEvent() {
      return true;
    },
  };
  const document = {
    documentElement: { dataset: {} as Record<string, string> },
    activeElement: null,
    querySelector() {
      return appRoot;
    },
    contains() {
      return true;
    },
    getElementById() {
      return undefined;
    },
    addEventListener(type: string, handler: typeof clickHandler) {
      if (type === "click") clickHandler = handler;
    },
  };
  vm.runInNewContext(script, { document, Error, JSON, Math, Number, Object, Array, String, Boolean });
  assert.deepEqual(JSON.parse(document.documentElement.dataset.myelinState!), initial);
  assert.ok(clickHandler);
  for (const step of steps) {
    clickHandler({
      target: {
        closest() {
          return { dataset: { action: step.action } };
        },
      },
    });
    assert.deepEqual(JSON.parse(document.documentElement.dataset.myelinState!), step.state);
  }
}
