import { assess } from "./assess.mjs";

export const previewCsp = "default-src 'none'; script-src data:; style-src data: 'unsafe-inline'; connect-src 'none'; img-src 'none'; font-src 'none'; media-src 'none'; worker-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";

function dataUrl(type, content) {
  const bytes = new TextEncoder().encode(content);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:${type};base64,${btoa(binary)}`;
}

export function previewDocument(result, { lesson, run, checking }) {
  const document = new DOMParser().parseFromString(result.files["index.html"], "text/html");
  document.querySelectorAll("script, link, meta[http-equiv]").forEach((element) => element.remove());
  const policy = document.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = previewCsp;
  document.head.prepend(policy);
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = dataUrl("text/css", result.files["styles.css"]);
  document.head.append(css);
  const bridge = document.createElement("script");
  bridge.src = dataUrl("text/javascript", `(${installBridge.toString()})(${JSON.stringify({
    lesson, run, checking, facts: result.facts, sourceHash: result.sourceHash,
  })}, ${assess.toString()});`);
  document.body.append(bridge);
  const script = document.createElement("script");
  script.src = dataUrl("text/javascript", result.files["app.js"]);
  document.body.append(script);
  return `<!doctype html>\n${document.documentElement.outerHTML}`;
}

function installBridge(context, check) {
  const post = (kind, message, passed = false) => parent.postMessage({
    channel: "myelin-course", run: context.run, sourceHash: context.sourceHash, kind, message, passed,
  }, "*");
  let failed = false;
  const fail = (message) => { failed = true; post("error", message); };
  addEventListener("error", (event) => fail(`Preview error: ${event.message || "A generated resource could not load."}`));
  addEventListener("unhandledrejection", (event) => fail(`Preview error: ${String(event.reason)}`));
  addEventListener("securitypolicyviolation", (event) => fail(`Sandbox blocked ${event.violatedDirective}. External resources and network access are unavailable in this course.`));
  document.addEventListener("click", (event) => {
    if (event.target.closest("a")) {
      event.preventDefault();
      post("notice", "Preview navigation is disabled. Explore the product here; use course links outside the preview.");
    }
    setTimeout(() => {
      const trace = globalThis.myelin?.getTrace?.() ?? [];
      const last = trace.at(-1);
      if (last?.type === "transaction-skip") post("notice", "The product guard declined this action. Review first, then publish.");
    }, 0);
  }, true);
  document.addEventListener("submit", (event) => event.preventDefault(), true);
  const root = document.querySelector("[data-myelin-root]");
  for (const type of ["myelin:invariant-violation", "myelin:evaluation-failure", "myelin:hydration-mismatch"]) {
    root.addEventListener(type, (event) => fail(`${type}: ${JSON.stringify(event.detail)}`));
  }
  addEventListener("load", () => {
    if (failed) return;
    if (!globalThis.myelin || root.dataset.myelinHydration !== "validated") return fail("The generated runtime did not initialize.");
    if (!context.checking) return post("ready", "Real compiled preview is ready. Try the controls, or Check your task.");
    try {
      const message = check(context.lesson, context.facts, document, globalThis.myelin);
      if (!failed) post("checked", message, true);
    } catch (error) { post("checked", error.message, false); }
  }, { once: true });
}
