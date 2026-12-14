import assert from "node:assert/strict";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { buildDocument } from "../src/build.js";
import { validateProject } from "../src/component-checker.js";
import { defineMyelinConfig } from "../src/config.js";
import { MyelinError } from "../src/diagnostics.js";
import { formatMyelin } from "../src/formatter.js";
import { parseMyelin } from "../src/parser.js";
import { loadProject } from "../src/project.js";
import { createProjectSourceMap } from "../src/source-map.js";
import { validateDocument } from "../src/validate.js";

const validRoot = path.resolve(import.meta.dirname, "fixtures/capabilities/valid");
const invalidRoot = path.resolve(import.meta.dirname, "fixtures/capabilities/invalid");

test("parses Myelin 0.4 capability contracts, awaits, outcomes, and phase invariants with ranges", async () => {
  const project = await loadProject("app.myl", validRoot, "0.4");
  assert.deepEqual(project.diagnostics, []);
  const validation = validateProject(project);
  assert.deepEqual(validation.diagnostics, []);
  const contract = project.documents.get("orders.myl")?.capabilities[0];
  assert.equal(contract?.name, "Orders");
  assert.equal(contract?.effects[0]?.failures[1]?.retryable, true);
  assert.deepEqual(contract?.span.start, { file: "orders.myl", line: 2, column: 3, offset: 9 });
  const component = project.documents.get("orders.myl")?.components[0];
  const awaitStep = component?.actions[0]?.steps.find((step) => step.kind === "await");
  assert.equal(awaitStep?.kind, "await");
  if (awaitStep?.kind !== "await") assert.fail("expected await step");
  assert.equal(awaitStep.policy?.kind, "latest");
  assert.equal(awaitStep.timeout?.unit, "s");
  assert.equal(awaitStep.outcome?.failure.cases.length, 2);
  assert.equal(component?.invariants[0]?.phase, "request.start");
});

test("emits stable 0.4 static diagnostics for malformed capability use", async () => {
  const project = await loadProject("app.myl", invalidRoot, "0.4");
  const diagnostics = [
    ...project.diagnostics,
    ...[...project.documents.values()].flatMap((document) =>
      validateDocument(document, { languageVersion: "0.4", allowUnresolved: true }).diagnostics),
    ...validateProject(project).diagnostics,
  ];
  for (const code of ["MYL5003", "MYL5004", "MYL5007", "MYL5010", "MYL5011", "MYL5012", "MYL5013"]) {
    assert.ok(diagnostics.some((diagnostic) => diagnostic.code === code), `missing ${code}`);
  }
});

test("formats 0.4 syntax idempotently and preserves parse shape", async () => {
  const source = `app   "Formatting"
    capabilities
      use orders :Orders
    behavior
      action load
        await request=orders.list({})
          policy latest
          timeout 10s
          retry none
          outcome
            success value
              set message="ok"
            failure
              otherwise
                set message="failed"
            cancelled
              set message="cancelled"
`;
  const first = formatMyelin(source, "format-0.4.myl");
  assert.deepEqual(first.diagnostics, []);
  const second = formatMyelin(first.formatted!, "format-0.4.myl");
  assert.equal(second.formatted, first.formatted);
  assert.equal(second.changed, false);
  assert.ok(parseMyelin(first.formatted!, "format-0.4.myl", "0.4").document);
});

test("rejects malformed permissions and non-canonical await clause ordering", () => {
  const permissions = parseMyelin(`module
  capability Unsafe: network
    permissions
      origin "http://user:secret@example.test/path"
    effect request(input: record {})
      success record {}
      failure denied
`, "unsafe.myl", "0.4");
  assert.ok(permissions.document);
  assert.ok(validateDocument(permissions.document!, { languageVersion: "0.4" }).diagnostics.some((diagnostic) =>
    diagnostic.code === "MYL5006"));

  const ordering = parseMyelin(`app "Ordering"
  behavior
    action load
      await request = service.read({})
        timeout 10s
        policy latest
        outcome
          success value
            set message = ""
          failure
            otherwise
              set message = ""
          cancelled
            set message = ""
`, "ordering.myl", "0.4");
  assert.ok(ordering.diagnostics.some((diagnostic) => diagnostic.code === "MYL5011"));
});

test("records capability foundations in the version 4 project source map", async () => {
  const project = await loadProject("app.myl", validRoot, "0.4");
  const sourceMap = createProjectSourceMap(project);
  assert.equal(sourceMap.version, 4);
  assert.equal(sourceMap.languageVersion, "0.4");
  assert.equal(sourceMap.modules.find((module) => module.path === "orders.myl")?.capabilities[0]?.name, "Orders");
  assert.equal(sourceMap.modules.find((module) => module.path === "orders.myl")?.components[0]?.actions[0]?.awaits[0]?.site, "request");
  assert.equal(sourceMap.modules.find((module) => module.path === "orders.myl")?.components[0]?.invariants[0]?.phase, "request.start");
  assert.equal(sourceMap.modules.find((module) => module.path === "app.myl")?.structure[0]?.children[0]?.capabilities?.[0]?.requirement, "orders");
});

test("keeps executable 0.4 builds fail-closed", async () => {
  const project = await loadProject("app.myl", validRoot, "0.4");
  const config = defineMyelinConfig({
    languageVersion: "0.4",
    entries: ["app.myl"],
    resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
  });

  await assert.rejects(
    buildDocument(project.entry, undefined, config, validRoot, true, project),
    (error: unknown) => error instanceof MyelinError
      && error.diagnostics.some((diagnostic) => diagnostic.code === "MYL5005"
        && diagnostic.message.includes("permission binding")
        && diagnostic.message.includes("async runtime")),
  );
});

test("keeps the CLI 0.4 check boundary explicit and fail-closed", () => {
  const cli = path.resolve(import.meta.dirname, "../src/cli.ts");
  const result = spawnSync(process.execPath, [
    "--import",
    "tsx",
    cli,
    "check",
    "app.myl",
    "--config",
    "myelin.config.json",
  ], {
    cwd: validRoot,
    encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /MYL5005/u);
  assert.match(result.stderr, /permission binding/u);
  assert.match(result.stderr, /async runtime/u);

  const build = spawnSync(process.execPath, [
    "--import",
    "tsx",
    cli,
    "build",
    "app.myl",
    "--config",
    "myelin.config.json",
    "--allow-unresolved",
  ], {
    cwd: validRoot,
    encoding: "utf8",
  });
  assert.equal(build.status, 1);
  assert.match(build.stderr, /MYL5005/u);
  assert.match(build.stderr, /no target files/u);
});
