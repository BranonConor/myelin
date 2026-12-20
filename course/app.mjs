import { previewDocument } from "./preview.mjs";

const $ = (id) => document.getElementById(id);
const base = "/myelin/learn/";
let data, current, storageKey, controller, frame, previewTimer, errorBackup;
let revision = 0;
let activeRun;
let files;
let saved = { drafts: {}, completed: {} };

function storageWarning(error) {
  $("storage-warning").hidden = false;
  $("storage-warning").textContent = `Browser storage unavailable or invalid: ${error.message}. Your current editor still works, but drafts/progress may not survive a reload. Copy anything you want to keep. Reset all course progress clears saved data.`;
}
function persist() {
  try { localStorage.setItem(storageKey, JSON.stringify(saved)); }
  catch (error) { storageWarning(error); }
}
function status(message, state = "") {
  $("status").textContent = message;
  $("status").dataset.state = state;
}
function invalidate(message = "Source changed. Run or Check to build this version.") {
  revision++;
  activeRun = undefined;
  controller?.abort();
  clearTimeout(previewTimer);
  frame?.remove();
  frame = undefined;
  files = undefined;
  $("preview-empty").hidden = false;
  $("output").textContent = "No output for the current source. Run again.";
  $("identity").textContent = "";
  $("diagnostics").hidden = true;
  $("runtime").textContent = "";
  status(message);
}
function navigation() {
  $("lessons").replaceChildren(...data.lessons.map((lesson, index) => {
    const link = document.createElement("a");
    link.href = `${base}${lesson.id}/`;
    link.dataset.route = "";
    link.textContent = `${index + 1}. ${lesson.title}${saved.completed[lesson.id] ? " - complete" : ""}`;
    if (current?.id === lesson.id) link.setAttribute("aria-current", "page");
    return link;
  }));
  $("progress").textContent = `${Object.keys(saved.completed).length} of ${data.lessons.length} tasks complete`;
}
function edit(source) {
  $("source").value = source;
  saved.drafts[current.id] = source;
  delete saved.completed[current.id];
  invalidate();
  persist();
  navigation();
}
function route(focus = true) {
  invalidate("Run your source to see its output.");
  const id = location.pathname.slice(base.length).replace(/\/$/, "");
  current = data.lessons.find((lesson) => lesson.id === id);
  $("overview").hidden = Boolean(current);
  $("lesson").hidden = !current;
  errorBackup = undefined;
  $("undo-error").hidden = true;
  if (current) {
    const index = data.lessons.indexOf(current);
    $("lesson-meta").textContent = `Lesson ${index + 1} of ${data.lessons.length} / about ${current.minutes} minutes`;
    $("lesson-title").textContent = current.title;
    document.title = `${current.title} - Learn Myelin`;
    for (const name of ["concept", "observe", "task", "hint", "takeaway"]) $(name).textContent = current[name];
    $("source").value = saved.drafts[current.id] ?? current.starter;
    $("module-details").hidden = !current.module;
    $("module-source").textContent = data.cardSource;
    $("error-example").hidden = !current.error;
    $("solution-details").open = false;
    $("back").href = index ? `${base}${data.lessons[index - 1].id}/` : base;
    $("next").href = index + 1 < data.lessons.length ? `${base}${data.lessons[index + 1].id}/` : base;
    $("next").textContent = index + 1 < data.lessons.length ? "Next lesson" : "Back to overview";
  } else document.title = "Learn Myelin locally";
  navigation();
  if (focus) $("main").focus();
}
function output() { $("output").textContent = files?.[$("output-file").value] ?? "Run your source first."; }
async function hash(source) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function run(checking) {
  if (!current) return;
  invalidate(checking ? "Checking current source with the real compiler..." : "Compiling current source...");
  const thisRevision = revision;
  const source = $("source").value;
  const lesson = current.id;
  const runId = crypto.randomUUID();
  controller = new AbortController();
  const requestController = controller;
  const timeout = setTimeout(() => requestController.abort(new Error("Local server timed out. Check its terminal, then Run again.")), 18_000);
  try {
    const expectedHash = await hash(source);
    if (revision !== thisRevision) return;
    const response = await fetch(`${base}api/compile`, {
      method: "POST", headers: { "content-type": "application/json", "x-course-capability": data.capability },
      body: JSON.stringify({ source, lesson }), signal: requestController.signal,
    });
    if (!response.ok) throw new Error(`Local build request failed (${response.status}): ${await response.text()}`);
    const result = await response.json();
    if (revision !== thisRevision) return;
    if (result.sourceHash !== expectedHash) throw new Error("Source/output identity mismatch. Preview refused; Run again.");
    if (!result.ok) {
      delete saved.completed[lesson]; persist(); navigation();
      $("diagnostics").textContent = result.diagnostics.map((item) => {
        const position = item.span?.start;
        return `${item.code}${position ? ` - ${position.file}:${position.line}:${position.column}` : ""}: ${item.message}${item.hint ? `\nHint: ${item.hint}` : ""}`;
      }).join("\n\n");
      $("diagnostics").hidden = false;
      status("Build stopped. Read the diagnostics, make a small correction, then Run again.", "error");
      return;
    }
    files = result.files;
    output();
    $("identity").textContent = `Current source SHA-256: ${result.sourceHash}`;
    status(checking ? "Compiled. Trying the task in the isolated preview..." : "Compiled. Starting the isolated preview...");
    activeRun = { run: runId, hash: expectedHash, revision: thisRevision, lesson, source };
    frame = document.createElement("iframe");
    frame.title = `${current.title}: compiled Myelin preview`;
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("referrerpolicy", "no-referrer");
    frame.setAttribute("allow", "camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'");
    frame.srcdoc = previewDocument(result, { lesson, run: runId, checking });
    $("preview-empty").hidden = true;
    $("preview-wrap").append(frame);
    previewTimer = setTimeout(() => {
      if (activeRun?.run !== runId) return;
      delete saved.completed[lesson]; persist(); navigation();
      invalidate("Preview did not initialize in time. Check the source or the browser console, then Run again.");
      status($("status").textContent, "error");
    }, 8_000);
  } catch (error) {
    if (revision !== thisRevision) return;
    delete saved.completed[lesson]; persist(); navigation();
    status(requestController.signal.reason?.message ?? error.message, "error");
  } finally { clearTimeout(timeout); }
}
addEventListener("message", (event) => {
  const message = event.data;
  if (!activeRun || event.source !== frame?.contentWindow || event.origin !== "null"
    || message?.channel !== "myelin-course" || message.run !== activeRun.run || message.sourceHash !== activeRun.hash
    || activeRun.revision !== revision) return;
  if (!["ready", "checked", "error", "notice"].includes(message.kind) || typeof message.message !== "string") return;
  if (message.kind === "notice") { $("runtime").textContent = message.message; return; }
  clearTimeout(previewTimer);
  if (message.kind === "error") {
    delete saved.completed[current.id]; persist(); navigation();
    invalidate(message.message);
    status(message.message, "error");
    return;
  }
  if (message.kind === "checked") {
    if (message.passed === true) saved.completed[current.id] = activeRun.hash;
    else delete saved.completed[current.id];
    persist(); navigation();
    status(message.message, message.passed === true ? "passed" : "incomplete");
  } else status(message.message);
});

document.addEventListener("click", (event) => {
  const link = event.target.closest("a[data-route]");
  if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  history.pushState(null, "", link.href); route();
});
addEventListener("popstate", () => route());
$("source").addEventListener("input", () => edit($("source").value));
$("run").addEventListener("click", () => run(false));
$("check").addEventListener("click", () => run(true));
$("reset").addEventListener("click", () => {
  if (confirm("Replace this lesson's draft with its starter and clear its completion?")) edit(current.starter);
});
$("solution").addEventListener("click", () => edit(current.solution));
$("try-error").addEventListener("click", () => {
  errorBackup = $("source").value; edit(current.error); $("undo-error").hidden = false;
});
$("undo-error").addEventListener("click", () => {
  if (errorBackup !== undefined) edit(errorBackup);
  errorBackup = undefined; $("undo-error").hidden = true;
});
$("reset-course").addEventListener("click", () => {
  if (!confirm("Delete every saved draft and completed task for this course version?")) return;
  saved = { drafts: {}, completed: {} };
  try { localStorage.removeItem(storageKey); $("storage-warning").hidden = true; }
  catch (error) { storageWarning(error); }
  route();
});
$("output-file").addEventListener("change", output);
$("width").addEventListener("change", () => { $("preview-wrap").dataset.width = $("width").value; });

try {
  const response = await fetch(`${base}api/bootstrap`);
  if (!response.ok) throw new Error(`Course could not load (${response.status}). Restart npm run course:dev.`);
  data = await response.json();
  storageKey = `myelin-course-v${data.courseVersion}`;
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw);
      const record = (value) => value && typeof value === "object" && !Array.isArray(value);
      if (!record(parsed) || !record(parsed.drafts) || !record(parsed.completed)) throw new Error("Saved course data has an invalid shape.");
      for (const lesson of data.lessons) {
        const draft = parsed.drafts[lesson.id];
        if (draft !== undefined && (typeof draft !== "string" || draft.length > 24_000)) throw new Error("A saved draft is invalid or too large.");
        if (draft !== undefined) saved.drafts[lesson.id] = draft;
        const completion = parsed.completed[lesson.id];
        if (typeof completion === "string" && completion === await hash(draft ?? lesson.starter)) saved.completed[lesson.id] = completion;
      }
    }
  } catch (error) { storageWarning(error); }
  $("loading").hidden = true;
  $("shell").hidden = false;
  route(false);
} catch (error) {
  $("loading").textContent = error.message;
  $("loading").setAttribute("role", "alert");
}
