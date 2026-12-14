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

export interface StateDeclaration {
  name: string;
  valueType: "string" | "number" | "boolean";
  initial: Literal;
  span: SourceSpan;
}

export interface PropertyDeclaration {
  name: string;
  value: Literal;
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
  kind: UiElementKind;
  id: string;
  content?: string;
  properties: PropertyDeclaration[];
  children: UiElement[];
  span: SourceSpan;
}

export interface ActionOperation {
  kind: "set" | "toggle";
  state: string;
  value?: Literal;
  span: SourceSpan;
}

export interface ActionDeclaration {
  name: string;
  operations: ActionOperation[];
  span: SourceSpan;
}

export interface InvariantDeclaration {
  description: string;
  expression: string;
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

export interface PromptScriptDocument {
  kind: "PromptScriptDocument";
  version: 1;
  name: string;
  sourceFile: string;
  sourceHash: string;
  softIntents: SoftIntent[];
  structure: UiElement[];
  state: StateDeclaration[];
  actions: ActionDeclaration[];
  invariants: InvariantDeclaration[];
  accessibility?: AccessibilityDeclaration;
  responsive: ResponsiveBreakpoint[];
  designTokens: DesignToken[];
  span: SourceSpan;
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

export interface ResolvedPromptScript {
  kind: "ResolvedPromptScript";
  document: PromptScriptDocument;
  resolution?: ResolutionLock;
  tokens: Record<string, Literal>;
}

export interface ParseResult {
  document?: PromptScriptDocument;
  diagnostics: Diagnostic[];
}

export interface ValidationResult {
  diagnostics: Diagnostic[];
  valid: boolean;
}
