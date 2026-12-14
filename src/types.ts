export type LanguageVersion = "0.1" | "0.2" | "0.3";

export interface SourceLocation {
  file: string;
  line: number;
  column: number;
  offset: number;
}

export interface SourceSpan {
  start: SourceLocation;
  end: SourceLocation;
}

export interface Diagnostic {
  severity: "error" | "warning";
  code: string;
  message: string;
  span?: SourceSpan;
  hint?: string;
}

export interface SoftIntent {
  id: string;
  kind: "feel" | "prefer";
  subject?: string;
  prompt: string;
  span: SourceSpan;
}

export type Literal = string | number | boolean;
export type RuntimeValue = Literal | null | RuntimeValue[] | { [key: string]: RuntimeValue };

export type TypeNode =
  | { kind: "scalar"; name: "string" | "number" | "boolean"; span: SourceSpan }
  | { kind: "list"; element: TypeNode; span: SourceSpan }
  | { kind: "record"; fields: Array<{ name: string; type: TypeNode; span: SourceSpan }>; span: SourceSpan }
  | { kind: "optional"; inner: TypeNode; span: SourceSpan };

export type Expression =
  | { kind: "literal"; value: Literal; span: SourceSpan }
  | { kind: "none"; span: SourceSpan }
  | { kind: "name"; name: string; span: SourceSpan }
  | { kind: "list"; items: Expression[]; span: SourceSpan }
  | { kind: "record"; fields: Array<{ name: string; value: Expression; span: SourceSpan }>; span: SourceSpan }
  | { kind: "interpolation"; parts: Array<string | Expression>; span: SourceSpan }
  | { kind: "unary"; operator: "not" | "-"; operand: Expression; operatorSpan: SourceSpan; span: SourceSpan }
  | {
      kind: "binary";
      operator: "+" | "-" | "*" | "==" | "!=" | "<" | "<=" | ">" | ">=" | "and" | "or" | "implies" | "??";
      left: Expression;
      right: Expression;
      operatorSpan: SourceSpan;
      span: SourceSpan;
    }
  | { kind: "conditional"; condition: Expression; then: Expression; else: Expression; span: SourceSpan }
  | { kind: "is-none"; value: Expression; negated: boolean; operatorSpan: SourceSpan; span: SourceSpan }
  | { kind: "member"; object: Expression; field: string; safe: boolean; fieldSpan: SourceSpan; span: SourceSpan }
  | { kind: "index"; object: Expression; index: Expression; span: SourceSpan }
  | { kind: "call"; callee: string; args: Expression[]; calleeSpan: SourceSpan; span: SourceSpan };

export interface StateDeclaration {
  name: string;
  valueType: TypeNode;
  initial: Expression;
  span: SourceSpan;
}

export interface DerivedDeclaration {
  name: string;
  valueType: TypeNode;
  expression: Expression;
  span: SourceSpan;
}

export interface PropertyDeclaration {
  name: string;
  value?: Literal;
  expression?: Expression;
  span: SourceSpan;
}

export interface ImportItem {
  imported: string;
  local: string;
  span: SourceSpan;
}

export interface ImportDeclaration {
  specifier: string;
  items: ImportItem[];
  span: SourceSpan;
  specifierSpan: SourceSpan;
}

export interface ComponentInputDeclaration {
  name: string;
  valueType: TypeNode;
  defaultValue?: Expression;
  span: SourceSpan;
}

export interface SlotDeclaration {
  name: string;
  cardinality: "one" | "optional" | "many";
  span: SourceSpan;
}

export interface EventDeclaration {
  name: string;
  payloadType?: TypeNode;
  span: SourceSpan;
}

export interface SlotFill {
  name: string;
  children: StructuralNode[];
  span: SourceSpan;
}

export interface EventHandlerBinding {
  event: string;
  action: string;
  span: SourceSpan;
}

export interface ComponentUse {
  nodeKind: "use";
  component: string;
  id: string;
  inputs: Array<{ name: string; value: Expression; span: SourceSpan }>;
  handlers: EventHandlerBinding[];
  slots: SlotFill[];
  children: StructuralNode[];
  span: SourceSpan;
}

export interface SlotOutlet {
  nodeKind: "slot";
  name: string;
  children: StructuralNode[];
  span: SourceSpan;
}

export interface KeyedListDeclaration {
  nodeKind: "for";
  item: string;
  source: Expression;
  key: Expression;
  children: StructuralNode[];
  span: SourceSpan;
}

export type UiElementKind =
  | "screen"
  | "section"
  | "group"
  | "heading"
  | "text"
  | "button"
  | "input"
  | "image"
  | "list";

export interface UiElement {
  nodeKind: "element";
  kind: UiElementKind;
  id: string;
  content?: string;
  properties: PropertyDeclaration[];
  children: StructuralNode[];
  span: SourceSpan;
}

export interface ConditionDeclaration {
  nodeKind: "condition";
  kind: "condition";
  mode: "when" | "unless";
  expression: Expression;
  children: StructuralNode[];
  span: SourceSpan;
}

export type StructuralNode =
  | UiElement
  | ConditionDeclaration
  | ComponentUse
  | SlotOutlet
  | KeyedListDeclaration;

export interface ActionOperation {
  kind: "set" | "toggle";
  state: string;
  value?: Expression;
  span: SourceSpan;
}

export interface ActionDeclaration {
  name: string;
  parameter?: { name: string; valueType: TypeNode; span: SourceSpan };
  guard?: { mode: "when" | "unless"; expression: Expression; span: SourceSpan };
  operations: ActionOperation[];
  emissions: Array<{ event: string; value?: Expression; span: SourceSpan }>;
  span: SourceSpan;
}

export interface InvariantDeclaration {
  id: string;
  description: string;
  class?: "static" | "always" | "after";
  action?: string;
  expression?: Expression;
  legacyExpression?: string;
  expressionSpan: SourceSpan;
  span: SourceSpan;
}

export interface AccessibilityDeclaration {
  standard?: string;
  requirements: string[];
  span: SourceSpan;
}

export interface ResponsiveRule {
  element: string;
  operation: "stack" | "hide" | "show";
  span: SourceSpan;
}

export interface ResponsiveBreakpoint {
  name: string;
  maxWidth: number;
  rules: ResponsiveRule[];
  span: SourceSpan;
}

export interface DesignToken {
  name: string;
  value: Literal;
  span: SourceSpan;
}

export interface MyelinDocument {
  kind: "MyelinDocument";
  version: 2 | 3;
  languageVersion: LanguageVersion;
  moduleKind: "app" | "module";
  name: string;
  sourceFile: string;
  sourceHash: string;
  imports: ImportDeclaration[];
  components: ComponentDeclaration[];
  project?: ProjectSourceIdentity;
  softIntents: SoftIntent[];
  structure: StructuralNode[];
  state: StateDeclaration[];
  derived: DerivedDeclaration[];
  actions: ActionDeclaration[];
  invariants: InvariantDeclaration[];
  accessibility?: AccessibilityDeclaration;
  responsive: ResponsiveBreakpoint[];
  designTokens: DesignToken[];
  span: SourceSpan;
}

export interface ComponentDeclaration {
  name: string;
  exported: boolean;
  inputs: ComponentInputDeclaration[];
  slots: SlotDeclaration[];
  events: EventDeclaration[];
  state: StateDeclaration[];
  derived: DerivedDeclaration[];
  structure: StructuralNode[];
  actions: ActionDeclaration[];
  invariants: InvariantDeclaration[];
  accessibility?: AccessibilityDeclaration;
  span: SourceSpan;
}

export interface ProjectSource {
  path: string;
  sourceHash: string;
}

export interface ProjectSourceIdentity {
  entryFile: string;
  sourceGraphHash: string;
  sources: ProjectSource[];
}

export interface ProjectImportEdge {
  specifier: string;
  resolvedPath: string;
  names: Array<{ imported: string; local: string }>;
}

export interface ProjectModuleRecord extends ProjectSource {
  imports: ProjectImportEdge[];
}

export interface ProjectGraph {
  entry: string;
  modules: ProjectModuleRecord[];
  order: string[];
  hash: string;
}

export interface MyelinProject {
  entry: MyelinDocument;
  documents: Map<string, MyelinDocument>;
  graph: ProjectGraph;
  diagnostics: Diagnostic[];
}

export interface ResolutionDecision {
  softIntentId: string;
  kind: SoftIntent["kind"];
  prompt: string;
  values: Record<string, Literal>;
  rationale?: string;
}

export interface ResolutionLock {
  lockVersion: 1;
  sourceFile: string;
  sourceHash: string;
  resolver: {
    id: string;
    version: string;
  };
  decisions: ResolutionDecision[];
}

export interface ResolvedMyelin {
  kind: "ResolvedMyelin";
  document: MyelinDocument;
  project?: MyelinProject;
  resolution?: ResolutionLock;
  tokens: Record<string, Literal>;
}

export interface ParseResult {
  document?: MyelinDocument;
  diagnostics: Diagnostic[];
}

export interface ValidationResult {
  diagnostics: Diagnostic[];
  valid: boolean;
}
