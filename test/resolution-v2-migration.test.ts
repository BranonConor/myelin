import assert from "node:assert/strict";
import { link, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  analyzeLegacyResolutionMigration,
  applyLegacyResolutionMigrationPlan,
  createResolutionLock,
  loadProject,
  MockResolver,
  parseLegacyMigrationMapping,
  readLegacyMigrationMapping,
  writeLegacyResolutionMigrationPlan,
} from "../src/index.js";

test("legacy resolution migration requires explicit identities and preserves unapproved status", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-v2-migration-"));
  try {
    const source = `app "Legacy"
  feel "calm"
  feel "calm"
  prefer typography "editorial"
`;
    await writeFile(path.join(root, "app.myl"), source);
    const project = await loadProject("app.myl", root, "0.4");
    const lock = await createResolutionLock(project.entry, new MockResolver(), {
      projectRoot: root,
      targetIds: ["web"],
    });
    const mapping = parseLegacyMigrationMapping({
      version: 1,
      projectId: "01234567-89ab-cdef-0123-456789abcdef",
      outputEntry: "nested/app.myl",
      intents: [
        { entry: "app.myl", legacyId: "soft-1", authoredId: "calm-primary", predecessors: ["old-calm"] },
        { entry: "app.myl", legacyId: "soft-2", authoredId: "calm-secondary", predecessors: [] },
        { entry: "app.myl", legacyId: "soft-3", authoredId: "editorial-type", predecessors: [] },
      ],
      retired: [{ authoredId: "old-calm", predecessors: [] }],
    });
    const plan = analyzeLegacyResolutionMigration(project, lock, mapping, source);
    assert.equal(plan.guarantees.approved, false);
    assert.equal(plan.guarantees.producerAttested, false);
    assert.equal(plan.summary.migratedCandidates, 3);
    assert.match(plan.output.source, /feel "calm" id calm-primary/u);
    assert.match(plan.output.source, /feel "calm" id calm-secondary/u);
    assert.match(plan.output.source, /prefer typography "editorial" id editorial-type/u);
    assert.ok(plan.decisions.every((decision) =>
      decision.reasons.some((reason) => reason.includes("fresh producer provenance"))));

    const files = await applyLegacyResolutionMigrationPlan(plan, root, "migration-output");
    assert.deepEqual(files, [
      "migration-output/nested/app.myl",
      "migration-output/migration-plan.json",
      "migration-output/myelin.config.migration.json",
    ]);
    const migrated = await loadProject("nested/app.myl", path.join(root, "migration-output"), "0.5");
    assert.deepEqual(migrated.entry.softIntents.map((intent) => intent.authoredId), [
      "calm-primary", "calm-secondary", "editorial-type",
    ]);
    assert.equal(await readFile(path.join(root, "app.myl"), "utf8"), source);
    await assert.rejects(
      writeLegacyResolutionMigrationPlan(plan, root, "app.myl", ["app.myl"]),
      /cannot overwrite loaded source/u,
    );
    await writeLegacyResolutionMigrationPlan(plan, root, "plan.json", ["app.myl"]);
    await assert.rejects(
      writeLegacyResolutionMigrationPlan(plan, root, "plan.json", ["app.myl"]),
      /already exists/u,
    );
    await assert.rejects(
      applyLegacyResolutionMigrationPlan(plan, root, "migration-output"),
      /already exists/u,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("legacy migration refuses stale locks, implicit mappings, approximations, and symlink output", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-v2-migration-refusal-"));
  try {
    const source = `app "Legacy"
  prefer typography "plain"
`;
    await writeFile(path.join(root, "app.myl"), source);
    const project = await loadProject("app.myl", root, "0.4");
    const lock = await createResolutionLock(project.entry, new MockResolver(), {
      projectRoot: root,
      targetIds: ["web"],
    });
    const baseMapping = {
      version: 1,
      projectId: "01234567-89ab-cdef-0123-456789abcdef",
      outputEntry: "app.myl",
      intents: [{ entry: "app.myl", legacyId: "soft-1", authoredId: "plain-type", predecessors: [] }],
      retired: [],
    };
    assert.throws(
      () => analyzeLegacyResolutionMigration(project, lock, parseLegacyMigrationMapping({
        ...baseMapping,
        intents: [],
      }), source),
      /Explicit mapping required/u,
    );
    assert.throws(
      () => analyzeLegacyResolutionMigration(project, {
        ...lock,
        sourceHash: "stale",
      }, parseLegacyMigrationMapping(baseMapping), source),
      /stale/u,
    );
    const plan = analyzeLegacyResolutionMigration(project, lock, parseLegacyMigrationMapping(baseMapping), source);
    assert.equal(plan.decisions[0]!.disposition, "manual-action");
    assert.match(plan.decisions[0]!.reasons[0]!, /cannot be approximated/u);

    await symlink(path.join(root, "outside"), path.join(root, "linked"));
    await assert.rejects(
      applyLegacyResolutionMigrationPlan(plan, root, "linked/result"),
      /symbolic link/u,
    );
    await link(path.join(root, "app.myl"), path.join(root, "hardlinked-plan.json"));
    await assert.rejects(
      writeLegacyResolutionMigrationPlan(plan, root, "hardlinked-plan.json", ["app.myl"]),
      /already exists/u,
    );
    await writeFile(path.join(root, "duplicate-mapping.json"),
      '{"version":1,"version":1,"projectId":"01234567-89ab-cdef-0123-456789abcdef","outputEntry":"app.myl","intents":[],"retired":[]}');
    await assert.rejects(
      readLegacyMigrationMapping(path.join(root, "duplicate-mapping.json")),
      /Duplicate object key/u,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
