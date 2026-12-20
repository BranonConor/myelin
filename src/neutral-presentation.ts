import { errorDiagnostic, MyelinError } from "./diagnostics.js";
import { hashValue } from "./hash.js";
import type { MyelinConfig } from "./config.js";
import type { Diagnostic, LanguageVersion, Literal, MyelinDocument, ResolvedMyelin, ResponsiveBreakpoint, StructuralNode, UiElement } from "./types.js";

export const neutralProperties = {
  layout: ["stack", "row", "grid"],
  density: ["compact", "comfortable", "spacious"],
  measure: ["reading", "content", "full"],
  surface: ["plain", "subtle"],
} as const;
export const neutralDefaults: Record<string, Literal> = {
  "color.background": "#ffffff", "color.surface": "#f1f3f5", "color.text": "#1d2433",
  "color.accent": "#3659c9", "color.scheme": "normal",
  "font.body": "system-sans", "font.heading": "system-sans", "font.mono": "system-mono",
  "radius.control": "4px", "space.unit": "0.5rem", "measure.reading": "65ch", "measure.content": "80rem",
};
const fonts: Record<string, string> = {
  "system-sans": "system-ui, sans-serif", "system-serif": "Georgia, serif",
  "system-mono": "ui-monospace, monospace",
};
const containers = new Set(["screen", "section", "group", "header", "nav", "article", "aside", "footer",
  "form", "list", "ordered-list", "list-item", "description-list", "panel"]);
const textKinds = new Set(["heading", "text", "link", "button", "input", "code", "codeblock",
  "term", "description", "label", "bold", "strong", "italic", "emphasis"]);
const typography: Record<string, [string, string, string]> = {
  display: ["3rem/1.15", "heading", "600"], heading: ["1.5rem/1.25", "heading", "600"],
  lede: ["1.25rem/1.5", "body", "400"], body: ["1rem/1.5", "body", "400"],
  eyebrow: [".875rem/1.5", "body", "400"], label: [".875rem/1.5", "body", "400"],
  mono: ["1rem/1.5", "mono", "400"], code: ["1rem/1.5", "mono", "400"],
  button: ["1rem/1.5", "body", "400"],
};
const knownProperties = new Set([
  ...Object.keys(neutralProperties), "columns", "typography", "role", "variant",
  "content", "level", "action", "disabled", "label", "href", "target", "rel", "src", "alt", "width", "height",
  "form", "field", "type", "required", "minLength", "maxLength", "pattern", "value",
  "controls", "selected", "association", "focus", "hidden", "staticHidden", "live", "labelledBy", "submit",
  "reveal", "transition", "motion", "motionControl", "motionStatus", "motionFollowLabel",
  "motionPausedLabel", "motionReducedLabel", "motionPausedReducedLabel", "enabledLabel", "disabledLabel",
  "feedback", "feedbackLabel", "feedbackDuration", "feedbackTarget", "feedbackPending", "feedbackSuccess",
  "feedbackFailure", "feedbackRecovery",
]);

function elements(nodes: StructuralNode[]): UiElement[] {
  return nodes.flatMap((node) => [
    ...(node.nodeKind === "element" ? [node] : []),
    ...elements(node.children),
  ]);
}

export function validNeutralToken(name: string, value: Literal): boolean {
  if (!Object.hasOwn(neutralDefaults, name) || typeof value !== "string") return false;
  if (name === "color.scheme") return ["normal", "light", "dark"].includes(value);
  if (name.startsWith("color.")) return /^#[0-9a-f]{6}$/iu.test(value);
  if (name.startsWith("font.")) return Object.hasOwn(fonts, value);
  const dimensions: Record<string, [string, number, number]> = {
    "radius.control": ["px", 0, 24], "space.unit": ["rem", .125, 2],
    "measure.reading": ["ch", 20, 100], "measure.content": ["rem", 20, 120],
  };
  const [unit, min, max] = dimensions[name]!;
  const match = /^(\d+(?:\.\d+)?|\.\d+)(px|rem|ch)$/u.exec(value);
  return Boolean(match && match[2] === unit && Number(match[1]) >= min && Number(match[1]) <= max);
}

export function validateNeutralConfig(document: MyelinDocument, config: MyelinConfig): Diagnostic[] {
  return document.languageVersion === "0.8" && config.presentation !== undefined
    ? [errorDiagnostic("MYL8004", "0.8 does not accept legacy presentation bindings; retain the exact 0.7 compiler until typed attachment migration.", document.span)]
    : [];
}

export function validateNeutralPresentation(document: MyelinDocument, languageVersion: LanguageVersion = document.languageVersion): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const modern = languageVersion === "0.8";
  const owners = [{ structure: document.structure, responsive: document.responsive },
    ...document.components.map((component) => ({ structure: component.structure, responsive: component.responsive ?? [] }))];
  for (const owner of owners) {
    const nodes = elements(owner.structure);
    for (const node of nodes) {
      const seen = new Set<string>();
      for (const property of node.properties) {
        const isNew = Object.hasOwn(neutralProperties, property.name) || property.name === "columns";
        if (!modern) {
          if (isNew) diagnostics.push(errorDiagnostic("MYL3018", `${property.name} requires languageVersion 0.8.`, property.span));
          continue;
        }
        const fail = (message: string, code = "MYL8001") =>
          diagnostics.push(errorDiagnostic(code, message, property.span));
        if (seen.has(property.name)) fail(`Duplicate property ${property.name}.`);
        seen.add(property.name);
        if (!knownProperties.has(property.name)) fail(`Unknown 0.8 property ${property.name}.`);
        if (["role", "variant", "enabledLabel", "disabledLabel"].includes(property.name)
          || (property.name === "motion" && property.value === "user-toggle")) {
          fail(`Legacy presentation ${property.name} is unavailable in 0.8; author a composition or retain the exact legacy version.`, "MYL8004");
        }
        if (isNew && (!containers.has(node.kind) || property.expression)) {
          fail(`${property.name} requires a literal on a layout container.`);
        }
        if (Object.hasOwn(neutralProperties, property.name)) {
          const choices: readonly string[] = neutralProperties[property.name as keyof typeof neutralProperties];
          if (typeof property.value !== "string" || !choices.includes(property.value)) fail(`Invalid ${property.name}; expected ${choices.join(", ")}.`);
        }
        if (property.name === "columns" && (!Number.isInteger(property.value)
          || Number(property.value) < 1 || Number(property.value) > 6
          || node.properties.find((item) => item.name === "layout")?.value !== "grid")) {
          fail("columns requires an integer from 1 through 6 on layout grid.");
        }
        if (property.name === "typography" && (!textKinds.has(node.kind) || property.expression)) {
          fail("typography requires an addressable text element or control and a literal category.");
        }
        if (node.kind === "phrase" && property.name !== "content") fail("Transparent phrase accepts only content; use label for addressable presentation.");
      }
      if (modern && (node.kind === "symbol" || node.kind === "cue") && node.content === "brand") {
        diagnostics.push(errorDiagnostic("MYL8004", "The legacy brand glyph is not portable brand content; author text or a typed asset.", node.span));
      }
    }
    if (modern) diagnostics.push(...validateResponsive(owner.structure, owner.responsive));
  }
  if (modern) {
    if (document.presentationAttachments.length > 0) {
      diagnostics.push(errorDiagnostic("MYL8004", "0.8 decorative attachments require a future typed migration contract.", document.presentationAttachments[0]!.span));
    }
    const seen = new Set<string>();
    for (const token of document.designTokens) {
      if (seen.has(token.name) || !validNeutralToken(token.name, token.value)) {
        diagnostics.push(errorDiagnostic("MYL8002", `Invalid or duplicate 0.8 token ${token.name}; see RFC 0010 for its typed domain.`, token.span));
      }
      seen.add(token.name);
    }
  }
  return diagnostics;
}

function validateResponsive(nodes: StructuralNode[], breakpoints: ResponsiveBreakpoint[]): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const targets = new Map(elements(nodes).map((node) => [node.id, node]));
  const names = new Set<string>();
  for (const breakpoint of breakpoints) {
    if (names.has(breakpoint.name) || !Number.isFinite(breakpoint.maxWidth) || breakpoint.maxWidth <= 0 || breakpoint.maxWidth > 10000) {
      diagnostics.push(errorDiagnostic("MYL8003", "Responsive names must be unique and widths finite in (0, 10000].", breakpoint.span));
    }
    names.add(breakpoint.name);
    const rules = new Set<string>();
    for (const rule of breakpoint.rules) {
      const target = targets.get(rule.element);
      const key = `${rule.operation}:${rule.element}`;
      if (!target || target.kind === "phrase" || !["stack", "hide", "show"].includes(rule.operation)
        || (rule.operation === "stack" && !containers.has(target.kind)) || rules.has(key)) {
        diagnostics.push(errorDiagnostic("MYL8003", "Responsive rules require a unique operation/target pair and an applicable local addressable target.", rule.span));
      }
      rules.add(key);
    }
  }
  return diagnostics;
}

export function presentationSourceId(node: StructuralNode, module: string): string {
  return hashValue({ module, kind: node.nodeKind,
    identity: node.nodeKind === "element" || node.nodeKind === "use" ? node.id
      : node.nodeKind === "slot" ? node.name : node.span.start.offset,
    offset: node.span.start.offset });
}

interface PresentationScope { module: string; nodes: StructuralNode[]; responsive: ResponsiveBreakpoint[] }
export function neutralScopes(program: ResolvedMyelin): PresentationScope[] {
  const entry = program.project?.graph.entry ?? program.document.sourceFile;
  const documents = program.project?.documents ?? new Map([[entry, program.document]]);
  const scopes: PresentationScope[] = [{ module: entry, nodes: program.document.structure, responsive: program.document.responsive }];
  const visited = new Set<string>();
  const visit = (module: string, nodes: StructuralNode[]): void => {
    for (const node of nodes) {
      if (node.nodeKind === "use") {
        const imported = program.project?.graph.modules.find((record) => record.path === module)?.imports
          .flatMap((edge) => edge.names.map((name) => ({ ...name, module: edge.resolvedPath })))
          .find((name) => name.local === node.component);
        const targetModule = imported?.module ?? module;
        const name = imported?.imported ?? node.component;
        const key = `${targetModule}#${name}`;
        if (!visited.has(key)) {
          visited.add(key);
          const component = documents.get(targetModule)?.components.find((item) => item.name === name);
          if (!component) throw new Error(`Checked component missing: ${key}`);
          scopes.push({ module: targetModule, nodes: component.structure, responsive: component.responsive ?? [] });
          visit(targetModule, component.structure);
        }
      }
      visit(module, node.children);
    }
  };
  visit(entry, program.document.structure);
  return scopes;
}

export function neutralEffects(program: ResolvedMyelin): { reveal: boolean; motion: boolean; transitions: string[] } {
  const properties = neutralScopes(program).flatMap((scope) => elements(scope.nodes).flatMap((node) => node.properties));
  return {
    reveal: properties.some((property) => property.name === "reveal"),
    motion: properties.some((property) => property.name === "motion"),
    transitions: [...new Set(properties.filter((property) => property.name === "transition").map((property) => String(property.value)))].sort(),
  };
}

export function neutralPresentationManifest(program: ResolvedMyelin) {
  const tokens = { ...neutralDefaults, ...program.tokens };
  for (const [name, value] of Object.entries(tokens)) {
    if (!validNeutralToken(name, value)) throw new MyelinError("Invalid effective presentation.", [
      errorDiagnostic("MYL8002", `Invalid effective 0.8 token ${name}.`, program.document.span),
    ]);
  }
  return {
    profile: "myelin-neutral/1",
    effects: neutralEffects(program),
    tokens: Object.entries(tokens).sort(([a], [b]) => a.localeCompare(b)).map(([name, value]) => ({
      name, value,
      provenance: program.document.designTokens.some((token) => token.name === name) ? "source"
        : Object.hasOwn(program.tokens, name) ? "resolution" : "default",
    })),
  };
}

export function renderNeutralCss(program: ResolvedMyelin): string {
  const manifest = neutralPresentationManifest(program);
  const tokens = Object.fromEntries(manifest.tokens.map(({ name, value }) => [name, value]));
  const variables = manifest.tokens.filter(({ name }) => name !== "color.scheme").map(({ name, value }) =>
    `  --myelin-${name.replaceAll(".", "-")}: ${name.startsWith("font.") ? fonts[String(value)] : value};`).join("\n");
  const css = [`:root {\n${variables}\n}
${tokens["color.scheme"] === "normal" ? "" : `html { color-scheme: ${tokens["color.scheme"]}; }`}
* { box-sizing: border-box; }
body { margin: 0; color: var(--myelin-color-text); background: var(--myelin-color-background); font: 1rem/1.5 var(--myelin-font-body); overflow-wrap: anywhere; }
[data-myelin-root] { --myelin-rhythm: var(--myelin-space-unit); }
[data-myelin-kind] { min-width: 0; }
[data-myelin-root] [hidden] { display: none !important; }
h1,h2,h3,h4,h5,h6 { font-family: var(--myelin-font-heading); }
button,input { font: inherit; border-radius: var(--myelin-radius-control); }
a { color: var(--myelin-color-accent); }
:focus-visible { outline: 2px solid var(--myelin-color-accent); outline-offset: 3px; }
.myelin-field { display: grid; gap: .25rem; }
img { max-width: 100%; height: auto; }
pre { overflow: auto; }
code,pre { font-family: var(--myelin-font-mono); }
[data-myelin-root][data-myelin-hydration="mismatch"]::after { content: "This Myelin interface could not start because its prerendered document no longer matches the compiled runtime."; display: block; padding: 1rem; color: #fff; background: #8b0000; font-weight: 700; }`];
  const selector = (node: UiElement, module: string) => `[data-myelin-source="${presentationSourceId(node, module)}"]`;
  const baseDisplay = (node: UiElement): string => {
    const layout = node.properties.find((property) => property.name === "layout")?.value;
    return layout === "grid" ? "grid" : layout ? "flex" : node.kind === "list-item" ? "list-item"
      : ["label", "link", "bold", "strong", "italic", "emphasis", "code", "symbol", "cue"].includes(node.kind) ? "inline"
      : ["input", "button", "image", "tab"].includes(node.kind) ? "inline-block" : "block";
  };
  for (const scope of neutralScopes(program)) {
    const nodes = elements(scope.nodes);
    const responsiveTargets = new Set(scope.responsive.flatMap((breakpoint) => breakpoint.rules.map((rule) => rule.element)));
    for (const node of nodes) {
      const properties = Object.fromEntries(node.properties.map((property) => [property.name, property.value]));
      const declarations: string[] = [];
      if (properties.layout || responsiveTargets.has(node.id)) {
        declarations.push(`--myelin-layout: ${baseDisplay(node)}`, "display: var(--myelin-visibility, var(--myelin-layout))");
      }
      if (properties.layout) declarations.push("gap: var(--myelin-rhythm)");
      if (properties.layout === "stack") declarations.push("flex-direction: column");
      if (properties.layout === "row") declarations.push("flex-direction: row", "flex-wrap: wrap");
      if (properties.layout === "grid") declarations.push(`grid-template-columns: repeat(${properties.columns ?? 1}, minmax(0, 1fr))`);
      if (properties.density) {
        const factor = properties.density === "compact" ? 1 : properties.density === "comfortable" ? 2 : 3;
        declarations.push(`--myelin-rhythm: calc(var(--myelin-space-unit) * ${factor})`);
        css.push(`${selector(node, scope.module)} :is(button,input) { padding: calc(var(--myelin-rhythm) / 2) var(--myelin-rhythm); min-height: 2rem; }`);
      }
      if (properties.measure) declarations.push("width: 100%", "margin-inline: auto",
        `max-width: ${properties.measure === "full" ? "100%" : `var(--myelin-measure-${properties.measure})`}`);
      if (properties.surface === "plain") declarations.push("background: transparent", "padding: 0", "border: 0");
      if (properties.surface === "subtle") declarations.push("background: var(--myelin-color-surface)", "padding: var(--myelin-rhythm)", "border-radius: var(--myelin-radius-control)");
      if (typeof properties.typography === "string") {
        const [size, family, weight] = typography[properties.typography]!;
        declarations.push(`font: ${weight} ${size} var(--myelin-font-${family})`);
      }
      if (declarations.length) css.push(`${selector(node, scope.module)} { ${declarations.join("; ")}; }`);
    }
    for (const breakpoint of scope.responsive) {
      const rules = breakpoint.rules.map((rule) => {
        const target = nodes.find((node) => node.id === rule.element)!;
        const declaration = rule.operation === "hide" ? "--myelin-visibility: none"
          : rule.operation === "show" ? `--myelin-visibility: initial; --myelin-layout: ${baseDisplay(target)}; flex-direction: ${target.properties.find((property) => property.name === "layout")?.value === "stack" ? "column" : "row"}`
          : "--myelin-layout: flex; flex-direction: column; gap: var(--myelin-rhythm)";
        return `${selector(target, scope.module)} { ${declaration}; }`;
      }).join("\n");
      css.push(`@media (max-width: ${breakpoint.maxWidth}px) {\n${rules}\n}`);
    }
  }
  const effects = manifest.effects;
  if (effects.reveal) css.push(`
.myelin-reveal-ready [data-reveal] { opacity: 0; transition: opacity 150ms ease; }
.myelin-reveal-ready [data-reveal].is-visible { opacity: 1; }
@media (prefers-reduced-motion: reduce) { [data-reveal] { opacity: 1 !important; transition: none !important; } }`);
  for (const transition of effects.transitions) {
    const properties = transition === "lift" ? ["transform"] : transition === "surface" ? ["background"] : ["color", "background"];
    css.push(`[data-transition="${transition}"] { transition: ${properties.map((property) => `${property} 150ms ease`).join(", ")}; }`);
    if (transition === "lift") css.push(`[data-transition="lift"]:hover { transform: translateY(-2px); }
[data-transition="lift"]:active { transform: translateY(-1px); }
@media (hover: none), (pointer: coarse) { [data-transition="lift"]:is(:hover,:active) { transform: none; } }`);
    if (transition === "surface") css.push(`[data-transition="surface"]:is(:hover,:focus-within) { background: var(--myelin-color-surface); }`);
    if (transition === "selection") css.push(`[data-transition="selection"][aria-selected="true"] { color: var(--myelin-color-background); background: var(--myelin-color-accent); }`);
  }
  if (effects.transitions.length) css.push("@media (prefers-reduced-motion: reduce) { [data-transition] { transition: none !important; transform: none !important; } }");
  return `${css.join("\n")}\n`;
}
