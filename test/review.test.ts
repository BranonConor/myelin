import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { request } from "node:http";
import path from "node:path";
import test from "node:test";
import { createSemanticReview, loadSemanticReview } from "../src/review/model.js";
import { startReviewServer } from "../src/review/server.js";
import { parseMyelin } from "../src/parser.js";
import { loadProject } from "../src/project.js";
import type { ResolutionLock } from "../src/types.js";

const root = process.cwd();
const example = path.join(root, "examples/semantic-review");

test("classifies semantic changes without making source text the primary model", async () => {
  const review = await loadExampleReview();

  assert.ok(review.counts.structure >= 4);
  assert.ok(review.counts.state >= 1);
  assert.ok(review.counts.behavior >= 2);
  assert.ok(review.counts.invariants >= 2);
  assert.ok(review.counts.accessibility >= 1);
  assert.ok(review.counts.responsive >= 1);
  assert.ok(review.counts["strict-tokens"] >= 2);
  assert.ok(review.counts.intent >= 2);
  assert.ok(review.changes.some((change) =>
    change.category === "structure"
    && change.kind === "added"
    && change.title === "button reset"));
  assert.ok(review.changes.some((change) =>
    change.category === "intent"
    && change.strictness === "resolved"));
});

test("classifies static 0.4 capability and async-effect changes without executing them", () => {
  const base = `app "Review"
  capability Orders: network
    permissions
      origin "https://api.example.test"
    effect list(input: record {})
      success record {}
      failure unavailable
  capabilities
    use orders: Orders
`;
  const proposed = base.replace(
    "      failure unavailable",
    "      failure unavailable retryable\n      idempotent",
  );
  const config = {
    languageVersion: "0.4" as const,
    entries: ["app.myl"],
    capabilities: {
      bindings: {
        orders: {
          contract: { module: "app.myl", name: "Orders", digest: "base-digest" },
          adapter: {
            id: "test.orders",
            version: "1.0.0",
            integrity: "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
            targets: ["vanilla"],
          },
          publicOptions: { internalValue: "must-not-enter-review" },
        },
      },
      grants: {
        orders: {
          operations: ["list"],
          permissions: { origin: ["https://api.example.test"] },
        },
      },
    },
    resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" as const } },
  };
  const proposedConfig = structuredClone(config);
  proposedConfig.capabilities.bindings.orders.adapter.version = "1.1.0";
  const review = createSemanticReview({
    base: { source: base, sourceFile: "app.myl", config },
    proposed: { source: proposed, sourceFile: "app.myl", config: proposedConfig },
  });
  assert.ok(review.changes.some((change) => change.category === "capabilities"));
  assert.ok(review.changes.some((change) => change.title === "project grant orders"));
  assert.ok(review.changes.some((change) =>
    change.category === "capabilities"
    && change.risk === "authority-expansion"));
  assert.ok(review.authority.expansions.length > 0);
  assert.deepEqual(review.authority.proposed[0]?.permissions, { origin: "configured" });
  assert.doesNotMatch(JSON.stringify(review), /must-not-enter-review/u);
  assert.doesNotMatch(JSON.stringify(review.proposed.config), /api\.example\.test|AAAAAAAA|credentialSource|implementation.*module/u);
  assert.equal(review.conformance.asyncRuntime?.tasks, "opaque-owned-records");
  assert.equal(review.conformance.asyncRuntime?.traces, "metadata-only");
  assert.ok(review.conformance.unsupported.some((entry) => entry.includes("mock adapters")));
});

test("reports current, stale, and prototype approval state from lock v1", async () => {
  const current = await loadExampleReview();
  assert.equal(current.proposed.lockReview.sourceStatus, "current");
  assert.equal(current.proposed.lockReview.provenance, "mock@1");
  assert.match(current.proposed.lockReview.approval, /no independent approval is verified/);
  assert.deepEqual(current.proposed.lockReview.unsupportedMetadata, [
    "reviewer identity",
    "signature",
    "approval timestamp",
  ]);

  const source = await readFile(path.join(example, "proposed.myl"), "utf8");
  const document = parseMyelin(source, "proposed.myl").document!;
  const staleLock: ResolutionLock = {
    lockVersion: 1,
    sourceFile: "proposed.myl",
    sourceHash: `${document.sourceHash}-stale`,
    resolver: { id: "fixture", version: "2" },
    decisions: [],
  };
  const stale = createSemanticReview({
    base: { source, sourceFile: "base.myl" },
    proposed: { source, sourceFile: "proposed.myl", lock: staleLock },
  });
  assert.equal(stale.proposed.lockReview.sourceStatus, "stale");
  assert.match(stale.proposed.lockReview.approval, /cannot approve/);
  assert.ok(stale.proposed.diagnostics.some((diagnostic) => diagnostic.code === "MYL2101"));
});

test("maps semantic changes to stable source lines and preview elements", async () => {
  const review = await loadExampleReview();
  const reset = review.changes.find((change) => change.id === "structure:reset");

  assert.ok(reset?.proposedMapping);
  assert.equal(reset.proposedMapping.previewElementId, "reset");
  assert.equal(
    review.proposed.source.split("\n")[reset.proposedMapping.startLine - 1]?.trim(),
    'button reset "Reset review" action resetReview',
  );
  assert.ok(review.relationships.edges.some((edge) =>
    edge.from === "element:reset"
    && edge.to === "action:resetReview"
    && edge.label === "triggers"));
});

test("serves a backend-free review app and sandboxed interactive preview", async (context) => {
  const review = await loadExampleReview();
  const server = await startReviewServer(review, { port: 0 });
  context.after(() => server.close());
  const origin = new URL(server.url).origin;

  const [app, data, script] = await Promise.all([
    fetch(server.url),
    fetch(new URL("api/review", server.url)),
    fetch(new URL("review.js", server.url)),
  ]);
  assert.equal(app.status, 200);
  assert.match(await app.text(), /sandbox="allow-scripts"/);
  assert.equal(data.status, 200);
  const payload = await data.json() as {
    changes: unknown[];
    proposed: { previewFiles: object; sources: Record<string, string> };
  };
  assert.ok(payload.changes.length > 0);
  assert.deepEqual(payload.proposed.previewFiles, {});
  assert.ok(Object.values(payload.proposed.sources).includes(review.proposed.source));
  assert.match(new URL(server.url).pathname, /^\/[A-Za-z0-9_-]{32}\/$/);
  assert.equal((await fetch(`${origin}/api/review`)).status, 404);
  assert.equal((await fetch(`${origin}/preview/proposed/index.html`)).status, 404);
  const preview = await fetch(new URL("preview/proposed/index.html", server.url));
  assert.equal(preview.status, 200);
  const previewHtml = await preview.text();
  assert.match(previewHtml, /src="\.\/app\.js"/);
  assert.match(previewHtml, /src="\.\.\/\.\.\/preview-bridge\.js"/);
  assert.doesNotMatch(previewHtml, /<script>[\s\S]*const state =/);
  assert.match(
    preview.headers.get("content-security-policy") ?? "",
    new RegExp(`default-src 'none'; script-src ${origin.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
  );
  const generatedScript = await fetch(new URL("preview/proposed/app.js", server.url));
  assert.equal(generatedScript.status, 200);
  assert.equal(generatedScript.headers.get("access-control-allow-origin"), "null");
  const bridge = await fetch(new URL("preview-bridge.js", server.url));
  assert.equal(bridge.status, 200);
  assert.equal(bridge.headers.get("access-control-allow-origin"), "null");
  const bridgeScript = await bridge.text();
  assert.match(bridgeScript, /myelin-preview-state/);
  assert.match(bridgeScript, /getTasks/);
  assert.match(bridgeScript, /getTrace/);
  assert.match(bridgeScript, /event\.source !== parent/);
  assert.match(bridgeScript, /addEventListener\("load", postState/);
  const reviewScript = await script.text();
  assert.match(reviewScript, /myelin-highlight/);
  assert.match(reviewScript, /myelin-install-mock/);
  assert.match(reviewScript, /myelin-advance-mock/);
  assert.match(reviewScript, /Authority expansion requires explicit review/);

  const hostileStatus = await new Promise<number>((resolve, reject) => {
    const hostile = request(server.url, { headers: { Host: "attacker.example:4174" } }, (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    });
    hostile.once("error", reject);
    hostile.end();
  });
  assert.equal(hostileStatus, 421);
});

test("loads imported 0.6 projects from the explicit project root", async () => {
  const source = path.join(root, "examples/product-dogfood/support-directory/app.myl");
  const config = path.join(root, "examples/product-dogfood/support-directory/myelin.config.ts");
  const review = await loadSemanticReview({
    projectRoot: root,
    baseSource: source,
    proposedSource: source,
    baseConfig: config,
    proposedConfig: config,
  });
  assert.equal(review.base.preview.status, "ready");
  assert.equal(review.proposed.preview.status, "ready");
  assert.equal(review.changes.length, 0);
  assert.ok([...review.base.documents.keys()].some((file) => file.endsWith("support-person.myl")));
});

test("reports imported component behavior changes with imported source mappings", async () => {
  const entryPath = "test/fixtures/component-runtime/app.myl";
  const modulePath = "test/fixtures/component-runtime/counter.myl";
  const entry = `app "Imported review"
  import { Counter } from "./counter.myl"
  structure
    screen home
      use Counter counter
        input label = "Counter"
`;
  const baseModule = `module
  export component Counter
    inputs
      label: string
    state
      count: number = 0
    structure
      section counter
        text summary content = label
        button increment "Increment" action increment
    behavior
      action increment when count >= 0
        set count = count + 1
`;
  const proposedModule = baseModule.replace(" action increment when count >= 0", " action increment");
  const baseSources = new Map([[entryPath, entry], [modulePath, baseModule]]);
  const proposedSources = new Map([[entryPath, entry], [modulePath, proposedModule]]);
  const [baseProject, proposedProject] = await Promise.all([
    loadProject(entryPath, root, "0.3", baseSources),
    loadProject(entryPath, root, "0.3", proposedSources),
  ]);
  const review = createSemanticReview({
    base: {
      source: entry,
      sourceFile: entryPath,
      config: {
        languageVersion: "0.3",
        entries: [entryPath],
        resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
      },
      project: baseProject,
      sources: baseSources,
    },
    proposed: {
      source: entry,
      sourceFile: entryPath,
      config: {
        languageVersion: "0.3",
        entries: [entryPath],
        resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
      },
      project: proposedProject,
      sources: proposedSources,
    },
  });
  const behavior = review.changes.find((change) =>
    change.category === "behavior" && change.title === "action Counter.increment");
  assert.ok(behavior?.baseMapping);
  assert.ok(behavior.proposedMapping);
  assert.equal(behavior.baseMapping.file, modulePath);
  assert.equal(
    baseModule.split("\n")[behavior.baseMapping.startLine - 1]?.trim(),
    "action increment when count >= 0",
  );
  assert.match(behavior.summary, /guard/);
});

async function loadExampleReview() {
  return loadSemanticReview({
    baseSource: path.join(example, "base.myl"),
    proposedSource: path.join(example, "proposed.myl"),
    baseLock: path.join(example, ".myelin/base.lock.json"),
    proposedLock: path.join(example, ".myelin/proposed.lock.json"),
    baseConfig: path.join(example, "myelin.config.ts"),
    proposedConfig: path.join(example, "myelin.config.ts"),
  });
}
