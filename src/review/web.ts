export const appHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Myelin semantic review</title>
  <link rel="stylesheet" href="./review.css">
</head>
<body>
  <header class="topbar">
    <div>
      <p class="eyebrow">MYELIN LOCAL REVIEW</p>
      <h1 id="review-title">Loading semantic review…</h1>
    </div>
    <div class="legend"><span class="strict">Strict semantics</span><span class="soft">Soft intent / elaboration</span><span class="resolved">Resolution artifact decision</span></div>
  </header>
  <nav class="tabs" aria-label="Review views">
    <button class="active" data-view="changes">Semantic changes</button>
    <button data-view="relationships">State + behavior</button>
    <button data-view="conformance">Accessibility + conformance</button>
    <button data-view="source">Source diff</button>
  </nav>
  <main>
    <section id="changes-view" class="view active">
      <aside>
        <div id="summary" class="summary"></div>
        <div id="lock-summary"></div>
      </aside>
      <section id="change-list" class="change-list"></section>
      <section class="inspector">
        <div class="preview-toolbar">
          <strong>Deterministic before / after previews</strong>
          <select id="action-select" aria-label="Inspect an action"><option value="">Run an interaction…</option></select>
        </div>
        <div class="task-controls">
          <label>Capability <select id="capability-select" aria-label="Mock capability"></select></label>
          <label class="mock-script">Deterministic mock script
            <textarea id="mock-script" rows="5" spellcheck="false">[]</textarea>
          </label>
          <div>
            <button id="install-mock">Install mock</button>
            <button id="advance-mock">Advance one turn</button>
            <button id="cancel-tasks">Cancel application tasks</button>
          </div>
          <p id="mock-status" role="status">No mock script installed.</p>
        </div>
        <div class="preview-grid">
          <section><h3>Before</h3><p id="base-preview-status"></p><iframe id="base-preview" title="Sandboxed base Myelin preview" sandbox="allow-scripts"></iframe></section>
          <section><h3>After</h3><p id="proposed-preview-status"></p><iframe id="preview" title="Sandboxed proposed Myelin preview" sandbox="allow-scripts"></iframe></section>
        </div>
        <pre id="runtime-state" class="runtime-state">Runtime state: waiting for preview…</pre>
        <div id="source-focus" class="source-focus"><p>Select a semantic change to inspect its mapped source.</p></div>
      </section>
    </section>
    <section id="relationships-view" class="view"></section>
    <section id="conformance-view" class="view"></section>
    <section id="source-view" class="view"></section>
  </main>
  <script type="module" src="./review.js"></script>
</body>
</html>
`;

export const appCss = `:root {
  color-scheme: light;
  --ink: #17211d;
  --muted: #647069;
  --paper: #f3f0e8;
  --surface: #fffdf8;
  --line: #d7d2c7;
  --accent: #315f50;
  --orange: #d85d37;
  --blue: #315d9f;
  --purple: #765098;
  font-family: Inter, ui-sans-serif, system-ui, sans-serif;
}
* { box-sizing: border-box; }
body { margin: 0; color: var(--ink); background: var(--paper); }
button, select { font: inherit; }
.topbar { display: flex; justify-content: space-between; gap: 2rem; align-items: end; padding: 1.4rem 2rem; background: var(--ink); color: white; }
.topbar h1 { margin: .15rem 0 0; font: 600 clamp(1.35rem, 3vw, 2rem) Georgia, serif; }
.eyebrow { margin: 0; font-size: .72rem; letter-spacing: .16em; color: #b6c8c0; }
.legend { display: flex; flex-wrap: wrap; gap: .45rem; font-size: .72rem; }
.legend span, .badge { padding: .25rem .48rem; border-radius: 999px; background: #e8e5dc; color: var(--ink); }
.legend .strict, .badge.strict { background: #dce9e3; color: #224b3d; }
.legend .soft, .badge.soft { background: #e6e9f4; color: #304c81; }
.legend .resolved, .badge.resolved { background: #eee3f5; color: #654282; }
.tabs { display: flex; gap: .25rem; padding: .6rem 2rem; border-bottom: 1px solid var(--line); background: var(--surface); overflow-x: auto; }
.tabs button { border: 0; background: transparent; padding: .65rem .85rem; color: var(--muted); cursor: pointer; border-radius: .45rem; white-space: nowrap; }
.tabs button.active { color: white; background: var(--accent); }
main { padding: 1rem; }
.view { display: none; }
.view.active { display: grid; }
#changes-view { grid-template-columns: minmax(13rem, .7fr) minmax(18rem, 1fr) minmax(24rem, 1.45fr); gap: 1rem; align-items: start; }
aside, .change-list, .inspector, #relationships-view, #conformance-view, #source-view { min-width: 0; }
.panel, .change-card, .inspector { background: var(--surface); border: 1px solid var(--line); border-radius: .8rem; box-shadow: 0 8px 24px rgba(37, 39, 34, .05); }
.panel { padding: 1rem; margin-bottom: 1rem; }
.panel h2, .panel h3 { margin-top: 0; font-family: Georgia, serif; }
.summary-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: .5rem; }
.summary-grid button { text-align: left; border: 1px solid var(--line); background: #faf8f2; padding: .65rem; border-radius: .55rem; cursor: pointer; }
.summary-grid button { min-width: 0; overflow-wrap: anywhere; }
.summary-grid strong { display: block; font-size: 1.35rem; }
.change-list { display: grid; gap: .65rem; max-height: calc(100vh - 9rem); overflow: auto; padding-right: .25rem; }
.category-heading { margin: .65rem 0 0; font: 600 1rem Georgia, serif; text-transform: capitalize; }
.change-card { padding: .8rem; cursor: pointer; border-left: 4px solid var(--accent); }
.change-card[data-kind="added"] { border-left-color: var(--accent); }
.change-card[data-kind="removed"] { border-left-color: var(--orange); }
.change-card[data-kind="modified"] { border-left-color: var(--blue); }
.change-card[data-risk="authority-expansion"] { border-left-color: #b42318; background: #fff6f4; }
.risk { color: #8a1c13; font-weight: 700; text-transform: uppercase; font-size: .68rem; }
.change-card.selected { box-shadow: 0 0 0 3px rgba(49, 95, 80, .2); }
.change-card header { display: flex; gap: .5rem; justify-content: space-between; }
.change-card h3 { margin: 0; font-size: .95rem; }
.change-card p { margin: .45rem 0 0; color: var(--muted); font: .78rem/1.45 ui-monospace, monospace; overflow-wrap: anywhere; }
.kind { color: var(--muted); text-transform: uppercase; font-size: .68rem; letter-spacing: .08em; }
.inspector { position: sticky; top: 1rem; overflow: hidden; }
.preview-toolbar { display: flex; justify-content: space-between; gap: 1rem; align-items: center; padding: .7rem .8rem; border-bottom: 1px solid var(--line); }
.preview-toolbar select { max-width: 55%; }
.task-controls { display: grid; gap: .55rem; padding: .7rem .8rem; border-bottom: 1px solid var(--line); background: #faf8f2; }
.task-controls label { display: grid; gap: .25rem; font-size: .75rem; font-weight: 600; }
.task-controls textarea { width: 100%; resize: vertical; font: .72rem/1.45 ui-monospace, monospace; }
.task-controls button { border: 1px solid var(--line); border-radius: .4rem; background: white; padding: .4rem .55rem; cursor: pointer; }
.task-controls p { margin: 0; color: var(--muted); font-size: .72rem; }
.preview-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1px; background: var(--line); }
.preview-grid section { min-width: 0; background: var(--surface); }
.preview-grid h3, .preview-grid p { margin: .45rem .7rem; }
.preview-grid iframe { width: 100%; height: 45vh; border: 0; background: white; }
.runtime-state { margin: 0; padding: .65rem .8rem; background: #17211d; color: #dce9e3; font-size: .72rem; overflow: auto; }
.source-focus { border-top: 1px solid var(--line); padding: .8rem; max-height: 28vh; overflow: auto; }
.source-line { display: grid; grid-template-columns: 2.5rem 1fr; gap: .6rem; font: .75rem/1.55 ui-monospace, monospace; white-space: pre-wrap; }
.source-line mark { background: #ffdd8a; }
.line-number { color: #8d958f; text-align: right; user-select: none; }
.status { display: inline-block; font-size: .72rem; padding: .25rem .45rem; border-radius: .35rem; background: #ece9e1; }
.status.current, .status.pass { color: #24513f; background: #dce9e3; }
.status.stale, .status.fail, .status.missing { color: #8a321f; background: #f5ded7; }
.graph { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1rem; }
.graph-column { background: var(--surface); border: 1px solid var(--line); border-radius: .8rem; padding: 1rem; }
.node { border: 1px solid var(--line); border-radius: .55rem; padding: .65rem; margin: .5rem 0; background: #faf8f2; }
.edge-list { grid-column: 1 / -1; }
.edge { font-family: ui-monospace, monospace; padding: .45rem; border-bottom: 1px solid var(--line); }
.conformance-grid, .source-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 1rem; }
.source-code { max-height: 72vh; overflow: auto; background: #1d2723; color: #e8eee9; padding: .8rem; border-radius: .65rem; }
.source-code .source-line { grid-template-columns: 2.5rem 1fr; }
.source-code .line-number { color: #829089; }
@media (max-width: 1100px) {
  #changes-view { grid-template-columns: 15rem 1fr; }
  .inspector { grid-column: 1 / -1; position: static; }
}
@media (max-width: 720px) {
  html, body { max-width: 100%; overflow-x: hidden; }
  .topbar { align-items: start; flex-direction: column; min-width: 0; overflow: hidden; }
  .topbar > * { min-width: 0; max-width: 100%; }
  .topbar h1 { width: 100%; max-width: calc(100vw - 4rem); font-size: clamp(1.1rem, 6vw, 1.5rem); overflow-wrap: anywhere; white-space: normal; }
  .legend { display: grid; width: 100%; min-width: 0; max-width: 100%; overflow: hidden; }
  .legend span { min-width: 0; max-width: 100%; overflow-wrap: anywhere; }
  main { padding: .5rem; }
  #changes-view, .conformance-grid, .source-grid, .graph, .preview-grid { grid-template-columns: 1fr; }
  .summary-grid { grid-template-columns: 1fr; }
  .change-list { max-height: none; }
}
`;

export const appScript = `const review = await fetch("./api/review").then((response) => response.json());
const title = document.querySelector("#review-title");
title.textContent = review.title;

const labels = {
  modules: "Modules / imports",
  "product-information": "Product information / status",
  integrations: "Integrations / authority",
  "presentation-attachments": "Presentation attachments / isolated authority",
  "product-operations": "Product operations / outcomes",
  "product-rules": "Product rules / phase assertions",
  capabilities: "Capability contracts / requirements",
  "async-effects": "Await sites / policies / outcomes",
  components: "Component contracts",
  composition: "Uses / slots / keyed lists",
  structure: "Structure",
  state: "State",
  behavior: "Behavior / actions / guards",
  invariants: "Invariants",
  accessibility: "Accessibility",
  responsive: "Responsive rules",
  "strict-tokens": "Strict tokens",
  intent: "Soft / resolved intent"
};
const strictnessLabels = {
  strict: "strict semantics",
  soft: "soft intent",
  resolved: "resolution artifact"
};
const escapeHtml = (value) => String(value)
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
for (const side of ["base", "proposed"]) {
  const preview = review[side].preview;
  document.querySelector("#" + side + "-preview-status").innerHTML =
    '<span class="status ' + (preview.status === "ready" ? "pass" : "fail") + '">' + escapeHtml(preview.status) + '</span> ' + escapeHtml(preview.reason);
  if (preview.status === "ready") {
    document.querySelector(side === "base" ? "#base-preview" : "#preview").src =
      "./preview/" + side + "/index.html";
  }
}

document.querySelector("#summary").innerHTML = \`
  <div class="panel">
    <h2>Semantic summary</h2>
    \${review.authority.expansions.length ? \`
      <div class="status fail"><strong>Authority expansion requires explicit review</strong></div>
      <ul>\${review.authority.expansions.map((entry) => \`<li>\${escapeHtml(entry)}</li>\`).join("")}</ul>
    \` : '<p><span class="status pass">No authority expansion detected</span></p>'}
    <div class="summary-grid">
      \${Object.entries(review.counts).map(([category, count]) => \`
        <button data-filter="\${category}"><strong>\${count}</strong>\${labels[category]}</button>
      \`).join("")}
    </div>
  </div>\`;

const lockCard = (side) => \`
  <div class="panel">
    <h3>\${side.label} resolution</h3>
    <p><span class="status \${side.lockReview.sourceStatus}">\${side.lockReview.sourceStatus}</span></p>
    <p><strong>Approval:</strong> \${escapeHtml(side.lockReview.approval)}</p>
    <p><strong>Artifact version:</strong> \${side.lockReview.artifactVersion ?? "none"}</p>
    <p><strong>Authored IDs:</strong> \${side.lockReview.stableIds.map(escapeHtml).join(", ") || "none (legacy)"}</p>
    \${side.lockReview.proposalDigest ? '<p><strong>Proposal digest:</strong> ' + escapeHtml(side.lockReview.proposalDigest) + '</p>' : ''}
    <p><strong>Provenance:</strong> \${escapeHtml(side.lockReview.provenance)}</p>
    \${side.lockReview.producerVerification ? '<p><strong>Producer verification:</strong> ' + escapeHtml(side.lockReview.producerVerification) + '</p>' : ''}
    \${side.lockReview.quorum ? '<p><strong>Approval quorum:</strong> ' + escapeHtml(side.lockReview.quorum.satisfied ? 'satisfied' : 'missing') + ' (' + escapeHtml(side.lockReview.quorum.classification) + ') · ' + escapeHtml(side.lockReview.quorum.principals.join(', ') || 'none') + '</p>' : ''}
    \${(side.lockReview.trustDiagnostics || []).length ? '<p><strong>Trust diagnostics:</strong> ' + side.lockReview.trustDiagnostics.map(escapeHtml).join(', ') + '</p>' : ''}
    \${(side.lockReview.missingActions || []).length ? '<p><strong>Required actions:</strong> ' + side.lockReview.missingActions.map(escapeHtml).join(' · ') + '</p>' : ''}
    \${side.lockReview.contextProfile ? '<p><strong>Context profile:</strong> ' + escapeHtml(side.lockReview.contextProfile) + '</p>' : ''}
    \${(side.lockReview.v2Decisions || []).map((decision) => \`
      <article class="card">
        <h4>\${escapeHtml(decision.intent)} · \${escapeHtml(decision.schema)}</h4>
        <p><strong>Disposition:</strong> \${escapeHtml(decision.retention)}</p>
        <p><strong>Direct context:</strong> <code>\${escapeHtml(decision.directContextDigest)}</code></p>
        <p><strong>Transitive context:</strong> <code>\${escapeHtml(decision.transitiveContextDigest)}</code></p>
        <p><strong>Provenance:</strong> \${decision.provenance.map(escapeHtml).join(", ") || "missing"}</p>
      </article>\`).join("")}
    <p><strong>Not verified:</strong> \${side.lockReview.unsupportedMetadata.join(", ")}</p>
  </div>\`;
document.querySelector("#lock-summary").innerHTML = lockCard(review.base) + lockCard(review.proposed);

const list = document.querySelector("#change-list");
function renderChanges(filter) {
  const changes = filter ? review.changes.filter((change) => change.category === filter) : review.changes;
  list.innerHTML = changes.length ? Object.keys(labels).map((category) => {
    const grouped = changes.filter((change) => change.category === category);
    if (!grouped.length) return "";
    return \`<h2 class="category-heading">\${labels[category]}</h2>\${grouped.map((change) => \`
      <article class="change-card" tabindex="0" data-id="\${escapeHtml(change.id)}" data-kind="\${change.kind}" data-risk="\${change.risk}">
        <header><h3>\${escapeHtml(change.title)}</h3><span class="kind">\${change.kind}</span></header>
        <span class="badge \${change.strictness}">\${strictnessLabels[change.strictness]}</span>
        \${change.risk === "authority-expansion" ? '<span class="risk">authority expansion</span>' : ""}
        <p>\${escapeHtml(change.summary)}</p>
      </article>\`).join("")}\`;
  }).join("") : '<div class="panel"><h2>No semantic changes</h2><p>The parsed semantics are equivalent.</p></div>';
}
renderChanges();

document.querySelectorAll("[data-filter]").forEach((button) => button.addEventListener("click", () => {
  renderChanges(button.dataset.filter);
}));

list.addEventListener("click", (event) => {
  const card = event.target.closest(".change-card");
  if (!card) return;
  selectChange(review.changes.find((change) => change.id === card.dataset.id));
});
list.addEventListener("keydown", (event) => {
  if ((event.key === "Enter" || event.key === " ") && event.target.matches(".change-card")) {
    event.preventDefault();
    selectChange(review.changes.find((change) => change.id === event.target.dataset.id));
  }
});

function selectChange(change) {
  document.querySelectorAll(".change-card").forEach((card) => card.classList.toggle("selected", card.dataset.id === change.id));
  const mapping = change.proposedMapping || change.baseMapping;
  const side = change.proposedMapping ? review.proposed : review.base;
  if (!mapping) {
    document.querySelector("#source-focus").innerHTML = "<p>No stable source mapping is available for this item.</p>";
    return;
  }
  document.querySelector("#source-focus").innerHTML = \`
    <strong>\${escapeHtml(mapping.file)} · lines \${mapping.startLine}–\${mapping.endLine}</strong>
    \${renderSource(side.sources?.[mapping.file] ?? side.source, mapping.startLine, mapping.endLine, true)}\`;
  document.querySelector("#preview").contentWindow.postMessage({
    type: "myelin-highlight",
    elementId: mapping.previewElementId
  }, "*");
  document.querySelector("#base-preview").contentWindow.postMessage({
    type: "myelin-highlight",
    elementId: mapping.previewElementId
  }, "*");
}

const actions = review.proposed.document.actions;
document.querySelector("#action-select").insertAdjacentHTML("beforeend", actions.map((action) =>
  \`<option value="\${escapeHtml(action.name)}">\${escapeHtml(action.name)}</option>\`).join(""));
document.querySelector("#action-select").addEventListener("change", (event) => {
  if (!event.target.value) return;
  document.querySelector("#preview").contentWindow.postMessage({ type: "myelin-action", action: event.target.value }, "*");
  event.target.value = "";
});
const capabilitySelect = document.querySelector("#capability-select");
const capabilityAliases = review.proposed.config?.capabilities?.map((entry) => entry.alias) || [];
capabilitySelect.innerHTML = capabilityAliases.map((alias) =>
  \`<option value="\${escapeHtml(alias)}">\${escapeHtml(alias)}</option>\`).join("");
document.querySelector("#install-mock").addEventListener("click", () => {
  try {
    const script = JSON.parse(document.querySelector("#mock-script").value);
    if (!Array.isArray(script)) throw new Error("Script must be a JSON array.");
    document.querySelector("#preview").contentWindow.postMessage({
      type: "myelin-install-mock",
      alias: capabilitySelect.value,
      script
    }, "*");
  } catch (error) {
    document.querySelector("#mock-status").textContent = error.message;
  }
});
document.querySelector("#advance-mock").addEventListener("click", () => {
  document.querySelector("#preview").contentWindow.postMessage({ type: "myelin-advance-mock", turns: 1 }, "*");
});
document.querySelector("#cancel-tasks").addEventListener("click", () => {
  document.querySelector("#preview").contentWindow.postMessage({ type: "myelin-cancel-tasks" }, "*");
});
addEventListener("message", (event) => {
  const baseWindow = document.querySelector("#base-preview").contentWindow;
  const proposedWindow = document.querySelector("#preview").contentWindow;
  if (event.source !== baseWindow && event.source !== proposedWindow) return;
  if (event.data?.type === "myelin-mock-status") {
    document.querySelector("#mock-status").textContent = event.data.message;
    return;
  }
  if (event.data?.type !== "myelin-preview-state") return;
  let state = event.data.state;
  try { state = JSON.stringify(JSON.parse(state), null, 2); } catch {}
  document.querySelector("#runtime-state").textContent = "Runtime state\\n" + state;
});

document.querySelector("#relationships-view").innerHTML = \`
  <div class="graph">
    \${["element", "action", "state"].map((kind) => \`
      <section class="graph-column"><h2>\${kind[0].toUpperCase() + kind.slice(1)}s</h2>
      \${review.relationships.nodes.filter((node) => node.kind === kind).map((node) =>
        \`<div class="node"><strong>\${escapeHtml(node.label)}</strong></div>\`).join("") || "<p>None</p>"}
      </section>\`).join("")}
    <section class="panel edge-list"><h2>Relationships</h2>
      \${review.relationships.edges.map((edge) =>
        \`<div class="edge">\${escapeHtml(edge.from)} —\${escapeHtml(edge.label)}→ \${escapeHtml(edge.to)}</div>\`).join("") || "<p>No action relationships.</p>"}
    </section>
  </div>\`;

const configSummary = review.proposed.config ? \`
  <div class="panel"><h2>Tooling configuration</h2>
  <p><strong>Config:</strong> \${escapeHtml(review.proposed.config.sourceFile)}</p>
  <p><strong>Resolver:</strong> \${escapeHtml(review.proposed.config.resolver)} · <strong>Harness:</strong> \${escapeHtml(review.proposed.config.harness)}</p>
  <p><strong>Targets:</strong> \${review.proposed.config.targets.map((target) => escapeHtml(target.id + " (" + target.type + ")")).join(", ")}</p></div>\` : "";
document.querySelector("#conformance-view").innerHTML = \`
  <div class="conformance-grid">
    <div class="panel"><h2>Strict validation</h2>
      <p><span class="status \${review.conformance.strictValidation}">\${review.conformance.strictValidation}</span></p>
      <p>Diagnostics: \${review.conformance.diagnosticCodes.join(", ") || "none"}</p>
    </div>
    <div class="panel"><h2>Accessibility declaration</h2>
      <p><strong>Standard:</strong> \${escapeHtml(review.conformance.accessibilityStandard || "not declared")}</p>
      <ul>\${review.conformance.accessibilityRequirements.map((item) => \`<li>\${escapeHtml(item)}</li>\`).join("")}</ul>
    </div>
    <div class="panel"><h2>Semantic support</h2>
      <p><strong>Invariants:</strong> \${review.conformance.invariantMode}</p>
      <p><strong>Behavior guards:</strong> \${review.conformance.behaviorGuards}</p>
      \${review.conformance.asyncRuntime ? \`
        <p><strong>Async tasks:</strong> \${escapeHtml(review.conformance.asyncRuntime.tasks)}</p>
        <p><strong>Adapters:</strong> \${escapeHtml(review.conformance.asyncRuntime.adapters)}</p>
        <p><strong>Traces:</strong> \${escapeHtml(review.conformance.asyncRuntime.traces)}</p>
        <p><strong>Mock scheduling:</strong> \${escapeHtml(review.conformance.asyncRuntime.mockScheduling)}</p>
      \` : ""}
      \${review.conformance.browserCapabilities ? \`
        <p><strong>Browser capabilities:</strong> standard form, navigation, storage, network, analytics, authentication, payments, and files use trusted vanilla adapter semantics; registered custom adapters are host-installed. Review preview remains deterministic and mock-only.</p>
      \` : ""}
    </div>
    <div class="panel"><h2>Effective authority</h2>
      \${review.authority.proposed.length ? review.authority.proposed.map((entry) => \`
        <h3>\${escapeHtml(entry.alias)} · \${escapeHtml(entry.contract)}</h3>
        <p><strong>Adapter:</strong> \${escapeHtml(entry.adapter)}</p>
        <p><strong>Operations:</strong> \${entry.operations.map(escapeHtml).join(", ") || "none"}</p>
        <pre>\${escapeHtml(JSON.stringify(entry.permissions, null, 2))}</pre>
      \`).join("") : "<p>No capability authority.</p>"}
    </div>
    <div class="panel"><h2>Honest limitations</h2>
      <ul>\${review.conformance.unsupported.map((item) => \`<li>\${escapeHtml(item)}</li>\`).join("")}</ul>
    </div>
    \${configSummary}
  </div>\`;

document.querySelector("#source-view").innerHTML = \`
  <div class="source-grid">
    <section class="panel"><h2>Base · \${escapeHtml(review.base.sourceFile)}</h2><div class="source-code">\${renderSource(review.base.source)}</div></section>
    <section class="panel"><h2>Proposed · \${escapeHtml(review.proposed.sourceFile)}</h2><div class="source-code">\${renderSource(review.proposed.source)}</div></section>
  </div>\`;

function renderSource(source, start = 1, end = Number.MAX_SAFE_INTEGER, highlight = false) {
  return source.split("\\n").map((line, index) => ({ line, number: index + 1 }))
    .filter(({ number }) => number >= start && number <= end)
    .map(({ line, number }) => \`<div class="source-line"><span class="line-number">\${number}</span><code>\${highlight ? "<mark>" : ""}\${escapeHtml(line) || " "}\${highlight ? "</mark>" : ""}</code></div>\`).join("");
}

document.querySelectorAll(".tabs button").forEach((button) => button.addEventListener("click", () => {
  document.querySelectorAll(".tabs button").forEach((item) => item.classList.toggle("active", item === button));
  document.querySelectorAll(".view").forEach((view) => view.classList.toggle("active", view.id === button.dataset.view + "-view"));
}));
`;
