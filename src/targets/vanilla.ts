import path from "node:path";
import { compilerIdentity } from "../compiler.js";
import type { VanillaTargetConfig } from "../config.js";
import { hashValue } from "../hash.js";
import type {
  ActionDeclaration,
  Literal,
  ResolvedMyelin,
  UiElement,
} from "../types.js";
import type { GeneratedFile, TargetBackend } from "./types.js";

const defaultTokens: Record<string, Literal> = {
  "color.background": "#f7f7f8",
  "color.surface": "#ffffff",
  "color.text": "#1d2433",
  "color.accent": "#3659c9",
  "font.body": "system-ui, sans-serif",
  "font.heading": "system-ui, sans-serif",
  "radius.control": "8px",
  "space.page": "clamp(20px, 5vw, 72px)",
};

export class VanillaBackend implements TargetBackend<VanillaTargetConfig> {
  readonly type = "vanilla" as const;

  generate(program: ResolvedMyelin, config: VanillaTargetConfig): GeneratedFile[] {
    const tokens = { ...defaultTokens, ...program.tokens };
    const body = program.document.structure.map(renderElement).join("\n");
    const css = renderCss(program, tokens);
    const js = renderScript(program.document.actions, program.document.state);
    const inline = config.styling === "inline";
    const html = [
      "<!doctype html>",
      '<html lang="en">',
      "<head>",
      '  <meta charset="utf-8">',
      '  <meta name="viewport" content="width=device-width, initial-scale=1">',
      `  <title>${escapeHtml(program.document.name)}</title>`,
      inline ? `  <style>\n${indent(css, 4)}\n  </style>` : '  <link rel="stylesheet" href="./styles.css">',
      "</head>",
      "<body>",
      indent(body, 2),
      `  <script${config.script !== "classic" ? ' type="module"' : ""} src="./app.js"></script>`,
      "</body>",
      "</html>",
      "",
    ].join("\n");

    const files: GeneratedFile[] = [
      { path: "index.html", content: html },
      { path: "app.js", content: js },
      {
        path: "myelin.manifest.json",
        content: `${JSON.stringify({
          generatedBy: compilerIdentity.name,
          sourceHash: program.document.sourceHash,
          compiler: compilerIdentity,
          source: {
            file: portableSourceName(program.document.sourceFile),
            hash: program.document.sourceHash,
          },
          resolutionHash: program.resolution ? hashValue(program.resolution) : null,
          target: config.id,
          targetConfigHash: hashValue(config),
          semantics: {
            invariants: {
              mode: "declarative-only",
              declarations: program.document.invariants.map(({ description, expression }) => ({ description, expression })),
            },
            behaviorGuards: "unsupported",
            accessibility: program.document.accessibility
              ? {
                  standard: program.document.accessibility.standard ?? null,
                  requirements: program.document.accessibility.requirements,
                }
              : null,
          },
        }, null, 2)}\n`,
      },
      {
        path: "myelin.sources.json",
        content: `${JSON.stringify(createSourceMap(program), null, 2)}\n`,
      },
    ];
    if (!inline) files.push({ path: "styles.css", content: css });
    return files;
  }
}

function renderElement(element: UiElement): string {
  const properties = Object.fromEntries(element.properties.map((property) => [property.name, property.value]));
  const attributes = [
    `id="${escapeHtml(element.id)}"`,
    `data-myelin-kind="${element.kind}"`,
    `data-myelin-source="element:${escapeHtml(element.id)}"`,
  ];
  if (properties.action) attributes.push(`data-action="${escapeHtml(String(properties.action))}"`);
  if (properties.label && element.kind !== "input") attributes.push(`aria-label="${escapeHtml(String(properties.label))}"`);

  const children = element.children.map(renderElement).join("\n");
  const content = element.content ? escapeHtml(element.content) : "";
  switch (element.kind) {
    case "screen":
      return `<main ${attributes.join(" ")}>\n${indent(children, 2)}\n</main>`;
    case "section":
      return `<section ${attributes.join(" ")}>\n${content}${content && children ? "\n" : ""}${indent(children, 2)}\n</section>`;
    case "group":
      return `<div ${attributes.join(" ")}>\n${content}${content && children ? "\n" : ""}${indent(children, 2)}\n</div>`;
    case "heading": {
      const level = Number(properties.level ?? 2);
      return `<h${level} ${attributes.join(" ")}>${content}</h${level}>`;
    }
    case "text":
      return `<p ${attributes.join(" ")}>${content}</p>`;
    case "button":
      return `<button type="button" ${attributes.join(" ")}>${content}</button>`;
    case "input":
      return `<label class="myelin-field">${escapeHtml(String(properties.label ?? ""))}<input ${attributes.join(" ")} name="${escapeHtml(element.id)}"></label>`;
    case "image":
      return `<img ${attributes.join(" ")} src="${escapeHtml(String(properties.src ?? ""))}" alt="${escapeHtml(String(properties.alt ?? ""))}">`;
    case "list":
      return `<ul ${attributes.join(" ")}>\n${indent(children, 2)}\n</ul>`;
  }
}

function renderCss(program: ResolvedMyelin, tokens: Record<string, Literal>): string {
  const customProperties = Object.entries(tokens)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, value]) => `  --myelin-${name.replaceAll(".", "-")}: ${String(value)};`)
    .join("\n");
  const responsive = program.document.responsive.map((breakpoint) => {
    const rules = breakpoint.rules.map((rule) => {
      if (rule.operation === "hide") return `  #${rule.element} { display: none; }`;
      if (rule.operation === "show") return `  #${rule.element} { display: revert; }`;
      return `  #${rule.element} { display: flex; flex-direction: column; }`;
    }).join("\n");
    return `@media (max-width: ${breakpoint.maxWidth}px) {\n${rules}\n}`;
  }).join("\n\n");

  return `:root {
${customProperties}
}

* { box-sizing: border-box; }

body {
  margin: 0;
  color: var(--myelin-color-text);
  background: var(--myelin-color-background);
  font-family: var(--myelin-font-body);
  line-height: 1.5;
}

[data-myelin-kind="screen"] {
  min-height: 100vh;
  padding: var(--myelin-space-page);
}

[data-myelin-kind="section"] {
  max-width: 72rem;
  margin: 0 auto;
  padding: 2rem;
  background: var(--myelin-color-surface);
  border-radius: 18px;
}

h1, h2, h3, h4, h5, h6 { font-family: var(--myelin-font-heading); }
button, input { font: inherit; border-radius: var(--myelin-radius-control); }
button { padding: 0.7rem 1rem; border: 0; color: white; background: var(--myelin-color-accent); cursor: pointer; }
button:focus-visible, input:focus-visible { outline: 3px solid var(--myelin-color-accent); outline-offset: 3px; }
.myelin-field { display: grid; gap: 0.35rem; }
.myelin-field input { padding: 0.65rem; border: 1px solid color-mix(in srgb, var(--myelin-color-text) 30%, transparent); }

${responsive}
`;
}

function renderScript(actions: ActionDeclaration[], stateDeclarations: ResolvedMyelin["document"]["state"]): string {
  const state = Object.fromEntries(stateDeclarations.map((declaration) => [declaration.name, declaration.initial]));
  const handlers = actions.map((action) => {
    const operations = action.operations.map((operation) => operation.kind === "toggle"
      ? `state[${JSON.stringify(operation.state)}] = !state[${JSON.stringify(operation.state)}];`
      : `state[${JSON.stringify(operation.state)}] = ${JSON.stringify(operation.value)};`).join("\n    ");
    return `  ${JSON.stringify(action.name)}() {\n    ${operations}\n    render();\n  }`;
  }).join(",\n");
  return `const state = ${JSON.stringify(state, null, 2)};

const actions = {
${handlers}
};

function render() {
  document.documentElement.dataset.myelinState = JSON.stringify(state);
}

document.addEventListener("click", (event) => {
  const trigger = event.target.closest("[data-action]");
  if (!trigger) return;
  const action = actions[trigger.dataset.action];
  if (!action) throw new Error(\`Unknown Myelin action: \${trigger.dataset.action}\`);
  action();
});

render();
`;
}

function indent(value: string, spaces: number): string {
  if (!value) return "";
  const prefix = " ".repeat(spaces);
  return value.split("\n").map((line) => `${prefix}${line}`).join("\n");
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function portableSourceName(file: string): string {
  if (path.isAbsolute(file)) return path.basename(file);
  if (path.win32.isAbsolute(file)) return path.win32.basename(file);
  return file.replaceAll("\\", "/");
}

function createSourceMap(program: ResolvedMyelin): object {
  const elements: Record<string, object> = {};
  const visit = (element: UiElement): void => {
    elements[element.id] = { kind: element.kind, span: sourceSpan(element.span) };
    element.children.forEach(visit);
  };
  program.document.structure.forEach(visit);
  return {
    version: 1,
    source: {
      file: portableSourceName(program.document.sourceFile),
      hash: program.document.sourceHash,
    },
    elements,
    state: Object.fromEntries(program.document.state.map((declaration) => [
      declaration.name,
      { type: declaration.valueType, span: sourceSpan(declaration.span) },
    ])),
    actions: Object.fromEntries(program.document.actions.map((action) => [
      action.name,
      {
        span: sourceSpan(action.span),
        operations: action.operations.map((operation) => ({
          kind: operation.kind,
          state: operation.state,
          span: sourceSpan(operation.span),
        })),
      },
    ])),
    invariants: program.document.invariants.map((invariant) => ({
      description: invariant.description,
      expression: invariant.expression,
      span: sourceSpan(invariant.span),
    })),
  };
}

function sourceSpan(span: UiElement["span"]): object {
  return {
    start: { line: span.start.line, column: span.start.column, offset: span.start.offset },
    end: { line: span.end.line, column: span.end.column, offset: span.end.offset },
  };
}
