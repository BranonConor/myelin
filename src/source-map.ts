import type {
  ComponentDeclaration,
  MyelinProject,
  ProjectSourceIdentity,
  SourceSpan,
  StructuralNode,
} from "./types.js";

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
  span: SourceSpan;
  keySpan?: SourceSpan;
  inputs?: Array<{ name: string; span: SourceSpan }>;
  handlers?: Array<{ event: string; action: string; span: SourceSpan }>;
  slots?: Array<{ name: string; span: SourceSpan }>;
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
        components: document.components.map(mapComponent),
        structure: document.structure.map(mapNode),
      };
    }),
  };
}

function mapComponent(component: ComponentDeclaration): ProjectSourceMapComponent {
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
    structure: component.structure.map(mapNode),
  };
}

function mapNode(node: StructuralNode): ProjectSourceMapNode {
  const base = {
    kind: node.nodeKind,
    span: node.span,
    children: node.children.map(mapNode),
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
        slots: node.slots.map(({ name, span }) => ({ name, span })),
      };
  }
}
