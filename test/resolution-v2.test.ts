import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  buildDocument, createIntentInventory, createProjectSourceMap, createResolutionLock, createSemanticReview,
  createSourceGraphV2, formatMyelin, inspectResolution, loadConfig, loadIntentIndex, loadProject,
  materializeResolvedDocument, MockResolver, MyelinError, parseMyelin, resolutionDigest,
  validateDocument, checkProposalSource, canonicalJson, readResolutionArtifact, ArtifactError,
  generateResolutionProposalV2, MockResolverV2,
} from "../src/index.js";
import { VanillaBackend } from "../src/targets/vanilla.js";
import { fixtureConfig, fixtureSource, projectId, resolutionFixtures } from "./conformance/resolution-v2-fixture.js";

async function workspace(action: (root: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-v2-"));
  try {
    await writeFile(path.join(root, "app.myl"), fixtureSource);
    await writeFile(path.join(root, "myelin.config.json"), JSON.stringify(fixtureConfig));
    await action(root);
  } finally { await rm(root, { recursive: true, force: true }); }
}

test("authored IDs are version-gated, bounded, unique, and never inferred", () => {
  for (const version of ["0.1", "0.2", "0.3", "0.4"] as const) {
    const document = parseMyelin(fixtureSource, "app.myl", version).document!;
    assert.ok(validateDocument(document, { allowUnresolved: true }).diagnostics.some(({ code }) => code === "MYL3018"));
    const legacy = parseMyelin('app "Legacy"\n  feel "same"\n  feel "same"\n', "app.myl", version).document!;
    assert.deepEqual(legacy.softIntents.map(({ id }) => id), ["soft-1", "soft-2"]);
  }
  for (const id of ["_reserved", "x".repeat(65)]) {
    assert.ok(parseMyelin(`app "A"\n  feel "B" id ${id}\n`, "app.myl", "0.5").diagnostics.some(({ code }) => code === "MYL2201"));
  }
  for (const id of ["a", "Z".repeat(64), "a-B_12", "soft-1"]) {
    assert.equal(parseMyelin(`app "A"\n  feel "B" id ${id}\n`, "app.myl", "0.5").document?.softIntents[0]?.authoredId, id);
  }
  const missing = parseMyelin('app "A"\n  feel "same"\n', "app.myl", "0.5").document!;
  assert.equal(missing.softIntents[0]!.id, "");
  assert.ok(validateDocument(missing, { allowUnresolved: true }).diagnostics.some(({ code }) => code === "MYL2201"));
  const duplicate = parseMyelin('app "A"\n  feel "same" id same\n  feel "same" id same\n', "app.myl", "0.5").document!;
  assert.ok(validateDocument(duplicate, { allowUnresolved: true }).diagnostics.some(({ code }) => code === "MYL2201"));
  for (const source of ['module\n  feel "bad" id bad\n', 'app "A"\n  component C\n    feel "bad" id bad\n']) {
    assert.equal(parseMyelin(source, "module.myl", "0.5").document, undefined);
  }
});

test("UTF-8 locators and editor UTF-16 spans survive formatting, order, path and alias refactors", async () => workspace(async (root) => {
  const source = fixtureSource.replace('"Journal"', '"Jöurnal 😀"').replace("calm and editorial", "café 😀");
  await writeFile(path.join(root, "app.myl"), source);
  const before = await loadProject("app.myl", root, "0.5");
  const intents = createIntentInventory(before, projectId);
  const first = intents[0]!;
  const declaration = Buffer.from(source).subarray(first.locator.startOffset, first.locator.endOffset).toString();
  assert.equal(declaration, 'feel "café 😀" id journal-palette');
  const ast = before.entry.softIntents[0]!;
  assert.equal(source.slice(ast.idSpan!.start.offset, ast.idSpan!.end.offset), "journal-palette");
  const map = createProjectSourceMap(before);
  assert.equal(map.resolution?.sourceGraphDigest, resolutionDigest("source-graph", createSourceGraphV2(before.graph)));
  assert.deepEqual(map.modules[0]!.intents![0]!.locator, first.locator);
  const reordered = source.split("\n");
  [reordered[1], reordered[2]] = [reordered[2]!, reordered[1]!];
  const changed = reordered.join("\n").replace('feel "', 'feel     "').replace(' id journal-', '   id journal-');
  const formatted = formatMyelin(changed, "app.myl");
  assert.ok(formatted.formatted);
  assert.equal(formatMyelin(formatted.formatted).changed, false);
  await mkdir(path.join(root, "ui"));
  await writeFile(path.join(root, "ui/renamed.myl"), formatted.formatted);
  const after = await loadProject("ui/renamed.myl", root, "0.5");
  const moved = createIntentInventory(after, projectId);
  assert.deepEqual(moved.map(({ intentKey, intentDigest }) => ({ intentKey, intentDigest })),
    intents.map(({ intentKey, intentDigest }) => ({ intentKey, intentDigest })));
  assert.notEqual(resolutionDigest("source-graph", createSourceGraphV2(before.graph)),
    resolutionDigest("source-graph", createSourceGraphV2(after.graph)));
  await writeFile(path.join(root, "card.myl"), 'module\n  export component Card\n    structure\n      text label "Card"\n');
  const withImport = source.replace('  feel', '  import { Card as First } from "./card.myl"\n  feel');
  await writeFile(path.join(root, "app.myl"), withImport);
  const imported = await loadProject("app.myl", root, "0.5");
  await writeFile(path.join(root, "app.myl"), withImport.replace("as First", "as Second"));
  const aliased = await loadProject("app.myl", root, "0.5");
  assert.deepEqual(createIntentInventory(imported, projectId).map((intent) => intent.intentDigest),
    createIntentInventory(aliased, projectId).map((intent) => intent.intentDigest));
  assert.notEqual(resolutionDigest("source-graph", createSourceGraphV2(imported.graph)),
    resolutionDigest("source-graph", createSourceGraphV2(aliased.graph)));
}));

test("project-wide registry includes unbuilt entries and retired IDs and unsaved candidates", async () => workspace(async (root) => {
  assert.deepEqual((await loadIntentIndex(fixtureConfig, root)).diagnostics, []);
  await writeFile(path.join(root, "other.myl"), fixtureSource);
  const duplicate = await loadIntentIndex({ ...fixtureConfig, entries: ["app.myl", "other.myl"] }, root);
  assert.ok(duplicate.diagnostics.some(({ code }) => code === "MYL2201"));
  const retired = {
    ...fixtureConfig, resolution: { ...fixtureConfig.resolution,
      identityRegistry: { ...fixtureConfig.resolution.identityRegistry!, entries: [
        { authoredId: "journal-palette", status: "retired" as const, predecessors: [] },
        { authoredId: "journal-type", status: "active" as const, predecessors: [] },
      ] },
    },
  };
  assert.ok((await loadIntentIndex(retired, root)).diagnostics.some(({ code }) => code === "MYL2201"));
  const buffers = new Map([["app.myl", fixtureSource.replace("id journal-type", "id journal-palette")]]);
  assert.ok((await loadIntentIndex(fixtureConfig, root, buffers)).diagnostics.some(({ code }) => code === "MYL2201"));
  assert.equal(await readFile(path.join(root, "app.myl"), "utf8"), fixtureSource);
  await writeFile(path.join(root, "app.myl"), Buffer.from([0xc3, 0x28]));
  assert.ok((await loadProject("app.myl", root, "0.5")).diagnostics.some(({ code }) => code === "MYL4021"));
  await writeFile(path.join(root, "app.myl"), fixtureSource);
  const incompleteConfig = { ...fixtureConfig, resolution: { ...fixtureConfig.resolution, projectId: undefined } };
  assert.ok((await loadIntentIndex(incompleteConfig, root)).diagnostics.some(({ code }) => code === "MYL2201"));
  assert.equal((await loadConfig(path.join(root, "myelin.config.json"))).languageVersion, "0.5");
}));

test("graph/profile binding rejects changed bytes, source locators, and out-of-root imports", async () => workspace(async (root) => {
  const project = await loadProject("app.myl", root, "0.5");
  const proposal = resolutionFixtures().proposal;
  assert.doesNotThrow(() => checkProposalSource(proposal, project, projectId));
  const movedLocator = { ...proposal, intents: proposal.intents.map((intent) => ({
    ...intent, locator: { ...intent.locator, startOffset: intent.locator.startOffset + 1 },
  })) };
  assert.throws(() => checkProposalSource(movedLocator, project, projectId), /locator/);
  await writeFile(path.join(root, "app.myl"), fixtureSource + "# byte change\n");
  assert.throws(() => checkProposalSource(proposal, {
    ...project, graph: { ...project.graph, modules: [] },
  }, projectId));
  const changed = await loadProject("app.myl", root, "0.5");
  assert.throws(() => checkProposalSource(proposal, changed, projectId), /Digest mismatch/);
  await symlink(path.dirname(root), path.join(root, "outside"));
  await writeFile(path.join(root, "app.myl"), 'app "A"\n  import { C } from "./outside/unknown.myl"\n');
  assert.ok((await loadProject("app.myl", root, "0.5")).diagnostics.length);
}));

test("every v2 generation API fails before resolver calls or output, including strict-only and unresolved", async () => workspace(async (root) => {
  const project = await loadProject("app.myl", root, "0.5");
  let called = false;
  await assert.rejects(() => createResolutionLock(project.entry, {
    id: "spy", version: "1", async resolve() { called = true; return []; },
  }, { projectRoot: root, targetIds: [] }), MyelinError);
  assert.equal(called, false);
  await assert.rejects(() => new MockResolver().resolve(project.entry), MyelinError);
  assert.equal(validateDocument(project.entry, { resolution: resolutionFixtures().proposal, allowUnresolved: true }).valid, false);
  await assert.rejects(() => buildDocument(project.entry, undefined, fixtureConfig, root, true, project), MyelinError);
  await assert.rejects(() => buildDocument(project.entry, resolutionFixtures().proposal, fixtureConfig, root, true, project), MyelinError);
  assert.throws(() => materializeResolvedDocument(project.entry), MyelinError);
  assert.throws(() => new VanillaBackend().generate({ kind: "ResolvedMyelin", document: project.entry, tokens: {} },
    { id: "web", type: "vanilla", outDir: "dist" }), MyelinError);
  const strict = parseMyelin('app "Strict"\n  structure\n    screen home\n', "strict.myl", "0.5").document!;
  await assert.rejects(() => buildDocument(strict, undefined, fixtureConfig, root, true), MyelinError);
  assert.ok(!(await readdir(root)).includes("dist"));
  const legacyDocument = parseMyelin('app "Legacy"\n  feel "calm"\n', "legacy.myl").document!;
  const legacy = await createResolutionLock(legacyDocument, new MockResolver(), { projectRoot: root, targetIds: [] });
  assert.equal(validateDocument(legacyDocument, { resolution: legacy }).valid, true);
}));

test("shared status and review disclose version and IDs without generating a preview or granting approval", async () => workspace(async (root) => {
  const project = await loadProject("app.myl", root, "0.5");
  const proposal = await generateResolutionProposalV2(project, fixtureConfig, new MockResolverV2(), { projectRoot: root });
  await writeFile(path.join(root, "proposal.json"), canonicalJson(proposal));
  const status = await inspectResolution("app.myl", fixtureConfig, root, "proposal.json");
  assert.equal(status.artifactVersion, 2);
  assert.equal(status.schemaValid, true);
  assert.equal(status.disposition, "unapproved");
  assert.deepEqual(status.diagnostics, []);
  assert.deepEqual(status.stages, {
    current: true,
    approved: false,
    buildable: false,
    materialized: false,
    previewed: false,
    built: false,
  });
  const side = { source: fixtureSource, sourceFile: "app.myl", config: fixtureConfig, lock: proposal };
  const review = createSemanticReview({ base: side, proposed: side });
  assert.equal(review.proposed.lockReview.artifactVersion, 2);
  assert.deepEqual(review.proposed.lockReview.stableIds, ["journal-palette", "journal-type"]);
  assert.deepEqual(review.proposed.previewFiles, {});
  assert.equal(review.proposed.artifacts, undefined);
  assert.equal(review.conformance.strictValidation, "fail");
}));

test("artifact files are bounded and malformed versions never leak payload values", async () => workspace(async (root) => {
  const file = path.join(root, "bad.json");
  await writeFile(file, " ".repeat(16 * 1024 * 1024 + 1));
  await assert.rejects(() => readResolutionArtifact(file), ArtifactError);
  await writeFile(file, '{"kind":"myelin-resolution-proposal","artifactVersion":99,"secret":"SENTINEL-PRIVATE-VALUE"}');
  await assert.rejects(() => readResolutionArtifact(file), (error: unknown) =>
    error instanceof ArtifactError && !error.message.includes("SENTINEL-PRIVATE-VALUE"));
}));

test("packaged CLI generates unapproved v2 proposals while acceptance commands remain fail closed", async () => workspace(async (root) => {
  const cli = path.resolve("dist/cli.js");
  await writeFile(path.join(root, "proposal.json"), canonicalJson(resolutionFixtures().proposal));
  for (const args of [
    ["check", "app.myl"],
    ["build", "app.myl", "--allow-unresolved"],
    ["resolution", "status", "app.myl"], ["review", "app.myl"],
  ]) {
    const result = spawnSync(process.execPath, [cli, ...args, "--proposal", "proposal.json", "--json"], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 1, result.stderr);
    const status = JSON.parse(result.stdout) as {
      artifactVersion?: number;
      diagnostics?: Array<{ code: string }>;
      stages?: { approved: boolean; buildable: boolean };
    };
    assert.ok(status.artifactVersion === 2 || (status.diagnostics?.length ?? 0) > 0);
    if (status.stages) {
      assert.equal(status.stages.approved, false);
      assert.equal(status.stages.buildable, false);
    }
  }
  assert.ok(!(await readdir(root)).includes("dist"));
  const resolved = spawnSync(process.execPath, [cli, "resolve", "app.myl", "--artifact-version", "2", "--json"], {
    cwd: root, encoding: "utf8",
  });
  assert.equal(resolved.status, 0, resolved.stderr);
  const generated = JSON.parse(resolved.stdout) as { artifactVersion: number; disposition: string; proposal: string };
  assert.equal(generated.artifactVersion, 2);
  assert.equal(generated.disposition, "unapproved");
  assert.match(generated.proposal, /^\.myelin\/resolutions\/[0-9a-f]{64}\/proposal\.json$/u);
  assert.ok((await readdir(path.join(root, ".myelin/resolutions"))).length === 1);
  const generatedStatus = spawnSync(process.execPath, [
    cli, "resolution", "status", "app.myl", "--proposal", generated.proposal, "--json",
  ], { cwd: root, encoding: "utf8" });
  assert.equal(generatedStatus.status, 1, generatedStatus.stderr);
  const inspected = JSON.parse(generatedStatus.stdout) as {
    contextValid: boolean;
    decisions: Array<{ retention: string; provenance: string[] }>;
  };
  assert.equal(inspected.contextValid, true);
  assert.deepEqual(inspected.decisions.map((decision) => decision.retention), ["generated", "generated"]);
  assert.ok(inspected.decisions.every((decision) => decision.provenance.length === 1));
  const badVersion = spawnSync(process.execPath, [cli, "resolve", "app.myl", "--artifact-version", "999", "--json"], { cwd: root, encoding: "utf8" });
  assert.match(badVersion.stdout, /MYL2200/);
}));

test("canonical proposal bytes are identical across absolute roots and locales", async () => workspace(async (root) => {
  const canonicalModule = new URL("../dist/resolution/canonical.js", import.meta.url).href;
  const proposalFile = new URL("./fixtures/resolution-v2/proposal.json", import.meta.url).pathname;
  const script = `import { readFileSync } from 'node:fs'; import { canonicalJson, parseStrictJson } from ${JSON.stringify(canonicalModule)}; process.stdout.write(canonicalJson(parseStrictJson(readFileSync(${JSON.stringify(proposalFile)}))));`;
  const first = execFileSync(process.execPath, ["--input-type=module", "-e", script], { cwd: root, env: { ...process.env, LANG: "C", LC_ALL: "C" } });
  await mkdir(path.join(root, "different"));
  const second = execFileSync(process.execPath, ["--input-type=module", "-e", script], { cwd: path.join(root, "different"), env: { ...process.env, LANG: "tr_TR.UTF-8", LC_ALL: "tr_TR.UTF-8" } });
  assert.deepEqual(first, second);
  assert.deepEqual(first, await readFile(proposalFile));
}));
