import {
  validateProject,
  clipboardPairs,
  findMyelinConstruct,
  formatMyelin,
  getTargetConfigs,
  loadProject,
  loadIntentIndex,
  createIntentDependencyGraph,
  createIntentInventory,
  inspectResolution,
  MYELIN_CONSTRUCTS,
  parseMyelin,
  sortProjectDiagnostics,
  resolutionDigest,
  typeName,
  validateDocument,
  validateIntegrationBindings,
  validateProductOperations,
  type Diagnostic as MyelinDiagnostic,
  type Expression,
  type LanguageVersion,
  type MyelinConfig,
  type SourceSpan,
} from "myelin";
import {
  CompletionItemKind,
  DiagnosticSeverity,
  InsertTextFormat,
  MarkupKind,
  type CompletionItem,
  type CodeLens,
  type Diagnostic,
  type Hover,
  type Location,
  type Position,
  type Range,
  type TextEdit,
  type WorkspaceEdit,
} from "vscode-languageserver";
import { TextDocument } from "vscode-languageserver-textdocument";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";

export function getDiagnostics(document: TextDocument, languageVersion: LanguageVersion = "0.1"): Diagnostic[] {
  const parsed = parseMyelin(document.getText(), uriToFile(document.uri), languageVersion);
  const diagnostics = [...parsed.diagnostics];
  if (parsed.document) {
    diagnostics.push(...validateDocument(parsed.document, { allowUnresolved: true, languageVersion }).diagnostics);
  }
  return diagnostics.map(toLspDiagnostic);
}

export async function getProjectDiagnostics(
  entryFile: string,
  projectRoot: string,
  languageVersion: LanguageVersion = "0.3",
  config?: MyelinConfig,
  sources?: ReadonlyMap<string, string>,
): Promise<Map<string, Diagnostic[]>> {
  const project = await loadProject(entryFile, projectRoot, languageVersion, sources);
  const index = languageVersion === "0.5" && config ? await loadIntentIndex(config, projectRoot, sources) : undefined;
  const diagnostics = sortProjectDiagnostics([
    ...index?.diagnostics ?? [],
    ...project.diagnostics,
    ...[...project.documents.values()].flatMap((document) =>
      validateDocument(document, { allowUnresolved: true, languageVersion }).diagnostics),
    ...validateProject(project).diagnostics,
    ...(["0.6", "0.7", "0.8"].includes(languageVersion) ? validateProductOperations(project) : []),
    ...(config && ["0.6", "0.7", "0.8"].includes(languageVersion)
      ? getTargetConfigs(config).flatMap((target) =>
        validateIntegrationBindings(project, config, target).diagnostics)
      : []),
  ]);
  const byFile = new Map<string, Diagnostic[]>();
  for (const diagnostic of diagnostics) {
    const file = diagnostic.span?.start.file ?? project.graph.entry;
    const entries = byFile.get(file) ?? [];
    entries.push(toLspDiagnostic(diagnostic));
    byFile.set(file, entries);
  }

  return byFile;
}

export async function getResolutionCodeLenses(
  entryFile: string,
  projectRoot: string,
  config: MyelinConfig,
): Promise<CodeLens[]> {
  if (config.languageVersion !== "0.5" || config.resolution.artifactVersion !== 2 || !config.resolution.projectId) return [];
  const project = await loadProject(entryFile, projectRoot, "0.5");
  const intents = createIntentInventory(project, config.resolution.projectId);
  const graph = createIntentDependencyGraph(intents, config.resolution.dependencies);
  const directory = config.resolution.lockDirectory ?? ".myelin";
  const entryKey = resolutionDigest("entry", {
    projectId: config.resolution.projectId,
    entry: project.graph.entry,
  }).slice("sha256:".length);
  const proposal = path.join(directory, "resolutions", entryKey, "proposal.json");
  const inspection = await inspectResolution(entryFile, config, projectRoot, proposal);
  const authorization = inspection.authorization;
  const trustStatus = authorization
    ? authorization.disposition === "authorized"
      ? `producer verified · ${authorization.quorum.classification} quorum satisfied · exact input buildable`
      : `trust rejected · ${authorization.quorum.classification} quorum ${authorization.quorum.satisfied ? "satisfied" : "missing"}`
    : "producer/approval trust missing";
  return intents.map((intent) => {
    const source = project.entry.softIntents.find((candidate) =>
      candidate.authoredId === intent.intentKey.authoredId)!;
    const dependencies = graph.dependencies.get(intent.intentKey.authoredId) ?? [];
    return {
      range: spanToRange(source.idSpan ?? source.span),
      command: {
        title: `Resolution v2: ${intent.schema} · ${dependencies.length ? `depends on ${dependencies.join(", ")}` : "independent"} · ${trustStatus}`,
        command: "myelin.showResolutionStatus",
        arguments: [{
          intentKey: intent.intentKey,
          schema: intent.schema,
          intentDigest: intent.intentDigest,
          dependencies,
          authorization,
          approval: inspection.stages.approved ? "approved-current" : "missing-or-rejected",
        }],
      },
    };
  });
}

export async function getProjectCompletions(
    document: TextDocument,
    position: Position,
    entryFile: string,
    projectRoot: string,
    languageVersion: LanguageVersion = "0.4",
    config?: MyelinConfig,
    sources?: ReadonlyMap<string, string>,
  ): Promise<CompletionItem[]> {
    const project = await loadProject(entryFile, projectRoot, languageVersion, sources);
    const local = getCompletions(document, position, languageVersion);
    const projectSymbols = [...project.documents.entries()].flatMap(([modulePath, source]) => [
      ...source.capabilities.filter((capability) => capability.exported || source === project.entry).map((capability) => ({
        label: capability.name,
        kind: CompletionItemKind.Interface,
        detail: `${capability.effectClass} capability from ${modulePath}`,
        documentation: { kind: MarkupKind.Markdown, value: capabilityContractMarkdown(capability) },
        insertText: capability.name,
        insertTextFormat: InsertTextFormat.PlainText,
      })),
      ...source.integrations.map((integration) => ({
        label: integration.name,
        kind: CompletionItemKind.Interface,
        detail: `${integration.effectClass} integration from ${modulePath}`,
        documentation: { kind: MarkupKind.Markdown, value: integrationContractMarkdown(integration) },
        insertText: integration.name,
        insertTextFormat: InsertTextFormat.PlainText,
      })),
      ...source.components.filter((component) => component.exported || source === project.entry).map((component) => ({
        label: component.name,
        kind: CompletionItemKind.Class,
        detail: `Component from ${modulePath}`,
        documentation: { kind: MarkupKind.Markdown, value: componentContractMarkdown(component) },
        insertText: component.name,
        insertTextFormat: InsertTextFormat.PlainText,
      })),
    ]);
    const linePrefix = document.getText({
      start: { line: position.line, character: 0 },
      end: position,
    });
    const contextual: CompletionItem[] = [];
    if (["0.6", "0.7", "0.8"].includes(languageVersion) && /requires\s+authority\s+\S*$/u.test(linePrefix)) {
      const effectClass = parseMyelin(document.getText(), uriToFile(document.uri), languageVersion).document?.integrations
        .find((integration) =>
          integration.span.start.offset <= document.offsetAt(position)
          && document.offsetAt(position) <= integration.span.end.offset)?.effectClass;
      for (const [profile, declaration] of Object.entries(config?.integrations?.authorityProfiles ?? {})) {
        if (effectClass && declaration.effectClass !== effectClass) continue;
        contextual.push({
          label: profile,
          kind: CompletionItemKind.Value,
          detail: `${declaration.effectClass} authority profile from trusted project configuration`,
          documentation: {
            kind: MarkupKind.Markdown,
            value: `Product name first: **${profile}** authorizes this integration role.\n\nConfigured permission fields: ${permissionNames(declaration.permissions)}. Values remain in trusted project configuration. This completion does not broaden or create a grant.`,
          },
          insertText: profile,
          insertTextFormat: InsertTextFormat.PlainText,
        });
      }
    }
    if (["0.6", "0.7", "0.8"].includes(languageVersion) && /\bafter\s+\w+\s+phase\s+\S*$/u.test(linePrefix)) {
      for (const phase of productPhaseTargets(project)) contextual.push({
        label: phase,
        kind: CompletionItemKind.EnumMember,
        detail: "Existing reachable product-operation phase",
        insertText: phase,
        insertTextFormat: InsertTextFormat.PlainText,
      });
    }
    return dedupeCompletions([...contextual, ...local, ...projectSymbols]);
}

export async function getProjectHover(
  document: TextDocument,
  position: Position,
  entryFile: string,
  projectRoot: string,
  languageVersion: LanguageVersion = "0.4",
  config?: MyelinConfig,
  sources?: ReadonlyMap<string, string>,
): Promise<Hover | null> {
  const token = tokenTextAt(document, position);
  const range = tokenRangeAt(document, position);
  if (!token || !range) return null;
  const project = await loadProject(entryFile, projectRoot, languageVersion, sources);
  for (const source of project.documents.values()) {
    const information = [
      ...source.information,
      ...source.components.flatMap((component) => component.information),
    ].find((candidate) => candidate.name === token);
    if (information) return {
      range,
      contents: {
        kind: MarkupKind.Markdown,
        value: information.kind === "status"
          ? `**Product status \`${information.name}\`** — closed cases: ${information.cases.map((entry) => `\`${entry.name}\``).join(", ")}.\n\n**Strict lowering:** string state with checker-owned nominal cases and exhaustive boundary checks.`
          : `**Product ${information.category} \`${information.name}\`**\n\n**Strict lowering:** ${information.category === "derived" ? "read-only pure derived expression" : "typed mutable state with the existing owner lifecycle"}.`,
      },
    };
    const statusCase = [
      ...source.information,
      ...source.components.flatMap((component) => component.information),
    ].flatMap((candidate) => candidate.kind === "status" ? candidate.cases.map((entry) => ({ status: candidate, entry })) : [])
      .find(({ entry }) => entry.name === token);
    if (statusCase) return {
      range,
      contents: {
        kind: MarkupKind.Markdown,
        value: `**${statusCase.status.statusType}.${statusCase.entry.name}** — product-visible closed status case.\n\n**Strict lowering:** canonical string \`${statusCase.entry.canonicalValue}\`; values outside the declared case table are rejected.`,
      },
    };
    const integration = source.integrations.find((candidate) => candidate.name === token);
    if (integration) return {
      range,
      contents: {
        kind: MarkupKind.Markdown,
        value: [
          integrationContractMarkdown(integration),
          trustedIntegrationMarkdown(config?.integrations?.bindings?.[integration.name]),
        ].filter(Boolean).join("\n\n"),
      },
    };
    const operation = source.integrations.flatMap((candidate) =>
      candidate.operations.map((entry) => ({ integration: candidate, entry })))
      .find(({ entry }) => entry.name === token);
    if (operation) return {
      range,
      contents: {
        kind: MarkupKind.Markdown,
        value: `**${operation.entry.verb} ${operation.entry.name}** via \`${operation.integration.name}\`.\n\n**Strict lowering:** capability effect \`${operation.integration.name}.${operation.entry.name}\`; failures ${operation.entry.failures.map((entry) => `\`${entry.name}\``).join(", ") || "none"}; retry ${operation.entry.safeToRetry ? "permitted only when explicitly bounded" : "not permitted"}.`,
      },
    };
  }
  const profile = config?.integrations?.authorityProfiles?.[token];
  if (profile) return {
    range,
    contents: {
      kind: MarkupKind.Markdown,
      value: `**Authority profile \`${token}\`** — trusted ${profile.effectClass} setup.\n\n**Configured permission fields:** ${permissionNames(profile.permissions)}. Values remain private to trusted project configuration. Product source can reference this name but cannot define, widen, or mutate it.`,
    },
  };
  return getHover(document, position, languageVersion);
}

export async function getDefinition(
    document: TextDocument,
    position: Position,
    entryFile: string,
    projectRoot: string,
    languageVersion: LanguageVersion = "0.4",
    sources?: ReadonlyMap<string, string>,
  ): Promise<Location[]> {
    const token = tokenTextAt(document, position);
    if (!token) return [];
    if (languageVersion === "0.5") {
      const current = parseMyelin(document.getText(), uriToFile(document.uri), languageVersion).document;
      const intent = current?.softIntents.find((intent) => intent.authoredId === token && intent.idSpan
        && intent.idSpan.start.offset <= document.offsetAt(position) && document.offsetAt(position) <= intent.idSpan.end.offset);
      if (intent?.idSpan) return [{ uri: document.uri, range: spanToRange(intent.idSpan) }];
    }
    const clipboard = await clipboardLocations(document, position, languageVersion);
    if (clipboard) return clipboard.definitions;
    const motion = await motionStatusLocations(document, position, languageVersion);
    if (motion) return motion.definitions;
    const responsive = await responsiveLocations(document, position, languageVersion);
    if (responsive) return responsive.definitions;
    const project = await loadProject(entryFile, projectRoot, languageVersion, sources);
    const currentFile = path.relative(projectRoot, uriToFile(document.uri)).replaceAll(path.sep, "/");
    const current = project.documents.get(currentFile);
    const imported = current?.imports.flatMap((declaration) => declaration.items)
      .find((item) => item.local === token);
    const declarationName = imported?.imported ?? token;
    const declaration = [...project.documents.entries()].flatMap(([modulePath, source]) => [
      ...source.capabilities.filter((capability) => capability.name === declarationName).map((capability) => ({ modulePath, span: capability.span })),
      ...source.integrations.filter((integration) => integration.name === declarationName).map((integration) => ({ modulePath, span: integration.span })),
      ...source.integrations.flatMap((integration) => integration.operations
        .filter((operation) => operation.name === declarationName)
        .map((operation) => ({ modulePath, span: operation.nameSpan }))),
      ...source.information.filter((information) => information.name === declarationName).map((information) => ({ modulePath, span: information.span })),
      ...source.information.flatMap((information) => information.kind === "status"
        ? information.cases.filter((entry) => entry.name === declarationName).map((entry) => ({ modulePath, span: entry.span }))
        : []),
      ...source.actions.filter((action) => action.name === declarationName).map((action) => ({ modulePath, span: action.span })),
      ...source.components.filter((component) => component.name === declarationName).map((component) => ({ modulePath, span: component.span })),
      ...source.components.flatMap((component) => [
        ...component.information.filter((information) => information.name === declarationName).map((information) => ({ modulePath, span: information.span })),
        ...component.actions.filter((action) => action.name === declarationName).map((action) => ({ modulePath, span: action.span })),
      ]),
    ]);
    return Promise.all(declaration.map(({ modulePath, span }) =>
      spanLocationForToken(projectRoot, modulePath, span, declarationName, document)));
}

export async function getReferences(
    document: TextDocument,
    position: Position,
    entryFile: string,
    projectRoot: string,
    languageVersion: LanguageVersion = "0.4",
    sources?: ReadonlyMap<string, string>,
  ): Promise<Location[]> {
    const clipboard = await clipboardLocations(document, position, languageVersion);
    if (clipboard) return clipboard.references;
    const motion = await motionStatusLocations(document, position, languageVersion);
    if (motion) return motion.references;
    const responsive = await responsiveLocations(document, position, languageVersion);
    if (responsive) return responsive.references;
    const definitions = await getDefinition(document, position, entryFile, projectRoot, languageVersion, sources);
    const token = tokenTextAt(document, position);
    if (!token) return definitions;
    const project = await loadProject(entryFile, projectRoot, languageVersion, sources);
    const locations = [...definitions];
    for (const [modulePath, source] of project.documents) {
      for (const declaration of source.imports) {
        for (const item of declaration.items) {
          if (item.imported === token || item.local === token) locations.push(spanLocation(projectRoot, modulePath, item.span));
        }
      }
      for (const requirement of [
        ...source.capabilityRequirements,
        ...source.components.flatMap((component) => component.capabilityRequirements),
      ]) {
        if (requirement.contract === token) locations.push(spanLocation(projectRoot, modulePath, requirement.span));
        if (requirement.alias === token) locations.push(spanLocation(projectRoot, modulePath, requirement.span));
      }
      for (const integration of source.integrations) {
        if (integration.name === token) locations.push(spanLocation(projectRoot, modulePath, integration.nameSpan));
        if (integration.authorityProfile === token) locations.push(spanLocation(projectRoot, modulePath, integration.authoritySpan));
        for (const operation of integration.operations) {
          if (operation.name === token) locations.push(spanLocation(projectRoot, modulePath, operation.nameSpan));
        }
      }
      for (const information of [
        ...source.information,
        ...source.components.flatMap((component) => component.information),
      ]) {
        if (information.name === token) locations.push(spanLocation(projectRoot, modulePath, information.span));
        if (information.kind === "status") {
          for (const entry of information.cases) if (entry.name === token) {
            locations.push(spanLocation(projectRoot, modulePath, entry.span));
          }
        }
      }
      for (const action of [
        ...source.actions,
        ...source.components.flatMap((component) => component.actions),
      ]) {
        if (action.name === token) locations.push(spanLocation(projectRoot, modulePath, action.span));
        for (const step of flattenSteps(action.steps)) {
          if ((step.kind === "set" || step.kind === "toggle") && step.state === token) {
            locations.push(spanLocation(projectRoot, modulePath, step.span));
          }
          if (step.kind !== "await" || !step.product) continue;
          if (step.product.integration === token) locations.push(spanLocation(projectRoot, modulePath, step.product.integrationSpan));
          if (step.product.operation === token) locations.push(spanLocation(projectRoot, modulePath, step.product.operationSpan));
        }
        for (const expression of documentExpressions(source)) {
          for (const span of expressionReferences(expression, token)) {
            locations.push(spanLocation(projectRoot, modulePath, span));
          }
        }
        for (const node of flattenStructure(source.structure)) {
          if (node.nodeKind === "use") {
            for (const supply of node.capabilities) {
              if (supply.requirement === token || supply.capability === token) {
                locations.push(spanLocation(projectRoot, modulePath, supply.span));
              }
            }
          }
        }
      }
      for (const { span } of structuralActionReferences(source.structure, token)) {
        locations.push(spanLocation(projectRoot, modulePath, span));
      }
      const rules = [
        ...source.rules,
        ...source.components.flatMap((component) => component.rules),
      ];
      for (const span of [...productRuleTargets(rules, token, "action"), ...productRuleTargets(rules, token, "phase")]) {
        locations.push(spanLocation(projectRoot, modulePath, span));
      }
    }
    return dedupeLocations(await Promise.all(locations.map((location) =>
      narrowLocationToToken(location, token, document))));
}

export async function getRenameEdits(
  document: TextDocument,
  position: Position,
  newName: string,
  entryFile: string,
  projectRoot: string,
  languageVersion: LanguageVersion = "0.4",
  sources?: ReadonlyMap<string, string>,
): Promise<WorkspaceEdit | null> {
  const clipboard = await clipboardLocations(document, position, languageVersion);
  if (!(clipboard ? /^[A-Za-z_][A-Za-z0-9_-]*$/u : /^[A-Za-z_][A-Za-z0-9_]*$/u).test(newName)) return null;
  const token = tokenTextAt(document, position);
  if (!token || token === newName || findMyelinConstruct(token)) return null;
  const definitions = await getDefinition(document, position, entryFile, projectRoot, languageVersion, sources);
  if (definitions.length !== 1) return null;
  if (definitions[0]!.uri !== document.uri) return null;
  const references = await getReferences(document, position, entryFile, projectRoot, languageVersion, sources);
  if (!references.length) return null;
  if (references.some((reference) => reference.uri !== definitions[0]!.uri)) return null;
  return {
    changes: Object.fromEntries([...new Set(references.map((location) => location.uri))].map((uri) => [
      uri,
      references.filter((location) => location.uri === uri).map((location) => ({ range: location.range, newText: newName })),
    ])),
  };
}

async function clipboardLocations(
  document: TextDocument, position: Position, languageVersion: LanguageVersion,
): Promise<{ definitions: Location[]; references: Location[] } | undefined> {
  if (languageVersion !== "0.7" && languageVersion !== "0.8") return undefined;
  const token = tokenTextAt(document, position);
  const current = parseMyelin(document.getText(), uriToFile(document.uri), languageVersion).document;
  if (!token || !current) return undefined;
  const offset = document.offsetAt(position);
  const location = (span: SourceSpan, skip: number) => narrowLocationToToken({
    uri: document.uri, range: { start: document.positionAt(span.start.offset + skip), end: spanToRange(span).end },
  }, token, document);
  const selected = (locations: Location[]) => locations.some(({ range }) => document.getText(range) === token
    && document.offsetAt(range.start) <= offset && offset <= document.offsetAt(range.end));
  const pairs = clipboardPairs(current);
  for (const { control, targets } of pairs) {
    const reference = control.element.properties.find((property) => property.name === "feedbackTarget");
    if (reference?.value !== token || reference.expression) continue;
    const definitions = await Promise.all(targets.map(({ element }) => location(element.span, element.kind.length)));
    const references = [...definitions, ...await Promise.all(pairs.filter((pair) =>
      pair.control.boundary === control.boundary).flatMap((pair) => pair.control.element.properties
        .filter((property) => property.name === "feedbackTarget" && property.value === token && !property.expression)
        .map((property) => location(property.span, property.name.length))))];
    if (selected(references)) return { definitions, references: dedupeLocations(references) };
  }
  for (const owner of new Set(pairs.map((pair) => pair.control.owner))) {
    const component = current.components.find((item) => item.name === owner);
    const scope = component ?? current;
    const action = scope.actions.find((item) => item.name === token);
    if (!action) continue;
    const definitions = [await location(action.span, "action".length)];
    const references = [...definitions,
      ...await Promise.all(structuralActionReferences(scope.structure, token).map(({ span, skip }) => location(span, skip))),
      ...await Promise.all(productRuleTargets(scope.rules, token, "action").map((span) => location(span, 0)))];
    if (selected(references)) return { definitions, references: dedupeLocations(references) };
  }
  return undefined;
}

function structuralActionReferences(nodes: import("myelin").StructuralNode[], token: string): Array<{ span: SourceSpan; skip: number }> {
  return flattenStructure(nodes).flatMap((node) => {
    if (node.nodeKind === "element") return node.properties
      .filter((property) => property.name === "action" && property.value === token)
      .map((property) => ({ span: property.span, skip: property.name.length }));
    if (node.nodeKind === "use") return node.handlers.filter((handler) => handler.action === token)
      .map((handler) => ({ span: handler.span, skip: ("on " + handler.event + " action").length }));
    return [];
  });
}

function productRuleTargets(
  rules: import("myelin").ProductRuleDeclaration[], token: string, namespace: "action" | "phase",
): SourceSpan[] {
  return rules.flatMap((rule) => rule[namespace] === token && rule.targetSpan ? [rule.targetSpan] : []);
}

async function motionStatusLocations(
  document: TextDocument,
  position: Position,
  languageVersion: LanguageVersion,
): Promise<{ definitions: Location[]; references: Location[] } | undefined> {
  if (languageVersion !== "0.7" && languageVersion !== "0.8") return undefined;
  const token = tokenTextAt(document, position);
  if (!token) return undefined;
  const current = parseMyelin(document.getText(), uriToFile(document.uri), languageVersion).document;
  if (!current) return undefined;
  const offset = document.offsetAt(position);
  const identifierLocation = async (span: SourceSpan, keywordLength: number): Promise<Location> =>
    narrowLocationToToken({
      uri: document.uri,
      range: { start: document.positionAt(span.start.offset + keywordLength), end: spanToRange(span).end },
    }, token, document);
  for (const owner of flattenStructure(current.structure, true)) {
    if (owner.nodeKind !== "element" || owner.kind !== "screen"
      || !owner.properties.some((property) => property.name === "motion" && property.value === "user-pause")) continue;
    const elements = flattenStructure(owner.children, true).filter((node) => node.nodeKind === "element");
    const properties = elements.flatMap((node) => node.kind === "button"
      && node.properties.some((property) => property.name === "motionControl" && property.value === true)
      ? node.properties.filter((property) => property.name === "motionStatus" && !property.expression && property.value === token)
      : []);
    if (!properties.length) continue;
    const definitions = await Promise.all(elements.filter((node) => node.id === token)
      .map((node) => identifierLocation(node.span, node.kind.length)));
    const references = [...definitions, ...await Promise.all(properties.map((property) =>
      identifierLocation(property.span, property.name.length)))];
    if (references.some(({ range }) => document.getText(range) === token
      && document.offsetAt(range.start) <= offset && offset <= document.offsetAt(range.end))) {
      return { definitions, references };
    }
  }
  return undefined;
}

async function responsiveLocations(document: TextDocument, position: Position, version: LanguageVersion):
Promise<{ definitions: Location[]; references: Location[] } | undefined> {
  if (version !== "0.8") return undefined;
  const parsed = parseMyelin(document.getText(), uriToFile(document.uri), version).document;
  const token = tokenTextAt(document, position);
  if (!parsed || !token) return undefined;
  const offset = document.offsetAt(position);
  const owner = parsed.components.find((component) => component.span.start.offset <= offset && offset <= component.span.end.offset) ?? parsed;
  const targets = flattenStructure(owner.structure, true).filter((node) => node.nodeKind === "element" && node.id === token);
  const rules = (owner.responsive ?? []).flatMap((breakpoint) => breakpoint.rules).filter((rule) => rule.element === token);
  if (!rules.length) return undefined;
  const location = async (span: SourceSpan, keyword: string) => narrowLocationToToken({
    uri: document.uri, range: { start: document.positionAt(span.start.offset + keyword.length), end: spanToRange(span).end },
  }, token, document);
  const definitions = await Promise.all(targets.map((node) => location(node.span, node.nodeKind === "element" ? node.kind : "")));
  const references = [...definitions, ...await Promise.all(rules.map((rule) => location(rule.span, rule.operation)))];
  return references.some(({ range }) => document.offsetAt(range.start) <= offset && offset <= document.offsetAt(range.end))
    ? { definitions, references } : undefined;
}

export function getCompletions(
  document?: TextDocument,
  position?: Position,
  languageVersion: LanguageVersion = "0.1",
): CompletionItem[] {
  const productConstructs = new Set([
    "information", "remembered", "temporary", "status", "integration", "requires authority", "safe to retry",
    "load", "keep only newest", "keep each by", "while waiting", "stop after", "retry up to",
    "rules", "cannot", "after phase", "reveal", "transition", "motion", "motionControl",
  ]);
  const presentationConstructs = new Set([
    "motionStatus", "motionFollowLabel", "motionPausedLabel", "motionReducedLabel", "motionPausedReducedLabel",
    "feedback", "feedbackLabel", "feedbackDuration", "feedbackTarget", "feedbackPending", "feedbackSuccess", "feedbackFailure", "feedbackRecovery",
    "presentation", "attachment", "decorative-canvas", "viewport", "pointer", "time", "visibility",
    "data-saving", "initialize", "resize", "render", "pause", "resume",
    "destroy", "webgpu", "webgl", "css", "hidden", "resources", "limits", "fallback", "profile", "region",
    "typography", "variant",
  ]);
  const semanticDocumentConstructs = new Set([
    "ordered-list", "list-item", "description-list", "term", "description", "phrase", "label", "bold",
    "strong", "italic", "emphasis", "break", "symbol", "cue", "association", "focus", "staticHidden", "copy",
  ]);
  const shared = MYELIN_CONSTRUCTS.filter((construct) => {
    if (["layout", "columns", "density", "measure", "surface"].includes(construct.label)) return languageVersion === "0.8";
    if (languageVersion === "0.8" && presentationConstructs.has(construct.label)) {
      return construct.label === "typography" || construct.label.startsWith("motion") || construct.label.startsWith("feedback");
    }
    if (construct.label === "id") return languageVersion === "0.5";
    if (presentationConstructs.has(construct.label)) return languageVersion === "0.7";
    if (productConstructs.has(construct.label)) return languageVersion === "0.6" || languageVersion === "0.7" || languageVersion === "0.8";
    if (semanticDocumentConstructs.has(construct.label)) return languageVersion === "0.6" || languageVersion === "0.7" || languageVersion === "0.8";
    return true;
  }).map((construct) => ({
    label: construct.label,
    kind: construct.snippet ? CompletionItemKind.Snippet : CompletionItemKind.Keyword,
    detail: construct.detail,
    documentation: { kind: MarkupKind.Markdown, value: construct.documentation },
    insertText: languageVersion === "0.8" && construct.label === "motion" ? 'motion "user-pause"'
      : languageVersion === "0.5" && (construct.label === "feel" || construct.label === "prefer")
      ? `${construct.snippet} id \${3:intent-name}` : construct.snippet ?? construct.label,
    insertTextFormat: construct.snippet ? InsertTextFormat.Snippet : InsertTextFormat.PlainText,
  }));
  if (!document || !position || (languageVersion !== "0.3" && languageVersion !== "0.4" && languageVersion !== "0.5" && languageVersion !== "0.6" && languageVersion !== "0.7" && languageVersion !== "0.8")) return shared;
  const parsed = parseMyelin(document.getText(), uriToFile(document.uri), languageVersion);
  if (!parsed.document) return shared;
  const localComponents = parsed.document.components.map((component) => ({
    label: component.name,
    kind: CompletionItemKind.Class,
    detail: "Local Myelin component",
    documentation: {
      kind: MarkupKind.Markdown,
      value: componentContractMarkdown(component),
    },
    insertText: component.name,
    insertTextFormat: InsertTextFormat.PlainText,
  }));
  const localCapabilities = parsed.document.capabilities.map((capability) => ({
    label: capability.name,
    kind: CompletionItemKind.Interface,
    detail: `${capability.effectClass} capability contract`,
    documentation: {
      kind: MarkupKind.Markdown,
      value: capabilityContractMarkdown(capability),
    },
    insertText: capability.name,
    insertTextFormat: InsertTextFormat.PlainText,
  }));
  const localIntegrations = parsed.document.integrations.map((integration) => ({
    label: integration.name,
    kind: CompletionItemKind.Interface,
    detail: `${integration.effectClass} integration`,
    documentation: {
      kind: MarkupKind.Markdown,
      value: integrationContractMarkdown(integration),
    },
    insertText: integration.name,
    insertTextFormat: InsertTextFormat.PlainText,
  }));
  const use = findUseAt(parsed.document.structure, document.offsetAt(position));
  if (!use) return [...shared, ...localComponents, ...localCapabilities, ...localIntegrations];
  const component = parsed.document.components.find((candidate) => candidate.name === use.component);
  if (!component) return [...shared, ...localComponents, ...localCapabilities, ...localIntegrations];
  const supplied = new Set(use.inputs.map((input) => input.name));
  const handled = new Set(use.handlers.map((handler) => handler.event));
  const filled = new Set(use.slots.map((slot) => slot.name));
  return [
    ...shared,
    ...localComponents,
    ...localCapabilities,
    ...localIntegrations,
    ...component.inputs.filter((input) => !supplied.has(input.name)).map((input) => ({
      label: input.name,
      kind: CompletionItemKind.Property,
      detail: `${input.defaultValue ? "Optional" : "Required"} input: ${typeName(input.valueType)}`,
      insertText: `input ${input.name} = \${1:value}`,
      insertTextFormat: InsertTextFormat.Snippet,
    })),
    ...component.events.filter((event) => !handled.has(event.name)).map((event) => ({
      label: event.name,
      kind: CompletionItemKind.Event,
      detail: `Event${event.payloadType ? `: ${typeName(event.payloadType)}` : ""}`,
      insertText: `on ${event.name} action \${1:handler}`,
      insertTextFormat: InsertTextFormat.Snippet,
    })),
    ...component.slots.filter((slot) => !filled.has(slot.name)).map((slot) => ({
      label: slot.name,
      kind: CompletionItemKind.Field,
      detail: `Slot: structure ${slot.cardinality}`,
      insertText: `slot ${slot.name}\n  \${1:content}`,
      insertTextFormat: InsertTextFormat.Snippet,
    })),
  ];
}

export function getHover(document: TextDocument, position: Position, languageVersion: LanguageVersion = "0.4"): Hover | null {
  const range = tokenRangeAt(document, position);
  if (!range) return null;
  if (languageVersion === "0.5") {
    const parsed = parseMyelin(document.getText(), uriToFile(document.uri), languageVersion);
    const intent = parsed.document?.softIntents.find((intent) => intent.authoredId === document.getText(range));
    if (intent) return {
      range,
      contents: { kind: MarkupKind.Markdown,       value: `**Authored intent \`${intent.authoredId}\`**\n\nResolution artifact v2; entry-application scope. Identity survives formatting, ordering and entry moves. Detached Ed25519 producer provenance, repository-pinned trust, independent approval roles/quorum, scope, revocation, exact input reconstruction, deterministic output inventories, and stage receipts are verified. Retained decisions still require fresh approval. Unsaved buffers are candidates only.` },
    };
  }
  const construct = findMyelinConstruct(document.getText(range));
  const productConstructs = new Set([
    "information", "remembered", "temporary", "status", "integration", "requires authority", "safe to retry",
    "load", "keep", "while", "stop", "retry", "rules", "cannot", "after",
    "reveal", "transition", "motion", "motionControl",
  ]);
  const semanticDocumentConstructs = new Set([
    "ordered-list", "list-item", "description-list", "term", "description", "phrase", "label", "bold",
    "strong", "italic", "emphasis", "break", "symbol", "cue", "association", "focus", "staticHidden", "copy",
  ]);
  const presentationConstructs = new Set(["typography", "variant", "feedback", "feedbackLabel", "feedbackDuration",
    "feedbackTarget", "feedbackPending", "feedbackSuccess", "feedbackFailure", "feedbackRecovery",
    "motionStatus", "motionFollowLabel", "motionPausedLabel", "motionReducedLabel", "motionPausedReducedLabel"]);
  if (
    construct
    && ((["layout", "columns", "density", "measure", "surface"].includes(construct.label) && languageVersion !== "0.8")
      || (construct.label === "variant" && languageVersion === "0.8")
      || (presentationConstructs.has(construct.label) && languageVersion !== "0.7" && languageVersion !== "0.8")
      || ((productConstructs.has(construct.label) || semanticDocumentConstructs.has(construct.label))
        && languageVersion !== "0.6" && languageVersion !== "0.7" && languageVersion !== "0.8"))
  ) return null;
  if (!construct) {
    const parsed = parseMyelin(document.getText(), uriToFile(document.uri), languageVersion);
    const component = parsed.document?.components.find((candidate) => candidate.name === document.getText(range));
    const capability = parsed.document?.capabilities.find((candidate) => candidate.name === document.getText(range));
    const integration = parsed.document?.integrations.find((candidate) => candidate.name === document.getText(range));
    if (!component && !capability && !integration) return null;
    return {
      range,
      contents: {
        kind: MarkupKind.Markdown,
        value: component
          ? componentContractMarkdown(component)
          : capability
            ? capabilityContractMarkdown(capability)
            : integrationContractMarkdown(integration!),
      },
    };
  }

  return {
    range,
    contents: {
      kind: MarkupKind.Markdown,
      value: `**${construct.label}** — ${construct.detail}\n\n${construct.documentation}`,
    },
  };
}

function integrationContractMarkdown(integration: import("myelin").IntegrationDeclaration): string {
  const operations = integration.operations.map((operation) =>
    `- \`${operation.verb} ${operation.name}\`: accepts \`${typeName(operation.inputType)}\`, returns \`${typeName(operation.resultType)}\``
    + ` — failures: ${operation.failures.map((failure) => `\`${failure.name}${failure.retryable ? " retryable" : ""}\``).join(", ")}`
    + (operation.safeToRetry ? " — safe to retry" : ""));
  return [
    `**integration ${integration.name}**`,
    `\n**Effect class:** \`${integration.effectClass}\``,
    `\n**Authority profile:** \`${integration.authorityProfile}\``,
    operations.length ? `\n**Operations**\n${operations.join("\n")}` : "",
    "\nThe authority profile, adapter, implementation, credential source, and final grant come only from trusted project configuration. No provider, URL, permission, retry, timeout, failure, storage namespace, or implementation is inferred.",
  ].join("\n");
}

function trustedIntegrationMarkdown(binding: import("myelin").IntegrationBindingConfig | undefined): string {
  if (!binding) return "\n**Trusted binding:** unavailable; checking fails closed.";
  return [
    "**Exact trusted lowering**",
    `- contract: \`${binding.contract.module}#${binding.contract.name}\` · \`${binding.contract.digest}\``,
    `- authority profile: \`${binding.authorityProfile}\``,
    `- adapter: \`${binding.adapter.id}@${binding.adapter.version}\``,
    `- operations: ${binding.grant.operations.map((operation) => `\`${operation}\``).join(", ") || "none"}`,
    `- configured permission fields: ${permissionNames(binding.grant.permissions)}`,
    "- implementation, integrity, credential references, and permission values remain private to trusted project configuration",
  ].join("\n");
}

function permissionNames(permissions: Record<string, unknown>): string {
  return Object.keys(permissions).sort().map((name) => `\`${name}\``).join(", ") || "none";
}

function capabilityContractMarkdown(capability: import("myelin").CapabilityDeclaration): string {
  const operations = capability.effects.map((effect) =>
    `- \`${effect.name}(input: ${typeName(effect.inputType)}): ${typeName(effect.successType)}\``
    + (effect.failures.length ? ` — failures: ${effect.failures.map((failure) => `\`${failure.name}\``).join(", ")}` : ""));
  return [
    `**capability ${capability.name}: ${capability.effectClass}**`,
    highRiskCapabilityNote(capability.effectClass),
    capability.permissions.length
      ? `\n**Requested authority**\n${capability.permissions.map((permission) =>
        `- \`${permission.name}${permission.value === undefined ? "" : ` ${JSON.stringify(permission.value)}`}\``).join("\n")}`
      : "",
    operations.length ? `\n**Operations**\n${operations.join("\n")}` : "",
    "\nImporting this contract does not grant or bind authority. Trusted project configuration must bind an exact contract digest and grant no broader authority.",
  ].join("\n");
}

function highRiskCapabilityNote(effectClass: import("myelin").EffectClass): string {
  switch (effectClass) {
    case "analytics":
      return "\nAnalytics requires enumerated events and properties plus explicit purpose and granted consent. Inputs, outcomes, and traces are redacted.";
    case "authentication":
      return "\nAuthentication requires a trusted provider identity/integrity, exact redirect origins, explicit scopes, safe public session shapes, and no token, cookie, claim, or provider-assertion fields.";
    case "payments":
      return "\nPayments require a trusted provider, exact amount/currency authority, an observable user-confirmation boundary, and no automatic retry of confirmation.";
    case "files":
      return "\nFiles are strictly user-mediated, bounded by accepted types/count/size, and return opaque handles rather than ambient paths.";
    case "custom":
      return "\nCustom authority is denied unless the class, operations, resources, redaction, target enforcement, and exact adapter identity are registered in trusted project policy.";
    default:
      return "";
  }
}

function componentContractMarkdown(component: import("myelin").ComponentDeclaration): string {
  const inputs = component.inputs.map((input) =>
    `- \`${input.name}: ${typeName(input.valueType)}\`${input.defaultValue ? " (optional)" : " (required)"}`);
  const slots = component.slots.map((slot) => `- \`${slot.name}: structure ${slot.cardinality}\``);
  const events = component.events.map((event) =>
    `- \`${event.name}${event.payloadType ? `: ${typeName(event.payloadType)}` : ""}\``);
  return [
    `**component ${component.name}**`,
    inputs.length ? `\n**Inputs**\n${inputs.join("\n")}` : "",
    slots.length ? `\n**Slots**\n${slots.join("\n")}` : "",
    events.length ? `\n**Events**\n${events.join("\n")}` : "",
  ].join("\n");
}

function findUseAt(
  nodes: import("myelin").StructuralNode[],
  offset: number,
): import("myelin").ComponentUse | undefined {
  for (const node of nodes) {
    if (node.nodeKind === "use" && node.span.start.offset <= offset && offset <= node.span.end.offset) return node;
    const nested = findUseAt(node.children, offset);
    if (nested) return nested;
  }
  return undefined;
}

function productPhaseTargets(project: Awaited<ReturnType<typeof loadProject>>): string[] {
  return [...new Set([...project.documents.values()].flatMap((source) => [
    ...source.actions,
    ...source.components.flatMap((component) => component.actions),
  ].flatMap((action) => flattenSteps(action.steps).flatMap((step) =>
    step.kind === "await" && step.product
      ? ["success", "failure", "cancelled", "next"].map((phase) => `${step.product!.operation}.${phase}`)
      : []))))].sort();
}

function documentExpressions(document: import("myelin").MyelinDocument): Expression[] {
  return [
    ...document.state.map((entry) => entry.initial),
    ...document.derived.map((entry) => entry.expression),
    ...document.information.flatMap((entry) => entry.kind === "value" ? [entry.value] : []),
    ...document.invariants.flatMap((entry) => entry.expression ? [entry.expression] : []),
    ...document.rules.flatMap((rule) => [...(rule.condition ? [rule.condition] : []), ...rule.assertions]),
    ...document.actions.flatMap(actionExpressions),
    ...document.components.flatMap((component) => [
      ...component.state.map((entry) => entry.initial),
      ...component.derived.map((entry) => entry.expression),
      ...component.information.flatMap((entry) => entry.kind === "value" ? [entry.value] : []),
      ...component.invariants.flatMap((entry) => entry.expression ? [entry.expression] : []),
      ...component.rules.flatMap((rule) => [...(rule.condition ? [rule.condition] : []), ...rule.assertions]),
      ...component.actions.flatMap(actionExpressions),
      ...structureExpressions(component.structure),
    ]),
    ...structureExpressions(document.structure),
  ];
}

function actionExpressions(action: import("myelin").ActionDeclaration): Expression[] {
  return [
    ...(action.guard ? [action.guard.expression] : []),
    ...flattenSteps(action.steps).flatMap((step): Expression[] => {
      if (step.kind === "set") return step.value ? [step.value] : [];
      if (step.kind === "emit") return step.value ? [step.value] : [];
      if (step.kind === "await") return [
        step.input,
        ...(step.policy?.kind === "all" && step.policy.key ? [step.policy.key] : []),
      ];
      return [];
    }),
  ];
}

function structureExpressions(nodes: import("myelin").StructuralNode[]): Expression[] {
  return nodes.flatMap((node): Expression[] => [
    ...(node.nodeKind === "element" ? node.properties.flatMap((property) => property.expression ? [property.expression] : []) : []),
    ...(node.nodeKind === "condition" ? [node.expression] : []),
    ...(node.nodeKind === "for" ? [node.source, node.key] : []),
    ...(node.nodeKind === "use" ? node.inputs.map((input) => input.value) : []),
    ...structureExpressions(node.children),
    ...(node.nodeKind === "use" ? node.slots.flatMap((slot) => structureExpressions(slot.children)) : []),
  ]);
}

function expressionReferences(expression: Expression, token: string): SourceSpan[] {
  switch (expression.kind) {
    case "name":
      return expression.name === token ? [expression.span] : [];
    case "literal":
    case "none":
      return [];
    case "list":
      return expression.items.flatMap((item) => expressionReferences(item, token));
    case "record":
      return expression.fields.flatMap((field) => expressionReferences(field.value, token));
    case "interpolation":
      return expression.parts.flatMap((part) => typeof part === "string" ? [] : expressionReferences(part, token));
    case "unary":
      return expressionReferences(expression.operand, token);
    case "binary":
      return [...expressionReferences(expression.left, token), ...expressionReferences(expression.right, token)];
    case "conditional":
      return [
        ...expressionReferences(expression.condition, token),
        ...expressionReferences(expression.then, token),
        ...expressionReferences(expression.else, token),
      ];
    case "is-none":
      return expressionReferences(expression.value, token);
    case "member":
      return [
        ...expressionReferences(expression.object, token),
        ...(expression.field === token ? [expression.fieldSpan] : []),
      ];
    case "index":
      return [...expressionReferences(expression.object, token), ...expressionReferences(expression.index, token)];
    case "call":
      return [
        ...(expression.callee === token ? [expression.calleeSpan] : []),
        ...expression.args.flatMap((argument) => expressionReferences(argument, token)),
      ];
  }
}

function flattenStructure(nodes: import("myelin").StructuralNode[], documentOwned = false): import("myelin").StructuralNode[] {
  return nodes.flatMap((node) => documentOwned && node.nodeKind !== "element" ? [] : [
    node,
    ...flattenStructure(node.children, documentOwned),
    ...(node.nodeKind === "use" ? node.slots.flatMap((slot) => flattenStructure(slot.children)) : []),
  ]);
}

function flattenSteps(steps: import("myelin").ActionStep[]): import("myelin").ActionStep[] {
  return steps.flatMap((step) => step.kind === "await" && step.outcome
    ? [
        step,
        ...(step.product?.waiting ? flattenSteps(step.product.waiting.steps) : []),
        ...flattenSteps(step.outcome.success.steps),
        ...step.outcome.failure.cases.flatMap((branch) => flattenSteps(branch.steps)),
        ...(step.outcome.failure.otherwise ? flattenSteps(step.outcome.failure.otherwise.steps) : []),
        ...(step.outcome.failure.finally ? flattenSteps(step.outcome.failure.finally.steps) : []),
        ...flattenSteps(step.outcome.cancelled.steps),
      ]
    : [step]);
}

export function getFormattingEdits(document: TextDocument, languageVersion: LanguageVersion = "0.5"): TextEdit[] {
  const result = formatMyelin(document.getText(), uriToFile(document.uri), languageVersion);
  if (!result.formatted || !result.changed) return [];
  return [{
    range: {
      start: { line: 0, character: 0 },
      end: document.positionAt(document.getText().length),
    },
    newText: result.formatted,
  }];
}

function toLspDiagnostic(diagnostic: MyelinDiagnostic): Diagnostic {
  return {
    severity: diagnostic.severity === "error" ? DiagnosticSeverity.Error : DiagnosticSeverity.Warning,
    code: diagnostic.code,
    source: "myelin",
    message: diagnostic.hint ? `${diagnostic.message}\n${diagnostic.hint}` : diagnostic.message,
    range: diagnostic.span ? spanToRange(diagnostic.span) : zeroRange(),
  };
}

function spanToRange(span: SourceSpan): Range {
  const start = {
    line: Math.max(0, span.start.line - 1),
    character: Math.max(0, span.start.column - 1),
  };
  const end = {
    line: Math.max(start.line, span.end.line - 1),
    character: span.end.line === span.start.line
      ? Math.max(start.character, span.end.column - 1)
      : Math.max(0, span.end.column - 1),
  };
  return { start, end };
}

function zeroRange(): Range {
  return {
    start: { line: 0, character: 0 },
    end: { line: 0, character: 0 },
  };
}

function tokenRangeAt(document: TextDocument, position: Position): Range | undefined {
  const text = document.getText();
  const offset = document.offsetAt(position);
  let start = offset;
  let end = offset;
  const isToken = (value: string): boolean => /[A-Za-z0-9_?!<>=+\-*]/u.test(value);
  while (start > 0 && isToken(text[start - 1]!)) start -= 1;
  while (end < text.length && isToken(text[end]!)) end += 1;
  if (start === end) return undefined;
  return { start: document.positionAt(start), end: document.positionAt(end) };
}

function tokenTextAt(document: TextDocument, position: Position): string | undefined {
  const range = tokenRangeAt(document, position);
  return range ? document.getText(range) : undefined;
}

function spanLocation(projectRoot: string, modulePath: string, span: SourceSpan): Location {
  return {
    uri: pathToFileURL(path.resolve(projectRoot, modulePath)).href,
    range: spanToRange(span),
  };
}

async function spanLocationForToken(
  projectRoot: string,
  modulePath: string,
  span: SourceSpan,
  token: string,
  openDocument?: TextDocument,
): Promise<Location> {
  const location = spanLocation(projectRoot, modulePath, span);
  return narrowLocationToToken(location, token, openDocument);
}

async function narrowLocationToToken(
  location: Location,
  token: string,
  openDocument?: TextDocument,
): Promise<Location> {
  const source = openDocument?.uri === location.uri
    ? openDocument.getText()
    : await readFile(new URL(location.uri), "utf8");
  const document = openDocument?.uri === location.uri
    ? openDocument
    : TextDocument.create(location.uri, "myelin", 0, source);
  const start = document.offsetAt(location.range.start);
  const end = document.offsetAt(location.range.end);
  const slice = source.slice(start, end);
  const match = new RegExp(`(^|[^A-Za-z0-9_])(${escapeRegex(token)})(?=$|[^A-Za-z0-9_])`, "u").exec(slice);
  if (!match) return location;
  const tokenStart = start + match.index + match[1]!.length;
  return {
    uri: location.uri,
    range: {
      start: document.positionAt(tokenStart),
      end: document.positionAt(tokenStart + token.length),
    },
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

function dedupeCompletions(items: CompletionItem[]): CompletionItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = `${item.kind}:${item.label}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function dedupeLocations(locations: Location[]): Location[] {
  const seen = new Set<string>();
  return locations.filter((location) => {
    const key = `${location.uri}:${location.range.start.line}:${location.range.start.character}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function uriToFile(uri: string): string {
  try {
    const url = new URL(uri);
    return url.protocol === "file:" ? decodeURIComponent(url.pathname) : uri;
  } catch {
    return uri;
  }
}
