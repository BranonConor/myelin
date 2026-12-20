import { readFile, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import { errorDiagnostic } from "./diagnostics.js";
import { hashSource, hashValue } from "./hash.js";
import { parseMyelin } from "./parser.js";
import type {
  Diagnostic,
  ImportDeclaration,
  LanguageVersion,
  MyelinDocument,
  MyelinProject,
  ProjectGraph,
  ProjectImportEdge,
  ProjectModuleRecord,
  ProjectSourceIdentity,
} from "./types.js";

interface LoadedModule {
  absolutePath: string;
  canonicalPath: string;
  source: string;
  document: MyelinDocument;
  imports: ProjectImportEdge[];
}

export async function loadProject(
  entryFile: string,
  projectRoot: string,
  languageVersion: LanguageVersion = "0.3",
  sources?: ReadonlyMap<string, string>,
): Promise<MyelinProject> {
  const diagnostics: Diagnostic[] = [];
  const root = await realpath(path.resolve(projectRoot));
  const requestedEntry = path.resolve(root, path.relative(path.resolve(projectRoot), path.resolve(projectRoot, entryFile)));
  const entryCanonical = await canonicalProjectPath(requestedEntry, root, diagnostics);
  const modules = new Map<string, LoadedModule>();
  const loading = new Set<string>();

  const load = async (
    absolutePath: string,
    importer?: { module: LoadedModule; declaration: ImportDeclaration },
  ): Promise<LoadedModule | undefined> => {
    const canonicalPath = await canonicalProjectPath(
      absolutePath,
      root,
      diagnostics,
      importer?.declaration.specifierSpan,
    );
    if (!canonicalPath) return undefined;
    const collidingPath = [...modules.keys()].find((loadedPath) =>
      loadedPath !== canonicalPath && loadedPath.toLowerCase() === canonicalPath.toLowerCase());
    if (collidingPath) {
      diagnostics.push(errorDiagnostic(
        "MYL4026",
        `Canonical module paths \`${collidingPath}\` and \`${canonicalPath}\` collide by filesystem case.`,
        importer?.declaration.specifierSpan,
      ));
      return modules.get(collidingPath);
    }
    const existing = modules.get(canonicalPath);
    if (existing) return existing;
    if (loading.has(canonicalPath)) return undefined;
    loading.add(canonicalPath);

    let source: string;
    try {
      source = sources?.get(canonicalPath) ?? (languageVersion === "0.5"
        ? new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await readFile(absolutePath))
        : await readFile(absolutePath, "utf8"));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      diagnostics.push(errorDiagnostic(
        "MYL4021",
        code === "ENOENT"
          ? `Imported module \`${canonicalPath}\` does not exist.`
          : `Unable to read imported module \`${canonicalPath}\`.`,
        importer?.declaration.specifierSpan,
      ));
      loading.delete(canonicalPath);
      return undefined;
    }

    const parsed = parseMyelin(source, canonicalPath, languageVersion);
    diagnostics.push(...parsed.diagnostics);
    if (!parsed.document) {
      loading.delete(canonicalPath);
      return undefined;
    }
    const loaded: LoadedModule = {
      absolutePath,
      canonicalPath,
      source,
      document: parsed.document,
      imports: [],
    };
    modules.set(canonicalPath, loaded);
    validateLocalDeclarations(loaded.document, diagnostics);

    const localImports = new Set<string>();
    for (const declaration of loaded.document.imports) {
      validateImportSyntax(declaration, diagnostics);
      for (const item of declaration.items) {
        if (localImports.has(item.local)) {
          diagnostics.push(errorDiagnostic(
            "MYL4023",
            `Duplicate or conflicting local import name \`${item.local}\`.`,
            item.span,
          ));
        }
        localImports.add(item.local);
      }
      if (!isPortableSpecifier(declaration.specifier)) continue;
      const importedAbsolute = path.resolve(path.dirname(absolutePath), declaration.specifier);
      const imported = await load(importedAbsolute, { module: loaded, declaration });
      if (!imported) continue;
      const edge: ProjectImportEdge = {
        specifier: declaration.specifier,
        resolvedPath: imported.canonicalPath,
        names: declaration.items.map((item) => ({ imported: item.imported, local: item.local })),
      };
      loaded.imports.push(edge);
      if (imported.document.moduleKind !== "module") {
        diagnostics.push(errorDiagnostic(
          "MYL4021",
          `Imported file \`${imported.canonicalPath}\` must have a \`module\` root.`,
          declaration.specifierSpan,
        ));
        continue;
      }
      const exported = new Set(
        [
          ...imported.document.components.filter((component) => component.exported),
          ...imported.document.capabilities.filter((capability) => capability.exported),
          ...imported.document.integrations,
        ].map((declaration) => declaration.name),
      );
      for (const item of declaration.items) {
        if (!exported.has(item.imported)) {
          diagnostics.push(errorDiagnostic(
            "MYL4022",
            `Imported name \`${item.imported}\` is not exported by \`${imported.canonicalPath}\`.`,
            item.span,
          ));
        }
      }
    }
    loading.delete(canonicalPath);
    return loaded;
  };

  const entry = await load(requestedEntry);
  if (!entry || !entryCanonical) {
    return {
      entry: emptyDocument(entryCanonical ?? normalizeRelative(root, requestedEntry), languageVersion),
      documents: new Map([...modules].map(([name, module]) => [name, module.document])),
      graph: emptyGraph(entryCanonical ?? normalizeRelative(root, requestedEntry)),
      diagnostics: sortProjectDiagnostics(diagnostics),
    };
  }
  if (entry.document.moduleKind !== "app") {
    diagnostics.push(errorDiagnostic(
      "MYL4027",
      `Configured entry \`${entry.canonicalPath}\` must have an \`app\` root.`,
      entry.document.span,
    ));
  }

  diagnostics.push(...findCycleDiagnostics(modules));
  const graph = createGraph(entry.canonicalPath, modules);
  const identity = graphIdentity(graph);
  for (const module of modules.values()) module.document.project = identity;
  await verifySourcesUnchanged(new Map([...modules].filter(([name]) => !sources?.has(name))), diagnostics);

  return {
    entry: entry.document,
    documents: new Map([...modules].map(([name, module]) => [name, module.document])),
    graph,
    diagnostics: sortProjectDiagnostics(diagnostics),
  };
}

export function graphIdentity(graph: ProjectGraph): ProjectSourceIdentity {
  return {
    entryFile: graph.entry,
    sourceGraphHash: graph.hash,
    sources: graph.modules.map(({ path: modulePath, sourceHash }) => ({ path: modulePath, sourceHash })),
  };
}

function validateImportSyntax(declaration: ImportDeclaration, diagnostics: Diagnostic[]): void {
  if (!isPortableSpecifier(declaration.specifier)) {
    diagnostics.push(errorDiagnostic(
      "MYL4020",
      `Import specifier \`${declaration.specifier}\` must be a relative path ending in \`.myl\`.`,
      declaration.specifierSpan,
    ));
  }
}

function isPortableSpecifier(specifier: string): boolean {
  return (specifier.startsWith("./") || specifier.startsWith("../"))
    && specifier.endsWith(".myl")
    && !specifier.includes("\\")
    && !path.posix.isAbsolute(specifier);
}

function validateLocalDeclarations(document: MyelinDocument, diagnostics: Diagnostic[]): void {
  const declarations = new Set<string>();
  const exports = new Set<string>();
  for (const component of document.components) {
    if (declarations.has(component.name) || (component.exported && exports.has(component.name))) {
      diagnostics.push(errorDiagnostic(
        "MYL4001",
        `Duplicate component declaration or export \`${component.name}\`.`,
        component.span,
      ));
    }
    declarations.add(component.name);
    if (component.exported) exports.add(component.name);
    if (component.exported && document.moduleKind !== "module") {
      diagnostics.push(errorDiagnostic(
        "MYL4027",
        "Application entries cannot export components.",
        component.span,
      ));
    }
  }
  for (const capability of document.capabilities) {
    if (declarations.has(capability.name) || (capability.exported && exports.has(capability.name))) {
      diagnostics.push(errorDiagnostic(
        "MYL5001",
        `Duplicate component or capability declaration/export \`${capability.name}\`.`,
        capability.span,
      ));
    }
    declarations.add(capability.name);
    if (capability.exported) exports.add(capability.name);
    if (capability.exported && document.moduleKind !== "module") {
      diagnostics.push(errorDiagnostic("MYL5001", "Application entries cannot export capability contracts.", capability.span));
    }
  }
  for (const integration of document.integrations) {
    if (declarations.has(integration.name) || exports.has(integration.name)) {
      diagnostics.push(errorDiagnostic(
        "MYL6016",
        `Duplicate component, capability, or integration declaration/export \`${integration.name}\`.`,
        integration.span,
      ));
    }
    declarations.add(integration.name);
    if (document.moduleKind === "module") exports.add(integration.name);
  }
}

async function canonicalProjectPath(
  absolutePath: string,
  projectRoot: string,
  diagnostics: Diagnostic[],
  span?: ImportDeclaration["specifierSpan"],
): Promise<string | undefined> {
  const resolved = path.resolve(absolutePath);
  if (!isWithin(projectRoot, resolved)) {
    diagnostics.push(errorDiagnostic("MYL4025", "Import escapes the configured project boundary.", span));
    return undefined;
  }
  try {
    await assertExactCase(resolved, projectRoot);
    const target = await realpath(resolved);
    if (!isWithin(projectRoot, target)) {
      diagnostics.push(errorDiagnostic("MYL4025", "Import traverses a symlink outside the project boundary.", span));
      return undefined;
    }
    return normalizeRelative(projectRoot, target);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return normalizeRelative(projectRoot, resolved);
    diagnostics.push(errorDiagnostic(
      code === "MYELIN_CASE" ? "MYL4026" : "MYL4021",
      code === "MYELIN_CASE"
        ? `Import path does not match the exact filesystem case: \`${normalizeRelative(projectRoot, resolved)}\`.`
        : `Unable to resolve module \`${normalizeRelative(projectRoot, resolved)}\`.`,
      span,
    ));
    return undefined;
  }
}

async function assertExactCase(absolutePath: string, projectRoot: string): Promise<void> {
  const relative = path.relative(projectRoot, absolutePath);
  let current = projectRoot;
  for (const segment of relative.split(path.sep)) {
    const entries = await readdir(current);
    if (!entries.includes(segment)) {
      const error = new Error("Filesystem path mismatch") as NodeJS.ErrnoException;
      error.code = entries.some((entry) => entry.toLowerCase() === segment.toLowerCase())
        ? "MYELIN_CASE"
        : "ENOENT";
      throw error;
    }
    current = path.join(current, segment);
  }
}

function findCycleDiagnostics(modules: Map<string, LoadedModule>): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const visited = new Set<string>();
  const active: string[] = [];
  const activeSet = new Set<string>();
  const reported = new Set<string>();
  const visit = (modulePath: string): void => {
    if (activeSet.has(modulePath)) {
      const start = active.indexOf(modulePath);
      const cycle = [...active.slice(start), modulePath];
      const ring = cycle.slice(0, -1);
      const smallest = [...ring].sort(compareBytes)[0]!;
      const offset = ring.indexOf(smallest);
      const canonical = [...ring.slice(offset), ...ring.slice(0, offset), smallest];
      const key = canonical.join(" -> ");
      if (!reported.has(key)) {
        reported.add(key);
        diagnostics.push(errorDiagnostic("MYL4024", `Module import cycle: ${key}.`));
      }
      return;
    }
    if (visited.has(modulePath)) return;
    visited.add(modulePath);
    active.push(modulePath);
    activeSet.add(modulePath);
    const dependencies = modules.get(modulePath)?.imports.map((edge) => edge.resolvedPath).sort(compareBytes) ?? [];
    for (const dependency of dependencies) visit(dependency);
    active.pop();
    activeSet.delete(modulePath);
  };
  for (const modulePath of [...modules.keys()].sort(compareBytes)) visit(modulePath);
  return diagnostics;
}

function createGraph(entry: string, loaded: Map<string, LoadedModule>): ProjectGraph {
  const modules: ProjectModuleRecord[] = [...loaded.values()]
    .map((module) => ({
      path: module.canonicalPath,
      sourceHash: hashSource(module.source),
      imports: [...module.imports]
        .map((edge) => ({
          ...edge,
          names: [...edge.names].sort((left, right) =>
            compareBytes(left.imported, right.imported) || compareBytes(left.local, right.local)),
        }))
        .sort((left, right) =>
          compareBytes(left.resolvedPath, right.resolvedPath) || compareBytes(left.specifier, right.specifier)),
    }))
    .sort((left, right) => compareBytes(left.path, right.path));
  const canonical = { entry, modules };
  return {
    ...canonical,
    order: topologicalOrder(modules),
    hash: hashValue(canonical),
  };
}

function topologicalOrder(modules: ProjectModuleRecord[]): string[] {
  const dependencies = new Map(modules.map((module) => [
    module.path,
    new Set(module.imports.map((edge) => edge.resolvedPath)),
  ]));
  const importers = new Map<string, Set<string>>();
  for (const module of modules) {
    for (const dependency of dependencies.get(module.path) ?? []) {
      const entries = importers.get(dependency) ?? new Set<string>();
      entries.add(module.path);
      importers.set(dependency, entries);
    }
  }
  const ready = modules
    .filter((module) => dependencies.get(module.path)?.size === 0)
    .map((module) => module.path)
    .sort(compareBytes);
  const order: string[] = [];
  while (ready.length > 0) {
    const current = ready.shift()!;
    order.push(current);
    for (const importer of [...(importers.get(current) ?? [])].sort(compareBytes)) {
      const remaining = dependencies.get(importer)!;
      remaining.delete(current);
      if (remaining.size === 0) {
        ready.push(importer);
        ready.sort(compareBytes);
      }
    }
  }
  return order;
}

async function verifySourcesUnchanged(
  modules: Map<string, LoadedModule>,
  diagnostics: Diagnostic[],
): Promise<void> {
  for (const module of modules.values()) {
    const current = await readFile(module.absolutePath, "utf8");
    if (hashSource(current) !== hashSource(module.source)) {
      diagnostics.push(errorDiagnostic(
        "MYL4026",
        `Module \`${module.canonicalPath}\` changed while the project graph was being built.`,
        module.document.span,
      ));
    }
  }
}

export function sortProjectDiagnostics(diagnostics: Diagnostic[]): Diagnostic[] {
  return [...diagnostics].sort((left, right) =>
    compareBytes(left.span?.start.file ?? "", right.span?.start.file ?? "")
    || (left.span?.start.offset ?? -1) - (right.span?.start.offset ?? -1)
    || compareBytes(left.severity, right.severity)
    || compareBytes(left.code, right.code)
    || compareBytes(left.message, right.message));
}

function compareBytes(left: string, right: string): number {
  return Buffer.from(left).compare(Buffer.from(right));
}

function isWithin(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative));
}

function normalizeRelative(root: string, absolutePath: string): string {
  return path.relative(root, absolutePath).split(path.sep).join("/");
}

function emptyGraph(entry: string): ProjectGraph {
  const canonical = { entry, modules: [] };
  return { ...canonical, order: [], hash: hashValue(canonical) };
}

function emptyDocument(sourceFile: string, languageVersion: LanguageVersion): MyelinDocument {
  const point = { file: sourceFile, line: 1, column: 1, offset: 0 };
  return {
    kind: "MyelinDocument",
    version: languageVersion === "0.8" ? 8 : languageVersion === "0.7" ? 7 : languageVersion === "0.6" ? 6 : languageVersion === "0.5" ? 5 : languageVersion === "0.4" ? 4 : languageVersion === "0.3" ? 3 : 2,
    languageVersion,
    moduleKind: "app",
    name: "",
    sourceFile,
    sourceHash: hashSource(""),
    imports: [],
    integrations: [],
    presentationAttachments: [],
    capabilities: [],
    capabilityRequirements: [],
    components: [],
    softIntents: [],
    structure: [],
    information: [],
    state: [],
    derived: [],
    actions: [],
    invariants: [],
    rules: [],
    responsive: [],
    designTokens: [],
    span: { start: point, end: point },
  };
}
