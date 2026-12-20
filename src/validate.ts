import { errorDiagnostic } from "./diagnostics.js";
import { validateNeutralPresentation, validNeutralToken } from "./neutral-presentation.js";
import { clipboardStatusProperties, validateAccessibleClipboard, validateAccessibleMotion, validateClipboardPlacement } from "./accessible-controls.js";
import { validateAuthoredIntents } from "./resolution/identity.js";
import { ArtifactError } from "./resolution/canonical.js";
import { artifactDiagnostic, validateResolutionArtifact, v2Unavailable, type ResolutionArtifact } from "./resolution/artifact.js";
import {
  assignable,
  checkExpression,
  evaluateExpression,
  EvaluationFailure,
  sameType,
  scalarType,
  typeName,
} from "./semantic.js";
import type {
  ActionDeclaration,
  Diagnostic,
  Expression,
  LanguageVersion,
  Literal,
  MyelinDocument,
  ResolutionLock,
  RuntimeValue,
  StructuralNode,
  TypeNode,
  UiElement,
  ValidationResult,
} from "./types.js";

export interface ValidationOptions {
  resolution?: ResolutionArtifact;
  allowUnresolved?: boolean;
  languageVersion?: LanguageVersion;
}

const bindingTypes: Partial<Record<UiElement["kind"], Record<string, "string" | "boolean" | "number">>> = {
  heading: { content: "string" },
  text: { content: "string" },
  link: { content: "string", href: "string" },
  button: { content: "string", disabled: "boolean" },
  input: { disabled: "boolean", label: "string" },
  image: { alt: "string", width: "number", height: "number" },
  term: { content: "string" },
  description: { content: "string" },
  phrase: { content: "string" },
  label: { content: "string" },
  bold: { content: "string" },
  strong: { content: "string" },
  italic: { content: "string" },
  emphasis: { content: "string" },
  symbol: { content: "string" },
  cue: { content: "string" },
  code: { content: "string" },
  codeblock: { content: "string" },
  tab: { content: "string", selected: "boolean" },
  panel: { hidden: "boolean" },
};

const additiveSemanticDocumentKinds = new Set<UiElement["kind"]>([
  "ordered-list", "list-item", "description-list", "term", "description", "phrase", "label", "bold",
  "strong", "italic", "emphasis", "break", "symbol", "cue",
]);
const additiveSemanticDocumentProperties = new Set(["association", "focus", "staticHidden"]);

const semanticRolePattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;
const editorialRoles = new Set([
  "actions",
  "actions-center",
  "actions-start",
  "boundary-visual",
  "boundary-copy",
  "balanced-split",
  "brand",
  "button-primary",
  "button-secondary",
  "card",
  "card-index",
  "card-list",
  "centered-callout",
  "code-caption",
  "code-chrome",
  "code-filename",
  "code-window",
  "compile-arrow",
  "compile-caption",
  "compile-output",
  "compile-stage",
  "code-line",
  "code-line-number",
  "code-token-keyword",
  "code-token-number",
  "code-token-string",
  "definition-list",
  "diff",
  "diff-added",
  "diff-content",
  "diff-context",
  "diff-marker",
  "diff-removed",
  "editorial-split",
  "editorial-note",
  "eyebrow",
  "footer-attribution",
  "hero",
  "hero-lede",
  "hero-title",
  "inverse-band",
  "inverse-flow-band",
  "lead",
  "legend",
  "legend-item",
  "link-list",
  "margin-note",
  "note-label",
  "page-header",
  "primary-navigation",
  "review-console",
  "review-file",
  "review-toolbar",
  "scroll-cue",
  "section-grid",
  "section-heading",
  "section-links",
  "section-index",
  "site-footer",
  "skip-link",
  "soft-indicator",
  "status-row",
  "strict-indicator",
  "terminal",
  "text-link",
  "verdict",
  "verdict-marker",
  "verdict-status",
  "workflow",
  "workflow-index",
  "workflow-item",
  "workspace-split",
  "layered-split",
]);
const presentationVariants = new Set(["source-workspace", "generated-verdict"]);
const presentationVariantRoles = new Map([
  ["source-workspace", "code-window"],
  ["generated-verdict", "verdict"],
]);
const typographyRoles = new Set([
  "display",
  "heading",
  "body",
  "lede",
  "eyebrow",
  "mono",
  "code",
  "label",
  "button",
]);

const revealPolicies = new Set(["once", "viewport"]);
const transitionPolicies = new Set(["lift", "surface", "selection"]);
const motionPolicies = new Set(["user-toggle", "user-pause"]);
const symbolNames = new Set(["external", "down", "flow", "separator", "brand", "diamond", "ellipsis"]);

export function validateDocument(document: MyelinDocument, options: ValidationOptions = {}): ValidationResult {
  const diagnostics: Diagnostic[] = [];
  diagnostics.push(...validateAuthoredIntents(document));
  const languageVersion = options.languageVersion ?? document.languageVersion ?? "0.1";
  const v2 = languageVersion === "0.5" || document.languageVersion === "0.5"
    || Boolean(options.resolution && "artifactVersion" in options.resolution);
  if (v2 && (options.resolution || !options.allowUnresolved)) {
    if (options.resolution) {
      try {
        const artifact = validateResolutionArtifact(options.resolution);
        if ("lockVersion" in artifact) diagnostics.push(errorDiagnostic("MYL2216", "Legacy v1 resolution cannot satisfy a v2 authored request."));
      } catch (error) {
        if (!(error instanceof ArtifactError)) throw error;
        diagnostics.push(artifactDiagnostic(error));
      }
    }
    diagnostics.push(v2Unavailable("acceptance"));
  }
  const elementIds = new Map<string, UiElement>();
  const landmarkNames = new Map<string, UiElement>();
  const loweredInformation = informationDeclarations(document.information);
  const state = new Map([...document.state, ...loweredInformation.state].map((declaration) => [declaration.name, declaration]));
  const derived = new Map([...document.derived, ...loweredInformation.derived].map((declaration) => [declaration.name, declaration]));
  const actions = new Map(document.actions.map((action) => [action.name, action]));
  const names = new Map<string, TypeNode>();

  validateDuplicates(document, diagnostics);
  diagnostics.push(...validateNeutralPresentation(document, languageVersion));
  if (languageVersion === "0.8" && options.resolution && "decisions" in options.resolution) {
    for (const decision of options.resolution.decisions) {
      for (const [name, value] of Object.entries(decision.values)) {
        if (!validNeutralToken(name, value)) diagnostics.push(errorDiagnostic("MYL8002", `Invalid resolved 0.8 token ${name}.`, document.span));
      }
    }
  }
  validateInformation(document, languageVersion, diagnostics);
  validateIntegrations(document, languageVersion, diagnostics);
  validatePresentationAttachments(document, languageVersion, diagnostics);
  validateCompositionVersion(document, languageVersion, diagnostics);
  validateCapabilityLanguage(document, languageVersion, diagnostics);
  for (const declaration of document.state) {
    validateType(declaration.valueType, languageVersion, diagnostics);
    names.set(declaration.name, declaration.valueType);
  }

  function validatePresentationAttachments(
    document: MyelinDocument,
    languageVersion: LanguageVersion,
    diagnostics: Diagnostic[],
  ): void {
    if (document.presentationAttachments.length > 0 && languageVersion !== "0.7") {
      diagnostics.push(errorDiagnostic("MYL3018", "Presentation attachments require languageVersion 0.7.", document.presentationAttachments[0]!.span));
      return;
    }
    const names = new Set<string>();
    for (const attachment of document.presentationAttachments) {
      if (names.has(attachment.name)) diagnostics.push(errorDiagnostic("MYL7010", `Duplicate presentation attachment \`${attachment.name}\`.`, attachment.nameSpan));
      names.add(attachment.name);
    }
  }

  function validateIntegrations(
    document: MyelinDocument,
    languageVersion: LanguageVersion,
    diagnostics: Diagnostic[],
  ): void {
    if (document.integrations.length > 0 && languageVersion !== "0.6" && languageVersion !== "0.7" && languageVersion !== "0.8") {
      diagnostics.push(errorDiagnostic("MYL3018", "Integration declarations require languageVersion 0.6.", document.integrations[0]!.span));
      return;
    }

    const names = new Set<string>();
    for (const integration of document.integrations) {
      if (names.has(integration.name)) {
        diagnostics.push(errorDiagnostic("MYL6016", `Duplicate integration \`${integration.name}\`.`, integration.span));
      }
      names.add(integration.name);
      const operations = new Set<string>();
      for (const operation of integration.operations) {
        if (operations.has(operation.name)) {
          diagnostics.push(errorDiagnostic("MYL6016", `Duplicate integration operation \`${operation.name}\` in \`${integration.name}\`.`, operation.span));
        }
        operations.add(operation.name);
        validateIntegrationType(operation.inputType, diagnostics);
        validateIntegrationType(operation.resultType, diagnostics);
        const failures = new Set<string>();
        for (const failure of operation.failures) {
          if (failures.has(failure.name)) {
            diagnostics.push(errorDiagnostic("MYL6016", `Duplicate failure case \`${failure.name}\` in \`${integration.name}.${operation.name}\`.`, failure.span));
          }
          failures.add(failure.name);
          if (failure.payloadType) validateIntegrationType(failure.payloadType, diagnostics);
        }
      }

      function validateIntegrationType(type: TypeNode, diagnostics: Diagnostic[]): void {
        if (type.kind === "scalar") return;
        if (type.kind === "list") return validateIntegrationType(type.element, diagnostics);
        if (type.kind === "optional") return validateIntegrationType(type.inner, diagnostics);
        const seen = new Set<string>();
        for (const field of type.fields) {
          if (seen.has(field.name)) diagnostics.push(errorDiagnostic("MYL3002", `Duplicate record type field \`${field.name}\`.`, field.span));
          seen.add(field.name);
          validateIntegrationType(field.type, diagnostics);
        }
      }
    }
  }
  for (const declaration of document.derived) {
    validateType(declaration.valueType, languageVersion, diagnostics);
    names.set(declaration.name, declaration.valueType);
  }
  for (const declaration of loweredInformation.state) names.set(declaration.name, declaration.valueType);
  for (const declaration of loweredInformation.derived) names.set(declaration.name, declaration.valueType);
  for (const declaration of document.information) {
    if (declaration.kind !== "status") continue;
    for (const statusCase of declaration.cases) names.set(statusCase.name, scalarType("string", statusCase.span));
  }

  if (languageVersion === "0.1") {
    validateLegacyLanguage(document, diagnostics);
  } else {
    validateTypedLanguage(document, diagnostics, names, state, derived, actions, languageVersion !== "0.3");
  }

  function validateCompositionVersion(
    document: MyelinDocument,
    languageVersion: LanguageVersion,
    diagnostics: Diagnostic[],
  ): void {
    const compositionNodes: StructuralNode[] = [];
    const compositionAction = document.actions.find((action) => action.parameter || action.emissions.length > 0);
    visitNodes(document.structure, (node) => {
      if (node.nodeKind !== "element" && node.nodeKind !== "condition") compositionNodes.push(node);
    });
    if (languageVersion !== "0.3" && languageVersion !== "0.4" && languageVersion !== "0.5" && languageVersion !== "0.6" && languageVersion !== "0.7" && languageVersion !== "0.8") {
      if (document.moduleKind === "module") {
        diagnostics.push(errorDiagnostic("MYL3018", "Module roots require languageVersion 0.3.", document.span));
      }

      if (document.imports.length) {
        diagnostics.push(errorDiagnostic("MYL3018", "Imports require languageVersion 0.3.", document.imports[0]!.span));
      }
      if (document.components.length) {
        diagnostics.push(errorDiagnostic("MYL3018", "Components require languageVersion 0.3.", document.components[0]!.span));
      }
      if (compositionNodes.length) {
        diagnostics.push(errorDiagnostic("MYL3018", "Component uses, slots, and keyed lists require languageVersion 0.3.", compositionNodes[0]!.span));
      }
      if (compositionAction) {
        diagnostics.push(errorDiagnostic("MYL3018", "Typed action parameters and event emission require languageVersion 0.3.", compositionAction.span));
      }
      return;
    }
  }

  visitStructure(document.structure, (element) => {
    const existing = elementIds.get(element.id);
    if (existing) diagnostics.push(errorDiagnostic("MYL2001", `Duplicate element id \`${element.id}\`.`, element.span));
    else elementIds.set(element.id, element);
    if (element.id === "myelin-app") {
      diagnostics.push(errorDiagnostic("MYL2024", "Element id `myelin-app` is reserved for the generated application root.", element.span));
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
      if (!label || (label.expression === undefined && (typeof label.value !== "string" || !label.value.trim()))) {
        diagnostics.push(errorDiagnostic("MYL2004", `Input \`${element.id}\` requires a non-empty label.`, element.span));
      }
    }
    if ((element.kind === "symbol" || element.kind === "cue") && (!element.content || !symbolNames.has(element.content))) {
      diagnostics.push(errorDiagnostic(
        "MYL2031",
        `Symbol \`${element.id}\` requires one of: ${[...symbolNames].join(", ")}.`,
        element.span,
      ));
    }
    if (element.kind === "break" && (element.content || element.children.length > 0)) {
      diagnostics.push(errorDiagnostic("MYL2032", `Break \`${element.id}\` cannot have content or children.`, element.span));
    }
    if ((element.kind === "list" || element.kind === "ordered-list") && element.children.length === 0) {
      diagnostics.push(errorDiagnostic("MYL2033", `${element.kind} \`${element.id}\` requires at least one item.`, element.span));
    }
    if (element.kind === "description-list") validateDescriptionList(element, diagnostics);
    if ((element.kind === "term" || element.kind === "description")
      && !findParent(document.structure, element.id, (parent) => parent.kind === "description-list")) {
      diagnostics.push(errorDiagnostic("MYL2034", `${element.kind} \`${element.id}\` must be a direct child of a description-list.`, element.span));
    }
    if (element.kind === "list-item"
      && !findParent(document.structure, element.id, (parent) => parent.kind === "list" || parent.kind === "ordered-list")) {
      diagnostics.push(errorDiagnostic("MYL2033", `List item \`${element.id}\` must be a direct child of a list or ordered-list.`, element.span));
    }
    if (additiveSemanticDocumentKinds.has(element.kind) && languageVersion !== "0.6" && languageVersion !== "0.7" && languageVersion !== "0.8") {
      diagnostics.push(errorDiagnostic("MYL3018", `Element kind \`${element.kind}\` requires languageVersion 0.6.`, element.span));
    }
    for (const property of element.properties) {
      if (additiveSemanticDocumentProperties.has(property.name)
        && languageVersion !== "0.6" && languageVersion !== "0.7" && languageVersion !== "0.8") {
        diagnostics.push(errorDiagnostic("MYL3018", `Property \`${property.name}\` requires languageVersion 0.6.`, property.span));
      }
    }
    const role = element.properties.find((property) => property.name === "role");
    if (role && (typeof role.value !== "string"
      || !semanticRolePattern.test(role.value)
      || (languageVersion === "0.7" && !editorialRoles.has(role.value)))) {
      diagnostics.push(errorDiagnostic("MYL2021", `Element \`${element.id}\` uses unknown editorial role \`${String(role.value)}\`.`, role.span));
    }
    const typography = element.properties.find((property) => property.name === "typography");
    if (typography && languageVersion !== "0.7" && languageVersion !== "0.8") {
      diagnostics.push(errorDiagnostic(
        "MYL3018",
        `Typography role on \`${element.id}\` requires languageVersion 0.7.`,
        typography.span,
      ));
    } else if (typography && (typeof typography.value !== "string" || !typographyRoles.has(typography.value))) {
      diagnostics.push(errorDiagnostic(
        "MYL2045",
        `Element \`${element.id}\` uses unknown typography role \`${String(typography.value)}\`.`,
        typography.span,
      ));
    }
    const variant = element.properties.find((property) => property.name === "variant");
    if (variant && languageVersion !== "0.7") {
      diagnostics.push(errorDiagnostic(
        "MYL3018",
        `Presentation variant on \`${element.id}\` requires languageVersion 0.7.`,
        variant.span,
      ));
    } else if (variant && (typeof variant.value !== "string" || !presentationVariants.has(variant.value))) {
      diagnostics.push(errorDiagnostic(
        "MYL2046",
        `Element \`${element.id}\` uses unknown presentation variant \`${String(variant.value)}\`.`,
        variant.span,
      ));
    } else if (variant && presentationVariantRoles.get(variant.value as string) !== role?.value) {
      diagnostics.push(errorDiagnostic(
        "MYL2046",
        `Presentation variant \`${String(variant.value)}\` on \`${element.id}\` requires role \`${presentationVariantRoles.get(variant.value as string)}\`.`,
        variant.span,
      ));
    }
    validateExperienceElement(element, languageVersion, diagnostics);
    validateClipboardFeedback(element, document.actions, languageVersion, diagnostics);
    if (element.kind === "link") {
      const href = element.properties.find((property) => property.name === "href");
      if (!href || (!href.expression && (typeof href.value !== "string" || !isSafeUrl(href.value)))) {
        diagnostics.push(errorDiagnostic("MYL2020", `Link \`${element.id}\` requires a safe href.`, element.span));
      }
      const target = element.properties.find((property) => property.name === "target");
      const rel = element.properties.find((property) => property.name === "rel");
      if (target && (typeof target.value !== "string" || !["_self", "_blank"].includes(target.value))) {
        diagnostics.push(errorDiagnostic("MYL2035", `Link \`${element.id}\` uses unsupported target \`${String(target.value)}\`.`, target.span));
      }
      if (target?.value === "_blank") {
        const tokens = typeof rel?.value === "string" ? new Set(rel.value.split(/\s+/u).filter(Boolean)) : new Set<string>();
        if (!tokens.has("noopener") || !tokens.has("noreferrer")) {
          diagnostics.push(errorDiagnostic("MYL2035", `Link \`${element.id}\` with target _blank requires rel "noopener noreferrer".`, target.span));
        }
      }
      const label = element.properties.find((property) => property.name === "label");
      if (label && (element.content?.trim() || element.children.length > 0)) {
        diagnostics.push(errorDiagnostic(
          "MYL2036",
          `Link \`${element.id}\` cannot replace visible link text with an aria-label.`,
          label.span,
        ));
      }
    }
    if (element.kind === "nav" || element.kind === "tabs") {
      const label = element.properties.find((property) => property.name === "label");
      if (!label || typeof label.value !== "string" || !label.value.trim()) {
        diagnostics.push(errorDiagnostic("MYL2037", `${element.kind} \`${element.id}\` requires a non-empty accessible label.`, element.span));
      } else {
        const normalized = label.value.trim().toLocaleLowerCase("en-US");
        const previous = landmarkNames.get(`${element.kind}:${normalized}`);
        if (previous) {
          diagnostics.push(errorDiagnostic(
            "MYL2038",
            `Duplicate ${element.kind} accessible name \`${label.value.trim()}\`.`,
            label.span,
          ));
        } else {
          landmarkNames.set(`${element.kind}:${normalized}`, element);
        }
      }
      if (element.kind === "tabs") {
        const selected = element.children
          .filter((child): child is UiElement => child.nodeKind === "element" && child.kind === "tab")
          .map((tab) => tab.properties.find((property) => property.name === "selected"))
          .filter((property) => property && property.expression === undefined && typeof property.value === "boolean");
        const tabCount = element.children.filter((child) => child.nodeKind === "element" && child.kind === "tab").length;
        if (selected.length === tabCount && selected.filter((property) => property!.value === true).length !== 1) {
          diagnostics.push(errorDiagnostic(
            "MYL2045",
            `Tabs \`${element.id}\` requires exactly one statically selected tab.`,
            element.span,
          ));
        }
      }
    }
    const hidden = element.properties.find((property) => property.name === "hidden");
    if (hidden && element.kind !== "panel") {
      diagnostics.push(errorDiagnostic("MYL2039", `Only tab panels may bind hidden state; \`${element.id}\` would hide authored content.`, hidden.span));
    }
    if (element.kind === "tab") {
      const controls = element.properties.find((property) => property.name === "controls");
      if (!controls || typeof controls.value !== "string") {
        diagnostics.push(errorDiagnostic("MYL2022", `Tab \`${element.id}\` requires a controls property naming its panel.`, element.span));
      }
      const association = element.properties.find((property) => property.name === "association");
      if (association && association.value !== "explicit" && association.value !== "positional") {
        diagnostics.push(errorDiagnostic("MYL2040", "Tab association must be `explicit` or `positional`.", association.span));
      }
      const focus = element.properties.find((property) => property.name === "focus");
      if (focus && focus.value !== "roving" && focus.value !== "sequential") {
        diagnostics.push(errorDiagnostic("MYL2041", "Tab focus must be `roving` or `sequential`.", focus.span));
      }
    }
    const staticHidden = element.properties.find((property) => property.name === "staticHidden");
    if (staticHidden && (element.kind !== "panel" || staticHidden.value !== true)) {
      diagnostics.push(errorDiagnostic("MYL2042", "Only a panel may declare `staticHidden true`.", staticHidden.span));
    }
  });
  for (const component of document.components) {
    validateComponentSemanticStructure(component.structure, languageVersion, diagnostics);
    visitStructure(component.structure, (element) =>
      validateClipboardFeedback(element, component.actions, languageVersion, diagnostics));
  }
  for (const attachment of document.presentationAttachments) {
    if (!elementIds.has(attachment.region)) {
      diagnostics.push(errorDiagnostic("MYL7008", `Presentation attachment \`${attachment.name}\` owns unknown region \`${attachment.region}\`.`, attachment.regionSpan));
    }
    if (attachment.status) {
      const status = elementIds.get(attachment.status);
      if (!status) diagnostics.push(errorDiagnostic("MYL7009", `Presentation attachment \`${attachment.name}\` references unknown status element \`${attachment.status}\`.`, attachment.span));
      else if (status.kind !== "text" && status.kind !== "label") {
        diagnostics.push(errorDiagnostic("MYL7009", `Presentation attachment status \`${attachment.status}\` must be text or label content.`, status.span));
      }
    }
  }
  validateMotionOwnership(document, diagnostics);
  validateAccessibleMotion(document, languageVersion, diagnostics);
  validateAccessibleClipboard(document, languageVersion, diagnostics);
  validateClipboardPlacement(document, diagnostics);
  validateHeadingOrder(document.structure, diagnostics);
  visitStructure(document.structure, (element) => {
    if (element.kind !== "tab") return;
    const controls = element.properties.find((property) => property.name === "controls");
    if (typeof controls?.value !== "string") return;
    const target = elementIds.get(controls.value);
    if (!target) {
      diagnostics.push(errorDiagnostic("MYL2022", `Tab \`${element.id}\` controls unknown panel \`${controls.value}\`.`, controls.span));
    } else if (target.kind !== "panel") {
      diagnostics.push(errorDiagnostic("MYL2022", `Tab \`${element.id}\` controls \`${controls.value}\`, which is not a panel.`, controls.span));
    }
  });

  for (const breakpoint of document.responsive) {
    if (breakpoint.maxWidth <= 0) diagnostics.push(errorDiagnostic("MYL2009", `Breakpoint \`${breakpoint.name}\` must have a positive max width.`, breakpoint.span));
    for (const rule of breakpoint.rules) {
      if (!elementIds.has(rule.element)) diagnostics.push(errorDiagnostic("MYL2010", `Responsive rule references unknown element \`${rule.element}\`.`, rule.span));
      if (!["stack", "hide", "show"].includes(rule.operation)) diagnostics.push(errorDiagnostic("MYL2011", `Unknown responsive operation \`${rule.operation}\`.`, rule.span));
    }
  }
  for (const token of document.designTokens) validateCssToken(token.name, token.value, token.span, diagnostics);
  visitStructure(document.structure, (element) => {
    if (element.kind !== "image") return;
    const source = element.properties.find((property) => property.name === "src");
    if (source && (typeof source.value !== "string" || !isSafeUrl(source.value))) {
      diagnostics.push(errorDiagnostic("MYL2020", `Image \`${element.id}\` has an unsafe or unsupported URL.`, source.span, "Use an http(s), root-relative, path-relative, or fragment URL."));
    }
    for (const name of ["width", "height"]) {
      const dimension = element.properties.find((property) => property.name === name);
      if (dimension && !dimension.expression
        && (typeof dimension.value !== "number" || !Number.isInteger(dimension.value) || dimension.value <= 0)) {
        diagnostics.push(errorDiagnostic("MYL2023", `Image \`${element.id}\` requires a positive integer ${name}.`, dimension.span));
      }
    }
  });

  if (document.softIntents.length > 0 && !v2) {
    if (!options.resolution && !options.allowUnresolved) {
      diagnostics.push(errorDiagnostic("MYL2100", `${document.softIntents.length} soft intent declaration(s) remain unresolved.`, document.softIntents[0]?.span, "Run `myelin resolve <file>` and review the generated resolution lock before building."));
    } else if (options.resolution && "lockVersion" in options.resolution) {
      validateResolution(document, options.resolution, diagnostics);
    }
  }
  return { diagnostics, valid: !diagnostics.some((diagnostic) => diagnostic.severity === "error") };
}

function validateDescriptionList(element: UiElement, diagnostics: Diagnostic[]): void {
  if (element.children.length === 0 || element.children.length % 2 !== 0) {
    diagnostics.push(errorDiagnostic("MYL2034", `Description list \`${element.id}\` requires term/description pairs.`, element.span));
    return;
  }
  for (let index = 0; index < element.children.length; index += 1) {
    const child = element.children[index];
    const expected = index % 2 === 0 ? "term" : "description";
    if (child.nodeKind !== "element" || child.kind !== expected) {
      diagnostics.push(errorDiagnostic("MYL2034", `Description list \`${element.id}\` must alternate term and description children.`, child.span));
    }
  }
}

function validateHeadingOrder(nodes: StructuralNode[], diagnostics: Diagnostic[]): void {
  let previous = 0;
  visitStructure(nodes, (element) => {
    if (element.kind !== "heading") return;
    const level = element.properties.find((property) => property.name === "level")?.value;
    if (typeof level !== "number") return;
    if (previous > 0 && level > previous + 1) {
      diagnostics.push(errorDiagnostic("MYL2044", `Heading \`${element.id}\` skips from level ${previous} to ${level}.`, element.span));
    }
    previous = level;
  });
}

function validateComponentSemanticStructure(
  nodes: StructuralNode[],
  languageVersion: LanguageVersion,
  diagnostics: Diagnostic[],
): void {
  const elementIds = new Map<string, UiElement>();
  const landmarkNames = new Map<string, UiElement>();
  visitStructure(nodes, (element) => {
    if (elementIds.has(element.id)) {
      diagnostics.push(errorDiagnostic("MYL2001", `Duplicate element id \`${element.id}\`.`, element.span));
    } else {
      elementIds.set(element.id, element);
    }
    if (additiveSemanticDocumentKinds.has(element.kind) && languageVersion !== "0.6" && languageVersion !== "0.7" && languageVersion !== "0.8") {
      diagnostics.push(errorDiagnostic("MYL3018", `Element kind \`${element.kind}\` requires languageVersion 0.6.`, element.span));
    }
    for (const property of element.properties) {
      if (additiveSemanticDocumentProperties.has(property.name)
        && languageVersion !== "0.6" && languageVersion !== "0.7" && languageVersion !== "0.8") {
        diagnostics.push(errorDiagnostic("MYL3018", `Property \`${property.name}\` requires languageVersion 0.6.`, property.span));
      }
    }
    if ((element.kind === "symbol" || element.kind === "cue") && (!element.content || !symbolNames.has(element.content))) {
      diagnostics.push(errorDiagnostic(
        "MYL2031",
        `Symbol \`${element.id}\` requires one of: ${[...symbolNames].join(", ")}.`,
        element.span,
      ));
    }
    if (element.kind === "break" && (element.content || element.children.length > 0)) {
      diagnostics.push(errorDiagnostic("MYL2032", `Break \`${element.id}\` cannot have content or children.`, element.span));
    }
    if ((element.kind === "list" || element.kind === "ordered-list") && element.children.length === 0) {
      diagnostics.push(errorDiagnostic("MYL2033", `${element.kind} \`${element.id}\` requires at least one item.`, element.span));
    }
    if (element.kind === "description-list") validateDescriptionList(element, diagnostics);
    if ((element.kind === "term" || element.kind === "description")
      && !findParent(nodes, element.id, (parent) => parent.kind === "description-list")) {
      diagnostics.push(errorDiagnostic("MYL2034", `${element.kind} \`${element.id}\` must be a direct child of a description-list.`, element.span));
    }
    if (element.kind === "list-item"
      && !findParent(nodes, element.id, (parent) => parent.kind === "list" || parent.kind === "ordered-list")) {
      diagnostics.push(errorDiagnostic("MYL2033", `List item \`${element.id}\` must be a direct child of a list or ordered-list.`, element.span));
    }
    const role = element.properties.find((property) => property.name === "role");
    if (role && (typeof role.value !== "string"
      || !semanticRolePattern.test(role.value)
      || (languageVersion === "0.7" && !editorialRoles.has(role.value)))) {
      diagnostics.push(errorDiagnostic("MYL2021", `Element \`${element.id}\` uses unknown editorial role \`${String(role.value)}\`.`, role.span));
    }
    const typography = element.properties.find((property) => property.name === "typography");
    if (typography && languageVersion !== "0.7" && languageVersion !== "0.8") {
      diagnostics.push(errorDiagnostic(
        "MYL3018",
        `Typography role on \`${element.id}\` requires languageVersion 0.7.`,
        typography.span,
      ));
    } else if (typography && (typeof typography.value !== "string" || !typographyRoles.has(typography.value))) {
      diagnostics.push(errorDiagnostic(
        "MYL2045",
        `Element \`${element.id}\` uses unknown typography role \`${String(typography.value)}\`.`,
        typography.span,
      ));
    }
    const variant = element.properties.find((property) => property.name === "variant");
    if (variant && languageVersion !== "0.7") {
      diagnostics.push(errorDiagnostic(
        "MYL3018",
        `Presentation variant on \`${element.id}\` requires languageVersion 0.7.`,
        variant.span,
      ));
    } else if (variant && (typeof variant.value !== "string" || !presentationVariants.has(variant.value))) {
      diagnostics.push(errorDiagnostic(
        "MYL2046",
        `Element \`${element.id}\` uses unknown presentation variant \`${String(variant.value)}\`.`,
        variant.span,
      ));
    } else if (variant && presentationVariantRoles.get(variant.value as string) !== role?.value) {
      diagnostics.push(errorDiagnostic(
        "MYL2046",
        `Presentation variant \`${String(variant.value)}\` on \`${element.id}\` requires role \`${presentationVariantRoles.get(variant.value as string)}\`.`,
        variant.span,
      ));
    }
    if (element.kind === "link") {
      const href = element.properties.find((property) => property.name === "href");
      if (!href || (!href.expression && (typeof href.value !== "string" || !isSafeUrl(href.value)))) {
        diagnostics.push(errorDiagnostic("MYL2020", `Link \`${element.id}\` requires a safe href.`, element.span));
      }
      const target = element.properties.find((property) => property.name === "target");
      const rel = element.properties.find((property) => property.name === "rel");
      if (target && (typeof target.value !== "string" || !["_self", "_blank"].includes(target.value))) {
        diagnostics.push(errorDiagnostic("MYL2035", `Link \`${element.id}\` uses unsupported target \`${String(target.value)}\`.`, target.span));
      }
      if (target?.value === "_blank") {
        const tokens = typeof rel?.value === "string" ? new Set(rel.value.split(/\s+/u).filter(Boolean)) : new Set<string>();
        if (!tokens.has("noopener") || !tokens.has("noreferrer")) {
          diagnostics.push(errorDiagnostic("MYL2035", `Link \`${element.id}\` with target _blank requires rel "noopener noreferrer".`, target.span));
        }
      }
      const label = element.properties.find((property) => property.name === "label");
      if (label && (element.content?.trim() || element.children.length > 0)) {
        diagnostics.push(errorDiagnostic("MYL2036", `Link \`${element.id}\` cannot replace visible link text with an aria-label.`, label.span));
      }
    }
    if (element.kind === "nav" || element.kind === "tabs") {
      const label = element.properties.find((property) => property.name === "label");
      if (!label || typeof label.value !== "string" || !label.value.trim()) {
        diagnostics.push(errorDiagnostic("MYL2037", `${element.kind} \`${element.id}\` requires a non-empty accessible label.`, element.span));
      } else {
        const normalized = label.value.trim().toLocaleLowerCase("en-US");
        const key = `${element.kind}:${normalized}`;
        if (landmarkNames.has(key)) {
          diagnostics.push(errorDiagnostic("MYL2038", `Duplicate ${element.kind} accessible name \`${label.value.trim()}\`.`, label.span));
        } else {
          landmarkNames.set(key, element);
        }
      }
    }
    if (element.kind === "tabs") {
      const tabs = element.children.filter((child): child is UiElement => child.nodeKind === "element" && child.kind === "tab");
      const selected = tabs
        .map((tab) => tab.properties.find((property) => property.name === "selected"))
        .filter((property) => property && property.expression === undefined && typeof property.value === "boolean");
      if (selected.length === tabs.length && selected.filter((property) => property!.value === true).length !== 1) {
        diagnostics.push(errorDiagnostic("MYL2045", `Tabs \`${element.id}\` requires exactly one statically selected tab.`, element.span));
      }
    }
    const hidden = element.properties.find((property) => property.name === "hidden");
    if (hidden && element.kind !== "panel") {
      diagnostics.push(errorDiagnostic("MYL2039", `Only tab panels may bind hidden state; \`${element.id}\` would hide authored content.`, hidden.span));
    }
    if (element.kind === "tab") {
      const controls = element.properties.find((property) => property.name === "controls");
      if (!controls || typeof controls.value !== "string") {
        diagnostics.push(errorDiagnostic("MYL2022", `Tab \`${element.id}\` requires a controls property naming its panel.`, element.span));
      }
      const association = element.properties.find((property) => property.name === "association");
      if (association && association.value !== "explicit" && association.value !== "positional") {
        diagnostics.push(errorDiagnostic("MYL2040", "Tab association must be `explicit` or `positional`.", association.span));
      }
      const focus = element.properties.find((property) => property.name === "focus");
      if (focus && focus.value !== "roving" && focus.value !== "sequential") {
        diagnostics.push(errorDiagnostic("MYL2041", "Tab focus must be `roving` or `sequential`.", focus.span));
      }
    }
    const staticHidden = element.properties.find((property) => property.name === "staticHidden");
    if (staticHidden && (element.kind !== "panel" || staticHidden.value !== true)) {
      diagnostics.push(errorDiagnostic("MYL2042", "Only a panel may declare `staticHidden true`.", staticHidden.span));
    }
    if (element.kind === "image") {
      const source = element.properties.find((property) => property.name === "src");
      if (source && (typeof source.value !== "string" || !isSafeUrl(source.value))) {
        diagnostics.push(errorDiagnostic("MYL2020", `Image \`${element.id}\` has an unsafe or unsupported URL.`, source.span));
      }
    }
    validateExperienceElement(element, languageVersion, diagnostics);
  });
  validateHeadingOrder(nodes, diagnostics);
  visitStructure(nodes, (element) => {
    if (element.kind !== "tab") return;
    const controls = element.properties.find((property) => property.name === "controls");
    if (typeof controls?.value !== "string") return;
    const target = elementIds.get(controls.value);
    if (!target) {
      diagnostics.push(errorDiagnostic("MYL2022", `Tab \`${element.id}\` controls unknown panel \`${controls.value}\`.`, controls.span));
    } else if (target.kind !== "panel") {
      diagnostics.push(errorDiagnostic("MYL2022", `Tab \`${element.id}\` controls \`${controls.value}\`, which is not a panel.`, controls.span));
    }
  });
}

function findParent(
  nodes: StructuralNode[],
  target: string,
  predicate: (element: UiElement) => boolean,
  parent?: UiElement,
): boolean {
  for (const node of nodes) {
    if (node.nodeKind === "element" && node.id === target) return Boolean(parent && predicate(parent));
    if (findParent(node.children, target, predicate, node.nodeKind === "element" ? node : parent)) return true;
  }
  return false;
}

function validateCapabilityLanguage(
  document: MyelinDocument,
  languageVersion: LanguageVersion,
  diagnostics: Diagnostic[],
): void {
  const contracts = document.capabilities;
  const requirements = [
    ...document.capabilityRequirements,
    ...document.components.flatMap((component) => component.capabilityRequirements),
  ];
  const actions = [...document.actions, ...document.components.flatMap((component) => component.actions)];
  const awaits = actions.flatMap((action) => allActionSteps(action.steps).filter((step) => step.kind === "await"));
  const phaseInvariant = [...document.invariants, ...document.components.flatMap((component) => component.invariants)]
    .find((invariant) => invariant.phase);
  if (
    languageVersion !== "0.4" && languageVersion !== "0.5" && languageVersion !== "0.6" && languageVersion !== "0.7" && languageVersion !== "0.8"
    && (contracts.length || requirements.length || awaits.length || phaseInvariant
      || hasCapabilitySupplies(document.structure)
      || document.components.some((component) => hasCapabilitySupplies(component.structure)))
  ) {
    diagnostics.push(errorDiagnostic(
      "MYL3018",
      "Capability contracts, requirements, forwarding, awaits, and phase invariants require languageVersion 0.4.",
      contracts[0]?.span ?? requirements[0]?.span ?? awaits[0]?.span ?? phaseInvariant?.span ?? document.span,
    ));
    return;
  }
  if (languageVersion !== "0.4" && languageVersion !== "0.5" && languageVersion !== "0.6" && languageVersion !== "0.7" && languageVersion !== "0.8") return;

  const contractNames = new Set<string>();
  for (const contract of contracts) {
    if (contractNames.has(contract.name)) diagnostics.push(errorDiagnostic("MYL5001", `Duplicate capability contract \`${contract.name}\`.`, contract.span));
    contractNames.add(contract.name);
    if (contract.permissions.length === 0) diagnostics.push(errorDiagnostic("MYL5006", `Capability \`${contract.name}\` must declare explicit permissions.`, contract.span));
    if (contract.effects.length === 0) diagnostics.push(errorDiagnostic("MYL5002", `Capability \`${contract.name}\` must declare at least one effect.`, contract.span));
    const operationNames = new Set<string>();
    const permissions = new Set<string>();
    for (const permission of contract.permissions) {
      const key = `${permission.name}:${String(permission.value)}`;
      if (permissions.has(key)) diagnostics.push(errorDiagnostic("MYL5006", `Duplicate permission \`${permission.name}\`.`, permission.span));
      permissions.add(key);
      if (contract.effectClass === "network" && permission.name === "origin") {
        const validOrigin = typeof permission.value === "string" && isExactNetworkOrigin(permission.value);
        if (!validOrigin) diagnostics.push(errorDiagnostic("MYL5006", "Network origins must be exact HTTPS or loopback development origins without wildcards, credentials, paths, queries, or fragments.", permission.span));
      }
    }
    for (const effect of contract.effects) {
      if (operationNames.has(effect.name)) diagnostics.push(errorDiagnostic("MYL5001", `Duplicate effect operation \`${effect.name}\` in \`${contract.name}\`.`, effect.span));
      operationNames.add(effect.name);
      if (effect.failures.length === 0) diagnostics.push(errorDiagnostic("MYL5002", `Effect \`${contract.name}.${effect.name}\` must declare a closed failure variant.`, effect.span));
      const failures = new Set<string>();
      for (const failure of effect.failures) {
        if (failures.has(failure.name)) diagnostics.push(errorDiagnostic("MYL5002", `Duplicate failure case \`${failure.name}\` in \`${contract.name}.${effect.name}\`.`, failure.span));
        failures.add(failure.name);
      }
      const sensitive = new Set<string>();
      for (const target of effect.sensitive) {
        if (sensitive.has(target)) diagnostics.push(errorDiagnostic("MYL5002", `Duplicate sensitive attribute for \`${target}\`.`, effect.span));
        sensitive.add(target);
      }

    }
  }
  for (const group of [document.capabilityRequirements, ...document.components.map((component) => component.capabilityRequirements)]) {
    const aliases = new Set<string>();
    for (const requirement of group) {
      if (aliases.has(requirement.alias)) diagnostics.push(errorDiagnostic("MYL5003", `Duplicate capability alias \`${requirement.alias}\`.`, requirement.span));
      aliases.add(requirement.alias);
    }
  }
  for (const action of actions) {
    const sites = new Set<string>();
    for (const step of allActionSteps(action.steps)) {
      if (step.kind !== "await") continue;
      if (sites.has(step.site)) diagnostics.push(errorDiagnostic("MYL5008", `Duplicate await site \`${step.site}\` in action \`${action.name}\`.`, step.span));
      sites.add(step.site);
      if (!step.policy) diagnostics.push(errorDiagnostic("MYL5011", `Await site \`${step.site}\` must declare exactly one concurrency policy.`, step.span));
      if (step.policy?.kind === "all" && !step.policy.key) diagnostics.push(errorDiagnostic("MYL5011", "`policy all` requires an explicit key expression.", step.policy.span));
      if (step.policy?.kind === "all" && step.policy.key?.kind === "literal" && typeof step.policy.key.value === "boolean") {
        diagnostics.push(errorDiagnostic("MYL5011", "`policy all` keys must be non-optional strings or finite numbers.", step.policy.key.span));
      }
      if (!step.outcome) diagnostics.push(errorDiagnostic("MYL5009", `Await site \`${step.site}\` must declare success, failure, and cancelled branches.`, step.span));
      if (step.retry?.kind === "bounded" && !step.timeout && !step.product) diagnostics.push(errorDiagnostic("MYL5012", "A bounded retry policy requires an explicit finite timeout.", step.retry.span));
      if (step.retry?.kind === "bounded" && new Set(step.retry.failures).size !== step.retry.failures.length) {
        diagnostics.push(errorDiagnostic("MYL5012", "Retry failure names must be unique.", step.retry.span));
      }
    }
  }
  const asyncActions = new Map(actions.filter((action) => allActionSteps(action.steps).some((step) => step.kind === "await")).map((action) => [action.name, action]));
  for (const invariant of [...document.invariants, ...document.components.flatMap((component) => component.invariants)]) {
    if (invariant.class !== "after" || !invariant.action) continue;
    const action = asyncActions.get(invariant.action);
    if (action && !invariant.phase) diagnostics.push(errorDiagnostic("MYL5013", `Async action \`${invariant.action}\` requires a phase-qualified invariant.`, invariant.span));
    if (invariant.phase && (!action || !validPhase(action, invariant.phase))) diagnostics.push(errorDiagnostic("MYL5014", `Unknown async phase \`${invariant.phase}\` for action \`${invariant.action}\`.`, invariant.span));
  }
}

function isExactNetworkOrigin(value: string): boolean {
  if (value.includes("*")) return false;
  try {
    const url = new URL(value);
    return (url.protocol === "https:"
        || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)))
      && !url.username
      && !url.password
      && url.pathname === "/"
      && !url.search
      && !url.hash
      && url.origin === value;
  } catch {
    return false;
  }
}

function hasCapabilitySupplies(nodes: StructuralNode[]): boolean {
  let found = false;
  visitNodes(nodes, (node) => {
    if (node.nodeKind === "use" && node.capabilities.length > 0) found = true;
  });
  return found;
}

function validPhase(action: MyelinDocument["actions"][number], phase: string): boolean {
  const [site, outcome] = phase.split(".");
  return Boolean(site && outcome && ["start", "success", "failure", "cancelled", "next"].includes(outcome)
    && allActionSteps(action.steps).some((step) => step.kind === "await" && step.site === site));
}

function allActionSteps(steps: import("./types.js").ActionStep[]): import("./types.js").ActionStep[] {
  return steps.flatMap((step) => {
    if (step.kind !== "await" || !step.outcome) return [step];
    return [
      step,
      ...allActionSteps(step.outcome.success.steps),
      ...step.outcome.failure.cases.flatMap((branch) => allActionSteps(branch.steps)),
      ...(step.outcome.failure.otherwise ? allActionSteps(step.outcome.failure.otherwise.steps) : []),
      ...(step.outcome.failure.finally ? allActionSteps(step.outcome.failure.finally.steps) : []),
      ...allActionSteps(step.outcome.cancelled.steps),
    ];
  });
}

function validateLegacyLanguage(document: MyelinDocument, diagnostics: Diagnostic[]): void {
  for (const declaration of document.state) {
    if (declaration.valueType.kind !== "scalar" || !["string", "number", "boolean"].includes(declaration.valueType.name)) {
      diagnostics.push(errorDiagnostic("MYL3018", `Type \`${typeName(declaration.valueType)}\` requires languageVersion 0.2.`, declaration.valueType.span));
    }
    if (declaration.initial.kind !== "literal") {
      diagnostics.push(errorDiagnostic("MYL3018", "State expressions require languageVersion 0.2.", declaration.initial.span));
    } else if (declaration.valueType.kind === "scalar" && typeof declaration.initial.value !== declaration.valueType.name) {
      diagnostics.push(errorDiagnostic("MYL2005", `Initial value for \`${declaration.name}\` does not match type \`${declaration.valueType.name}\`.`, declaration.initial.span));
    }
  }
  if (document.derived.length) diagnostics.push(errorDiagnostic("MYL3018", "Derived values require languageVersion 0.2.", document.derived[0]!.span));
  visitNodes(document.structure, (node) => {
    if (node.nodeKind === "condition") diagnostics.push(errorDiagnostic("MYL3018", "Structural conditions require languageVersion 0.2.", node.span));
    else if (node.nodeKind === "element") {
      for (const property of node.properties) {
        if (property.expression) diagnostics.push(errorDiagnostic("MYL3018", "Expression bindings require languageVersion 0.2.", property.span));
      }
    }
  });
  const state = new Map(document.state.map((declaration) => [declaration.name, declaration]));
  for (const action of document.actions) {
    if (action.guard) diagnostics.push(errorDiagnostic("MYL3018", "Action guards require languageVersion 0.2.", action.guard.span));
    for (const operation of action.operations) {
      const declaration = state.get(operation.state);
      if (!declaration) diagnostics.push(errorDiagnostic("MYL2006", `Action \`${action.name}\` references unknown state \`${operation.state}\`.`, operation.span));
      else if (operation.kind === "toggle" && (declaration.valueType.kind !== "scalar" || declaration.valueType.name !== "boolean")) {
        diagnostics.push(errorDiagnostic("MYL2007", `Only boolean state can be toggled; \`${operation.state}\` is ${typeName(declaration.valueType)}.`, operation.span));
      } else if (operation.kind === "set" && operation.value?.kind !== "literal") {
        diagnostics.push(errorDiagnostic("MYL3018", "Set expressions require languageVersion 0.2.", operation.value?.span ?? operation.span));
      } else if (
        operation.kind === "set"
        && operation.value?.kind === "literal"
        && declaration.valueType.kind === "scalar"
        && typeof operation.value.value !== declaration.valueType.name
      ) {
        diagnostics.push(errorDiagnostic("MYL2008", `Set value for \`${operation.state}\` does not match type \`${declaration.valueType.name}\`.`, operation.value.span));
      }
    }
  }
  for (const invariant of document.invariants) {
    if (invariant.class) diagnostics.push(errorDiagnostic("MYL3018", "Enforceable invariant classes require languageVersion 0.2.", invariant.span));
  }
}

function validateTypedLanguage(
  document: MyelinDocument,
  diagnostics: Diagnostic[],
  names: Map<string, TypeNode>,
  state: Map<string, MyelinDocument["state"][number]>,
  derived: Map<string, MyelinDocument["derived"][number]>,
  actions: Map<string, MyelinDocument["actions"][number]>,
  validateStructureBindings = true,
): void {
  const environment = { names, diagnostics };
  for (const declaration of document.state) {
    const type = checkExpression(declaration.initial, { names: new Map(), diagnostics, constantOnly: true }, declaration.valueType);
    if (type && !assignable(type, declaration.valueType)) {
      diagnostics.push(errorDiagnostic("MYL3003", `Initial expression has type ${typeName(type)}; expected ${typeName(declaration.valueType)}.`, declaration.initial.span));
    }
    checkConstantFinite(declaration.initial, diagnostics);
  }
  for (const declaration of document.derived) {
    const type = checkExpression(declaration.expression, environment, declaration.valueType);
    if (type && !assignable(type, declaration.valueType)) {
      diagnostics.push(errorDiagnostic("MYL3003", `Derived expression has type ${typeName(type)}; expected ${typeName(declaration.valueType)}.`, declaration.expression.span));
    }
    checkConstantFinite(declaration.expression, diagnostics);
  }
  validateDerivedCycles(document, derived, diagnostics);
  if (validateStructureBindings) visitNodes(document.structure, (node) => {
    if (node.nodeKind === "condition") {
      const type = checkExpression(node.expression, environment);
      if (!isBoolean(type)) diagnostics.push(errorDiagnostic("MYL3004", "Structural conditions must be boolean.", node.expression.span));
      checkConstantFinite(node.expression, diagnostics);
      return;
    }
    if (node.nodeKind !== "element") return;
    const seen = new Set<string>();
    for (const property of node.properties) {
      if (seen.has(property.name)) diagnostics.push(errorDiagnostic("MYL3002", `Duplicate property \`${property.name}\`.`, property.span));
      seen.add(property.name);
      if (!property.expression) continue;
      const expectedName = bindingTypes[node.kind]?.[property.name];
      if (!expectedName) {
        checkExpression(property.expression, environment);
        checkConstantFinite(property.expression, diagnostics);
        diagnostics.push(errorDiagnostic("MYL3021", `Property \`${property.name}\` is not a portable expression binding on ${node.kind}.`, property.span));
        continue;
      }
      const expected = scalarType(expectedName, property.span);
      const actual = checkExpression(property.expression, environment, expected);
      if (actual && !sameType(actual, expected)) {
        diagnostics.push(errorDiagnostic("MYL3003", `Binding has type ${typeName(actual)}; expected ${expectedName}.`, property.expression.span));
      }
      checkConstantFinite(property.expression, diagnostics);
    }
  });
  for (const action of document.actions) {
    const actionNames = new Map(names);
    if (action.parameter) actionNames.set(action.parameter.name, action.parameter.valueType);
    const actionEnvironment = { names: actionNames, diagnostics };
    if (action.guard) {
      const type = checkExpression(action.guard.expression, actionEnvironment);
      if (!isBoolean(type)) diagnostics.push(errorDiagnostic("MYL3004", "Action guards must be boolean.", action.guard.expression.span));
      checkConstantFinite(action.guard.expression, diagnostics);
    }
    for (const step of action.steps) {
      if (step.kind !== "copy") continue;
      const actual = checkExpression(step.value, actionEnvironment, scalarType("string", step.span));
      if (actual && (actual.kind !== "scalar" || actual.name !== "string")) {
        diagnostics.push(errorDiagnostic("MYL3003", `Clipboard content has type ${typeName(actual)}; expected string.`, step.value.span));
      }
      checkConstantFinite(step.value, diagnostics);
    }
    for (const operation of action.operations) {
      const declaration = state.get(operation.state);
      if (!declaration) {
        diagnostics.push(errorDiagnostic("MYL2006", `Action \`${action.name}\` references unknown state \`${operation.state}\`.`, operation.span));
        continue;
      }
      if (operation.kind === "toggle") {
        if (!isBoolean(declaration.valueType)) diagnostics.push(errorDiagnostic("MYL2007", `Only boolean state can be toggled; \`${operation.state}\` is ${typeName(declaration.valueType)}.`, operation.span));
      } else if (operation.value) {
        const type = checkExpression(operation.value, actionEnvironment, declaration.valueType);
        if (type && !assignable(type, declaration.valueType)) {
          diagnostics.push(errorDiagnostic("MYL3003", `Set expression has type ${typeName(type)}; expected ${typeName(declaration.valueType)}.`, operation.value.span));
        }
        checkConstantFinite(operation.value, diagnostics);
      }
    }
  }
  for (const invariant of document.invariants) {
    if (!invariant.class) {
      diagnostics.push(errorDiagnostic("MYL3016", "Legacy unclassified invariants are invalid in languageVersion 0.2.", invariant.span));
      continue;
    }
    if (!invariant.expression) {
      diagnostics.push(errorDiagnostic("MYL3011", "Invariant expression is missing.", invariant.span));
      continue;
    }
    const constantFailure = checkConstantFinite(invariant.expression, diagnostics);
    if (invariant.class === "static") {
      const before = diagnostics.length;
      const type = checkExpression(invariant.expression, { names, diagnostics, constantOnly: true });
      if (type && !isBoolean(type)) diagnostics.push(errorDiagnostic("MYL3014", "Invariant expression must be boolean.", invariant.expression.span));
      if (diagnostics.length === before && !constantFailure) {
        try {
          if (evaluateExpression(invariant.expression, { read: () => undefined }) !== true) {
            diagnostics.push(errorDiagnostic("MYL3013", "Static invariant evaluates to false.", invariant.expression.span));
          }
        } catch {
          diagnostics.push(errorDiagnostic("MYL3020", "Expression produced a non-finite number.", invariant.expression.span));
        }
      }
    } else if (invariant.class === "always") {
      const type = checkExpression(invariant.expression, environment);
      if (type && !isBoolean(type)) diagnostics.push(errorDiagnostic("MYL3014", "Invariant expression must be boolean.", invariant.expression.span));
    } else {
      if (!invariant.action || !actions.has(invariant.action)) {
        diagnostics.push(errorDiagnostic("MYL3015", `Unknown action \`${invariant.action ?? ""}\` in after invariant.`, invariant.span));
      }
      const snapshotFields = [...state.values(), ...derived.values()].map((declaration) => ({
        name: declaration.name,
        type: declaration.valueType,
        span: declaration.span,
      }));
      const snapshot: TypeNode = { kind: "record", fields: snapshotFields, span: invariant.expression.span };
      const type = checkExpression(invariant.expression, {
        names: new Map([["before", snapshot], ["after", snapshot]]),
        diagnostics,
        allowChanged: true,
        stateNames: new Set(state.keys()),
      });
      if (type && !isBoolean(type)) diagnostics.push(errorDiagnostic("MYL3014", "Invariant expression must be boolean.", invariant.expression.span));
    }
  }
}

function validateDuplicates(document: MyelinDocument, diagnostics: Diagnostic[]): void {
  const names = new Set<string>();
  for (const declaration of [...document.state, ...document.derived, ...document.information]) {
    if (names.has(declaration.name)) diagnostics.push(errorDiagnostic("MYL2012", `Duplicate information, state, or derived name \`${declaration.name}\`.`, declaration.span));
    names.add(declaration.name);
  }

  const actions = new Set<string>();
  for (const action of document.actions) {
    if (actions.has(action.name)) diagnostics.push(errorDiagnostic("MYL2014", `Duplicate action name \`${action.name}\`.`, action.span));
    actions.add(action.name);
  }
}

function informationDeclarations(declarations: MyelinDocument["information"]): {
  state: MyelinDocument["state"];
  derived: MyelinDocument["derived"];
} {
  const state: MyelinDocument["state"] = [];
  const derived: MyelinDocument["derived"] = [];
  for (const declaration of declarations) {
    if (declaration.kind === "status") {
      state.push({
        name: declaration.name,
        valueType: scalarType("string", declaration.span),
        initial: { kind: "literal", value: declaration.initialCase, span: declaration.span },
        span: declaration.span,
      });
    } else if (declaration.category === "derived") {
      derived.push({
        name: declaration.name,
        valueType: declaration.valueType,
        expression: declaration.value,
        span: declaration.span,
      });
    } else {
      state.push({
        name: declaration.name,
        valueType: declaration.valueType,
        initial: declaration.value,
        span: declaration.span,
      });
    }
  }
  return { state, derived };
}

function validateInformation(
  document: MyelinDocument,
  languageVersion: LanguageVersion,
  diagnostics: Diagnostic[],
): void {
  const declarations = [
    ...document.information,
    ...document.components.flatMap((component) => component.information),
  ];
  if (languageVersion !== "0.6" && languageVersion !== "0.7" && languageVersion !== "0.8") {
    if (declarations.length) diagnostics.push(errorDiagnostic(
      "MYL3018",
      "Information categories and closed status metadata require languageVersion 0.6.",
      declarations[0]!.span,
    ));
    return;
  }

  const groups = [
    {
      declarations: document.information,
      occupiedNames: new Map([...document.state, ...document.derived].map((declaration) =>
        [declaration.name, declaration.valueType])),
      initializerNames: new Map<string, TypeNode>(),
      validateNames: false,
    },
    ...document.components.map((component) => ({
      declarations: component.information,
      occupiedNames: new Map([...component.inputs, ...component.state, ...component.derived].map((declaration) =>
        [declaration.name, declaration.valueType])),
      initializerNames: new Map(component.inputs.map((input) => [input.name, input.valueType])),
      validateNames: true,
    })),
  ];
  for (const group of groups) {
    const names = new Set(group.occupiedNames.keys());
    const valueTypes = new Map(group.occupiedNames);
    const statusTypes = new Set<string>();
    for (const declaration of group.declarations) {
      if (group.validateNames && names.has(declaration.name)) {
        diagnostics.push(errorDiagnostic(
          "MYL6005",
          `Information declaration \`${declaration.name}\` collides with an input, state, derived, or information value.`,
          declaration.span,
        ));
      }
      names.add(declaration.name);
      if (declaration.kind === "status") {
        if (statusTypes.has(declaration.statusType)) {
          diagnostics.push(errorDiagnostic("MYL6005", `Duplicate status type \`${declaration.statusType}\`.`, declaration.statusTypeSpan));
        }
        statusTypes.add(declaration.statusType);
        valueTypes.set(declaration.name, scalarType("string", declaration.span));
        continue;
      }
      validateType(declaration.valueType, languageVersion, diagnostics);
      valueTypes.set(declaration.name, declaration.valueType);
    }
    for (const declaration of group.declarations) {
      if (declaration.kind === "status") continue;
      const actual = checkExpression(
        declaration.value,
        {
          names: declaration.category === "derived" ? valueTypes : group.initializerNames,
          diagnostics,
          constantOnly: declaration.category !== "derived" && group.initializerNames.size === 0,
        },
        declaration.valueType,
      );
      if (actual && !assignable(actual, declaration.valueType)) {
        diagnostics.push(errorDiagnostic(
          "MYL3003",
          `${declaration.category} value has type ${typeName(actual)}; expected ${typeName(declaration.valueType)}.`,
          declaration.value.span,
        ));
      }
      checkConstantFinite(declaration.value, diagnostics);
    }
  }
}

function validateType(type: TypeNode, languageVersion: LanguageVersion, diagnostics: Diagnostic[]): void {
  if (type.kind === "scalar") {
    if (!["string", "number", "boolean"].includes(type.name)) {
      diagnostics.push(errorDiagnostic("MYL3018", `Type \`${type.name}\` is not available in languageVersion ${languageVersion}.`, type.span));
    }
    return;
  }
  if (languageVersion === "0.1") {
    diagnostics.push(errorDiagnostic("MYL3018", `Type \`${typeName(type)}\` requires languageVersion 0.2.`, type.span));
  }
  if (type.kind === "list") validateType(type.element, languageVersion, diagnostics);
  if (type.kind === "optional") validateType(type.inner, languageVersion, diagnostics);
  if (type.kind === "record") {
    const seen = new Set<string>();
    for (const field of type.fields) {
      if (seen.has(field.name)) diagnostics.push(errorDiagnostic("MYL3002", `Duplicate record type field \`${field.name}\`.`, field.span));
      seen.add(field.name);
      validateType(field.type, languageVersion, diagnostics);
    }
  }
}

function validateDerivedCycles(
  document: MyelinDocument,
  derived: Map<string, MyelinDocument["derived"][number]>,
  diagnostics: Diagnostic[],
): void {
  const dependencies = new Map<string, Set<string>>();
  for (const declaration of document.derived) {
    dependencies.set(declaration.name, new Set(expressionNames(declaration.expression).filter((name) => derived.has(name))));
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (name: string): void => {
    if (visiting.has(name)) {
      diagnostics.push(errorDiagnostic("MYL3008", `Derived-value dependency cycle includes \`${name}\`.`, derived.get(name)?.span));
      return;
    }
    if (visited.has(name)) return;
    visiting.add(name);
    for (const dependency of dependencies.get(name) ?? []) visit(dependency);
    visiting.delete(name);
    visited.add(name);
  };
  for (const name of dependencies.keys()) visit(name);
}

function expressionNames(expression: Expression): string[] {
  const names: string[] = [];
  const visit = (value: unknown): void => {
    if (!value || typeof value !== "object") return;
    if ((value as Expression).kind === "name") names.push((value as Extract<Expression, { kind: "name" }>).name);
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (["span", "operatorSpan", "fieldSpan", "calleeSpan"].includes(key)) continue;
      if (Array.isArray(child)) child.forEach(visit);
      else visit(child);
    }
  };
  visit(expression);
  return names;
}

function checkConstantFinite(expression: Expression, diagnostics: Diagnostic[]): boolean {
  let childFailure = false;
  for (const child of expressionChildren(expression)) {
    childFailure = checkConstantFinite(child, diagnostics) || childFailure;
  }
  if (childFailure || !isConstantExpression(expression)) return childFailure;
  try {
    evaluateExpression(expression, { read: () => undefined });
  } catch (error) {
    if (error instanceof EvaluationFailure) {
      diagnostics.push(errorDiagnostic("MYL3020", "Expression produced a non-finite number.", expression.span));
      return true;
    }
  }
  return false;
}

function isConstantExpression(expression: Expression): boolean {
  if (expression.kind === "name") return false;
  if (expression.kind === "call" && expression.callee === "changed") return false;
  return expressionChildren(expression).every(isConstantExpression);
}

function expressionChildren(expression: Expression): Expression[] {
  switch (expression.kind) {
    case "literal":
    case "none":
    case "name":
      return [];
    case "list": return expression.items;
    case "record": return expression.fields.map((field) => field.value);
    case "interpolation": return expression.parts.filter((part): part is Expression => typeof part !== "string");
    case "unary": return [expression.operand];
    case "binary": return [expression.left, expression.right];
    case "conditional": return [expression.condition, expression.then, expression.else];
    case "is-none": return [expression.value];
    case "member": return [expression.object];
    case "index": return [expression.object, expression.index];
    case "call": return expression.args;
  }
}

function isBoolean(type: TypeNode | undefined): boolean {
  return type?.kind === "scalar" && type.name === "boolean";
}

function visitNodes(nodes: StructuralNode[], visitor: (node: StructuralNode) => void): void {
  for (const node of nodes) {
    visitor(node);
    visitNodes(node.children, visitor);
  }
}

function visitStructure(nodes: StructuralNode[], visitor: (element: UiElement) => void): void {
  for (const node of nodes) {
    if (node.nodeKind === "element") visitor(node);
    visitStructure(node.children, visitor);
  }
}

export function validateClipboardFeedback(
  element: UiElement,
  actions: readonly ActionDeclaration[],
  languageVersion: LanguageVersion,
  diagnostics: Diagnostic[],
): void {
  const properties = ["feedback", "feedbackLabel", "feedbackDuration", ...clipboardStatusProperties].map((name) =>
    element.properties.find((property) => property.name === name));
  const present = properties.find((property) => property !== undefined);
  if (!present) return;
  if (languageVersion !== "0.7" && languageVersion !== "0.8") {
    diagnostics.push(errorDiagnostic("MYL3018", "Clipboard feedback requires languageVersion 0.7.", present.span));
  }
  const [policy, label, duration] = properties;
  const persistent = policy?.value === "clipboard-status" && !policy.expression;
  if (persistent ? (label || duration || properties.slice(3).some((item) =>
    item?.expression || typeof item?.value !== "string" || !item.value.trim()))
    : (policy?.expression || policy?.value !== "clipboard-success"
    || label?.expression || typeof label?.value !== "string" || !label.value.trim()
    || duration?.expression || typeof duration?.value !== "number"
    || !Number.isInteger(duration.value) || duration.value < 1 || duration.value > 2147483647
    || properties.slice(3).some(Boolean))) {
    diagnostics.push(errorDiagnostic("MYL2047",
      'Clipboard feedback requires either clipboard-success with literal feedbackLabel and integer feedbackDuration (1..2147483647), or clipboard-status with literal nonempty feedbackTarget/Pending/Success/Failure/Recovery; policies cannot be mixed.',
      present.span));
  }
  if (persistent && (element.children.length > 0
    || (element.properties.some((item) => item.name === "content")
      ? !element.properties.some((item) => item.name === "content" && !item.expression && typeof item.value === "string" && item.value.trim())
      : !element.content?.trim())
    || element.properties.some((item) => item.name === "label" && (item.expression || typeof item.value !== "string" || !item.value.trim())))) {
    diagnostics.push(errorDiagnostic("MYL2047", "Clipboard status requires a stable nonempty literal button caption and accessible name.", present.span));
  }
  const actionName = element.properties.find((property) => property.name === "action")?.value;
  const action = actions.find((candidate) => candidate.name === actionName);
  if (element.kind !== "button"
    || (persistent && element.properties.some((property) => ["submit", "motionControl"].includes(property.name)))
    || element.properties.some((property) => ["submit", "motionControl"].includes(property.name)
      && (property.expression !== undefined || property.value !== false))
    || !action || action.parameter
    || action.steps.filter((step) => step.kind === "copy").length !== 1
    || action.steps.some((step) => step.kind === "await" || step.kind === "cancel")) {
    diagnostics.push(errorDiagnostic("MYL2048",
      "Clipboard feedback requires a regular button with a parameterless local action containing exactly one direct copy and no await or cancel.",
      present.span));
  }
}

function validateExperienceElement(
  element: UiElement,
  languageVersion: LanguageVersion,
  diagnostics: Diagnostic[],
): void {
  const reveal = element.properties.find((property) => property.name === "reveal");
  if (reveal && reveal.value !== true && (typeof reveal.value !== "string" || !revealPolicies.has(reveal.value))) {
    diagnostics.push(errorDiagnostic("MYL2025", `Element \`${element.id}\` uses unknown reveal policy \`${String(reveal.value)}\`.`, reveal.span));
  }
  const transition = element.properties.find((property) => property.name === "transition");
  if (transition && (typeof transition.value !== "string" || !transitionPolicies.has(transition.value))) {
    diagnostics.push(errorDiagnostic("MYL2026", `Element \`${element.id}\` uses unknown interaction transition \`${String(transition.value)}\`.`, transition.span));
  }
  const motion = element.properties.find((property) => property.name === "motion");
  if (motion && (typeof motion.value !== "string" || !motionPolicies.has(motion.value))) {
    diagnostics.push(errorDiagnostic("MYL2027", `Element \`${element.id}\` uses unknown motion policy \`${String(motion.value)}\`.`, motion.span));
  }
  const motionControl = element.properties.find((property) => property.name === "motionControl");
  if (motionControl && (element.kind !== "button" || motionControl.value !== true)) {
    diagnostics.push(errorDiagnostic("MYL2028", `Element \`${element.id}\` must be a button with \`motionControl true\`.`, motionControl.span));
  }
  for (const propertyName of ["enabledLabel", "disabledLabel"]) {
    const property = element.properties.find(({ name }) => name === propertyName);
    if (property && (element.kind !== "button" || motionControl?.value !== true
      || typeof property.value !== "string" || property.value.trim().length === 0)) {
      diagnostics.push(errorDiagnostic("MYL2043", `Property \`${propertyName}\` requires a motion-control button and a non-empty text value.`, property.span));
    }
  }
  if ((reveal || transition || motion || motionControl) && languageVersion !== "0.6" && languageVersion !== "0.7" && languageVersion !== "0.8") {
    diagnostics.push(errorDiagnostic("MYL3018", "Reveal, interaction-transition, and motion lifecycle policies require languageVersion 0.6.", (reveal ?? transition ?? motion ?? motionControl)!.span));
  }
}

function validateMotionOwnership(document: MyelinDocument, diagnostics: Diagnostic[]): void {
  let ownerCount = 0;
  const visit = (nodes: StructuralNode[], owner: UiElement | undefined): void => {
    for (const node of nodes) {
      if (node.nodeKind !== "element") {
        visit(node.children, owner);
        continue;
      }
      const motion = node.properties.find((property) => property.name === "motion");
      const motionControl = node.properties.find((property) => property.name === "motionControl");
      let nextOwner = owner;
      if (motion) {
        ownerCount += 1;
        if (node.kind !== "screen") {
          diagnostics.push(errorDiagnostic("MYL2029", `Motion policy owner \`${node.id}\` must be a screen.`, motion.span));
        }
        if (owner || ownerCount > 1) {
          diagnostics.push(errorDiagnostic("MYL2029", "A document may declare only one non-nested motion policy owner.", motion.span));
        }
        nextOwner = node;
      }
      if (motionControl && !nextOwner) {
        diagnostics.push(errorDiagnostic("MYL2029", `Motion control \`${node.id}\` must be inside the document's motion policy screen.`, motionControl.span));
      }
      visit(node.children, nextOwner);
    }
  };
  visit(document.structure, undefined);
  for (const component of document.components) {
    visitStructure(component.structure, (element) => {
      const property = element.properties.find(({ name }) => name === "motion" || name === "motionControl");
      if (property) {
        diagnostics.push(errorDiagnostic("MYL2029", "Motion policy owners and controls must be declared in document structure, not reusable components.", property.span));
      }
    });
  }
}

function validateResolution(document: MyelinDocument, resolution: ResolutionLock, diagnostics: Diagnostic[]): void {
  if (resolution.sourceHash !== document.sourceHash) {
    diagnostics.push(errorDiagnostic("MYL2101", "Resolution lock does not match the current source.", document.span, "Re-run `myelin resolve` and review the changed decisions."));
  }
  for (const intent of document.softIntents) {
    const matches = resolution.decisions.filter((decision) => decision.softIntentId === intent.id);
    if (matches.length === 0) diagnostics.push(errorDiagnostic("MYL2102", `Resolution lock is missing decision \`${intent.id}\`.`, intent.span));
    if (matches.length > 1) diagnostics.push(errorDiagnostic("MYL2103", `Resolution lock contains duplicate decision \`${intent.id}\`.`, intent.span));
  }
  for (const decision of resolution.decisions) {
    const intent = document.softIntents.find((candidate) => candidate.id === decision.softIntentId);
    if (!intent) {
      diagnostics.push(errorDiagnostic("MYL2104", `Resolution lock contains unknown decision \`${decision.softIntentId}\`.`, document.span));
      continue;
    }
    if (decision.kind !== intent.kind || decision.prompt !== intent.prompt) {
      diagnostics.push(errorDiagnostic("MYL2105", `Resolution decision \`${decision.softIntentId}\` does not match its source-bound kind and prompt.`, intent.span));
    }
    for (const [name, value] of Object.entries(decision.values)) validateCssToken(name, value, document.span, diagnostics);
  }
}

function validateCssToken(name: string, value: Literal, span: MyelinDocument["span"], diagnostics: Diagnostic[]): void {
  if (/(?:^|\.)(?:capabilit(?:y|ies)|grant|adapter|origin|scope|event|payment|file|operation|effect|permission|policy|retry|timeout|cancel)(?:\.|$)/iu.test(name)) {
    diagnostics.push(errorDiagnostic("MYL2106", `Resolution decision \`${name}\` is security-relevant and cannot be created or widened by soft intent.`, span));
  }
  if (!/^[a-z][a-z0-9]*(?:\.[a-z][a-z0-9-]*)+$/i.test(name)) diagnostics.push(errorDiagnostic("MYL2021", `Design token name \`${name}\` is not safe for CSS output.`, span));
  if (typeof value === "string" && (
    /[{};]/.test(value)
    || /\/\*|\*\//.test(value)
    || /url\s*\(/i.test(value)
    || /expression\s*\(|@import/i.test(value)
    || /[\u0000-\u001f\u007f]/.test(value)
  )) {
    diagnostics.push(errorDiagnostic("MYL2022", `Design token \`${name}\` contains unsupported CSS syntax.`, span, "Token values must be inert CSS values and cannot contain declarations, blocks, comments, or url()."));
  }
}

function isSafeUrl(value: string): boolean {
  const trimmed = value.trim();
  if (/^asset:[A-Za-z][A-Za-z0-9_-]{0,63}(?:@[A-Za-z][A-Za-z0-9_-]{0,31})?$/u.test(trimmed)) return true;
  if (!trimmed || trimmed.startsWith("//") || trimmed.includes("\\") || /&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]+);/i.test(trimmed) || /[\u0000-\u001f\u007f]/.test(trimmed)) return false;
  if (/^(?:https?:|\/|\.{1,2}\/|#)/i.test(trimmed)) return true;
  return !trimmed.includes(":");
}

export function evaluateInitialState(document: MyelinDocument): Record<string, RuntimeValue> {
  return Object.fromEntries(document.state.map((declaration) => [
    declaration.name,
    evaluateExpression(declaration.initial, { read: () => undefined }),
  ]));
}
