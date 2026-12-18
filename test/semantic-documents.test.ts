import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import {
  Window,
  type CustomEvent as HappyCustomEvent,
  type HTMLElement as HappyHTMLElement,
} from "happy-dom";
import { buildDocument } from "../src/build.js";
import { validateProject } from "../src/component-checker.js";
import { formatMyelin } from "../src/formatter.js";
import { parseMyelin } from "../src/parser.js";
import { loadProject } from "../src/project.js";
import { validateDocument } from "../src/validate.js";

const source = `app "Editorial"
  structure
    header masthead role "page-header"
      nav primary label "Primary"
        link docs "Docs" href "./docs"
    screen main
      section review
        tabs modes label "Representation"
          tab semantic "Semantic" controls "semanticPanel" selected = mode == "semantic" action "showSemantic" focus "sequential"
          tab generated "Generated" controls "generatedPanel" selected = mode == "generated" action "showGenerated" focus "sequential"
        panel semanticPanel hidden = mode != "semantic"
          codeblock sourceCode "app \\"Example\\""
        panel generatedPanel hidden = mode != "generated"
          text generatedText "Generated output"
        text prototypeValue content = __proto__
        form contact form "contact" action "showGenerated"
          input email label "Email" field "email" type "email"
          button submitContact "Submit" submit true
    section contrast role "custom-editorial-band"
    footer footer role "site-footer"
  state
    mode: string = "semantic"
    copied: boolean = false
    __proto__: string = "safe"
  behavior
    action showSemantic
      set mode = "semantic"
    action showGenerated
      set mode = "generated"
    action copySource
      copy "app \\"Example\\""
      set copied = true
`;

test("parses and formats closed semantic-document and clipboard vocabulary", () => {
  const parsed = parseMyelin(source, "app.myl", "0.6");
  assert.deepEqual(parsed.diagnostics, []);
  assert.deepEqual(parsed.document?.structure.map((node) => node.nodeKind === "element" ? node.kind : node.nodeKind), [
    "header", "screen", "section", "footer",
  ]);
  assert.equal(parsed.document?.actions.at(-1)?.steps[0]?.kind, "copy");
  assert.deepEqual(validateDocument(parsed.document!, { languageVersion: "0.6", allowUnresolved: true }).diagnostics, []);

  const formatted = formatMyelin(source, "app.myl", "0.6");
  assert.deepEqual(formatted.diagnostics, []);
  assert.equal(formatMyelin(formatted.formatted!, "app.myl", "0.6").changed, false);
});

test("gates additive semantic-document syntax and clipboard actions before 0.6", () => {
  const parsed = parseMyelin(source, "app.myl", "0.5");
  assert.ok(parsed.diagnostics.some(({ code, message }) =>
    code === "MYL3018" && message.includes("Clipboard actions")));
  const document = parseMyelin(source.replace('      copy "app \\"Example\\""\n', ""), "app.myl", "0.5").document!;
  const diagnostics = validateDocument(document, { languageVersion: "0.5", allowUnresolved: true }).diagnostics;
  assert.ok(diagnostics.some(({ code, message }) =>
    code === "MYL3018" && message.includes("Property `focus`")));
});

test("rejects tab references that do not name a panel", () => {
  const unknown = parseMyelin(source.replace('controls "semanticPanel"', 'controls "missingPanel"'), "app.myl", "0.6").document!;
  assert.ok(validateDocument(unknown, { languageVersion: "0.6", allowUnresolved: true }).diagnostics.some(({ code, message }) =>
    code === "MYL2022" && message.includes("unknown panel")));

  const wrongKind = parseMyelin(source.replace('controls "semanticPanel"', 'controls "sourceCode"'), "app.myl", "0.6").document!;
  assert.ok(validateDocument(wrongKind, { languageVersion: "0.6", allowUnresolved: true }).diagnostics.some(({ code, message }) =>
    code === "MYL2022" && message.includes("not a panel")));
});

test("checks closed reveal, transition, and motion policies", () => {
  const policySource = `app "Policies"
  structure
    screen main motion "ambient-script"
      group item reveal "selector" transition "spring"
      group invalidControl motionControl true
`;
  const invalid = parseMyelin(policySource, "app.myl", "0.6").document!;
  const diagnostics = validateDocument(invalid, { languageVersion: "0.6", allowUnresolved: true }).diagnostics;
  assert.ok(diagnostics.some(({ code }) => code === "MYL2025"));
  assert.ok(diagnostics.some(({ code }) => code === "MYL2026"));
  assert.ok(diagnostics.some(({ code }) => code === "MYL2027"));
  assert.ok(diagnostics.some(({ code }) => code === "MYL2028"));

  const legacy = parseMyelin(policySource
    .replace(' motion "ambient-script"', "")
    .replace('reveal "selector" transition "spring"', 'reveal "viewport"')
    .replace(" motionControl true", ""), "app.myl", "0.5").document!;
  assert.ok(validateDocument(legacy, { languageVersion: "0.5", allowUnresolved: true }).diagnostics.some(({ code, message }) =>
    code === "MYL3018" && message.includes("motion lifecycle policies")));
});

test("checks versioned typography roles and presentation variants", () => {
  const accepted = parseMyelin(`app "Presentation"
  structure
    screen main
      heading title "Title" level 1 role "hero-title" typography "display"
      group workspace role "code-window" variant "source-workspace"
      group actions role "actions-center"
      section flow role "inverse-flow-band"
        ordered-list steps role "workflow"
          list-item step role "workflow-item"
            label number "01" role "workflow-index"
            text copy "A deliberately long product-facing workflow description."
      group review role "review-console"
        text removed role "diff-removed"
          label marker "−" role "diff-marker"
          label content " bounded change" role "diff-content"
        group verdict role "verdict"
          symbol diamond "diamond" role "verdict-marker"
          label status "Pending" role "verdict-status"
      text note "Bounded note" role "editorial-note"
      footer footer role "site-footer"
        link attribution "Creator" href "https://example.com" role "footer-attribution"
`, "app.myl", "0.7").document!;
  assert.deepEqual(validateDocument(accepted, { languageVersion: "0.7", allowUnresolved: true }).diagnostics, []);

  const invalid = parseMyelin(`app "Presentation"
  structure
    screen main
      heading title "Title" level 1 role "route-specific-hero" typography "fluid-css"
      group workspace role "code-window" variant "viewport-390"
      group misplaced role "card" variant "source-workspace"
`, "app.myl", "0.7").document!;
  const diagnostics = validateDocument(invalid, { languageVersion: "0.7", allowUnresolved: true }).diagnostics;
  assert.ok(diagnostics.some(({ code }) => code === "MYL2021"));
  assert.ok(diagnostics.some(({ code }) => code === "MYL2045"));
  assert.equal(diagnostics.filter(({ code }) => code === "MYL2046").length, 2);

  const legacy = parseMyelin(`app "Presentation"
  structure
    screen main
      heading title "Title" level 1 typography "display"
      group workspace variant "source-workspace"
`, "app.myl", "0.6").document!;
  const legacyDiagnostics = validateDocument(legacy, { languageVersion: "0.6", allowUnresolved: true }).diagnostics;
  assert.equal(legacyDiagnostics.filter(({ code }) => code === "MYL3018").length, 2);

  const formatted = formatMyelin(`app "Presentation"
  structure
    screen main
      heading title "Title" level 1 role "hero-title" typography "display"
      group workspace role "code-window" variant "source-workspace"
`, "app.myl", "0.7");
  assert.deepEqual(formatted.diagnostics, []);
  assert.match(formatted.formatted!, /typography "display"/u);
  assert.match(formatted.formatted!, /variant "source-workspace"/u);
  assert.equal(formatMyelin(formatted.formatted!, "app.myl", "0.7").changed, false);
});

test("lowers closed flow and presentation treatments without authored CSS escape hatches", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-flow-presentation-"));
  try {
    const flowSource = `app "Flow presentation"
  structure
    header masthead role "page-header"
      link identity href "#workflow" role "brand"
        symbol identityMark "diamond"
        phrase identityName "Another product"
      text mastheadIntroduction "A product introduction" role "eyebrow"
    screen main
      section workflow role "inverse-flow-band"
        group heading role "section-heading"
          text index "01 / FLOW" role "section-index"
          heading title "Nested flow remains bounded" level 1
        ordered-list steps role "workflow"
          list-item first role "workflow-item"
            label number "01" role "workflow-index"
            group copy
              heading stepTitle "Long content wraps in its intrinsic track" level 2
              text stepCopy "A very long product sentence remains ordinary content and cannot become a selector, property, transform, clipping rule, or viewport-specific authored offset."
            strong owner "People review"
      section review role "inverse-band"
        group console role "review-console"
          group toolbar role "review-toolbar"
            label file "proposed.myl" role "review-file"
          panel diff role "diff"
            text removed role "diff-removed"
              label marker "−" role "diff-marker"
              label content " old bounded value" role "diff-content"
            text added role "diff-added"
              label addedMarker "+" role "diff-marker"
              label addedContent " new bounded value with intentionally long review content" role "diff-content"
            group verdict role "verdict"
              symbol diamond "diamond" role "verdict-marker"
              text verdictCopy "The visible outcome remains accessible."
              label verdictStatus "Pending review" role "verdict-status"
      section workspace role "workspace-split"
        group introduction
          text note "Transparent compositing stays token-owned." role "editorial-note"
          group actions role "actions-start"
            link action "Read more" href "./more" role "button-secondary"
        group source role "code-window" variant "source-workspace"
          codeblock code label "Long source"
            label line role "code-line"
              italic lineNumber "1" role "code-line-number"
              bold keyword "app" role "code-token-keyword"
              phrase sourceText " \\"Long deterministic source that must not be clipped\\""
            break newline
      section callout role "centered-callout"
        group calloutActions role "actions-center"
          link primary "Continue" href "./continue" role "button-primary"
          link secondary "Learn more" href "./learn" role "button-secondary"
    footer footer role "site-footer"
      link attribution "A product team" href "https://example.com" role "footer-attribution"

  design
    token color.background = "#08080A"
    token color.surface = "#111114"
    token color.text = "#F5F5F2"
    token color.accent = "#F5F5F2"
    token color.muted = "#665544"
    token color.subtle = "#BADACE"
    token color.diff-added = "#93C9AA"
    token color.diff-added-surface = "rgba(42,112,72,.2)"
    token color.diff-removed = "#D59A9A"
    token color.diff-removed-surface = "rgba(139,55,55,.18)"
`;
    await writeFile(path.join(root, "app.myl"), flowSource);
    const project = await loadProject("app.myl", root, "0.7");
    assert.deepEqual(project.diagnostics, []);
    assert.deepEqual(validateProject(project).diagnostics, []);
    const config = {
      languageVersion: "0.7" as const,
      entries: ["app.myl"],
      targets: [{ id: "web", type: "vanilla" as const, outDir: "dist", styling: "css-files" as const, script: "module" as const }],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" as const } },
    };
    await buildDocument(project.entry, undefined, config, root, true, project);
    const [html, css] = await Promise.all([
      readFile(path.join(root, "dist/index.html"), "utf8"),
      readFile(path.join(root, "dist/styles.css"), "utf8"),
    ]);
    assert.match(html, /data-role="inverse-flow-band"/);
    assert.match(html, /data-role="diff-marker"/);
    assert.match(html, /data-role="code-line"/);
    assert.match(html, /id="identity"[^>]*><span[^>]*id="identityMark"[^>]*>[^<]*<\/span>Another product<\/a>/);
    assert.match(css, /\[data-role="eyebrow"\] \{[^}]*color: var\(--editorial-muted\);/);
    assert.match(css, /--editorial-muted: var\(--myelin-color-subtle,/);
    assert.match(css, /--myelin-color-subtle: #BADACE;/);
    assert.match(css, /\[data-role="button-secondary"\] \{[^}]*backdrop-filter: blur\(12px\);/);
    assert.match(css, /@media \(max-width: 560px\) \{[^}]*\}[\s\S]*?\[data-role="page-header"\] \{ padding-top: 1rem; \}/);
    const script = await readFile(path.join(root, "dist/app.js"), "utf8");
    const execution = executeGenerated(html, script);
    const identity = execution.window.document.getElementById("identity")!;
    assert.equal(execution.root.dataset.myelinHydration, "validated");
    assert.equal(identity.firstElementChild?.id, "identityMark");
    assert.equal(identity.lastChild?.textContent, "Another product");
    execution.context.myelin.destroy();
    await execution.window.happyDOM.close();
    assert.match(css, /\[data-role="terminal"\][^{]*\{[^}]*margin: 0;/);
    assert.match(css, /\[data-role="definition-list"\][^{]*\{[^}]*grid-template-columns: 1fr 2fr/);
    assert.match(css, /\[data-role="workflow"\] > \[data-role="workflow-item"\][^{]*\{[^}]*grid-template-columns: 3rem 1fr/);
    assert.match(css, /\[data-role="diff-added"\][^{]*\{[^}]*var\(--myelin-color-diff-added/);
    assert.match(css, /\[data-role="footer-attribution"\][^{]*\{[^}]*var\(--myelin-color-text/);
    assert.doesNotMatch(css, /\[data-role="verdict-marker"\][^{]*\{[^}]*\btransform\s*:/);
    assert.match(css, /\[data-role="verdict-marker"\][^{]*\{[^}]*linear-gradient/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
    assert.doesNotMatch(css, /Long deterministic source|viewport-specific authored offset/);
    assert.doesNotMatch(html, /style="/);
    assert.match(html, /Long content wraps in its intrinsic track/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("requires one document-owned motion policy around its controls", () => {
  const invalid = parseMyelin(`app "Policies"
  structure
    screen main motion "user-toggle"
      button valid "Motion" motionControl true
      group nested motion "user-toggle"
    button orphan "Motion" motionControl true

  component InvalidMotion
    structure
      button reusable "Motion" motionControl true
`, "app.myl", "0.6").document!;
  const diagnostics = validateDocument(invalid, { languageVersion: "0.6", allowUnresolved: true }).diagnostics;
  assert.ok(diagnostics.filter(({ code }) => code === "MYL2029").length >= 3);
});

test("lowers semantic roles, tabs, clipboard, and source correspondence deterministically", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-semantic-document-"));
  try {
    await writeFile(path.join(root, "app.myl"), source);
    const project = await loadProject("app.myl", root, "0.6");
    assert.deepEqual(project.diagnostics, []);
    const config = {
      languageVersion: "0.6" as const,
      entries: ["app.myl"],
      targets: [{ id: "web", type: "vanilla" as const, outDir: "dist", styling: "css-files" as const, script: "module" as const }],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" as const } },
    };
    await buildDocument(project.entry, undefined, config, root, true, project);
    const [html, css, script, manifest, sourceMap] = await Promise.all([
      readFile(path.join(root, "dist/index.html"), "utf8"),
      readFile(path.join(root, "dist/styles.css"), "utf8"),
      readFile(path.join(root, "dist/app.js"), "utf8"),
      readFile(path.join(root, "dist/myelin.manifest.json"), "utf8").then(JSON.parse),
      readFile(path.join(root, "dist/myelin.sources.json"), "utf8").then(JSON.parse),
    ]);
    assert.match(html, /data-myelin-prerender="myelin-prerender\/1"/);
    assert.match(html, /<header [^>]*data-myelin-source=/);
    assert.match(html, /<main [^>]*data-myelin-source=/);
    assert.match(html, /<footer [^>]*data-myelin-source=/);
    assert.match(html, /<pre [^>]*><code>app &quot;Example&quot;<\/code><\/pre>/);
    assert.match(html, /id="semanticPanel"[^>]*aria-labelledby="semantic"/);
    assert.match(html, /id="generatedPanel"[^>]*aria-labelledby="generated"[^>]*data-myelin-hidden="true"/);
    assert.doesNotMatch(html, /id="generatedPanel"[^>]* hidden/);
    assert.match(html, /id="contact"[^>]*data-myelin-static-form[^>]*aria-disabled="true"/);
    assert.match(html, /id="email"[^>]*disabled/);
    assert.match(html, /type="button"[^>]*id="submitContact"[^>]*disabled/);
    assert.match(html, /id="prototypeValue"[^>]*>safe<\/p>/);
    assert.match(css, /\[data-role="hero"\]/);
    assert.match(html, /data-role="custom-editorial-band"/);
    assert.match(css, /\[data-role="scroll-cue"\]/);
    assert.match(css, /\[data-role="text-link"\]/);
    assert.match(css, /\[data-transition="lift"\]/);
    assert.match(css, /myelin-contour-drift 4\.8s ease-in-out infinite/);
    assert.match(script, /myelin:clipboard-failure/);
    assert.match(script, /myelin:motion-policy-failure/);
    assert.match(script, /myelin:hydration-mismatch/);
    assert.match(script, /const initialAppState = JSON\.parse/);
    assert.doesNotMatch(script, /const initialAppState = \{/);
    assert.match(script, /ArrowLeft/);
    assert.match(script, /aria-labelledby/);
    assert.equal(manifest.semantics.prerender.profile, "myelin-prerender/1");
    assert.equal(manifest.semantics.prerender.mismatch, "fail-closed-visible-event-no-rebuild");
    assert.equal(manifest.semantics.prerender.noJavaScript, "complete-content-all-tab-panels-visible");
    assert.deepEqual(manifest.semantics.prerender.staticProjection, {
      content: "initial-state", hiddenElements: [], interactions: "require-javascript",
    });
    assert.deepEqual(manifest.outputSchema, { vanilla: 2, prerender: "myelin-prerender/1", sourceMap: 7 });
    assert.equal(sourceMap.version, 7);
    assert.equal(sourceMap.domOwnership.sourceAttribute, "data-myelin-source");
    const kinds = sourceMap.modules[0].structure.map(({ identity }: { identity: string }) => identity);
    assert.deepEqual(kinds, ["masthead", "main", "contrast", "footer"]);

    const hydrated = executeGenerated(html, script);
    const masthead = hydrated.window.document.querySelector("#masthead");
    assert.equal(hydrated.root.dataset.myelinHydration, "validated");
    assert.equal(hydrated.context.myelin.getRenderCount(), 1);
    assert.equal(hydrated.window.document.querySelector("#masthead"), masthead);
    assert.equal((hydrated.window.document.querySelector("#generatedPanel") as HappyHTMLElement | null)?.hidden, true);
    assert.equal((hydrated.window.document.querySelector("#email") as HappyHTMLElement | null)?.hasAttribute("disabled"), false);
    assert.equal(hydrated.window.document.querySelector("#submitContact")?.getAttribute("type"), "submit");
    assert.equal(hydrated.window.document.querySelector("#contact")?.hasAttribute("data-myelin-static-form"), false);
    assert.equal(hydrated.context.myelin.getTrace()[0]?.type, "hydrate");
    hydrated.window.document.querySelector("#semantic")?.dispatchEvent(new hydrated.window.KeyboardEvent("keydown", {
      key: "ArrowRight",
      bubbles: true,
    }));
    assert.equal((hydrated.window.document.querySelector("#generatedPanel") as HappyHTMLElement | null)?.hidden, true);
    hydrated.context.myelin.destroy();
    hydrated.window.close();

    const tamperedWindow = new Window({ url: "https://myelin.test/" });
    tamperedWindow.document.write(html);
    tamperedWindow.document.querySelector("#generatedText")!.textContent = "tampered";
    const failures: unknown[] = [];
    tamperedWindow.document.querySelector("[data-myelin-root]")!.addEventListener("myelin:hydration-mismatch", (event) => {
      failures.push({ ...(event as HappyCustomEvent).detail });
    });
    const tampered = executeGenerated(undefined, script, tamperedWindow);
    assert.equal(tampered.root.dataset.myelinHydration, "mismatch");
    assert.equal(tampered.context.myelin.getRenderCount(), 0);
    assert.equal(tampered.window.document.querySelector("#generatedText")?.textContent, "tampered");
    const submit = new tampered.window.Event("submit", { bubbles: true, cancelable: true });
    tampered.window.document.querySelector("#contact")!.dispatchEvent(submit);
    assert.equal(submit.defaultPrevented, false);
    assert.deepEqual(failures, [{
      code: "MYLR6001",
      reason: "dom",
      profile: "myelin-prerender/1",
      digest: tampered.root.dataset.myelinPrerenderDigest,
    }]);
    assert.throws(() => tampered.context.myelin.invoke("showGenerated"), /MYLR6001/);
    tampered.context.myelin.destroy();
    tampered.window.close();

    const missingProfileWindow = new Window({ url: "https://myelin.test/" });
    missingProfileWindow.document.write(html);
    missingProfileWindow.document.querySelector("[data-myelin-root]")!.removeAttribute("data-myelin-prerender");
    const profileFailures: Array<Record<string, unknown>> = [];
    missingProfileWindow.document.querySelector("[data-myelin-root]")!.addEventListener("myelin:hydration-mismatch", (event) => {
      profileFailures.push({ ...(event as HappyCustomEvent).detail });
    });
    const missingProfile = executeGenerated(undefined, script, missingProfileWindow);
    assert.equal(missingProfile.root.dataset.myelinHydration, "mismatch");
    assert.equal(profileFailures[0]?.reason, "profile");
    missingProfile.context.myelin.destroy();
    missingProfile.window.close();
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("no-JavaScript metadata describes emitted initial staticHidden content without changing projection semantics", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-static-projection-"));
  try {
    for (const hidden of [true, false]) {
      const input = source.replace('hidden = mode != "generated"', `hidden ${hidden} staticHidden true`);
      await writeFile(path.join(root, "app.myl"), input);
      const project = await loadProject("app.myl", root, "0.6");
      await buildDocument(project.entry, undefined, {
        languageVersion: "0.6",
        entries: ["app.myl"],
        targets: [{ id: "web", type: "vanilla", outDir: "dist" }],
        resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
      }, root, true, project);
      const manifest = JSON.parse(await readFile(path.join(root, "dist/myelin.manifest.json"), "utf8"));
      assert.equal(manifest.semantics.prerender.noJavaScript, hidden
        ? "authored-static-projection-with-hidden-content" : "complete-content-all-tab-panels-visible");
      assert.deepEqual(manifest.semantics.prerender.staticProjection.hiddenElements, hidden ? ["generatedPanel"] : []);
      assert.deepEqual(manifest.outputSchema, { vanilla: 2, prerender: "myelin-prerender/1", sourceMap: 7 });
      const window = new Window();
      window.document.write(await readFile(path.join(root, "dist/index.html"), "utf8"));
      assert.equal(window.document.querySelector("#generatedPanel")!.hasAttribute("hidden"), hidden);
      assert.equal(window.document.querySelector("#generatedText")!.textContent, "Generated output");
      window.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("escapes authored executable-looking content and rejects unsafe URLs and duplicate identities", () => {
  const hostile = source.replace(
    'codeblock sourceCode "app \\\\"Example\\\\\""',
    'codeblock sourceCode "</script><script>globalThis.pwned = true</script>&\\\\"quoted\\\\""',
  );
  const parsed = parseMyelin(hostile, "app.myl", "0.6");
  assert.deepEqual(parsed.diagnostics, []);

  const unsafe = parseMyelin(source.replace('href "./docs"', 'href "javascript:alert(1)"'), "app.myl", "0.6").document!;
  assert.ok(validateDocument(unsafe, { languageVersion: "0.6", allowUnresolved: true }).diagnostics.some(({ code }) =>
    code === "MYL2020"));

  const duplicate = parseMyelin(source.replace("footer footer", "footer masthead"), "app.myl", "0.6").document!;
  assert.ok(validateDocument(duplicate, { languageVersion: "0.6", allowUnresolved: true }).diagnostics.some(({ code }) =>
    code === "MYL2001"));

  const clobber = parseMyelin(source.replace("header masthead", "header myelin-app"), "app.myl", "0.6").document!;
  assert.ok(validateDocument(clobber, { languageVersion: "0.6", allowUnresolved: true }).diagnostics.some(({ code }) =>
    code === "MYL2024"));
});

test("rejects adversarial semantic, naming, hierarchy, tab, and link declarations", () => {
  const diagnosticsFor = (input: string) => {
    const parsed = parseMyelin(input, "app.myl", "0.6");
    assert.deepEqual(parsed.diagnostics, []);
    return validateDocument(parsed.document!, { languageVersion: "0.6", allowUnresolved: true }).diagnostics;
  };

  for (const href of [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "javascript&#58;alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "vbscript:msgbox(1)",
    "//evil.example/path",
  ]) {
    assert.ok(diagnosticsFor(`app "Unsafe"
  structure
    link unsafe "Unsafe" href "${href}"
`).some(({ code }) => code === "MYL2020"), href);
  }

  const insecureExternal = diagnosticsFor(`app "Links"
  structure
    link external "External" href "https://example.com" target "_blank"
    link masked "Visible" href "/safe" label "Different"
`);
  assert.ok(insecureExternal.some(({ code }) => code === "MYL2035"));
  assert.ok(insecureExternal.some(({ code }) => code === "MYL2036"));

  const naming = diagnosticsFor(`app "Names"
  structure
    nav first label "Primary"
    nav second label " primary "
    tabs unnamed
`);
  assert.ok(naming.some(({ code }) => code === "MYL2038"));
  assert.ok(naming.some(({ code }) => code === "MYL2037"));

  const hierarchy = diagnosticsFor(`app "Hierarchy"
  structure
    screen main
      heading first "First" level 1
      heading skipped "Skipped" level 3
      list broken
        group wrapper
          list-item nested "Nested"
      term orphan "Orphan"
      description-list definitions
        description wrong "Wrong"
        term order "Order"
      text hiddenDuplicate "Duplicated oracle copy" hidden true
`);
  assert.ok(hierarchy.some(({ code }) => code === "MYL2044"));
  assert.ok(hierarchy.some(({ code }) => code === "MYL2033" && messageIncludes(code, hierarchy, "direct child")));
  assert.ok(hierarchy.filter(({ code }) => code === "MYL2034").length >= 2);
  assert.ok(hierarchy.some(({ code }) => code === "MYL2039"));

  const tabDrift = diagnosticsFor(`app "Tabs"
  structure
    tabs modes label "Modes"
      tab one "One" controls "onePanel" selected true
      tab two "Two" controls "twoPanel" selected true
    panel onePanel
    panel twoPanel staticHidden true
`);
  assert.ok(tabDrift.some(({ code }) => code === "MYL2045"));
});

test("escapes malicious semantic text and preserves source ownership for structured code", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-semantic-adversarial-"));
  try {
    const adversarial = `app "Adversarial"
  structure
    screen main
      heading title "</h1><script>globalThis.pwned=true</script>&\\"quoted\\"" level 1
      codeblock source label "Source <unsafe>"
        bold keyword "<script>"
        phrase spacing " & "
        italic number "\\"onmouseover=alert(1)\\""
        break newline
        strong verdict "safe"
`;
    await writeFile(path.join(root, "app.myl"), adversarial);
    const project = await loadProject("app.myl", root, "0.6");
    assert.deepEqual(project.diagnostics, []);
    const config = {
      languageVersion: "0.6" as const,
      entries: ["app.myl"],
      targets: [{ id: "web", type: "vanilla" as const, outDir: "dist", styling: "css-files" as const, script: "module" as const }],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" as const } },
    };
    await buildDocument(project.entry, undefined, config, root, true, project);
    const [html, sourceMap] = await Promise.all([
      readFile(path.join(root, "dist/index.html"), "utf8"),
      readFile(path.join(root, "dist/myelin.sources.json"), "utf8").then(JSON.parse),
    ]);
    assert.doesNotMatch(html, /<script>globalThis\.pwned/);
    assert.match(html, /&lt;\/h1&gt;&lt;script&gt;globalThis\.pwned=true&lt;\/script&gt;&amp;&quot;quoted&quot;/);
    assert.match(html, /<b[^>]*data-myelin-source="[^"]+"[^>]*>&lt;script&gt;<\/b>/);
    assert.match(html, /<i[^>]*data-myelin-source="[^"]+"[^>]*>&quot;onmouseover=alert\(1\)&quot;<\/i>/);
    assert.match(html, /<br[^>]*data-myelin-source="[^"]+"/);
    assert.match(html, /<strong[^>]*data-myelin-source="[^"]+"[^>]*>safe<\/strong>/);
    const owned = flattenStructure(sourceMap.modules[0].structure).map(({ identity }: { identity: string }) => identity);
    assert.deepEqual(owned, ["main", "title", "source", "keyword", "spacing", "number", "newline", "verdict"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("applies semantic security and bindings inside reusable components", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-component-semantics-"));
  try {
    const componentSource = `app "Components"
  component Unsafe
    inputs
      value: string
    structure
      nav unnamed
        link bad "Bad" href "https://example.com" target "_blank"
      phrase dynamic content = value
`;
    await writeFile(path.join(root, "components.myl"), componentSource);
    const project = await loadProject("components.myl", root, "0.6");
    assert.deepEqual(project.diagnostics, []);
    const documentDiagnostics = validateDocument(project.entry, {
      languageVersion: "0.6",
      allowUnresolved: true,
    }).diagnostics;
    assert.ok(documentDiagnostics.some(({ code }) => code === "MYL2035"));
    assert.ok(documentDiagnostics.some(({ code }) => code === "MYL2037"));
    assert.ok(validateProject(project).diagnostics.every(({ code }) => code !== "MYL3021"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("version-gates additive semantic kinds and policies without rejecting legacy elements", () => {
  for (const kind of [
    "ordered-list", "list-item", "description-list", "term", "description", "phrase", "label",
    "bold", "italic", "strong", "emphasis", "break", "symbol", "cue",
  ]) {
    const parsed = parseMyelin(`app "Version"
  structure
    ${kind} inline "brand"
`, "app.myl", "0.5");
    assert.deepEqual(parsed.diagnostics, []);
    assert.ok(validateDocument(parsed.document!, { languageVersion: "0.5", allowUnresolved: true }).diagnostics.some(
      ({ code, message }) => code === "MYL3018" && message.includes(`\`${kind}\``),
    ), kind);
  }

  const legacy = parseMyelin(`app "Legacy"
  structure
    header masthead
      nav primary label "Primary"
        link docs "Docs" href "./docs"
    screen main
      article story
        aside note
          code inline "const safe = true"
          codeblock block "const safe = true"
      tabs modes label "Modes"
        tab one "One" controls "onePanel" selected true
      panel onePanel
`, "app.myl", "0.5");
  assert.deepEqual(legacy.diagnostics, []);
  assert.ok(validateDocument(legacy.document!, { languageVersion: "0.5", allowUnresolved: true }).diagnostics.every(
    ({ code }) => code !== "MYL3018",
  ));

  for (const property of ['association "explicit"', 'focus "roving"', "staticHidden true"]) {
    const parsed = parseMyelin(`app "Version"
  structure
    tabs modes label "Modes"
      tab one "One" controls "onePanel" selected true ${property}
    panel onePanel
`, "app.myl", "0.5");
    assert.deepEqual(parsed.diagnostics, []);
    assert.ok(validateDocument(parsed.document!, { languageVersion: "0.5", allowUnresolved: true }).diagnostics.some(
      ({ code, message }) => code === "MYL3018" && message.includes(`\`${property.split(" ")[0]}\``),
    ), property);
  }
});

function messageIncludes(code: string, diagnostics: Array<{ code: string; message: string }>, text: string): boolean {
  return diagnostics.some((diagnostic) => diagnostic.code === code && diagnostic.message.includes(text));
}

function flattenStructure(nodes: Array<{ identity: string; children?: unknown[] }>): Array<{ identity: string }> {
  return nodes.flatMap((node) => [
    { identity: node.identity },
    ...flattenStructure((node.children ?? []) as Array<{ identity: string; children?: unknown[] }>),
  ]);
}

function executeGenerated(
  html: string | undefined,
  script: string,
  existingWindow?: Window,
): {
  window: Window;
  root: HappyHTMLElement;
  context: vm.Context & {
    myelin: {
      invoke(name: string): void;
      destroy(): void;
      getRenderCount(): number;
      getTrace(): Array<{ type: string }>;
    };
  };
} {
  const window = existingWindow ?? new Window({ url: "https://myelin.test/" });
  if (html) window.document.write(html);
  const root = window.document.querySelector("[data-myelin-root]") as HappyHTMLElement;
  const context = vm.createContext({
    document: window.document,
    navigator: { clipboard: { writeText: async () => undefined } },
    CustomEvent: window.CustomEvent,
    IntersectionObserver: undefined,
    innerHeight: 900,
    history: window.history,
    location: window.location,
    addEventListener() {},
    Error, JSON, Math, Number, Object, Array, String, Boolean, Set, Map, BigInt, Promise,
    setTimeout, clearTimeout,
  }) as vm.Context & {
    myelin: {
      invoke(name: string): void;
      destroy(): void;
      getRenderCount(): number;
      getTrace(): Array<{ type: string }>;
    };
  };
  vm.runInContext(script, context);
  return { window, root, context };
}
