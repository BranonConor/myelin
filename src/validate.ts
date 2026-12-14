import { errorDiagnostic } from "./diagnostics.js";
import type {
  Diagnostic,
  Literal,
  PromptScriptDocument,
  ResolutionLock,
  UiElement,
  ValidationResult,
} from "./types.js";

export interface ValidationOptions {
  resolution?: ResolutionLock;
  allowUnresolved?: boolean;
}

export function validateDocument(
  document: PromptScriptDocument,
  options: ValidationOptions = {},
): ValidationResult {
  const diagnostics: Diagnostic[] = [];
  const elementIds = new Map<string, UiElement>();
  const state = new Map<string, PromptScriptDocument["state"][number]>();
  const actions = new Set<string>();

  for (const declaration of document.state) {
    if (state.has(declaration.name)) {
      diagnostics.push(errorDiagnostic("PS2012", `Duplicate state name \`${declaration.name}\`.`, declaration.span));
    }
    state.set(declaration.name, declaration);
    if (!["string", "number", "boolean"].includes(declaration.valueType)) {
      diagnostics.push(errorDiagnostic("PS2013", `Unsupported state type \`${declaration.valueType}\`.`, declaration.span));
    }
  }
  for (const action of document.actions) {
    if (actions.has(action.name)) {
      diagnostics.push(errorDiagnostic("PS2014", `Duplicate action name \`${action.name}\`.`, action.span));
    }
    actions.add(action.name);
  }

  visitElements(document.structure, (element) => {
    const existing = elementIds.get(element.id);
    if (existing) {
      diagnostics.push(errorDiagnostic("PS2001", `Duplicate element id \`${element.id}\`.`, element.span));
    } else {
      elementIds.set(element.id, element);
    }
    const action = element.properties.find((property) => property.name === "action");
    if (action && (typeof action.value !== "string" || !actions.has(action.value))) {
      diagnostics.push(errorDiagnostic("PS2002", `Element \`${element.id}\` references unknown action \`${String(action.value)}\`.`, action.span));
    }
    if (element.kind === "heading") {
      const level = element.properties.find((property) => property.name === "level");
      if (!level || typeof level.value !== "number" || level.value < 1 || level.value > 6) {
        diagnostics.push(errorDiagnostic("PS2003", `Heading \`${element.id}\` requires a numeric level from 1 to 6.`, element.span));
      }
    }
    if (element.kind === "input") {
      const label = element.properties.find((property) => property.name === "label");
      if (!label || typeof label.value !== "string" || !label.value.trim()) {
        diagnostics.push(errorDiagnostic("PS2004", `Input \`${element.id}\` requires a non-empty label.`, element.span));
      }
    }
  });

  for (const declaration of document.state) {
    if (!matchesType(declaration.initial, declaration.valueType)) {
      diagnostics.push(errorDiagnostic(
        "PS2005",
        `Initial value for \`${declaration.name}\` does not match type \`${declaration.valueType}\`.`,
        declaration.span,
      ));
    }
  }

  for (const action of document.actions) {
    for (const operation of action.operations) {
      const declaration = state.get(operation.state);
      if (!declaration) {
        diagnostics.push(errorDiagnostic("PS2006", `Action \`${action.name}\` references unknown state \`${operation.state}\`.`, operation.span));
      } else if (operation.kind === "toggle" && declaration.valueType !== "boolean") {
        diagnostics.push(errorDiagnostic("PS2007", `Only boolean state can be toggled; \`${operation.state}\` is ${declaration.valueType}.`, operation.span));
      } else if (operation.kind === "set" && !matchesType(operation.value, declaration.valueType)) {
        diagnostics.push(errorDiagnostic("PS2008", `Set value for \`${operation.state}\` does not match type \`${declaration.valueType}\`.`, operation.span));
      }
    }
  }

  for (const breakpoint of document.responsive) {
    if (breakpoint.maxWidth <= 0) {
      diagnostics.push(errorDiagnostic("PS2009", `Breakpoint \`${breakpoint.name}\` must have a positive max width.`, breakpoint.span));
    }
    for (const rule of breakpoint.rules) {
      if (!elementIds.has(rule.element)) {
        diagnostics.push(errorDiagnostic("PS2010", `Responsive rule references unknown element \`${rule.element}\`.`, rule.span));
      }
      if (!["stack", "hide", "show"].includes(rule.operation)) {
        diagnostics.push(errorDiagnostic("PS2011", `Unknown responsive operation \`${rule.operation}\`.`, rule.span));
      }
    }
  }

  if (document.softIntents.length > 0) {
    if (!options.resolution && !options.allowUnresolved) {
      diagnostics.push(errorDiagnostic(
        "PS2100",
        `${document.softIntents.length} soft intent declaration(s) remain unresolved.`,
        document.softIntents[0]?.span,
        "Run `promptscript resolve <file>` and review the generated resolution lock before building.",
      ));
    } else if (options.resolution) {
      validateResolution(document, options.resolution, diagnostics);
    }
  }

  return {
    diagnostics,
    valid: !diagnostics.some((diagnostic) => diagnostic.severity === "error"),
  };
}

function validateResolution(
  document: PromptScriptDocument,
  resolution: ResolutionLock,
  diagnostics: Diagnostic[],
): void {
  if (resolution.sourceHash !== document.sourceHash) {
    diagnostics.push(errorDiagnostic(
      "PS2101",
      "Resolution lock does not match the current source.",
      document.span,
      "Re-run `promptscript resolve` and review the changed decisions.",
    ));
  }
  const decisions = new Set(resolution.decisions.map((decision) => decision.softIntentId));
  for (const intent of document.softIntents) {
    if (!decisions.has(intent.id)) {
      diagnostics.push(errorDiagnostic("PS2102", `Resolution lock is missing decision \`${intent.id}\`.`, intent.span));
    }
  }
}

function matchesType(value: Literal | undefined, type: "string" | "number" | "boolean"): boolean {
  return typeof value === type;
}

function visitElements(elements: UiElement[], visitor: (element: UiElement) => void): void {
  for (const element of elements) {
    visitor(element);
    visitElements(element.children, visitor);
  }
}
