import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { Window } from "happy-dom";
import { buildDocument } from "../src/build.js";
import type { MyelinConfig } from "../src/config.js";
import { formatMyelin } from "../src/formatter.js";
import { lowerIntegrationDeclaration } from "../src/integration-lowering.js";
import { parseMyelin } from "../src/parser.js";
import { lowerProductProject, validateProductOperations } from "../src/product-lowering.js";
import { loadProject } from "../src/project.js";
import { createSemanticReview } from "../src/review/model.js";
import { createProjectSourceMap } from "../src/source-map.js";

const fixtures = path.resolve(import.meta.dirname, "fixtures/product-operations");

test("parses and formats the bounded layer-4 product operation grammar", async () => {
  for (const file of ["directory.myl", "preferences.myl", "form-submit.myl", "checkout.myl"]) {
    const source = await readFile(path.join(fixtures, file), "utf8");
    const parsed = parseMyelin(source, file, "0.6");
    assert.deepEqual(parsed.diagnostics, [], file);
    const operation = parsed.document!.actions[0]!.steps.find((step) => step.kind === "await");
    assert.ok(operation?.product, file);
    assert.ok(operation?.policy, file);
    assert.ok(operation?.outcome, file);
    const first = formatMyelin(source, file, "0.6");
    assert.deepEqual(first.diagnostics, [], file);
    const second = formatMyelin(first.formatted!, file, "0.6");
    assert.equal(second.formatted, first.formatted, file);
    assert.equal(second.changed, false, file);
  }
});

test("rejects incomplete, ambiguous, undeclared, unsafe, and authority-bearing product calls", async () => {
  const base = await readFile(path.join(fixtures, "directory.myl"), "utf8");
  for (const [replacement, code] of [
    ["        keep only newest\n", "MYL6023"],
    ["        when loaded matches\n          set people = matches\n          set view = loaded\n", "MYL6025"],
    ["        when cancelled\n          set view = ready\n", "MYL6025"],
  ] as const) {
    const parsed = parseMyelin(base.replace(replacement, ""), "app.myl", "0.6");
    assert.ok(parsed.diagnostics.some((diagnostic) => diagnostic.code === code));
  }

  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-product-invalid-"));
  try {
    const cases = [
      base.replace("when offline", "when timeout"),
      base.replace("safe to retry\n", ""),
      base.replace("may be unavailable retryable", "may be unavailable"),
      base.replace("{ query: query }", '{ query: query, origin: "https://evil.example" }'),
      base.replace("when offline\n          set view = offline", "when offline\n          set view = offline\n        when offline\n          set view = offline"),
      base.replace("load people from teamDirectory", "load persons from teamDirectory"),
      base.replace("keep only newest", "keep each by true"),
      base.replace("          set view = loading", `          load people from teamDirectory using { query: query }
            keep only newest
            when loaded nestedMatches
              set people = nestedMatches
            when offline
              set view = offline
            when unauthorized
              set view = unauthorized
            when unavailable
              set view = unavailable
            when cancelled
              set view = ready`),
      base.replace("  integration teamDirectory", `  capability teamDirectory: network
    effect other(input: record {})
      success record {}
      failure unavailable

  integration teamDirectory`),
    ];
    for (let index = 0; index < cases.length; index += 1) {
      await writeFile(path.join(root, "app.myl"), cases[index]!);
      const project = await loadProject("app.myl", root, "0.6");
      const diagnostics = validateProductOperations(project);
      assert.ok(diagnostics.length > 0, `invalid case ${index} should fail closed`);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects invalid status assignments and bindings that shadow closed cases", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-product-status-"));
  try {
    const base = await readFile(path.join(fixtures, "directory.myl"), "utf8");
    for (const [label, source, code] of [
      ["invalid case", base.replace("set view = loaded", 'set view = "invented"'), "MYL6032"],
      ["binding collision", base.replace("when loaded matches", "when loaded ready"), "MYL6005"],
      ["binding shadows information", base.replace("when loaded matches", "when loaded query"), "MYL6038"],
      ["authority-named binding", base.replace("when loaded matches", "when loaded providerToken"), "MYL6030"],
      ["information collision", base.replace("people: information list<string> = []", "ready: information list<string> = []"), "MYL6005"],
    ] as const) {
      await writeFile(path.join(root, "app.myl"), source);
      const project = await loadProject("app.myl", root, "0.6");
      const diagnostics = [
        ...project.diagnostics,
        ...validateProductOperations(project),
      ];
      assert.ok(diagnostics.some((diagnostic) => diagnostic.code === code), `${label}: ${code}`);
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("validates and lowers product calls nested in advanced failure continuations", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-product-advanced-nesting-"));
  try {
    const source = `app "Nested"
  information
    view: status View = ready | loaded | unavailable
  capability service: network
    permissions
      origin "https://api.example.test"
    effect start(input: record {})
      success record {}
      failure unavailable
  capabilities
    use service: service
  integration directory
    class network
    requires authority directoryRead
    load people
      accepts record {}
      returns list<string>
      may be unavailable retryable
  behavior
    action run
      await request = service.start({})
        policy latest
        outcome
          success value
            set view = loaded
          failure
            otherwise
              load people from directory using {}
                keep only newest
                when loaded people
                  set view = loaded
                when unavailable
                  retry up to 2 times waiting 1ms
                  set view = unavailable
                when cancelled
                  set view = ready
          cancelled
            set view = ready
`;
    await writeFile(path.join(root, "app.myl"), source);
    const project = await loadProject("app.myl", root, "0.6");
    assert.deepEqual(project.diagnostics, []);
    assert.ok(validateProductOperations(project).some((diagnostic) =>
      diagnostic.code === "MYL6027" && diagnostic.message.includes("safe to retry")));

    const safeSource = source.replace("      may be unavailable retryable", "      may be unavailable retryable\n      safe to retry");
    await writeFile(path.join(root, "app.myl"), safeSource);
    const safeProject = await loadProject("app.myl", root, "0.6");
    const config = productConfig(safeProject, root, "directory", "directoryRead", ["people"]);
    const lowered = lowerProductProject(safeProject, config);
    assert.deepEqual(lowered.diagnostics, []);
    const nested = lowered.project.entry.actions[0]!.steps[0];
    assert.equal(nested.kind, "await");
    const nestedProduct = nested.kind === "await"
      ? nested.outcome?.failure.otherwise?.steps.find((step) => step.kind === "await")
      : undefined;
    assert.equal(nestedProduct?.kind, "await");
    if (nestedProduct?.kind === "await") {
      assert.equal(nestedProduct.capability, "directory");
      assert.equal(nestedProduct.operation, "people");
      const statusSet = nestedProduct.outcome?.success.steps.find((step) =>
        step.kind === "set" && step.state === "view");
      assert.equal(statusSet?.kind, "set");
      if (statusSet?.kind === "set") {
        assert.deepEqual(statusSet.value, {
          kind: "literal",
          value: "loaded",
          span: statusSet.value?.span,
        });
      }
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("nested product outcomes use action and typed continuation bindings", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-product-nested-"));
  try {
    const source = `app "Nested"
  information
    query: temporary string = ""
    people: information list<string> = []
    view: status View = ready | loaded | unavailable
  integration directory
    class network
    requires authority directoryRead
    load people
      accepts record { query: string }
      returns list<string>
      may be unavailable
    load details
      accepts list<string>
      returns list<string>
      may be unavailable
  behavior
    action search
      load people from directory using { query: query }
        keep only newest
        when loaded matches
          load details from directory using matches
            keep each by query
            when loaded details
              set people = details
              set view = loaded
            when unavailable
              set view = unavailable
            when cancelled
              set view = ready
        when unavailable
          set view = unavailable
        when cancelled
          set view = ready
  rules
    after search phase people.next
      view = ready
`;
    await writeFile(path.join(root, "app.myl"), source);
    const project = await loadProject("app.myl", root, "0.6");
    assert.deepEqual(project.diagnostics, []);
    assert.deepEqual(validateProductOperations(project), []);
    const shadowed = source.replace("            when loaded details", "            when loaded matches");
    await writeFile(path.join(root, "shadowed.myl"), shadowed);
    const shadowedProject = await loadProject("shadowed.myl", root, "0.6");
    assert.ok(validateProductOperations(shadowedProject).some((diagnostic) => diagnostic.code === "MYL6038"));
    const unreachable = source.replace("after search phase people.next", "after search phase people.success");
    await writeFile(path.join(root, "unreachable.myl"), unreachable);
    const unreachableProject = await loadProject("unreachable.myl", root, "0.6");
    assert.ok(validateProductOperations(unreachableProject).some((diagnostic) => diagnostic.code === "MYL6035"));
    const lowered = lowerProductProject(
      project,
      productConfig(project, root, "directory", "directoryRead", ["people", "details"]),
    );
    assert.match(lowered.project.entry.invariants[0]!.phase!, /^product_load_people_.*\.next$/u);
    await buildDocument(
      project.entry,
      undefined,
      productConfig(project, root, "directory", "directoryRead", ["people", "details"]),
      root,
      true,
      project,
    );
    const sourceMap = JSON.parse(await readFile(path.join(root, "dist/myelin.sources.json"), "utf8"));
    assert.deepEqual(
      sourceMap.modules[0].actions[0].awaits.map((entry: { product: { operation: string } }) =>
        entry.product.operation),
      ["people", "details"],
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("preserves exact product-to-0.4 source correspondence and deterministic generated output", async () => {
  const source = await readFile(path.join(fixtures, "directory.myl"), "utf8");
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-product-build-"));
  const secondRoot = await mkdtemp(path.join(os.tmpdir(), "myelin-product-build-"));
  try {
    await writeFile(path.join(root, "app.myl"), source);
    await writeFile(path.join(secondRoot, "app.myl"), source);
    const project = await loadProject("app.myl", root, "0.6");
    const secondProject = await loadProject("app.myl", secondRoot, "0.6");
    const config = productConfig(project, root);
    const secondConfig = productConfig(secondProject, secondRoot);
    await buildDocument(project.entry, undefined, config, root, true, project);
    await buildDocument(secondProject.entry, undefined, secondConfig, secondRoot, true, secondProject);

    for (const file of ["app.js", "myelin.manifest.json", "myelin.sources.json", "myelin.capabilities.json"]) {
      assert.equal(
        await readFile(path.join(root, "dist", file), "utf8"),
        await readFile(path.join(secondRoot, "dist", file), "utf8"),
        file,
      );
    }

    const sourceMap = JSON.parse(await readFile(path.join(root, "dist/myelin.sources.json"), "utf8"));
    const mapped = sourceMap.modules[0].actions[0].awaits[0];
    assert.equal(mapped.product.verb, "load");
    assert.equal(mapped.product.integration, "teamDirectory");
    assert.equal(mapped.product.operation, "people");
    assert.equal(mapped.product.successWord, "loaded");
    assert.ok(mapped.product.waitingSpan);
    assert.ok(mapped.product.policySpan);
    assert.ok(mapped.product.timeoutSpan);
    assert.ok(mapped.product.successBindingSpan);
    assert.ok(mapped.product.failures.find((failure: { name: string }) => failure.name === "unavailable").retrySpan);
    assert.ok(mapped.operationEntityId);
    assert.ok(mapped.taskEntityId);
    assert.deepEqual(Object.keys(mapped.phaseEntityIds), ["start", "success", "failure", "cancelled", "next"]);
    assert.equal(sourceMap.modules[0].information[2].statusType, "DirectoryView");

    const manifest = JSON.parse(await readFile(path.join(root, "dist/myelin.capabilities.json"), "utf8"));
    const entry = manifest.capabilities[0];
    assert.equal(entry.integration.authorityProfile, "teamDirectoryRead");
    assert.equal(entry.integration.declarationDigest, config.integrations!.bindings.teamDirectory!.contract.digest);
    assert.deepEqual(entry.policies.timeouts, ["4s"]);
    assert.deepEqual(entry.policies.retries, ["max=2;backoff=300ms;on=unavailable"]);
    assert.doesNotMatch(JSON.stringify(manifest), /credentialValue|password|secret|token/iu);
  } finally {
    await rm(root, { recursive: true, force: true });
    await rm(secondRoot, { recursive: true, force: true });
  }
});

test("phase-specific product rules roll back only the failing continuation", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-product-rule-rollback-"));
  try {
    const source = (await readFile(path.join(fixtures, "directory.myl"), "utf8"))
      .replace("      view = loaded\n", "      view = offline\n");
    await writeFile(path.join(root, "app.myl"), source);
    const project = await loadProject("app.myl", root, "0.6");
    await buildDocument(project.entry, undefined, productConfig(project, root), root, true, project);
    const script = await readFile(path.join(root, "dist/app.js"), "utf8");
    const window = new Window({ url: "https://myelin.test/" });
    const rootElement = window.document.createElement("div");
    rootElement.dataset.myelinRoot = "";
    rootElement.dataset.myelinUnprerendered = "";
    window.document.body.append(rootElement);
    const context = vm.createContext({
      document: window.document,
      CustomEvent: window.CustomEvent,
      Error, JSON, Math, Number, Object, Array, String, Boolean, Set, Map, BigInt, Promise,
      setTimeout, clearTimeout,
    }) as vm.Context & { myelin: {
      invoke(name: string): void;
      installMockAdapter(alias: string, script: unknown[]): boolean;
      advanceMockScheduler(turns?: number): void;
      getState(): Record<string, unknown>;
      getTrace(): Array<Record<string, unknown>>;
    } };
    vm.runInContext(script, context);
    context.myelin.installMockAdapter("teamDirectory", [
      { operation: "people", outcome: { kind: "success", value: ["Ada"] } },
    ]);
    context.myelin.invoke("search");
    assert.equal(context.myelin.getState().view, "loading");
    context.myelin.advanceMockScheduler();
    assert.equal(context.myelin.getState().view, "loading");
    assert.deepEqual(context.myelin.getState().people, []);
    assert.ok(context.myelin.getTrace().some((entry) =>
      entry.type === "phase-rollback" && entry.code === "MYLR3002"));
    window.close();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("semantic review preserves product call and policy changes without target leakage", async () => {
  const proposed = await readFile(path.join(fixtures, "directory.myl"), "utf8");
  const base = proposed
    .replace("        keep only newest", '        keep each by "directory"')
    .replace("          retry up to 2 times waiting 300ms\n", "")
    .replace("        stop after 4s\n", "");
  const config = {
    languageVersion: "0.6" as const,
    entries: ["app.myl"],
    resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" as const } },
  };
  const review = createSemanticReview({
    base: {
      source: base,
      sourceFile: "app.myl",
      config,
    },
    proposed: {
      source: proposed,
      sourceFile: "app.myl",
      config,
    },
  });
  const productChange = review.changes.find((change) =>
    change.category === "async-effects" && change.title === "load people via teamDirectory");
  assert.ok(productChange);
  const serialized = JSON.stringify(productChange);
  assert.equal(productChange.kind, "modified");
  assert.match(productChange.summary, /^Changed from /u);
  assert.doesNotMatch(serialized, /credentialSource|implementation.*module|adapter.*integrity/u);
});

test("semantic review fails closed for missing or stale trusted integration bindings", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-product-review-preflight-"));
  try {
    const source = await readFile(path.join(fixtures, "directory.myl"), "utf8");
    await writeFile(path.join(root, "app.myl"), source);
    const project = await loadProject("app.myl", root, "0.6");
    const missing = createSemanticReview({
      base: {
        source,
        sourceFile: "app.myl",
        project,
        config: {
          languageVersion: "0.6",
          entries: ["app.myl"],
          resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
        },
      },
      proposed: {
        source,
        sourceFile: "app.myl",
        project,
        config: {
          languageVersion: "0.6",
          entries: ["app.myl"],
          resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
        },
      },
    });
    assert.equal(missing.conformance.strictValidation, "fail");
    assert.ok(missing.conformance.diagnosticCodes.includes("MYL6017"));
    assert.deepEqual(missing.proposed.previewFiles, {});

    const staleConfig = productConfig(project, root);
    staleConfig.integrations!.bindings.teamDirectory!.contract.digest = "sha256:stale";
    const stale = createSemanticReview({
      base: { source, sourceFile: "app.myl", project, config: staleConfig },
      proposed: { source, sourceFile: "app.myl", project, config: staleConfig },
    });
    assert.equal(stale.conformance.strictValidation, "fail");
    assert.ok(stale.conformance.diagnosticCodes.includes("MYL5019"));
    assert.deepEqual(stale.proposed.previewFiles, {});
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

for (const version of ["0.6", "0.8"] as const) test(`${version} product latest, retry, timeout cancellation, and stale suppression use the existing runtime`, async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-product-runtime-"));
  try {
    const source = await readFile(path.join(fixtures, "directory.myl"), "utf8");
    await writeFile(path.join(root, "app.myl"), source);
    const project = await loadProject("app.myl", root, version);
    await buildDocument(project.entry, undefined, productConfig(project, root), root, true, project);
    const script = await readFile(path.join(root, "dist/app.js"), "utf8");
    const window = new Window({ url: "https://myelin.test/" });
    const rootElement = window.document.createElement("div");
    rootElement.dataset.myelinRoot = "";
    rootElement.dataset.myelinUnprerendered = "";
    window.document.body.append(rootElement);
    const context = vm.createContext({
      document: window.document,
      CustomEvent: window.CustomEvent,
      Error, JSON, Math, Number, Object, Array, String, Boolean, Set, Map, BigInt, Promise,
      setTimeout, clearTimeout,
    }) as vm.Context & { myelin: {
      invoke(name: string): void;
      installMockAdapter(alias: string, script: unknown[]): boolean;
      advanceMockScheduler(turns?: number): void;
      getState(): Record<string, unknown>;
      getTasks(): Array<Record<string, unknown>>;
      getTrace(): Array<Record<string, unknown>>;
    } };
    vm.runInContext(script, context);

    assert.equal(context.myelin.installMockAdapter("teamDirectory", [
      { operation: "people", afterTurns: 3, outcome: { kind: "success", value: ["stale"] } },
      { operation: "people", afterTurns: 1, outcome: { kind: "success", value: ["current"] } },
      { operation: "people", attempt: 1, outcome: { kind: "failure", failure: "unavailable" } },
      { operation: "people", attempt: 2, outcome: { kind: "success", value: ["retried"] } },
      { operation: "people", afterTurns: 5000, outcome: { kind: "success", value: ["too late"] } },
    ]), true);

    context.myelin.invoke("search");
    assert.equal(context.myelin.getState().view, "loading", "waiting commits before dispatch");
    context.myelin.invoke("search");
    assert.equal(context.myelin.getTasks()[0]?.cancellationReason, "superseded");
    context.myelin.advanceMockScheduler();
    assert.deepEqual(context.myelin.getState().people, ["current"]);
    context.myelin.advanceMockScheduler(2);
    assert.deepEqual(context.myelin.getState().people, ["current"]);
    assert.ok(context.myelin.getTrace().some((entry) =>
      entry.type === "task-suppress" && entry.reason === "superseded"));

    context.myelin.invoke("search");
    context.myelin.advanceMockScheduler(302);
    assert.deepEqual(context.myelin.getState().people, ["retried"]);
    assert.equal(context.myelin.getTasks().at(-1)?.attempt, 2);

    context.myelin.invoke("search");
    context.myelin.advanceMockScheduler(4000);
    assert.equal(context.myelin.getState().view, "ready");
    assert.equal(context.myelin.getTasks().at(-1)?.cancellationReason, "timeout");
    assert.ok(!context.myelin.getState().hasOwnProperty("timeout"));
    window.close();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("imported component calls retain owner identity and exact integration source mapping", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-product-import-"));
  try {
    await writeFile(path.join(root, "app.myl"), `app "Imported"
  import { DirectoryPanel, teamDirectory } from "./directory.myl"
  structure
    screen home
      use DirectoryPanel panel
`);
    await writeFile(path.join(root, "directory.myl"), `module
  integration teamDirectory
    class network
    requires authority teamDirectoryRead
    load people
      accepts record {}
      returns list<string>
      may be unavailable

  export component DirectoryPanel
    information
      people: information list<string> = []
      view: status View = ready | loaded | unavailable
    structure
      section root
    behavior
      action search
        load people from teamDirectory using {}
          keep each by "directory"
          when loaded matches
            set people = matches
            set view = loaded
          when unavailable
            set view = unavailable
          when cancelled
            set view = ready
`);
    const project = await loadProject("app.myl", root, "0.6");
    assert.deepEqual(project.diagnostics, []);
    assert.deepEqual(validateProductOperations(project), []);
    const mapped = createProjectSourceMap(project).modules.find((module) => module.path === "directory.myl")!;
    assert.equal(mapped.components[0]?.actions[0]?.awaits[0]?.product?.integration, "teamDirectory");
    assert.equal(mapped.components[0]?.actions[0]?.awaits[0]?.policySpan?.start.file, "directory.myl");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

function productConfig(
  project: Awaited<ReturnType<typeof loadProject>>,
  _root: string,
  integrationName = "teamDirectory",
  authorityProfile = "teamDirectoryRead",
  operations = ["people"],
): MyelinConfig {
  const permissions = {
    origin: ["https://api.example.test"],
    method: ["GET"],
    path: ["/people"],
    operation: ["people"],
    credential: ["omit"],
    requestBytes: [1024],
    responseBytes: [4096],
  };
  const config: MyelinConfig = {
    languageVersion: project.entry.languageVersion,
    entries: ["app.myl"],
    targets: [{ id: "web", type: "vanilla", outDir: "dist" }],
    resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
    integrations: {
      authorityProfiles: {
        [authorityProfile]: { effectClass: "network", permissions },
      },
      bindings: {},
    },
  };
  const lowered = lowerIntegrationDeclaration("app.myl", project.entry.integrations[0]!, config);
  config.integrations!.bindings[integrationName] = {
    contract: { module: "app.myl", name: integrationName, digest: lowered.digest! },
    authorityProfile,
    adapter: {
      id: "test.team-directory",
      version: "1.0.0",
      integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
      targets: ["vanilla"],
    },
    implementation: {
      module: "@test/team-directory",
      integrity: "sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=",
    },
    credentialSource: { id: "test-directory-credential" },
    grant: { operations, permissions },
  };
  return config;
}
