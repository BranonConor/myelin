import type {
  ComponentDeclaration,
  MyelinProject,
  ProjectSourceIdentity,
  SourceSpan,
  StructuralNode,
} from "./types.js";
import { hashValue } from "./hash.js";

export interface ProjectSourceMap {
  version: 3;
  languageVersion: "0.3";
  project: ProjectSourceIdentity;
  modules: ProjectSourceMapModule[];
}

export interface ProjectSourceMapModule {
  path: string;
  sourceHash: string;
  root: SourceSpan;
  imports: Array<{
    specifier: string;
    span: SourceSpan;
    specifierSpan: SourceSpan;
    names: Array<{ imported: string; local: string; span: SourceSpan }>;
  }>;
  components: ProjectSourceMapComponent[];
  structure: ProjectSourceMapNode[];
}

export interface ProjectSourceMapComponent {
  name: string;
  exported: boolean;
  span: SourceSpan;
  inputs: Array<{ name: string; span: SourceSpan }>;
  slots: Array<{ name: string; span: SourceSpan }>;
  events: Array<{ name: string; span: SourceSpan }>;
  state: Array<{ name: string; span: SourceSpan }>;
  derived: Array<{ name: string; span: SourceSpan }>;
  actions: Array<{ name: string; span: SourceSpan }>;
  invariants: Array<{ id: string; span: SourceSpan }>;
  structure: ProjectSourceMapNode[];
}

export interface ProjectSourceMapNode {
  kind: StructuralNode["nodeKind"];
  identity?: string;
  generatedEntityId: string;
  instancePathTemplate?: string;
  span: SourceSpan;
  keySpan?: SourceSpan;
  inputs?: Array<{ name: string; span: SourceSpan }>;
  handlers?: Array<{ event: string; action: string; span: SourceSpan }>;
  slots?: Array<{ name: string; span: SourceSpan; children: ProjectSourceMapNode[] }>;
  children: ProjectSourceMapNode[];
}

export function createProjectSourceMap(project: MyelinProject): ProjectSourceMap {
  const identity = project.entry.project;
  if (!identity) throw new Error("Project source identity is unavailable.");
  return {
    version: 3,
    languageVersion: "0.3",
    project: identity,
    modules: project.graph.modules.map((record) => {
      const document = project.documents.get(record.path);
      if (!document) throw new Error(`Missing parsed document for ${record.path}.`);
      return {
        path: record.path,
        sourceHash: record.sourceHash,
        root: document.span,
        imports: document.imports.map((declaration) => ({
          specifier: declaration.specifier,
          span: declaration.span,
          specifierSpan: declaration.specifierSpan,
          names: declaration.items.map((item) => ({
            imported: item.imported,
            local: item.local,
            span: item.span,
          })),
        })),
        components: document.components.map((component) => mapComponent(component, record.path)),
        structure: document.structure.map((node) => mapNode(node, record.path, "$app")),
      };
    }),
  };
}

function mapComponent(component: ComponentDeclaration, modulePath: string): ProjectSourceMapComponent {
  return {
    name: component.name,
    exported: component.exported,
    span: component.span,
    inputs: component.inputs.map(({ name, span }) => ({ name, span })),
    slots: component.slots.map(({ name, span }) => ({ name, span })),
    events: component.events.map(({ name, span }) => ({ name, span })),
    state: component.state.map(({ name, span }) => ({ name, span })),
    derived: component.derived.map(({ name, span }) => ({ name, span })),
    actions: component.actions.map(({ name, span }) => ({ name, span })),
    invariants: component.invariants.map(({ id, span }) => ({ id, span })),
    structure: component.structure.map((node) => mapNode(node, modulePath, `component:${component.name}`)),
  };
}

function mapNode(node: StructuralNode, modulePath: string, parentTemplate: string): ProjectSourceMapNode {
  const generatedEntityId = sourceIdentity(node, modulePath);
  const instancePathTemplate = node.nodeKind === "use"
    ? `${parentTemplate}/${generatedEntityId}`
    : node.nodeKind === "for"
      ? `${parentTemplate}/${generatedEntityId}/{opaque-key}`
    : undefined;
  const base = {
    kind: node.nodeKind,
    span: node.span,
    generatedEntityId,
    ...(instancePathTemplate ? { instancePathTemplate } : {}),
    children: node.children.map((child) =>
      mapNode(child, modulePath, instancePathTemplate ?? parentTemplate)),
  };
  switch (node.nodeKind) {
    case "element":
      return { ...base, identity: node.id };
    case "condition":
      return base;
    case "slot":
      return { ...base, identity: node.name };
    case "for":
      return { ...base, identity: node.item, keySpan: node.key.span };
    case "use":
      return {
        ...base,
        identity: node.id,
        inputs: node.inputs.map(({ name, span }) => ({ name, span })),
        handlers: node.handlers.map(({ event, action, span }) => ({ event, action, span })),
        slots: node.slots.map(({ name, span, children }) => ({
          name,
          span,
          children: children.map((child) =>
            mapNode(child, modulePath, instancePathTemplate ?? parentTemplate)),
        })),
      };
  }
}

function sourceIdentity(node: StructuralNode, modulePath: string): string {
  return hashValue({
    module: modulePath,
    kind: node.nodeKind,
    identity: node.nodeKind === "element" || node.nodeKind === "use"
      ? node.id
      : node.nodeKind === "slot"
        ? node.name
        : node.span.start.offset,
    offset: node.span.start.offset,
  });
}
