import { link, lstat, mkdir, readFile, realpath, rename, rm, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import type { MyelinProject, ResolutionLock } from "../types.js";
import { ArtifactError, canonicalJson, compareUtf8, parseStrictJson, rawDigest } from "./canonical.js";
import { authoredIdSchema, uuidSchema } from "./contracts.js";
import { parseSchema } from "./schema.js";

export interface LegacyIntentMapping {
  entry: string;
  legacyId: string;
  authoredId: string;
  predecessors: string[];
}

export interface LegacyMigrationMapping {
  version: 1;
  projectId: string;
  outputEntry: string;
  intents: LegacyIntentMapping[];
  retired: Array<{ authoredId: string; predecessors: string[] }>;
}

export interface LegacyMigrationDecision {
  legacyId: string;
  authoredId: string;
  disposition: "migrated-candidate" | "manual-action";
  schema: "presentation.palette/1" | "presentation.typography/1" | null;
  values: Record<string, unknown> | null;
  reasons: string[];
}

export interface LegacyResolutionMigrationPlan {
  profile: "myelin-resolution-v2-legacy-migration/1";
  version: 1;
  projectId: string;
  source: {
    entry: string;
    sourceHash: string;
    graphHash: string;
    legacyArtifactDigest: string;
    legacyResolver: { id: string; version: string };
  };
  output: {
    entry: string;
    languageVersion: "0.5";
    source: string;
    identityRegistry: {
      profile: "myelin-intent-registry/1";
      projectId: string;
      entries: Array<{
        authoredId: string;
        status: "active" | "retired";
        predecessors: string[];
      }>;
    };
    configProposal: {
      languageVersion: "0.5";
      entries: string[];
      resolution: {
        artifactVersion: 2;
        projectId: string;
        identityRegistry: LegacyResolutionMigrationPlan["output"]["identityRegistry"];
      };
    };
  };
  decisions: LegacyMigrationDecision[];
  summary: {
    intents: number;
    migratedCandidates: number;
    manualActions: number;
    refused: number;
  };
  guarantees: {
    approved: false;
    producerAttested: false;
    contextEquivalent: false;
    authorityEquivalent: false;
    originalsMutated: false;
  };
  requiredActions: string[];
}

export function parseLegacyMigrationMapping(value: unknown): LegacyMigrationMapping {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new ArtifactError("", "Expected legacy migration mapping object.", "MYL2201");
  }
  const record = value as Record<string, unknown>;
  closed(record, ["version", "projectId", "outputEntry", "intents", "retired"], "");
  if (record.version !== 1 || typeof record.outputEntry !== "string"
    || !Array.isArray(record.intents) || !Array.isArray(record.retired)) {
    throw new ArtifactError("", "Malformed legacy migration mapping.", "MYL2201");
  }
  const projectId = parseSchema(uuidSchema, record.projectId);
  const outputEntry = confinedRelativePath(record.outputEntry, "/outputEntry");
  const intents = record.intents.map((input, index): LegacyIntentMapping => {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new ArtifactError(`/intents/${index}`, "Malformed intent mapping.", "MYL2201");
    }
    const item = input as Record<string, unknown>;
    closed(item, ["entry", "legacyId", "authoredId", "predecessors"], `/intents/${index}`);
    if (typeof item.entry !== "string" || typeof item.legacyId !== "string" || !Array.isArray(item.predecessors)) {
      throw new ArtifactError(`/intents/${index}`, "Malformed intent mapping.", "MYL2201");
    }
    return {
      entry: confinedRelativePath(item.entry, `/intents/${index}/entry`),
      legacyId: item.legacyId,
      authoredId: parseSchema(authoredIdSchema, item.authoredId),
      predecessors: parseAuthoredIds(item.predecessors, `/intents/${index}/predecessors`),
    };
  });
  const retired = record.retired.map((input, index) => {
    if (!input || typeof input !== "object" || Array.isArray(input)) {
      throw new ArtifactError(`/retired/${index}`, "Malformed retired identity.", "MYL2201");
    }
    const item = input as Record<string, unknown>;
    closed(item, ["authoredId", "predecessors"], `/retired/${index}`);
    if (!Array.isArray(item.predecessors)) {
      throw new ArtifactError(`/retired/${index}/predecessors`, "Expected predecessor list.", "MYL2201");
    }
    return {
      authoredId: parseSchema(authoredIdSchema, item.authoredId),
      predecessors: parseAuthoredIds(item.predecessors, `/retired/${index}/predecessors`),
    };
  });
  return { version: 1, projectId, outputEntry, intents, retired };
}

export function analyzeLegacyResolutionMigration(
  project: MyelinProject,
  lock: ResolutionLock,
  mapping: LegacyMigrationMapping,
  source: string,
): LegacyResolutionMigrationPlan {
  if (project.entry.languageVersion === "0.5") {
    throw new ArtifactError("", "Legacy migration requires explicit language version 0.1-0.4 source.", "MYL2216");
  }
  if (project.documents.size !== 1) {
    throw new ArtifactError("", "V1 locks do not prove imported context; nested or multi-module roots require separate explicit entry migration.", "MYL2216");
  }
  if (lock.sourceFile !== project.entry.sourceFile || lock.sourceHash !== project.entry.sourceHash) {
    throw new ArtifactError("", "Legacy lock is stale or belongs to a different source snapshot.", "MYL2206");
  }
  const entry = normalizeProjectPath(project.graph.entry);
  const relevantMappings = mapping.intents.filter((item) => item.entry === entry);
  if (relevantMappings.length !== mapping.intents.length) {
    throw new ArtifactError("/intents", "Every mapping in a single-entry plan must name the loaded entry.", "MYL2201");
  }
  const mappingsByLegacy = new Map<string, LegacyIntentMapping>();
  const activeIds = new Set<string>();
  for (const [index, item] of relevantMappings.entries()) {
    if (mappingsByLegacy.has(item.legacyId)) {
      throw new ArtifactError(`/intents/${index}/legacyId`, "Ambiguous duplicate legacy mapping.", "MYL2201");
    }
    if (activeIds.has(item.authoredId)) {
      throw new ArtifactError(`/intents/${index}/authoredId`, "Authored IDs must be unique across the project.", "MYL2201");
    }
    mappingsByLegacy.set(item.legacyId, item);
    activeIds.add(item.authoredId);
  }
  const intentsByLegacy = new Map(project.entry.softIntents.map((intent) => [intent.id, intent]));
  if (intentsByLegacy.size !== project.entry.softIntents.length) {
    throw new ArtifactError("/intents", "Duplicate legacy intent identities are ambiguous.", "MYL2201");
  }
  for (const intent of project.entry.softIntents) {
    if (!mappingsByLegacy.has(intent.id)) {
      throw new ArtifactError("/intents", `Explicit mapping required for legacy intent ${intent.id}.`, "MYL2201");
    }
  }
  for (const legacyId of mappingsByLegacy.keys()) {
    if (!intentsByLegacy.has(legacyId)) {
      throw new ArtifactError("/intents", `Mapping names unknown legacy intent ${legacyId}.`, "MYL2201");
    }
  }
  const decisionsByLegacy = new Map(lock.decisions.map((decision) => [decision.softIntentId, decision]));
  if (decisionsByLegacy.size !== project.entry.softIntents.length
    || project.entry.softIntents.some((intent) => !decisionsByLegacy.has(intent.id))) {
    throw new ArtifactError("/decisions", "Legacy decision coverage is incomplete or ambiguous.", "MYL2202");
  }

  const edits = project.entry.softIntents.map((intent) => ({
    offset: intent.span.end.offset,
    text: ` id ${mappingsByLegacy.get(intent.id)!.authoredId}`,
  })).sort((a, b) => b.offset - a.offset);
  let migratedSource = source;
  for (const edit of edits) migratedSource = `${migratedSource.slice(0, edit.offset)}${edit.text}${migratedSource.slice(edit.offset)}`;

  const decisions = project.entry.softIntents.map((intent): LegacyMigrationDecision => {
    const decision = decisionsByLegacy.get(intent.id)!;
    const authoredId = mappingsByLegacy.get(intent.id)!.authoredId;
    const converted = convertLegacyDecision(decision.kind, decision.values);
    const reasons = converted.reasons;
    return {
      legacyId: intent.id,
      authoredId,
      disposition: converted.values ? "migrated-candidate" : "manual-action",
      schema: converted.schema,
      values: converted.values,
      reasons: [
        ...reasons,
        "Legacy lock presence is not approval; fresh producer provenance and independent exact-input approvals are required.",
      ],
    };
  });
  const retiredIds = new Set<string>();
  const registry = [
    ...relevantMappings.map((item) => ({
      authoredId: item.authoredId,
      status: "active" as const,
      predecessors: [...item.predecessors].sort(compareUtf8),
    })),
    ...mapping.retired.map((item) => {
      if (activeIds.has(item.authoredId) || retiredIds.has(item.authoredId)) {
        throw new ArtifactError("/retired", "Active and retired registry identities must be unique.", "MYL2201");
      }
      retiredIds.add(item.authoredId);
      return {
        authoredId: item.authoredId,
        status: "retired" as const,
        predecessors: [...item.predecessors].sort(compareUtf8),
      };
    }),
  ].sort((a, b) => compareUtf8(a.authoredId, b.authoredId));
  const allIds = new Set(registry.map((item) => item.authoredId));
  for (const item of registry) {
    if (item.predecessors.includes(item.authoredId)
      || item.predecessors.some((predecessor) => !allIds.has(predecessor))
      || item.predecessors.some((predecessor) => registry.find((entry) => entry.authoredId === predecessor)?.status !== "retired")) {
      throw new ArtifactError("/identityRegistry", "Predecessors must name distinct retired identities in this explicit registry.", "MYL2201");
    }
  }
  const identityRegistry = {
    profile: "myelin-intent-registry/1" as const,
    projectId: mapping.projectId,
    entries: registry,
  };
  const manualActions = decisions.filter((decision) => decision.disposition === "manual-action").length;
  return {
    profile: "myelin-resolution-v2-legacy-migration/1",
    version: 1,
    projectId: mapping.projectId,
    source: {
      entry,
      sourceHash: project.entry.sourceHash,
      graphHash: project.graph.hash,
      legacyArtifactDigest: rawDigest(Buffer.from(canonicalJson(lock), "utf8")),
      legacyResolver: { ...lock.resolver },
    },
    output: {
      entry: mapping.outputEntry,
      languageVersion: "0.5",
      source: migratedSource,
      identityRegistry,
      configProposal: {
        languageVersion: "0.5",
        entries: [mapping.outputEntry],
        resolution: { artifactVersion: 2, projectId: mapping.projectId, identityRegistry },
      },
    },
    decisions,
    summary: {
      intents: project.entry.softIntents.length,
      migratedCandidates: decisions.length - manualActions,
      manualActions,
      refused: manualActions,
    },
    guarantees: {
      approved: false,
      producerAttested: false,
      contextEquivalent: false,
      authorityEquivalent: false,
      originalsMutated: false,
    },
    requiredActions: [
      "Review and commit the authored IDs, predecessor relationships, project ID, registry, and 0.5 configuration.",
      "Resolve every manual-action decision by fresh v2 elaboration; migrated candidate values are comparison evidence only.",
      "Generate a new v2 proposal with an allowed producer to capture current source, context, toolchain, policy, authority, and provenance.",
      "Collect fresh independent approvals for each exact current BuildInput.",
      "Run protected CI reproduction and receipt verification before adopting v2 output.",
      "Preserve the original source and v1 lock until the independently verified v2 transition is accepted.",
    ],
  };
}

export async function applyLegacyResolutionMigrationPlan(
  plan: LegacyResolutionMigrationPlan,
  projectRoot: string,
  outputDirectory: string,
): Promise<string[]> {
  const root = await realpath(projectRoot);
  const destination = path.resolve(root, outputDirectory);
  assertWithin(root, destination, "Migration output directory");
  await assertNoSymlinkPath(root, destination);
  if (await exists(destination)) {
    throw new ArtifactError("", "Migration output directory already exists; refusing collision.", "MYL2201");
  }
  const parent = path.dirname(destination);
  await mkdir(parent, { recursive: true });
  await assertNoSymlinkPath(root, parent);
  const temporary = path.join(parent, `.${path.basename(destination)}.tmp-${process.pid}`);
  if (await exists(temporary)) throw new ArtifactError("", "Migration staging collision.", "MYL2201");
  const files = [
    { path: plan.output.entry, content: plan.output.source },
    { path: "migration-plan.json", content: `${JSON.stringify(plan, null, 2)}\n` },
    { path: "myelin.config.migration.json", content: `${JSON.stringify(plan.output.configProposal, null, 2)}\n` },
  ];
  const names = new Set<string>();
  try {
    await mkdir(temporary, { recursive: false });
    for (const file of files) {
      const relative = confinedRelativePath(file.path, "/output");
      if (names.has(relative)) throw new ArtifactError("", "Migration output paths collide.", "MYL2201");
      names.add(relative);
      const target = path.join(temporary, relative);
      assertWithin(temporary, target, "Migration output");
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, file.content, { encoding: "utf8", flag: "wx" });
    }
    await rename(temporary, destination);
  } catch (error) {
    await rm(temporary, { recursive: true, force: true });
    throw error;
  }
  return files.map((file) => normalizeProjectPath(path.join(outputDirectory, file.path)));
}

export async function readLegacyMigrationMapping(file: string): Promise<LegacyMigrationMapping> {
  return parseLegacyMigrationMapping(parseStrictJson(await readFile(file)));
}

export async function writeLegacyResolutionMigrationPlan(
  plan: LegacyResolutionMigrationPlan,
  projectRoot: string,
  outputFile: string,
  protectedFiles: readonly string[],
): Promise<void> {
  const root = await realpath(projectRoot);
  const destination = path.resolve(root, outputFile);
  assertWithin(root, destination, "Migration plan output");
  await assertNoSymlinkPath(root, destination);
  const protectedPaths = new Set(protectedFiles.map((file) => path.resolve(root, file)));
  if (protectedPaths.has(destination)) {
    throw new ArtifactError("", "Migration plan output cannot overwrite loaded source, lock, mapping, or configuration.", "MYL2201");
  }
  if (await exists(destination)) {
    throw new ArtifactError("", "Migration plan output already exists; refusing collision.", "MYL2201");
  }
  const parent = path.dirname(destination);
  await mkdir(parent, { recursive: true });
  await assertNoSymlinkPath(root, parent);
  const temporary = path.join(parent, `.${path.basename(destination)}.tmp-${process.pid}`);
  try {
    await writeFile(temporary, canonicalJson(plan), { encoding: "utf8", flag: "wx" });
    await link(temporary, destination);
  } finally {
    await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}

function convertLegacyDecision(
  kind: "feel" | "prefer",
  values: Record<string, string | number | boolean>,
): {
  schema: LegacyMigrationDecision["schema"];
  values: Record<string, unknown> | null;
  reasons: string[];
} {
  if (kind === "feel") {
    const keys = ["color.accent", "color.background", "color.surface", "color.text", "radius.control"];
    if (Object.keys(values).sort(compareUtf8).join("\n") !== [...keys].sort(compareUtf8).join("\n")) {
      return { schema: "presentation.palette/1", values: null, reasons: ["Palette keys must exactly match the v2 catalog."] };
    }
    const converted: Record<string, unknown> = {};
    for (const key of keys.filter((item) => item.startsWith("color."))) {
      if (typeof values[key] !== "string" || !/^#[0-9a-f]{6}$/.test(values[key])) {
        return { schema: "presentation.palette/1", values: null, reasons: [`${key} is not exact lowercase six-digit hex.`] };
      }
      converted[key] = values[key];
    }
    const radius = values["radius.control"];
    const match = typeof radius === "string" ? /^([0-9]|1[0-9]|2[0-4])px$/.exec(radius) : null;
    if (!match) {
      return { schema: "presentation.palette/1", values: null, reasons: ["radius.control is not a canonical integer from 0px through 24px."] };
    }
    converted["radius.control"] = { unit: "px", value: Number(match[1]) };
    return { schema: "presentation.palette/1", values: converted, reasons: ["All palette values convert exactly without approximation."] };
  }
  const keys = ["font.body", "font.heading"];
  if (Object.keys(values).sort(compareUtf8).join("\n") !== keys.join("\n")) {
    return { schema: "presentation.typography/1", values: null, reasons: ["Typography keys must exactly match the v2 catalog."] };
  }
  const converted: Record<string, unknown> = {};
  for (const key of keys) {
    const value = values[key];
    if (value === "system-ui, sans-serif") converted[key] = "system-sans";
    else if (value === "Georgia, serif") converted[key] = "system-serif";
    else return {
      schema: "presentation.typography/1",
      values: null,
      reasons: [`${key} uses an unsupported font stack and cannot be approximated.`],
    };
  }
  return { schema: "presentation.typography/1", values: converted, reasons: ["All typography values convert exactly without approximation."] };
}

function parseAuthoredIds(value: unknown[], pointer: string): string[] {
  const output = value.map((item, index) => parseSchema(authoredIdSchema, item));
  const sorted = [...output].sort(compareUtf8);
  if (new Set(sorted).size !== sorted.length) throw new ArtifactError(pointer, "Duplicate predecessor identity.", "MYL2201");
  return sorted;
}

function confinedRelativePath(value: string, pointer: string): string {
  const normalized = normalizeProjectPath(value);
  if (path.posix.isAbsolute(normalized) || normalized === "." || normalized.startsWith("../")
    || normalized.includes("/../") || normalized.includes("\\") || normalized.split("/").includes("")) {
    throw new ArtifactError(pointer, "Expected confined project-relative path.", "MYL2201");
  }
  return normalized;
}

function normalizeProjectPath(value: string): string {
  return value.split(path.sep).join("/");
}

function closed(record: Record<string, unknown>, fields: string[], pointer: string): void {
  for (const key of Object.keys(record)) {
    if (!fields.includes(key)) throw new ArtifactError(`${pointer}/${key}`, "Unknown migration mapping field.", "MYL2201");
  }
}

function assertWithin(root: string, candidate: string, label: string): void {
  const relative = path.relative(root, candidate);
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new ArtifactError("", `${label} must be a distinct path confined to the project root.`, "MYL2201");
  }
}

async function assertNoSymlinkPath(root: string, candidate: string): Promise<void> {
  const relative = path.relative(root, candidate);
  let current = root;
  for (const part of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try {
      if ((await lstat(current)).isSymbolicLink()) {
        throw new ArtifactError("", "Migration output path may not traverse a symbolic link.", "MYL2201");
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
      throw error;
    }
  }
}

async function exists(file: string): Promise<boolean> {
  try {
    await lstat(file);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}
