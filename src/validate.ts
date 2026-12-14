import { errorDiagnostic } from "./diagnostics.js";
import type {
  Diagnostic,
  Literal,
  MyelinDocument,
  ResolutionLock,
  UiElement,
  ValidationResult,
} from "./types.js";

export interface ValidationOptions {
  resolution?: ResolutionLock;
  allowUnresolved?: boolean;
}

export function validateDocument(
  document: MyelinDocument,
  options: ValidationOptions = {},
): ValidationResult {
  const diagnostics: Diagnostic[] = [];
  const elementIds = new Map<string, UiElement>();
  const state = new Map<string, MyelinDocument["state"][number]>();
  const actions = new Set<string>();

  for (const declaration of document.state) {
    if (state.has(declaration.name)) {
      diagnostics.push(errorDiagnostic("MYL2012", `Duplicate state name \`${declaration.name}\`.`, declaration.span));
    }
    state.set(declaration.name, declaration);
    if (!["string", "number", "boolean"].includes(declaration.valueType)) {
      diagnostics.push(errorDiagnostic("MYL2013", `Unsupported state type \`${declaration.valueType}\`.`, declaration.span));
    }
  }
  for (const action of document.actions) {
    if (actions.has(action.name)) {
      diagnostics.push(errorDiagnostic("MYL2014", `Duplicate action name \`${action.name}\`.`, action.span));
    }
    actions.add(action.name);
  }

  visitElements(document.structure, (element) => {
    const existing = elementIds.get(element.id);
    if (existing) {
      diagnostics.push(errorDiagnostic("MYL2001", `Duplicate element id \`${element.id}\`.`, element.span));
    } else {
      elementIds.set(element.id, element);
    }
    const action = element.properties.find((property) => property.name === "action");
    if (action && (typeof action.value !== "string" || !actions.has(action.value))) {
      diagnostics.push(errorDiagnostic("MYL2002", `Element \`${element.id}\` references unknown action \`${String(action.value)}\`.`, action.span));
    }
    if (element.kind === "heading") {
      const level = element.properties.find((property) => property.name === "level");
      if (!level || typeof level.value !== "number" || level.value < 1 || level.value > 6) {
        diagnostics.push(errorDiagnostic("MYL2003", `Heading \`${element.id}\` requires a numeric level from 1 to 6.`, element.span));
      }
    }
    if (element.kind === "input") {
      const label = element.properties.find((property) => property.name === "label");
      if (!label || typeof label.value !== "string" || !label.value.trim()) {
        diagnostics.push(errorDiagnostic("MYL2004", `Input \`${element.id}\` requires a non-empty label.`, element.span));
      }
    }
  });

  for (const declaration of document.state) {
    if (!matchesType(declaration.initial, declaration.valueType)) {
      diagnostics.push(errorDiagnostic(
        "MYL2005",
        `Initial value for \`${declaration.name}\` does not match type \`${declaration.valueType}\`.`,
        declaration.span,
      ));
    }
  }

  for (const action of document.actions) {
    for (const operation of action.operations) {
      const declaration = state.get(operation.state);
      if (!declaration) {
        diagnostics.push(errorDiagnostic("MYL2006", `Action \`${action.name}\` references unknown state \`${operation.state}\`.`, operation.span));
      } else if (operation.kind === "toggle" && declaration.valueType !== "boolean") {
        diagnostics.push(errorDiagnostic("MYL2007", `Only boolean state can be toggled; \`${operation.state}\` is ${declaration.valueType}.`, operation.span));
      } else if (operation.kind === "set" && !matchesType(operation.value, declaration.valueType)) {
        diagnostics.push(errorDiagnostic("MYL2008", `Set value for \`${operation.state}\` does not match type \`${declaration.valueType}\`.`, operation.span));
      }
    }
  }

  for (const breakpoint of document.responsive) {
    if (breakpoint.maxWidth <= 0) {
      diagnostics.push(errorDiagnostic("MYL2009", `Breakpoint \`${breakpoint.name}\` must have a positive max width.`, breakpoint.span));
    }
    for (const rule of breakpoint.rules) {
      if (!elementIds.has(rule.element)) {
        diagnostics.push(errorDiagnostic("MYL2010", `Responsive rule references unknown element \`${rule.element}\`.`, rule.span));
      }
      if (!["stack", "hide", "show"].includes(rule.operation)) {
        diagnostics.push(errorDiagnostic("MYL2011", `Unknown responsive operation \`${rule.operation}\`.`, rule.span));
      }
    }
  }

  for (const token of document.designTokens) {
    validateCssToken(token.name, token.value, token.span, diagnostics);
  }

  visitElements(document.structure, (element) => {
    if (element.kind !== "image") return;
    const source = element.properties.find((property) => property.name === "src");
    if (source && (typeof source.value !== "string" || !isSafeUrl(source.value))) {
      diagnostics.push(errorDiagnostic(
        "MYL2020",
        `Image \`${element.id}\` has an unsafe or unsupported URL.`,
        source.span,
        "Use an http(s), root-relative, path-relative, or fragment URL.",
      ));
    }
  });

  if (document.softIntents.length > 0) {
    if (!options.resolution && !options.allowUnresolved) {
      diagnostics.push(errorDiagnostic(
        "MYL2100",
        `${document.softIntents.length} soft intent declaration(s) remain unresolved.`,
        document.softIntents[0]?.span,
        "Run `myelin resolve <file>` and review the generated resolution lock before building.",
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
  document: MyelinDocument,
  resolution: ResolutionLock,
  diagnostics: Diagnostic[],
): void {
  if (resolution.sourceHash !== document.sourceHash) {
    diagnostics.push(errorDiagnostic(
      "MYL2101",
      "Resolution lock does not match the current source.",
      document.span,
      "Re-run `myelin resolve` and review the changed decisions.",
    ));
  }
  const decisions = new Set(resolution.decisions.map((decision) => decision.softIntentId));
  for (const intent of document.softIntents) {
    if (!decisions.has(intent.id)) {
      diagnostics.push(errorDiagnostic("MYL2102", `Resolution lock is missing decision \`${intent.id}\`.`, intent.span));
    }
  }
  for (const decision of resolution.decisions) {
    for (const [name, value] of Object.entries(decision.values)) {
      validateCssToken(name, value, document.span, diagnostics);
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

function validateCssToken(
  name: string,
  value: Literal,
  span: MyelinDocument["span"],
  diagnostics: Diagnostic[],
): void {
  if (!/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9-]*)+$/i.test(name)) {
    diagnostics.push(errorDiagnostic("MYL2021", `Design token name \`${name}\` is not safe for CSS output.`, span));
  }
  if (typeof value === "string" && (
    /[{};]/.test(value)
    || /\/\*|\*\//.test(value)
    || /url\s*\(/i.test(value)
    || /expression\s*\(|@import/i.test(value)
    || /[\u0000-\u001f\u007f]/.test(value)
  )) {
    diagnostics.push(errorDiagnostic(
      "MYL2022",
      `Design token \`${name}\` contains unsupported CSS syntax.`,
      span,
      "Token values must be inert CSS values and cannot contain declarations, blocks, comments, or url().",
    ));
  }
}

function isSafeUrl(value: string): boolean {
  const trimmed = value.trim();
  if (
    !trimmed
    || trimmed.startsWith("//")
    || trimmed.includes("\\")
    || /&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]+);/i.test(trimmed)
    || /[\u0000-\u001f\u007f]/.test(trimmed)
  ) return false;
  if (/^(?:https?:|\/|\.{1,2}\/|#)/i.test(trimmed)) return true;
  return !trimmed.includes(":");
}
