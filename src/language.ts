import type { UiElementKind } from "./types.js";

export interface LanguageConstruct {
  label: string;
  detail: string;
  documentation: string;
  snippet?: string;
}

export const UI_ELEMENT_KINDS = [
  "screen",
  "header",
  "nav",
  "section",
  "article",
  "aside",
  "group",
  "footer",
  "form",
  "heading",
  "text",
  "link",
  "button",
  "input",
  "image",
  "list",
  "code",
  "codeblock",
  "tabs",
  "tab",
  "panel",
] as const satisfies readonly UiElementKind[];

export const UI_ELEMENT_KIND_SET = new Set<UiElementKind>(UI_ELEMENT_KINDS);

export const MYELIN_CONSTRUCTS: readonly LanguageConstruct[] = [
  {
    label: "presentation",
    detail: "Typed bounded presentation attachments (0.7)",
    documentation: "Declares specialized visual product intent without naming implementation files, URLs, globals, selectors, functions, shaders, providers, or permissions. Trusted project configuration binds each nominal profile to exact implementation and toolchain bytes.",
    snippet: "presentation\n  attachment ${1:name}\n    kind decorative-canvas\n    region ${2:region}\n    profile ${3:profile}\n    inputs viewport pointer time visibility motion data-saving capability\n    lifecycle initialize resize render pause resume destroy\n    fallback webgpu webgl css\n    limits ${4:budget}\n    accessibility hidden\n    requires resources ${5:resources}",
  },
  {
    label: "attachment",
    detail: "Presentation attachment contract (0.7)",
    documentation: "Names one compiler-owned visual surface. Myelin owns placement, dimensions, accessibility, typed snapshots, lifecycle, deterministic fallback, cleanup, review evidence, and resource enforcement; the trusted worker module may only draw through the declared protocol.",
  },
  {
    label: "integration",
    detail: "Nominal product integration contract (0.6)",
    documentation: "Declares an explicit effect class, a named trusted authority profile, and closed typed operations. Layer 3 lowers this declaration deterministically to a nominal 0.4 capability contract; provider, origin, credentials, permissions, retries, timeouts, storage, and implementation are never inferred from source.",
    snippet: "integration ${1:name}\n  class ${2|network,storage,navigation,form,files,analytics,authentication,payments,custom|}\n  requires authority ${3:profile}\n  ${4|load,save,remember,forget,go to,sign in,sign out,choose a file,choose a document,pay,submit,record analytics|} ${5:operation}\n    accepts ${6:record {}}\n    returns ${7:record {}}\n    may be ${8:unavailable}",
  },
  {
    label: "requires authority",
    detail: "Trusted authority-profile reference (0.6)",
    documentation: "Names a project-configured authority profile. Product source may select the name but cannot define, broaden, or mutate its permissions, adapter, credential source, implementation, or grant.",
  },
  {
    label: "safe to retry",
    detail: "Integration idempotency declaration (0.6)",
    documentation: "Marks only the lowered operation as idempotent. It does not create a retry policy, timeout, or concurrency behavior.",
  },
  {
    label: "information",
    detail: "Product information block or app-lifetime category (0.6)",
    documentation: "In 0.6, an `information` block declares bounded product-facing values. Mutable, temporary, remembered, derived, and closed status declarations lower deterministically to the existing state and derived-value model.",
    snippet: "information\n  ${1:name}: information ${2:string} = ${3:\"\"}",
  },
  {
    label: "remembered",
    detail: "Durable product-information intent (0.6)",
    documentation: "Marks information intended to survive through an explicitly named integration. It lowers to ordinary owner-scoped state and never selects ambient persistence.",
  },
  {
    label: "temporary",
    detail: "Owner-lifetime product information (0.6)",
    documentation: "Marks interaction information that is discarded with its application or component owner and lowers to ordinary owner-scoped state.",
  },
  {
    label: "status",
    detail: "Closed product status metadata (0.6)",
    documentation: "Declares an ordered, nominal set of product-visible cases. Each case lowers to its identical canonical string while tooling preserves the nominal declaration and exact source correspondence.",
    snippet: "information\n  ${1:view}: status ${2:ViewStatus} = ${3:ready} | ${4:loading}",
  },
  {
    label: "load",
    detail: "Product integration call (0.6)",
    documentation: "Loads one declared product result through a trusted pinned integration. The call requires explicit concurrency, exhaustive declared outcomes, and cancellation handling; it cannot select authority or implementation details.",
    snippet: "load ${1:operation} from ${2:integration} using ${3:{}}\n  ${4|keep only newest,keep each by key|}\n  when loaded ${5:value}\n    $0\n  when ${6:failure}\n    ${7:set status = unavailable}\n  when cancelled\n    ${8:set status = ready}",
  },
  {
    label: "keep only newest",
    detail: "Latest-generation ownership (0.6)",
    documentation: "Lowers to 0.4 `policy latest`: a new generation supersedes the prior holder at this owner/action/site, cancels it when possible, and suppresses every stale completion.",
  },
  {
    label: "keep each by",
    detail: "Keyed concurrent ownership (0.6)",
    documentation: "Lowers to 0.4 `policy all key`: one holder exists per canonical non-optional string or finite-number key under the current owner/action/site.",
  },
  {
    label: "while waiting",
    detail: "Pre-dispatch waiting phase (0.6)",
    documentation: "Runs synchronous action steps in the current atomic phase before its commit/render and before adapter dispatch. Another operation call is not allowed in this block.",
  },
  {
    label: "stop after",
    detail: "Unified cancellation timeout (0.6)",
    documentation: "Lowers to the 0.4 whole-sequence timeout. Product source observes timeout only through `when cancelled` and cannot distinguish its cancellation reason.",
  },
  {
    label: "retry up to",
    detail: "Bounded deterministic retry (0.6)",
    documentation: "Retries only the named declared retryable failure on an operation declared safe to retry, with an explicit positive bound and deterministic duration.",
  },
  {
    label: "rules",
    detail: "Executable product acceptance rules (0.6)",
    documentation: "Declares only bounded synchronous or phase-specific `after`, `while`, and `cannot ... unless` rules. They lower to existing after/always invariants and action-header guards; temporal prose and whole-async-action postconditions are rejected.",
    snippet: "rules\n  ${1|after,while,cannot|} $0",
  },
  {
    label: "cannot",
    detail: "Exact action entry guard (0.6)",
    documentation: "Lowers `cannot <action> unless <boolean>` to that action's authoritative `when` guard. A false guard starts no transaction, mutation, product call, or async phase.",
    snippet: "cannot ${1:action} unless ${2:condition}",
  },
  {
    label: "after phase",
    detail: "Named async phase postcondition (0.6)",
    documentation: "Targets one explicit 0.4 await-site or unique product-operation alias and one closed phase outcome: start, success, failure, cancelled, or next.",
    snippet: "after ${1:action} phase ${2:site}.${3|start,success,failure,cancelled,next|}\n  ${4:assertion}",
  },
  {
    label: "id",
    detail: "Authored intent identity (0.5)",
    documentation: "In 0.5, `feel` and `prefer` require a project-unique, committed authored ID. IDs survive formatting and entry moves, never imply approval, and cannot authorize module-local intent. Artifact v2 can generate bounded unapproved proposals; approval and build remain fail-closed.",
    snippet: "id ${1:intent-name}",
  },
  {
    label: "module",
    detail: "Static module root",
    documentation: "Declares a Myelin 0.3 module containing imports and component declarations.",
    snippet: "module\n  $0",
  },
  {
    label: "import",
    detail: "Static component import",
    documentation: "Imports explicitly named exported components from an exact relative `.myl` module.",
    snippet: 'import { ${1:Component} } from "${2:./module.myl}"',
  },
  {
    label: "export",
    detail: "Component export",
    documentation: "Exports a top-level component from a Myelin 0.3 module.",
    snippet: "export component ${1:Name}\n  $0",
  },
  {
    label: "component",
    detail: "Component declaration",
    documentation: "Declares a reusable component contract and private template in language version 0.3.",
    snippet: "component ${1:Name}\n  structure\n    $0",
  },
  {
    label: "capability",
    detail: "Nominal capability contract",
    documentation: "Declares a Myelin 0.4 nominal effect contract. Importing it grants no authority.",
    snippet: "capability ${1:Name}: ${2|network,storage,navigation,form,files,analytics,authentication,payments,custom|}\n  permissions\n    ${3:permission} ${4:\"value\"}\n  effect ${5:operation}(input: ${6:record {}})\n    success ${7:record {}}\n    failure ${8:unavailable}",
  },
  {
    label: "capabilities",
    detail: "Capability requirements",
    documentation: "Declares application uses or component requirements without binding an implementation.",
    snippet: "capabilities\n  ${1|use,require|} ${2:alias}: ${3:Contract}",
  },
  {
    label: "effect",
    detail: "Typed effect operation",
    documentation: "Declares explicit input, success, and closed failure shapes for one capability operation.",
    snippet: "effect ${1:name}(input: ${2:record {}})\n  success ${3:record {}}\n  failure ${4:unavailable}",
  },
  {
    label: "await",
    detail: "Async effect site",
    documentation: "Invokes one declared capability operation with explicit concurrency and exhaustive outcomes.",
    snippet: "await ${1:site} = ${2:capability}.${3:operation}(${4:input})\n  policy ${5:latest}\n  outcome\n    success ${6:value}\n      $0\n    failure\n      otherwise\n        ${7:set state = value}\n    cancelled\n      ${8:set state = value}",
  },
  {
    label: "outcome",
    detail: "Exhaustive effect outcome",
    documentation: "Contains exactly one success, failure, and cancelled branch.",
  },
  {
    label: "policy",
    detail: "Await concurrency policy",
    documentation: "Selects explicit `latest` or keyed `all` structured concurrency.",
  },
  {
    label: "timeout",
    detail: "Finite await timeout",
    documentation: "Bounds the complete effect attempt and retry sequence with an integer `ms` or `s` duration.",
  },
  {
    label: "retry",
    detail: "Deterministic retry policy",
    documentation: "Declares no retries or a bounded deterministic backoff over declared retryable failures.",
  },
  {
    label: "cancel",
    detail: "Owned task cancellation",
    documentation: "Cancels an await slot owned by the current action.",
  },
  {
    label: "inputs",
    detail: "Immutable component inputs",
    documentation: "Declares typed immutable component inputs, optionally with compile-time defaults.",
    snippet: "inputs\n  ${1:name}: ${2:string}",
  },
  {
    label: "slots",
    detail: "Named component slots",
    documentation: "Declares named structural projection slots with one, optional, or many cardinality.",
    snippet: "slots\n  ${1:name}: structure ${2|one,optional,many|}",
  },
  {
    label: "events",
    detail: "Typed component events",
    documentation: "Declares payloadless or typed events emitted by component actions.",
    snippet: "events\n  ${1:name}",
  },
  {
    label: "use",
    detail: "Component use site",
    documentation: "Instantiates a statically known component with a stable source identity.",
    snippet: "use ${1:Component} ${2:useSite}\n  $0",
  },
  {
    label: "input",
    detail: "Component input wiring",
    documentation: "Binds one component input to a caller-scope expression.",
    snippet: "input ${1:name} = ${2:expression}",
  },
  {
    label: "slot",
    detail: "Slot outlet or fill",
    documentation: "Declares a component slot outlet or supplies named projected content at a use site.",
    snippet: "slot ${1:name}",
  },
  {
    label: "on",
    detail: "Component event wiring",
    documentation: "Wires a declared child event to a direct-parent action.",
    snippet: "on ${1:event} action ${2:handler}",
  },
  {
    label: "emit",
    detail: "Component event emission",
    documentation: "Buffers a declared component event inside an action transaction.",
    snippet: "emit ${1:event}",
  },
  {
    label: "for",
    detail: "Keyed list",
    documentation: "Repeats one structural root over a list using an explicit stable key.",
    snippet: "for ${1:item} in ${2:items} key ${3:item.id}\n  $0",
  },
  {
    label: "key",
    detail: "Keyed-list identity",
    documentation: "Introduces the pure non-optional string or finite-number identity expression for a loop.",
  },
  {
    label: "app",
    detail: "Application declaration",
    documentation: "Declares the single application in a Myelin source file.",
    snippet: 'app "${1:Application name}"\n  $0',
  },
  {
    label: "feel",
    detail: "Soft intent",
    documentation: "Records holistic experiential intent for explicit resolver materialization.",
    snippet: 'feel "${1:description}"',
  },
  {
    label: "prefer",
    detail: "Scoped soft preference",
    documentation: "Records a preference for a named subject.",
    snippet: 'prefer ${1:subject} "${2:description}"',
  },
  {
    label: "structure",
    detail: "UI structure block",
    documentation: "Defines the semantic UI element tree.",
    snippet: "structure\n  $0",
  },
  {
    label: "reveal",
    detail: "Bounded viewport reveal policy (0.6)",
    documentation: "Declares compatible one-time reveal with `true` or `\"once\"`, or repeatable viewport entry/exit with `\"viewport\"`. The generated runtime owns one observer, a bounded visibility fallback, stale-node guards, visibility pause/resume, and teardown.",
    snippet: 'reveal "${1|once,viewport|}"',
  },
  {
    label: "transition",
    detail: "Closed interaction transition (0.6)",
    documentation: "Selects one generated interaction policy: `lift`, `surface`, or `selection`. Policies include bounded hover/focus/active behavior and deterministic coarse-pointer and reduced-motion fallbacks; they do not expose CSS primitives.",
    snippet: 'transition "${1|lift,surface,selection|}"',
  },
  {
    label: "motion",
    detail: "Reduced-motion lifecycle policy (0.6)",
    documentation: "The `user-toggle` policy respects system reduced motion and permits only a compiler-owned ambient-decoration override. Reveals and interaction transitions remain reduced.",
    snippet: 'motion "user-toggle"',
  },
  {
    label: "motionControl",
    detail: "Generated motion-policy control (0.6)",
    documentation: "Marks a button as the compiler-owned control for the nearest generated `user-toggle` motion policy. Storage identity, events, labels, and failure reporting remain compiler owned.",
    snippet: "motionControl true",
  },
  {
    label: "state",
    detail: "State block",
    documentation: "Declares typed application state and initial values.",
    snippet: "state\n  ${1:name}: ${2|boolean,number,string|} = ${3:false}",
  },
  {
    label: "derived",
    detail: "Typed derived values",
    documentation: "Declares pure, read-only values evaluated from current state in language version 0.2.",
    snippet: "derived\n  ${1:name}: ${2:string} = ${3:expression}",
  },
  {
    label: "behavior",
    detail: "Behavior block",
    documentation: "Declares named actions containing ordered state operations.",
    snippet: "behavior\n  action ${1:name}\n    $0",
  },
  {
    label: "action",
    detail: "Action declaration",
    documentation: "Declares an action inside a behavior block.",
    snippet: "action ${1:name}\n  $0",
  },
  {
    label: "set",
    detail: "State assignment",
    documentation: "Assigns a literal value to declared state.",
    snippet: "set ${1:state} = ${2:value}",
  },
  {
    label: "toggle",
    detail: "Boolean state toggle",
    documentation: "Toggles a declared boolean state value.",
    snippet: "toggle ${1:state}",
  },
  {
    label: "copy",
    detail: "Clipboard action (0.6)",
    documentation: "Copies one typed string value through the browser clipboard API after the enclosing atomic action commits. The operation has no ambient document authority and reports clipboard rejection as a runtime event.",
    snippet: "copy ${1:value}",
  },
  {
    label: "invariant",
    detail: "Reviewable invariant",
    documentation: "Records invariant metadata; v0.1 preserves but does not execute the expression.",
    snippet: 'invariant "${1:description}" assert ${2:expression}',
  },
  {
    label: "when",
    detail: "Positive condition or guard",
    documentation: "Includes structure or runs an action only when its boolean expression is true.",
  },
  {
    label: "unless",
    detail: "Negative condition or guard",
    documentation: "Includes structure or runs an action only when its boolean expression is false.",
  },
  {
    label: "static",
    detail: "Compile-time invariant",
    documentation: "Declares a constant boolean invariant checked by the 0.2 checker.",
  },
  {
    label: "always",
    detail: "Persistent state invariant",
    documentation: "Declares an invariant checked after initialization and each atomic action.",
  },
  {
    label: "after",
    detail: "Action postcondition",
    documentation: "Declares a postcondition over before and after snapshots for one action.",
  },
  {
    label: "none",
    detail: "Optional absence",
    documentation: "The sole absent value for an optional `T?` in language version 0.2.",
  },
  ...["string", "number", "boolean", "record"].map((label) => ({
    label,
    detail: "Source type",
    documentation: `The Myelin 0.2 \`${label}\` type.`,
  })),
  ...["permissions", "use", "require", "success", "failure", "case", "otherwise", "finally", "cancelled", "latest", "all", "phase", "start", "next", "idempotent", "sensitive", "input", "backoff", "retryable"].map((label) => ({
    label,
    detail: "Myelin 0.4 capability syntax",
    documentation: `The Myelin 0.4 \`${label}\` capability/effect construct.`,
  })),
  ...["decorative-canvas", "viewport", "pointer", "time", "visibility", "motion", "data-saving", "capability", "initialize", "resize", "render", "pause", "resume", "destroy", "webgpu", "webgl", "css", "hidden", "resources", "limits", "fallback", "profile", "region"].map((label) => ({
    label,
    detail: "Myelin 0.7 presentation attachment syntax",
    documentation: `The closed Myelin 0.7 \`${label}\` presentation attachment term.`,
  })),
  ...["network", "storage", "navigation", "form", "files", "analytics", "authentication", "payments", "custom"].map((label) => ({
    label,
    detail: "Capability effect class",
    documentation: `The reserved Myelin 0.4 \`${label}\` effect class.`,
  })),
  ...["if", "then", "else", "not", "and", "or", "implies", "is", "??", "==", "!=", "<", "<=", ">", ">=", "+", "-", "*"].map((label) => ({
    label,
    detail: "Expression operator",
    documentation: `The versioned Myelin 0.2 \`${label}\` expression operator.`,
  })),
  ...["length", "contains", "startsWith", "endsWith", "trim", "abs", "min", "max", "round", "changed"].map((label) => ({
    label,
    detail: "Pure expression function",
    documentation: `The deterministic Myelin 0.2 \`${label}\` function.`,
  })),
  {
    label: "accessibility",
    detail: "Accessibility requirements block",
    documentation: "Records an accessibility standard and named requirements.",
    snippet: 'accessibility\n  standard "${1:WCAG 2.2 AA}"\n  require "${2:keyboard-navigation}"',
  },
  {
    label: "standard",
    detail: "Accessibility standard",
    documentation: "Names the accessibility standard targeted by the application.",
    snippet: 'standard "${1:WCAG 2.2 AA}"',
  },
  {
    label: "require",
    detail: "Accessibility requirement",
    documentation: "Records a named accessibility requirement.",
    snippet: 'require "${1:requirement}"',
  },
  {
    label: "responsive",
    detail: "Responsive behavior block",
    documentation: "Declares responsive breakpoints and element rules.",
    snippet: "responsive\n  $0",
  },
  {
    label: "breakpoint",
    detail: "Responsive breakpoint",
    documentation: "Declares a maximum-width breakpoint.",
    snippet: "breakpoint ${1:name} max ${2:640}\n  $0",
  },
  {
    label: "stack",
    detail: "Responsive stack rule",
    documentation: "Stacks an element at the current breakpoint.",
    snippet: "stack ${1:element}",
  },
  {
    label: "hide",
    detail: "Responsive hide rule",
    documentation: "Hides an element at the current breakpoint.",
    snippet: "hide ${1:element}",
  },
  {
    label: "show",
    detail: "Responsive show rule",
    documentation: "Shows an element at the current breakpoint.",
    snippet: "show ${1:element}",
  },
  {
    label: "design",
    detail: "Design token block",
    documentation: "Declares strict design-token overrides.",
    snippet: "design\n  token ${1:name} = ${2:value}",
  },
  {
    label: "token",
    detail: "Design token declaration",
    documentation: "Assigns a literal value to a dotted design-token name.",
    snippet: "token ${1:name} = ${2:value}",
  },
  ...UI_ELEMENT_KINDS.map((label) => ({
    label,
    detail: "UI element",
    documentation: `Declares a \`${label}\` in a structure block.`,
    snippet: `${label} \${1:id}`,
  })),
] as const;

export const MYELIN_KEYWORDS = new Set(MYELIN_CONSTRUCTS.map((construct) => construct.label));

export function findMyelinConstruct(label: string): LanguageConstruct | undefined {
  return MYELIN_CONSTRUCTS.find((construct) => construct.label === label);
}
