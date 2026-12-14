import type { UiElementKind } from "./types.js";

export interface LanguageConstruct {
  label: string;
  detail: string;
  documentation: string;
  snippet?: string;
}

export const UI_ELEMENT_KINDS = [
  "screen",
  "section",
  "group",
  "heading",
  "text",
  "button",
  "input",
  "image",
  "list",
] as const satisfies readonly UiElementKind[];

export const UI_ELEMENT_KIND_SET = new Set<UiElementKind>(UI_ELEMENT_KINDS);

export const MYELIN_CONSTRUCTS: readonly LanguageConstruct[] = [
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
    label: "state",
    detail: "State block",
    documentation: "Declares typed application state and initial values.",
    snippet: "state\n  ${1:name}: ${2|boolean,number,string|} = ${3:false}",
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
    label: "invariant",
    detail: "Reviewable invariant",
    documentation: "Records invariant metadata; v0.1 preserves but does not execute the expression.",
    snippet: 'invariant "${1:description}" assert ${2:expression}',
  },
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
