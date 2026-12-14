import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { buildDocument } from "../src/build.js";
import {
  capabilityContractDigest,
  serializeCapabilityManifest,
  validateCapabilityBindings,
} from "../src/capability-checker.js";
import { validateProject } from "../src/component-checker.js";
import { getTargetConfigs } from "../src/config.js";
import { loadConfig } from "../src/config-loader.js";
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

test("builds checker-approved timeout and retry policies for slice 4", async () => {
  const project = await loadProject("app.myl", validRoot, "0.4");
  const config = await loadConfig(path.join(validRoot, "myelin.config.json"));
  const output = await buildDocument(project.entry, undefined, config, validRoot, true, project);
  assert.ok(output.some((target) => target.files.some((file) => file.endsWith("app.js"))));
});

test("passes CLI 0.4 permission preflight and structured-concurrency build", () => {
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
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /valid project graph/u);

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
  assert.equal(build.status, 0, build.stderr);
  assert.match(build.stdout, /Built target/u);
});

test("computes deterministic nominal contract digests and canonical manifests", async () => {
  const project = await loadProject("app.myl", validRoot, "0.4");
  const config = await loadConfig(path.join(validRoot, "myelin.config.json"));
  const contract = project.documents.get("orders.myl")!.capabilities[0]!;
  const firstDigest = capabilityContractDigest("orders.myl", contract);
  const secondDigest = capabilityContractDigest("orders.myl", structuredClone(contract));
  assert.equal(firstDigest, secondDigest);

  const first = validateCapabilityBindings(project, config, getTargetConfigs(config)[0]!, "myelin.config.json");
  const second = validateCapabilityBindings(project, config, getTargetConfigs(config)[0]!, "myelin.config.json");
  assert.deepEqual(first.diagnostics, []);
  assert.deepEqual(second.diagnostics, []);
  assert.ok(first.manifest);
  assert.equal(serializeCapabilityManifest(first.manifest!), serializeCapabilityManifest(second.manifest!));
  assert.equal(first.manifest!.capabilities[0]?.status, "required");
  assert.deepEqual(first.manifest!.capabilities[0]?.operations, ["list"]);
  assert.deepEqual(first.manifest!.connectivity.connectSrc, ["https://api.example.test"]);
});

test("finds reachable operations through nested explicit component forwarding", async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "myelin-forwarding-")));
  try {
    await writeFile(path.join(root, "orders.myl"), `module
  export capability Orders: network
    permissions
      origin "https://api.example.test"
      method "GET"
    effect list(input: record {})
      success record {}
      failure unavailable
  export component Leaf
    capabilities
      require orders: Orders
    structure
      section root
    behavior
      action refresh
        await request = orders.list({})
          policy latest
          outcome
            success value
              set message = ""
            failure
              case unavailable
                set message = ""
            cancelled
              set message = ""
  export component Middle
    capabilities
      require upstream: Orders
    structure
      use Leaf leaf
        capability orders = upstream
`, "utf8");
    await writeFile(path.join(root, "app.myl"), `app "Nested"
  import { Orders, Middle } from "./orders.myl"
  capabilities
    use orders: Orders
  structure
    screen home
      use Middle middle
        capability upstream = orders
`, "utf8");
    const project = await loadProject("app.myl", root, "0.4");
    const contract = project.documents.get("orders.myl")!.capabilities[0]!;
    const config = definePermissionConfig({
      orders: {
        contract: { module: "orders.myl", name: "Orders", digest: capabilityContractDigest("orders.myl", contract) },
        adapter: {
          id: "test.orders",
          version: "1.0.0",
          integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
          targets: ["vanilla"],
        },
      },
    }, {
      orders: {
        operations: ["list"],
        permissions: { origin: ["https://api.example.test"], method: ["GET"] },
      },
    });
    const result = validateCapabilityBindings(project, config, getTargetConfigs(config)[0]!);
    assert.ok(result.diagnostics.every((diagnostic) => diagnostic.severity !== "error"), JSON.stringify(result.diagnostics));
    assert.deepEqual(result.manifest?.capabilities[0]?.operations, ["list"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects missing, broader, stale, and unenforceable grants and bindings", async () => {
  const project = await loadProject("app.myl", validRoot, "0.4");
  const valid = await loadConfig(path.join(validRoot, "myelin.config.json"));
  const config = structuredClone(valid);
  config.capabilities!.bindings.orders!.contract.digest = "stale";
  config.capabilities!.bindings.orders!.adapter.targets = ["server"];
  config.capabilities!.bindings.orders!.publicOptions = { apiKey: "must-not-appear" };
  config.capabilities!.grants.orders!.operations = ["list", "deleteEverything"];
  config.capabilities!.grants.orders!.permissions.origin = ["https://api.example.test", "https://evil.example"];
  config.capabilities!.bindings.ambient = structuredClone(config.capabilities!.bindings.orders!);

  const result = validateCapabilityBindings(project, config, getTargetConfigs(config)[0]!, "myelin.config.ts");
  assert.equal(result.manifest, undefined);
  for (const code of ["MYL5005", "MYL5006", "MYL5017", "MYL5018", "MYL5019"]) {
    assert.ok(result.diagnostics.some((diagnostic) => diagnostic.code === code), `missing ${code}`);
  }
  assert.ok(result.diagnostics.some((diagnostic) => diagnostic.message.includes("ambient authority")));
  assert.ok(result.diagnostics.every((diagnostic) => !diagnostic.message.includes("must-not-appear")));
  assert.ok(result.diagnostics.some((diagnostic) => diagnostic.span?.start.file === "app.myl"));
});

test("keeps secrets and runtime data out of capability artifacts and diagnostics", async () => {
  const project = await loadProject("app.myl", validRoot, "0.4");
  const config = await loadConfig(path.join(validRoot, "myelin.config.json"));
  config.capabilities!.bindings.orders!.publicOptions = { region: "test" };
  const result = validateCapabilityBindings(project, config, getTargetConfigs(config)[0]!);
  const serialized = serializeCapabilityManifest(result.manifest!);
  const sourceMap = JSON.stringify(createProjectSourceMap(project));
  for (const forbidden of [
    "Bearer secret-token",
    "authorization",
    "cookie",
    "customer@example.test",
    "card-number",
    "/Users/example/private.txt",
    "raw-storage-value",
  ]) {
    assert.doesNotMatch(serialized, new RegExp(forbidden, "iu"));
    assert.doesNotMatch(sourceMap, new RegExp(forbidden, "iu"));
    assert.ok(result.diagnostics.every((diagnostic) => !diagnostic.message.includes(forbidden)));
  }
  assert.doesNotMatch(serialized, /publicOptions/u);
});

test("validates every standard permission class and marks unreachable requirements optional", async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "myelin-permissions-")));
  try {
    const contracts = [
      ["Network", "network", ['origin "https://api.example.test"', 'method "GET"'], ["effect inspect(input: record {})", "  success record {}", "  failure denied"]],
      ["Storage", "storage", ['namespace "prefs"', 'key "theme"', 'operation "read"', 'persistence "local"', 'sensitivity "public"', "quota 1024"], ["effect inspect(input: record {})", "  success record {}", "  failure denied"]],
      ["Navigation", "navigation", ['route "home"', 'history "push"'], ["effect inspect(input: record {})", "  success record {}", "  failure denied"]],
      ["Form", "form", ['form "profile"'], ["effect inspect(input: record {})", "  success record {}", "  failure denied"]],
      ["Files", "files", ['operation "open"', 'accept "image/png"', "count 1", "size 1024"], ["effect open(input: record {})", "  success record { handle: string, mediaType: string, size: number }", "  failure denied", "  sensitive input", "  sensitive success", "  sensitive failure"]],
      ["Analytics", "analytics", ['operation "record"', 'event "opened"', 'property "source"', 'purpose "product"', 'consent "required"'], ["effect record(input: record { event: string, purpose: string, consent: string, properties: record { source: string } })", "  success record {}", "  failure denied", "  sensitive input", "  sensitive success", "  sensitive failure"]],
      ["Authentication", "authentication", ['operation "sign-in"', 'provider "test"', 'providerIntegrity "sha256-provider"', 'redirectOrigin "https://app.example.test"', 'scope "profile"'], ["effect sign-in(input: record { provider: string, redirectOrigin: string, scopes: list<string> })", "  success record { authenticated: boolean, provider: string, subject: string, scopes: list<string> }", "  failure denied", "  sensitive input", "  sensitive success", "  sensitive failure"]],
      ["Payments", "payments", ['operation "confirm"', 'currency "USD"', "amount 100", 'provider "test"', 'providerIntegrity "sha256-provider"', "confirmation true"], ["effect confirm(input: record { provider: string, currency: string, amount: number, intent: string })", "  success record { confirmed: boolean, intent: string }", "  failure denied", "  sensitive input", "  sensitive success", "  sensitive failure"]],
      ["Custom", "custom", ['class "com.example.safe"', 'operation "read"', 'resource "catalog"', 'redaction "metadata-only"'], ["effect read(input: record {})", "  success record {}", "  failure denied"]],
    ] as const;
    const contractsSource = [
      "module",
      ...contracts.flatMap(([name, effectClass, permissions, effect]) => [
        `  export capability ${name}: ${effectClass}`,
        "    permissions",
        ...permissions.map((permission) => `      ${permission}`),
        ...effect.map((line) => `    ${line}`),
      ]),
      "",
    ].join("\n");
    const source = [
      'app "Permissions"',
      `  import { ${contracts.map(([name]) => name).join(", ")} } from "./contracts.myl"`,
      "  capabilities",
      ...contracts.map(([name]) => `    use ${name.toLowerCase()}: ${name}`),
      "",
    ].join("\n");
    await writeFile(path.join(root, "contracts.myl"), contractsSource, "utf8");
    await writeFile(path.join(root, "app.myl"), source, "utf8");
    const project = await loadProject("app.myl", root, "0.4");
    assert.ok(project.documents.has("contracts.myl"), JSON.stringify(project.diagnostics));
    const bindings: NonNullable<ReturnType<typeof definePermissionConfig>["capabilities"]>["bindings"] = {};
    const grants: NonNullable<ReturnType<typeof definePermissionConfig>["capabilities"]>["grants"] = {};
    for (const [name] of contracts) {
      const declaration = project.documents.get("contracts.myl")!.capabilities.find((capability) => capability.name === name)!;
      const alias = name.toLowerCase();
      bindings[alias] = {
        contract: { module: "contracts.myl", name, digest: capabilityContractDigest("contracts.myl", declaration) },
        adapter: {
          id: `test.${alias}`,
          version: "1.0.0",
          integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
          targets: ["vanilla"],
        },
      };
      grants[alias] = { operations: [], permissions: {} };
    }
    delete bindings.form;
    delete grants.form;
    const config = definePermissionConfig(bindings, grants);
    const result = validateCapabilityBindings(project, config, getTargetConfigs(config)[0]!);
    assert.ok(result.diagnostics.every((diagnostic) => diagnostic.severity === "warning"));
    assert.equal(result.diagnostics.filter((diagnostic) => diagnostic.code === "MYL5006").length, contracts.length);
    assert.equal(result.manifest?.capabilities.find((capability) => capability.alias === "form")?.status, "denied");
    assert.ok(result.manifest?.capabilities.filter((capability) => capability.alias !== "form").every((capability) => capability.status === "optional"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects secret browser storage and wildcard or unauthorized loopback origins", async () => {
  const contractsSource = `module
  export capability Secrets: storage
    permissions
      namespace "session"
      key "token"
      operation "read"
      persistence "local"
      sensitivity "secret"
      quota 1024
    effect read(input: record {})
      success record {}
      failure denied
  export capability Network: network
    permissions
      origin "http://localhost:3000"
      method "GET"
    effect read(input: record {})
      success record {}
      failure denied
`;
  const source = `app "Unsafe"
  import { Secrets, Network } from "./contracts.myl"

  capabilities
    use secrets: Secrets
    use network: Network
`;
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "myelin-unsafe-permissions-")));
  try {
    await writeFile(path.join(root, "contracts.myl"), contractsSource, "utf8");
    await writeFile(path.join(root, "app.myl"), source, "utf8");
    const project = await loadProject("app.myl", root, "0.4");
    assert.ok(project.documents.has("contracts.myl"), JSON.stringify(project.diagnostics));
    const bindings: Record<string, import("../src/config.js").CapabilityBindingConfig> = {};
    const grants: Record<string, import("../src/config.js").CapabilityGrantConfig> = {};
    for (const declaration of project.documents.get("contracts.myl")!.capabilities) {
      const alias = declaration.name.toLowerCase();
      bindings[alias] = {
        contract: { module: "contracts.myl", name: declaration.name, digest: capabilityContractDigest("contracts.myl", declaration) },
        adapter: {
          id: `test.${alias}`,
          version: "1.0.0",
          integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
          targets: ["vanilla"],
        },
      };
      grants[alias] = { operations: [], permissions: {} };
    }
    const config = definePermissionConfig(bindings, grants);
    const target = {
      id: "web",
      type: "vanilla" as const,
      outDir: "dist",
    };
    const result = validateCapabilityBindings(project, config, target);
    assert.ok(result.diagnostics.some((diagnostic) => diagnostic.code === "MYL5018" && diagnostic.message.includes("secret storage")));
    assert.ok(result.diagnostics.some((diagnostic) => diagnostic.code === "MYL5006" && diagnostic.message.includes("exact HTTPS origin")));
    config.capabilities.policy.allowLoopbackDevelopmentOrigins = true;
    const development = validateCapabilityBindings(project, config, target);
    assert.ok(development.diagnostics.every((diagnostic) => !diagnostic.message.includes("exact HTTPS origin")));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

function definePermissionConfig(
  bindings: Record<string, import("../src/config.js").CapabilityBindingConfig> = {},
  grants: Record<string, import("../src/config.js").CapabilityGrantConfig> = {},
) {
  return {
    languageVersion: "0.4" as const,
    entries: ["app.myl"],
    capabilities: {
      bindings,
      grants,
      policy: {
        allowLoopbackDevelopmentOrigins: false,
        customClasses: {
          "com.example.safe": {
            operations: ["read"],
            resources: ["catalog"],
            redaction: "metadata-only" as const,
            targets: ["vanilla"],
            enforcement: "runtime" as const,
            adapters: [{
              id: "test.custom",
              version: "1.0.0",
              integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
              targets: ["vanilla"],
            }],
          },
        },
      },
    },
    resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" as const } },
  };
}
