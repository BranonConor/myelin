export type LanguageVersion = "0.1" | "0.2" | "0.3" | "0.4" | "0.5" | "0.6" | "0.7" | "0.8";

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
  authoredId?: string;
  idSpan?: SourceSpan;
  byteRange?: { startOffset: number; endOffset: number };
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

export type InformationCategory = "information" | "remembered" | "temporary" | "derived";

export interface InformationValueDeclaration {
  kind: "value";
  name: string;
  category: InformationCategory;
  valueType: TypeNode;
  value: Expression;
  categorySpan: SourceSpan;
  span: SourceSpan;
}

export interface StatusCaseDeclaration {
  name: string;
  canonicalValue: string;
  span: SourceSpan;
}

export interface StatusInformationDeclaration {
  kind: "status";
  name: string;
  statusType: string;
  representation: "canonical-string";
  initialCase: string;
  cases: StatusCaseDeclaration[];
  categorySpan: SourceSpan;
  statusTypeSpan: SourceSpan;
  span: SourceSpan;
}

export type InformationDeclaration = InformationValueDeclaration | StatusInformationDeclaration;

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

export type EffectClass =
  | "network"
  | "storage"
  | "navigation"
  | "form"
  | "files"
  | "analytics"
  | "authentication"
  | "payments"
  | "custom";

export type IntegrationDomainVerb =
  | "load"
  | "save"
  | "remember"
  | "forget"
  | "go to"
  | "sign in"
  | "sign out"
  | "choose a file"
  | "choose a document"
  | "pay"
  | "submit"
  | "record analytics";

export interface IntegrationFailureDeclaration {
  name: string;
  payloadType?: TypeNode;
  retryable: boolean;
  span: SourceSpan;
}

export interface IntegrationOperationDeclaration {
  verb: IntegrationDomainVerb;
  name: string;
  inputType: TypeNode;
  resultType: TypeNode;
  failures: IntegrationFailureDeclaration[];
  safeToRetry: boolean;
  verbSpan: SourceSpan;
  nameSpan: SourceSpan;
  inputSpan: SourceSpan;
  resultSpan: SourceSpan;
  span: SourceSpan;
}

export interface IntegrationDeclaration {
  name: string;
  effectClass: EffectClass;
  authorityProfile: string;
  operations: IntegrationOperationDeclaration[];
  nameSpan: SourceSpan;
  classSpan: SourceSpan;
  authoritySpan: SourceSpan;
  span: SourceSpan;
}

export type PresentationAttachmentInput =
  | "viewport"
  | "pointer"
  | "time"
  | "visibility"
  | "motion"
  | "data-saving"
  | "capability";

export type PresentationAttachmentLifecycle =
  | "initialize"
  | "resize"
  | "render"
  | "pause"
  | "resume"
  | "destroy";

export type PresentationAttachmentFallback = "webgpu" | "webgl" | "css";

export interface PresentationAttachmentDeclaration {
  name: string;
  kind: "decorative-canvas";
  region: string;
  status?: string;
  profile: string;
  inputs: PresentationAttachmentInput[];
  lifecycle: PresentationAttachmentLifecycle[];
  fallback: PresentationAttachmentFallback[];
  limitsProfile: string;
  accessibility: "hidden";
  resourceProfile: string;
  nameSpan: SourceSpan;
  regionSpan: SourceSpan;
  profileSpan: SourceSpan;
  limitsSpan: SourceSpan;
  resourcesSpan: SourceSpan;
  span: SourceSpan;
}

export interface CapabilityPermission {
  name: string;
  value?: Literal;
  span: SourceSpan;
}

export interface EffectFailureDeclaration {
  name: string;
  payloadType?: TypeNode;
  retryable: boolean;
  span: SourceSpan;
}

export interface EffectDeclaration {
  name: string;
  inputType: TypeNode;
  successType: TypeNode;
  failures: EffectFailureDeclaration[];
  idempotent: boolean;
  sensitive: Array<"input" | "success" | "failure">;
  span: SourceSpan;
}

export interface CapabilityDeclaration {
  name: string;
  exported: boolean;
  effectClass: EffectClass;
  permissions: CapabilityPermission[];
  effects: EffectDeclaration[];
  span: SourceSpan;
}

export interface CapabilityRequirement {
  mode: "use" | "require";
  alias: string;
  contract: string;
  span: SourceSpan;
}

export interface CapabilitySupply {
  requirement: string;
  capability: string;
  span: SourceSpan;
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
  capabilities: CapabilitySupply[];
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
  | "header"
  | "nav"
  | "section"
  | "article"
  | "aside"
  | "group"
  | "footer"
  | "form"
  | "heading"
  | "text"
  | "link"
  | "button"
  | "input"
  | "image"
  | "list"
  | "ordered-list"
  | "list-item"
  | "description-list"
  | "term"
  | "description"
  | "phrase"
  | "label"
  | "bold"
  | "italic"
  | "strong"
  | "emphasis"
  | "break"
  | "symbol"
  | "cue"
  | "code"
  | "codeblock"
  | "tabs"
  | "tab"
  | "panel";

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

export interface ConcurrencyPolicy {
  kind: "latest" | "all";
  key?: Expression;
  span: SourceSpan;
}

export interface TimeoutPolicy {
  value: number;
  unit: "ms" | "s";
  span: SourceSpan;
}

export interface RetryPolicy {
  kind: "none" | "bounded";
  max?: number;
  backoff?: TimeoutPolicy;
  failures: string[];
  span: SourceSpan;
}

export interface ProductOperationSource {
  verb: IntegrationDomainVerb;
  successWord: string;
  integration: string;
  operation: string;
  callSpan: SourceSpan;
  verbSpan: SourceSpan;
  integrationSpan: SourceSpan;
  operationSpan: SourceSpan;
  inputSpan: SourceSpan;
  waiting?: OutcomeActionBlock;
  policySpan: SourceSpan;
  timeoutSpan?: SourceSpan;
  successSpan: SourceSpan;
  successBindingSpan?: SourceSpan;
  failureSpans: Array<{
    name: string;
    branchSpan: SourceSpan;
    bindingSpan?: SourceSpan;
    retrySpan?: SourceSpan;
    retryMax?: number;
    retryBackoff?: TimeoutPolicy;
  }>;
  cancelledSpan: SourceSpan;
}

export interface OutcomeActionBlock {
  steps: ActionStep[];
  span: SourceSpan;
}

export interface FailureOutcomeCase extends OutcomeActionBlock {
  name: string;
  binding?: string;
}

export interface AwaitOutcome {
  success: OutcomeActionBlock & { binding: string };
  failure: {
    cases: FailureOutcomeCase[];
    otherwise?: OutcomeActionBlock;
    finally?: OutcomeActionBlock;
    span: SourceSpan;
  };
  cancelled: OutcomeActionBlock;
  span: SourceSpan;
}

export interface AwaitOperation {
  kind: "await";
  site: string;
  capability: string;
  operation: string;
  input: Expression;
  policy?: ConcurrencyPolicy;
  timeout?: TimeoutPolicy;
  retry?: RetryPolicy;
  outcome?: AwaitOutcome;
  product?: ProductOperationSource;
  span: SourceSpan;
}

export interface CancelOperation {
  kind: "cancel";
  action: string;
  site: string;
  span: SourceSpan;
}

export type ActionStep =
  | ActionOperation
  | { kind: "emit"; event: string; value?: Expression; span: SourceSpan }
  | { kind: "copy"; value: Expression; span: SourceSpan }
  | AwaitOperation
  | CancelOperation;

export interface ActionDeclaration {
  name: string;
  parameter?: { name: string; valueType: TypeNode; span: SourceSpan };
  guard?: { mode: "when" | "unless"; expression: Expression; span: SourceSpan };
  operations: ActionOperation[];
  emissions: Array<{ event: string; value?: Expression; span: SourceSpan }>;
  steps: ActionStep[];
  span: SourceSpan;
}

export interface InvariantDeclaration {
  id: string;
  description: string;
  class?: "static" | "always" | "after";
  action?: string;
  phase?: string;
  expression?: Expression;
  legacyExpression?: string;
  expressionSpan: SourceSpan;
  span: SourceSpan;
}

export type ProductRuleKind = "after" | "while" | "cannot";

export interface ProductRuleDeclaration {
  id: string;
  kind: ProductRuleKind;
  action?: string;
  phase?: string;
  condition?: Expression;
  assertions: Expression[];
  span: SourceSpan;
  targetSpan?: SourceSpan;
  conditionSpan?: SourceSpan;
  assertionSpans: SourceSpan[];
  loweredInvariantId?: string;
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
  version: 2 | 3 | 4 | 5 | 6 | 7 | 8;
  languageVersion: LanguageVersion;
  moduleKind: "app" | "module";
  name: string;
  sourceFile: string;
  sourceHash: string;
  imports: ImportDeclaration[];
  integrations: IntegrationDeclaration[];
  presentationAttachments: PresentationAttachmentDeclaration[];
  capabilities: CapabilityDeclaration[];
  capabilityRequirements: CapabilityRequirement[];
  components: ComponentDeclaration[];
  project?: ProjectSourceIdentity;
  softIntents: SoftIntent[];
  structure: StructuralNode[];
  information: InformationDeclaration[];
  state: StateDeclaration[];
  derived: DerivedDeclaration[];
  actions: ActionDeclaration[];
  invariants: InvariantDeclaration[];
  rules: ProductRuleDeclaration[];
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
  capabilityRequirements: CapabilityRequirement[];
  information: InformationDeclaration[];
  state: StateDeclaration[];
  derived: DerivedDeclaration[];
  structure: StructuralNode[];
  actions: ActionDeclaration[];
  invariants: InvariantDeclaration[];
  rules: ProductRuleDeclaration[];
  accessibility?: AccessibilityDeclaration;
  responsive?: ResponsiveBreakpoint[];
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
  resolution?: ResolutionLock | {
    kind: "myelin-resolution-proposal";
    artifactVersion: 2;
  };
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
