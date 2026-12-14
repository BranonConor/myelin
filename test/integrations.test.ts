import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildDocument } from "../src/build.js";
import type { MyelinConfig } from "../src/config.js";
import { loadConfig } from "../src/config-loader.js";
import { formatMyelin } from "../src/formatter.js";
import {
  lowerIntegrationDeclaration,
  validateIntegrationBindings,
} from "../src/integration-lowering.js";
import { parseMyelin } from "../src/parser.js";
import { loadProject } from "../src/project.js";
import { createProjectSourceMap } from "../src/source-map.js";
import { validateDocument } from "../src/validate.js";

const source = `app "Directory"
  integration teamDirectory
    class network
    requires authority teamDirectoryRead
    load people
      accepts record { query: string }
      returns list<Person>
      may be offline
      may be unauthorized
      may be unavailable retryable
      safe to retry
`;

const profileOnly: MyelinConfig = {
  languageVersion: "0.6",
  entries: ["app.myl"],
  resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" as const } },
  integrations: {
    authorityProfiles: {
      teamDirectoryRead: {
        effectClass: "network" as const,
        permissions: {
          origin: ["https://api.example.test"],
          method: ["GET"],
        },
      },
    },
    bindings: {},
    schemas: {
      Person: {
        module: "@example/directory-schemas",
        name: "Person",
        type: {
          record: {
            id: "string" as const,
            name: "string" as const,
          },
        },
      },
    },
  },
};

test("parses, formats, and source-maps the exact RFC 0005 integration grammar", async () => {
  const parsed = parseMyelin(source, "app.myl", "0.6");
  assert.deepEqual(parsed.diagnostics, []);
  const integration = parsed.document!.integrations[0]!;
  assert.equal(integration.name, "teamDirectory");
  assert.equal(integration.effectClass, "network");
  assert.equal(integration.authorityProfile, "teamDirectoryRead");
  assert.deepEqual(integration.operations.map(({ verb, name, safeToRetry }) => ({ verb, name, safeToRetry })), [
    { verb: "load", name: "people", safeToRetry: true },
  ]);
  assert.deepEqual(integration.operations[0]!.failures.map(({ name, retryable }) => ({ name, retryable })), [
    { name: "offline", retryable: false },
    { name: "unauthorized", retryable: false },
    { name: "unavailable", retryable: true },
  ]);
  assert.deepEqual(validateDocument(parsed.document!, { languageVersion: "0.6", allowUnresolved: true }).diagnostics, []);

  const messy = source
    .replace("integration teamDirectory", "integration   teamDirectory")
    .replace("class network", "class   network")
    .replace("accepts record { query: string }", "accepts record{query:string}");
  const first = formatMyelin(messy, "app.myl", "0.6");
  assert.deepEqual(first.diagnostics, []);
  const second = formatMyelin(first.formatted!, "app.myl", "0.6");
  assert.equal(second.formatted, first.formatted);
  assert.equal(second.changed, false);

  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-integration-source-map-"));
  try {
    await writeFile(path.join(root, "app.myl"), source);
    const project = await loadProject("app.myl", root, "0.6");
    const mapped = createProjectSourceMap(project).modules[0]!.integrations[0]!;
    assert.equal(mapped.authorityProfile, "teamDirectoryRead");
    assert.equal(mapped.operations[0]?.verb, "load");
    assert.equal(mapped.operations[0]?.failures[2]?.retryable, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("deterministically lowers integrations to exact nominal 0.4 contracts and manifests", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-integration-lowering-"));
  try {
    await writeFile(path.join(root, "app.myl"), source);
    const project = await loadProject("app.myl", root, "0.6");
    const declaration = project.entry.integrations[0]!;
    const lowered = lowerIntegrationDeclaration("app.myl", declaration, profileOnly);
    assert.deepEqual(lowered.diagnostics, []);
    assert.ok(lowered.contract);
    assert.ok(lowered.digest);
    assert.deepEqual(lowered.schemas, ["Person"]);
    assert.equal(lowered.contract!.name, "teamDirectory");
    assert.equal(lowered.contract!.effectClass, "network");
    assert.deepEqual(lowered.contract!.permissions.map(({ name, value }) => [name, value]), [
      ["method", "GET"],
      ["origin", "https://api.example.test"],
    ]);
    assert.deepEqual(lowered.contract!.effects.map((effect) => ({
      name: effect.name,
      idempotent: effect.idempotent,
      failures: effect.failures.map(({ name, retryable }) => [name, retryable]),
    })), [{
      name: "people",
      idempotent: true,
      failures: [["offline", false], ["unauthorized", false], ["unavailable", true]],
    }]);

    const config: MyelinConfig = structuredClone(profileOnly);
    config.targets = [{ id: "web", type: "vanilla", outDir: "dist" }];
    config.integrations!.bindings.teamDirectory = {
      contract: { module: "app.myl", name: "teamDirectory", digest: lowered.digest! },
      authorityProfile: "teamDirectoryRead",
      adapter: {
        id: "example.team-directory",
        version: "1.0.0",
        integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
        targets: ["vanilla"],
      },
      implementation: {
        module: "@example/team-directory-adapter",
        export: "createTeamDirectory",
        integrity: "sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=",
      },
      credentialSource: { id: "team-directory-service-account" },
      grant: {
        operations: ["people"],
        permissions: {
          origin: ["https://api.example.test"],
          method: ["GET"],
        },
      },
    };
    const first = validateIntegrationBindings(project, config, config.targets[0]!);
    const second = validateIntegrationBindings(project, structuredClone(config), config.targets[0]!);
    assert.deepEqual(first.diagnostics, []);
    assert.deepEqual(second.diagnostics, []);
    assert.deepEqual(first.manifest, second.manifest);
    const entry = first.manifest!.capabilities[0]!;
    assert.equal(entry.contract.module, "app.myl");
    assert.equal(entry.contract.name, "teamDirectory");
    assert.equal(entry.contract.digest, lowered.digest);
    assert.equal(entry.integration?.authorityProfile, "teamDirectoryRead");
    assert.equal(entry.integration?.implementation.module, "@example/team-directory-adapter");
    assert.equal(entry.integration?.credentialSource.id, "team-directory-service-account");
    assert.deepEqual(entry.permissions.requested, entry.permissions.effective);
    assert.deepEqual(entry.operations, ["people"]);
    assert.deepEqual(entry.sensitivity.operations, { people: [] });
    const serialized = JSON.stringify(first.manifest);
    assert.doesNotMatch(serialized, /authorization|cookie|password|secret|token/iu);

    const outputs = await buildDocument(project.entry, undefined, config, root, true, project);
    assert.ok(outputs[0]?.files.some((file) => file.endsWith("myelin.manifest.json")));
    const emitted = await readFile(path.join(root, "dist/myelin.manifest.json"), "utf8");
    assert.match(emitted, /teamDirectoryRead/u);
    assert.match(emitted, /example\.team-directory/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("preserves RFC 0003 high-risk sensitivity metadata during lowering", () => {
  const parsed = parseMyelin(`app "Analytics"
  integration productAnalytics
    class analytics
    requires authority productAnalyticsWrite
    record analytics searchCompleted
      accepts record { event: string }
      returns record {}
      may be denied
`, "analytics.myl", "0.6");
  assert.deepEqual(parsed.diagnostics, []);
  const config: MyelinConfig = {
    languageVersion: "0.6",
    entries: ["analytics.myl"],
    resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
    integrations: {
      authorityProfiles: {
        productAnalyticsWrite: {
          effectClass: "analytics",
          permissions: {
            operation: ["searchCompleted"],
            event: ["searchCompleted"],
            property: ["event"],
            purpose: ["product"],
            consent: ["required"],
          },
        },
      },
      bindings: {},
    },
  };
  const lowered = lowerIntegrationDeclaration("analytics.myl", parsed.document!.integrations[0]!, config);
  assert.deepEqual(lowered.diagnostics, []);
  assert.deepEqual(lowered.contract?.effects[0]?.sensitive, ["input", "success", "failure"]);
});

test("fails closed for missing, mismatched, widened, stale, and unsupported integration authority", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-integration-denial-"));
  try {
    await writeFile(path.join(root, "app.myl"), source);
    const project = await loadProject("app.myl", root, "0.6");
    const declaration = project.entry.integrations[0]!;
    const lowered = lowerIntegrationDeclaration("app.myl", declaration, profileOnly);
    const valid: MyelinConfig = structuredClone(profileOnly);
    valid.integrations!.bindings.teamDirectory = {
      contract: { module: "app.myl", name: "teamDirectory", digest: lowered.digest! },
      authorityProfile: "teamDirectoryRead",
      adapter: {
        id: "example.team-directory",
        version: "1.0.0",
        integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
        targets: ["vanilla"],
      },
      implementation: {
        module: "@example/team-directory-adapter",
        integrity: "sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=",
      },
      credentialSource: { id: "service-account" },
      grant: {
        operations: ["people"],
        permissions: { origin: ["https://api.example.test"], method: ["GET"] },
      },
    };
    const target = { id: "web", type: "vanilla" as const, outDir: "dist" };

    const missing = structuredClone(valid);
    delete missing.integrations!.authorityProfiles.teamDirectoryRead;
    assert.ok(validateIntegrationBindings(project, missing, target).diagnostics.some(({ code }) => code === "MYL6017"));

    const mismatch = structuredClone(valid);
    mismatch.integrations!.authorityProfiles.teamDirectoryRead!.effectClass = "storage";
    assert.ok(validateIntegrationBindings(project, mismatch, target).diagnostics.some(({ code }) => code === "MYL6018"));

    const widened = structuredClone(valid);
    widened.integrations!.bindings.teamDirectory!.grant.permissions.origin = [
      "https://api.example.test",
      "https://evil.example",
    ];
    assert.ok(validateIntegrationBindings(project, widened, target).diagnostics.some((diagnostic) =>
      diagnostic.code === "MYL5006" && diagnostic.message.includes("broadens source permission")));

    const stale = structuredClone(valid);
    stale.integrations!.bindings.teamDirectory!.contract.digest = "sha256:stale";
    assert.ok(validateIntegrationBindings(project, stale, target).diagnostics.some(({ code }) => code === "MYL5019"));

    const unsupported = structuredClone(valid);
    unsupported.integrations!.bindings.teamDirectory!.adapter.targets = ["server"];
    assert.ok(validateIntegrationBindings(project, unsupported, target).diagnostics.some(({ code }) => code === "MYL5018"));

    const missingSchema = structuredClone(valid);
    delete missingSchema.integrations!.schemas!.Person;
    assert.ok(validateIntegrationBindings(project, missingSchema, target).diagnostics.some(({ code }) => code === "MYL6020"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("scans imported modules and rejects project-wide integration identity collisions", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-integration-graph-"));
  try {
    await writeFile(path.join(root, "app.myl"), `app "Graph"
  import { teamDirectory } from "./directory.myl"
`);
    await writeFile(path.join(root, "directory.myl"), source.replace('app "Directory"', "module"));
    const project = await loadProject("app.myl", root, "0.6");
    assert.deepEqual(project.diagnostics, []);
    assert.equal(project.documents.get("directory.myl")?.integrations[0]?.name, "teamDirectory");
    assert.equal(createProjectSourceMap(project).modules.find(({ path: modulePath }) => modulePath === "directory.myl")
      ?.integrations[0]?.name, "teamDirectory");

    await writeFile(path.join(root, "other.myl"), source.replace('app "Directory"', "module"));
    await writeFile(path.join(root, "app.myl"), `app "Graph"
  import { teamDirectory as first } from "./directory.myl"
  import { teamDirectory as second } from "./other.myl"
`);
    const colliding = await loadProject("app.myl", root, "0.6");
    const result = validateIntegrationBindings(colliding, profileOnly, { id: "web", type: "vanilla", outDir: "dist" });
    assert.ok(result.diagnostics.some(({ code }) => code === "MYL6016"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects malformed integration configuration and secret-shaped public data", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-integration-config-"));
  try {
    const file = path.join(root, "myelin.config.json");
    await writeFile(file, JSON.stringify({
      ...profileOnly,
      integrations: {
        ...profileOnly.integrations,
        bindings: {
          teamDirectory: {
            contract: { module: "app.myl", name: "teamDirectory", digest: "digest" },
            authorityProfile: "teamDirectoryRead",
            adapter: {
              id: "example",
              version: "1",
              integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
              targets: ["vanilla"],
            },
            implementation: {
              module: "@example/adapter",
              integrity: "sha256-BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=",
            },
            credentialSource: { id: "service-account" },
            grant: { operations: ["people"], permissions: { origin: ["https://api.example.test"] } },
            publicOptions: { authorizationHeader: "not-public" },
          },
        },
      },
    }), "utf8");
    await assert.rejects(loadConfig(file), (error: unknown) =>
      String(error).includes("Invalid Myelin configuration"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
