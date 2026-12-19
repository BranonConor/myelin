import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { Window, type HTMLElement, type CustomEvent } from "happy-dom";
import { buildDocument } from "../../src/build.js";
import { validateProject } from "../../src/component-checker.js";
import { formatMyelin } from "../../src/formatter.js";
import { parseMyelin } from "../../src/parser.js";
import { loadProject } from "../../src/project.js";
import { createSemanticReview } from "../../src/review/model.js";
import { validateDocument } from "../../src/validate.js";

const policy = 'feedback "clipboard-success" feedbackLabel "Reference copied" feedbackDuration 80';
const source = `app "Reference desk"
  component Reference
    inputs
      reference: string
    structure
      button copyReference content = reference action "copyReference" ${policy}
    behavior
      action copyReference
        copy reference
  structure
    screen main
      button copy content = caption action "copyReference" label "Copy order reference" ${policy}
      button other "Other" action "copyReference" ${policy}
      when visible
        use Reference first
          input reference = caption
      use Reference second
        input reference = "ORDER-2"
  state
    caption: string = "Copy reference"
    visible: boolean = true
    count: number = 0
  behavior
    action copyReference
      copy "ORDER-1"
      set count = count + 1
    action rename
      set caption = "New reference"
    action hide
      set visible = false
    action show
      set visible = true
`;
const config = {
  languageVersion: "0.7" as const,
  entries: ["app.myl"],
  targets: [{ id: "web", type: "vanilla" as const, outDir: "dist", styling: "css-files" as const, script: "module" as const }],
  resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" as const } },
};

async function compile(text = source, modules: Record<string, string> = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-feedback-"));
  try {
    await writeFile(path.join(root, "app.myl"), text);
    for (const [name, contents] of Object.entries(modules)) await writeFile(path.join(root, name), contents);
    const project = await loadProject("app.myl", root, "0.7");
    assert.deepEqual(project.diagnostics, []);
    assert.deepEqual(validateProject(project).diagnostics, []);
    await buildDocument(project.entry, undefined, config, root, true, project);
    const files = await Promise.all(["index.html", "app.js", "myelin.sources.json", "myelin.manifest.json"]
      .map((file) => readFile(path.join(root, "dist", file), "utf8")));
    return { html: files[0]!, script: files[1]!, files, project };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
const compiled = compile();

interface Api {
  invoke(name: string, owner?: string, payload?: unknown): void;
  destroy(): void;
  cancelOwner(owner: string): void;
  getState(): { count: number; caption: string };
}
function mount(output: { html: string; script: string }, navigator: object, observerAvailable = true) {
  const window = new Window({ url: "https://myelin.test/" });
  window.document.write(output.html);
  const observers = new Set<InstanceType<typeof window.MutationObserver>>();
  let observerCount = 0;
  class Observer extends window.MutationObserver {
    constructor(callback: ConstructorParameters<typeof window.MutationObserver>[0]) {
      super(callback);
      observerCount++;
    }
    override observe(...args: Parameters<InstanceType<typeof window.MutationObserver>["observe"]>) {
      super.observe(...args);
      observers.add(this);
    }
    override disconnect() {
      super.disconnect();
      observers.delete(this);
    }
  }
  const listeners = new Map<string, (event: unknown) => void>();
  const lifecycle = new Map<string, (event: unknown) => void>();
  const timers = new Map<number, { callback: () => void; due: number }>();
  let time = 0;
  let sequence = 0;
  const document = new Proxy(window.document, {
    get(target, property) {
      if (property === "addEventListener") return (name: string, listener: (event: unknown) => void) => listeners.set(name, listener);
      if (property === "removeEventListener") return (name: string) => listeners.delete(name);
      if (property === "defaultView" && !observerAvailable) return undefined;
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  const context = vm.createContext({
    document, navigator, CustomEvent: window.CustomEvent, Promise,
    MutationObserver: observerAvailable ? Observer : undefined,
    performance: { now: () => time },
    setTimeout(callback: () => void, delay = 0) {
      const id = ++sequence;
      timers.set(id, { callback, due: time + delay });
      return id;
    },
    clearTimeout(id: number) { timers.delete(id); },
    addEventListener(name: string, listener: (event: unknown) => void) { lifecycle.set(name, listener); },
    removeEventListener(name: string) { lifecycle.delete(name); },
  }) as vm.Context & { myelin?: Api };
  const root = window.document.querySelector<HTMLElement>("[data-myelin-root]")!;
  const failures: string[] = [];
  const feedbackFailures: string[] = [];
  root.addEventListener("myelin:clipboard-failure", (event) => {
    const detail: unknown = (event as CustomEvent).detail;
    assert.ok(detail && typeof detail === "object" && "reason" in detail && typeof detail.reason === "string");
    failures.push(detail.reason);
  });
  root.addEventListener("myelin:feedback-failure", (event) => {
    const detail: unknown = (event as CustomEvent).detail;
    assert.ok(detail && typeof detail === "object" && "reason" in detail && typeof detail.reason === "string");
    feedbackFailures.push(detail.reason);
  });
  const button = root.querySelector<HTMLElement>("#copy")!;
  vm.runInContext(`(() => {${output.script}\n})()`, context);
  const api = context.myelin!;
  return {
    window, root, context, api, button, failures, feedbackFailures, timers, lifecycle, observers,
    observerCount: () => observerCount,
    activate(target: HTMLElement = button, trusted = true) {
      listeners.get("click")?.({ target, isTrusted: trusted });
    },
    tick(milliseconds: number) {
      time += milliseconds;
      for (const [id, timer] of [...timers]) {
        if (timer.due > time) continue;
        timers.delete(id);
        timer.callback();
      }
    },
    reload() { vm.runInContext(`(() => {${output.script}\n})()`, context); },
    close() { context.myelin?.destroy(); window.close(); },
  };
}
function deferred() {
  let resolve!: () => void;
  let reject!: () => void;
  const promise = new Promise<void>((yes, no) => { resolve = yes; reject = () => no(new Error("denied")); });
  return { promise, resolve, reject };
}
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
const statusSource = await readFile(new URL("../../examples/clipboard-status/app.myl", import.meta.url), "utf8");
const statusCompiled = compile(statusSource);
const pendingStatus = "Copying reference...";
const successStatus = "Reference copied.";
const failedStatus = "Could not copy the reference. Try again, or select the reference and copy it manually.";
const initialStatus = "Select the reference to copy it manually.";
const currentStatus = "The current reference can also be selected and copied manually.";

test("clipboard-status validates literal shape, lexical targets, lifetime boundaries and exclusive owners", async () => {
  const diagnostics = (text: string, version: "0.7" | "0.6" = "0.7") => {
    const parsed = parseMyelin(text, "app.myl", version);
    assert.deepEqual(parsed.diagnostics, []);
    return validateDocument(parsed.document!, { allowUnresolved: true }).diagnostics;
  };
  assert.deepEqual(diagnostics(statusSource), []);
  assert.ok(diagnostics(statusSource, "0.6").some(({ code }) => code === "MYL3018"));
  for (const [before, after, code] of [
    ['feedbackPending "Copying reference..."', 'feedbackPending ""', "MYL2047"],
    ['feedbackSuccess "Reference copied."', "", "MYL2047"],
    ['feedbackFailure "Could not copy the reference."', 'feedbackFailure = caption', "MYL2047"],
    ['feedback "clipboard-status"', 'feedback "clipboard-status" feedbackDuration 10', "MYL2047"],
    ['feedback "clipboard-status"', 'feedback "clipboard-success"', "MYL2047"],
    ['button copy "Copy reference"', 'button copy content = caption', "MYL2047"],
    ['button copy "Copy reference"', 'button copy "Copy reference" label = caption', "MYL2047"],
    ['button copy "Copy reference"', 'button copy "Copy reference" submit true', "MYL2048"],
    ['copy "ORDER-1"', 'copy "ORDER-1"\n      copy "duplicate"', "MYL2048"],
    ['feedbackTarget "outcome"', 'feedbackTarget "missing"', "MYL2049"],
    ['text outcome content = caption live "polite"', 'text outcome content = caption live "assertive"', "MYL2049"],
    ['text outcome content = caption live "polite"', 'text outcome content = caption live "polite" staticHidden true', "MYL2049"],
    ['text outcome content = caption live "polite"', 'text outcome content = caption live "polite"\n        button child "Child" action "copyReference"', "MYL2049"],
    ['feedbackTarget "projected-outcome"', 'feedbackTarget "outcome"', "MYL2052"],
    ["group frame", "panel frame hidden true", "MYL2049"],
  ]) {
    assert.ok(diagnostics(statusSource.replaceAll(before!, after!)).some((item) => item.code === code), `${before}: ${code}`);
  }
  const duplicate = statusSource.replace('      text outcome content', `${statusSource.split("\n").find((line) => line.startsWith("      button copy "))!.replace("button copy ", "button duplicate ")}\n      text outcome content`);
  assert.ok(diagnostics(duplicate).some(({ code }) => code === "MYL2050"));
  const motionConflict = statusSource.replace("screen main", 'screen main motion "user-pause"')
    .replace("      text guidance", '      button pause "Pause animations" motionControl true motionStatus "outcome" motionFollowLabel "System" motionPausedLabel "Paused" motionReducedLabel "Reduced" motionPausedReducedLabel "Both"\n      text guidance');
  assert.ok(diagnostics(motionConflict).some(({ code }) => code === "MYL2050"));
  const project = structuredClone((await statusCompiled).project);
  project.entry.presentationAttachments.push({
    ...project.entry.presentationAttachments[0]!, status: "outcome",
  });
  assert.ok(validateProject(project).diagnostics.some(({ code }) => code === "MYL2050"));
  assert.equal(formatMyelin(formatMyelin(statusSource, "app.myl", "0.7").formatted!, "app.myl", "0.7").changed, false);
});

test("clipboard-status emits deterministic disabled static controls, qualified edges and semantic messages", async () => {
  const output = await statusCompiled;
  assert.deepEqual(output.files, (await compile(statusSource)).files);
  const staticWindow = new Window();
  try {
    staticWindow.document.write(output.html);
    assert.ok([...staticWindow.document.querySelectorAll("button")].every((button) => button.disabled));
    assert.equal(staticWindow.document.querySelector("#outcome")?.getAttribute("aria-atomic"), "true");
    assert.equal(staticWindow.document.querySelector("#commands")?.textContent, "ORDER-1");
    const manifest = JSON.parse(output.files[3]!);
    assert.equal(manifest.semantics.accessibleControls.clipboard.length, 3);
    assert.equal(manifest.semantics.accessibleControls.motion, null);
    assert.equal(manifest.semantics.prerender.staticProjection.controls.length, 4);
    const sourceMap = JSON.parse(output.files[2]!);
    assert.deepEqual(sourceMap.accessibleControls.clipboard, manifest.semantics.accessibleControls.clipboard);
    const proposed = statusSource.replaceAll("Reference copied.", "The reference was copied.");
    const review = createSemanticReview({
      base: { source: statusSource, sourceFile: "app.myl", config, project: output.project },
      proposed: { source: proposed, sourceFile: "app.myl", config, project: (await compile(proposed)).project },
    });

    test("clipboard-status imported templates retain module source and action identities across independent uses", async () => {
      const start = statusSource.indexOf("  component Reference");
      const end = statusSource.indexOf("  component Frame");
      const module = 'module\n' + statusSource.slice(start, end).replace("  component Reference", "  export component Reference");
      const app = statusSource.slice(0, start) + '  import { Reference } from "./references.myl"\n' + statusSource.slice(end);
      const output = await compile(app, { "references.myl": module });
      const manifest = JSON.parse(output.files[3]!);
      assert.ok(manifest.semantics.accessibleControls.clipboard.some((pair: { control: { instance: string } }) =>
        pair.control.instance.includes("references.myl#Reference")));
      const runtime = mount(output, { clipboard: { writeText: async () => undefined } });
      try {
        runtime.activate(runtime.root.querySelectorAll<HTMLElement>("button")[1]);
        await flush();
        assert.deepEqual([...runtime.root.querySelectorAll("[aria-atomic]")].map((node) => node.textContent),
          [initialStatus, successStatus, initialStatus, "Select the projected reference to copy it manually."]);
      } finally { runtime.close(); }
    });
    assert.ok(review.changes.some((change) => change.category === "structure"));
    assert.match(JSON.stringify(review), /accessibleClipboard/);
  } finally { staticWindow.close(); }
});

test("controlled clipboard-status publishes pending and persistent actual settlement without changing name node or focus", async () => {
  const write = deferred();
  const values: string[] = [];
  const runtime = mount(await statusCompiled, { clipboard: { writeText(value: string) {
    assert.equal(runtime.root.querySelector("#outcome")?.textContent, pendingStatus);
    values.push(value);
    return write.promise;
  } } });
  try {
    const target = runtime.root.querySelector<HTMLElement>("#outcome")!;
    runtime.button.focus();
    runtime.activate();
    assert.deepEqual(values, ["ORDER-1"]);
    assert.equal(runtime.api.getState().count, 1);
    assert.equal(target.textContent, pendingStatus);
    runtime.api.invoke("rename");
    assert.equal(target.textContent, pendingStatus);
    write.resolve();
    await flush();
    assert.equal(target.textContent, successStatus);
    const observer = new runtime.window.MutationObserver(() => {});
    observer.observe(target, { childList: true, subtree: true, characterData: true });
    runtime.api.invoke("rename");
    runtime.api.invoke("hide");
    runtime.api.invoke("show");
    runtime.tick(1_000_000);
    assert.equal(target.textContent, successStatus);
    assert.equal(observer.takeRecords().length, 0, "ordinary reconciliation must not republish identical outcomes");
    observer.disconnect();
    assert.equal(runtime.root.querySelector("#copy"), runtime.button);
    assert.equal(runtime.button.textContent, "Copy reference");
    assert.equal(runtime.button.getAttribute("aria-label"), "Copy order reference");
    assert.equal(runtime.window.document.activeElement, runtime.button);
    assert.equal(runtime.timers.size, 0);
    runtime.api.cancelOwner("$app");
    assert.equal(target.textContent, currentStatus);
  } finally { runtime.close(); }
});

test("controlled unavailable, getter/call throws and rejection publish exactly authored failure plus recovery", async () => {
  for (const [index, host] of [
    {}, { clipboard: {} }, { get clipboard() { throw new Error("private"); } },
    { clipboard: { writeText() { throw new Error("private"); } } },
    { clipboard: { writeText: () => Promise.reject(new Error("private")) } },
  ].entries()) {
    const runtime = mount(await statusCompiled, host);
    try {
      runtime.activate();
      await flush();
      assert.equal(runtime.root.querySelector("#outcome")?.textContent, failedStatus);
      assert.deepEqual(runtime.failures, [index < 2 ? "unavailable" : "rejected"]);
      runtime.api.invoke("copyReference");
      runtime.activate(runtime.button, false);
      await flush();
      assert.equal(runtime.root.querySelector("#outcome")?.textContent, failedStatus);
      assert.deepEqual(runtime.failures.slice(1), ["user-activation-required", "user-activation-required"]);
      assert.equal(runtime.timers.size, 0);
    } finally { runtime.close(); }
  }
});

test("clipboard-status latest attempts and independent component/projection pairs retain caller action ownership", async () => {
  const writes: ReturnType<typeof deferred>[] = [];
  const values: string[] = [];
  const runtime = mount(await statusCompiled, { clipboard: { writeText(value: string) {
    values.push(value); const write = deferred(); writes.push(write); return write.promise;
  } } });
  try {
    const buttons = [...runtime.root.querySelectorAll<HTMLElement>("button")];
    const statuses = [...runtime.root.querySelectorAll<HTMLElement>('[aria-atomic="true"]')];
    for (const button of buttons) runtime.activate(button);
    assert.deepEqual(values, ["ORDER-1", "ORDER-2", "ORDER-3", "ORDER-1"]);
    assert.equal(runtime.api.getState().count, 2, "projection invokes caller action, components keep their local action");
    runtime.activate(buttons[0]);
    writes[4]!.reject();
    await flush();
    writes[0]!.resolve();
    writes[1]!.resolve();
    writes[3]!.resolve();
    await flush();
    assert.deepEqual(statuses.map((target) => target.textContent),
      [failedStatus, successStatus, pendingStatus, "Projected reference copied."]);
    runtime.api.invoke("hide");
    runtime.api.invoke("show");
    assert.equal(statuses[1]!.textContent, initialStatus);
    runtime.api.cancelOwner(buttons[2]!.dataset.myelinInstance!);
    writes[2]!.resolve();
    await flush();
    assert.equal(statuses[2]!.textContent, initialStatus);
    assert.equal(statuses[0]!.textContent, failedStatus);
  } finally { runtime.close(); }
});

test("clipboard-status drains same-batch removals and cannot revive pending results on reconnect or replacement", async () => {
  for (const removedKind of ["root", "ancestor", "control", "target", "replacement"]) {
    for (const delivered of [false, true]) {
      const writes: ReturnType<typeof deferred>[] = [];
      const runtime = mount(await statusCompiled, { clipboard: { writeText() {
        const write = deferred(); writes.push(write); return write.promise;
      } } });
      try {
        const target = runtime.root.querySelector<HTMLElement>("#outcome")!;
        runtime.activate();
        const removed = removedKind === "root" ? runtime.root : removedKind === "ancestor" ? runtime.root.parentElement!
          : removedKind === "control" ? runtime.button : target;
        const parent = removed.parentNode!;
        const next = removed.nextSibling;
        removed.remove();
        if (delivered) await runtime.window.happyDOM.waitUntilComplete();
        const replacement = removedKind === "replacement" ? removed.cloneNode(true) : removed;
        parent.insertBefore(replacement, next);
        writes[0]!.resolve();
        await flush();
        assert.equal(target.textContent, initialStatus, `${removedKind}/${delivered}`);
        assert.notEqual(replacement.textContent, successStatus);
        runtime.activate();
        writes[1]!.resolve();
        await flush();
        assert.equal(runtime.root.querySelector("#outcome")?.textContent, successStatus);
      } finally { runtime.close(); }
    }
  }
});

test("clipboard-status restores latest authored content after detached updates and fails closed without observation or handshake", async () => {
  const write = deferred();
  const runtime = mount(await statusCompiled, { clipboard: { writeText: () => write.promise } });
  try {
    const target = runtime.root.querySelector("#outcome")!;
    runtime.activate();
    const parent = runtime.root.parentNode!;
    runtime.root.remove();
    await runtime.window.happyDOM.waitUntilComplete();
    runtime.api.invoke("rename");
    assert.equal(target.textContent, currentStatus);
    parent.appendChild(runtime.root);
    write.resolve();
    await flush();
    assert.equal(target.textContent, currentStatus);
  } finally { runtime.close(); }
  const noObserver = mount(await statusCompiled, {}, false);
  try {
    assert.equal(noObserver.button.hasAttribute("disabled"), true);
    assert.ok(noObserver.feedbackFailures.includes("mutation-observer-unavailable"));
    noObserver.activate();
    await flush();
    assert.equal(noObserver.root.querySelector("#outcome")?.textContent, initialStatus);
  } finally { noObserver.close(); }
  for (const html of [
    (await statusCompiled).html.replace(/data-myelin-prerender="[^"]*"/, 'data-myelin-unprerendered'),
    (await statusCompiled).html.replace('aria-atomic="true"', 'aria-atomic="false"'),
  ]) {
    const mismatch = mount({ ...(await statusCompiled), html }, {});
    try {
      assert.equal(mismatch.root.dataset.myelinHydration, "mismatch");
      assert.equal(mismatch.button.hasAttribute("disabled"), true);
      assert.equal(mismatch.root.querySelector("#outcome")?.textContent, initialStatus);
    } finally { mismatch.close(); }
  }
});

test("clipboard-status guard rollback disabled binding and emitted handler preserve synchronous action semantics", async () => {
  for (const text of [
    statusSource.replace('    action copyReference\n      copy "ORDER-1"', '    action copyReference when false\n      copy "ORDER-1"'),
    statusSource + '  invariant "rollback" after copyReference assert false\n',
  ]) {
    let writes = 0;
    const runtime = mount(await compile(text), { clipboard: { writeText: async () => { writes++; } } });
    try {
      runtime.activate();
      await flush();
      assert.equal(writes, 0);
      assert.equal(runtime.api.getState().count, 0);
      assert.equal(runtime.root.querySelector("#outcome")?.textContent, initialStatus);
    } finally { runtime.close(); }
  }
  const disabled = mount(await compile(statusSource.replace('button copy "Copy reference"', 'button copy "Copy reference" disabled = visible')), {});
  try { assert.equal(disabled.button.hasAttribute("disabled"), true); } finally { disabled.close(); }
  const emitted = statusSource.replace("    inputs", "    events\n      copied\n    inputs")
    .replace("        copy reference", "        copy reference\n        emit copied")
    .replace('          input reference = "ORDER-2"', '          input reference = "ORDER-2"\n          on copied action rename');
  const pending = deferred();
  const runtime = mount(await compile(emitted), { clipboard: { writeText: () => pending.promise } });
  try {
    const button = runtime.root.querySelectorAll<HTMLElement>("button")[1]!;
    runtime.activate(button);
    assert.equal(runtime.api.getState().caption, currentStatus);
    assert.equal(runtime.root.querySelectorAll('[aria-atomic="true"]')[1]?.textContent, pendingStatus);
    pending.resolve();
    await flush();
    assert.equal(runtime.root.querySelectorAll('[aria-atomic="true"]')[1]?.textContent, successStatus);
  } finally { runtime.close(); }
});

test("clipboard-status keyed moves retain outcomes but removed keys and conditional targets revoke generations", async () => {
  const keyed = statusSource.replace(`      when visible
        use Reference first
          input reference = "ORDER-2"`, `      for reference in references key reference
        use Reference first
          input reference = reference`)
    .replace("    count: number = 0", '    count: number = 0\n    references: list<string> = ["A", "B"]')
    .replace("    action rename", '    action reorder\n      set references = ["B", "A"]\n    action remove\n      set references = ["B"]\n    action rename');
  const pending: ReturnType<typeof deferred>[] = [];
  const runtime = mount(await compile(keyed), { clipboard: { writeText() {
    const write = deferred(); pending.push(write); return write.promise;
  } } });
  try {
    const card = [...runtime.root.querySelectorAll("code")].find((node) => node.textContent === "A")!.parentElement!;
    const button = card.querySelector<HTMLElement>("button")!;
    const target = card.querySelector('[aria-atomic="true"]')!;
    runtime.activate(button);
    pending[0]!.resolve();
    await flush();
    runtime.api.invoke("reorder");
    assert.equal(target.textContent, successStatus);
    runtime.activate(button);
    runtime.api.invoke("remove");
    runtime.api.invoke("reorder");
    pending[1]!.resolve();
    await flush();
    assert.equal(target.textContent, initialStatus);
    assert.equal(button.isConnected, false);
  } finally { runtime.close(); }
  const conditional = statusSource.replace('      text outcome content = caption live "polite"',
    '      when visible\n        text outcome content = caption live "polite"')
    .replace("      set visible = false", `      set caption = "${currentStatus}"\n      set visible = false`);
  const write = deferred();
  const hidden = mount(await compile(conditional), { clipboard: { writeText: () => write.promise } });
  try {
    const target = hidden.root.querySelector("#outcome")!;
    hidden.activate();
    hidden.api.invoke("hide");
    assert.equal(target.textContent, currentStatus, "disposal restores the latest bound value even when the target stops rendering");
    hidden.activate();
    assert.ok(hidden.feedbackFailures.includes("target-missing"));
    hidden.api.invoke("show");
    write.resolve();
    await flush();
    assert.equal(hidden.root.querySelector("#outcome")?.textContent, currentStatus);
  } finally { hidden.close(); }
});

test("clipboard-status shutdown and hidden/tampered ownership revoke pending and persistent outcomes", async () => {
  for (const cleanup of ["destroy", "pagehide", "replacement", "hidden", "identity", "ambiguous"]) {
    for (const terminal of [true, false]) {
      const write = deferred();
      const runtime = mount(await statusCompiled, { clipboard: { writeText: () => write.promise } });
      try {
        const target = runtime.root.querySelector<HTMLElement>("#outcome")!;
        runtime.activate();
        runtime.api.invoke("rename");
        if (terminal) { write.resolve(); await flush(); }
        if (cleanup === "destroy") runtime.api.destroy();
        else if (cleanup === "pagehide") runtime.lifecycle.get("pagehide")?.({});
        else if (cleanup === "replacement") runtime.reload();
        else if (cleanup === "hidden") target.parentElement!.setAttribute("hidden", "");
        else if (cleanup === "identity") target.dataset.myelinProjection = "foreign";
        else target.parentNode!.appendChild(target.cloneNode(true));
        write.resolve();
        await flush();
        await runtime.window.happyDOM.waitUntilComplete();
        if (cleanup !== "identity") assert.equal(target.textContent, currentStatus, `${cleanup}/${terminal}`);
        else assert.equal(target.textContent, terminal ? successStatus : pendingStatus, "never overwrite a node whose ownership was changed");
        if (cleanup === "ambiguous") {
          runtime.activate();
          assert.ok(runtime.feedbackFailures.includes("target-ambiguous"));
        }
      } finally { runtime.close(); }
    }
  }
});

test("clipboard feedback is versioned, bounded, formatted and semantically reviewable", async () => {
  const document = parseMyelin(source, "app.myl", "0.7").document!;
  assert.deepEqual(validateDocument(document, { allowUnresolved: true }).diagnostics, []);
  const formatted = formatMyelin(source, "app.myl", "0.7");
  assert.deepEqual(formatted.diagnostics, []);
  assert.equal(formatMyelin(formatted.formatted!, "app.myl", "0.7").changed, false);
  assert.ok(validateDocument(document, { allowUnresolved: true, languageVersion: "0.6" })
    .diagnostics.some(({ code }) => code === "MYL3018"));
  for (const replacement of [
    'feedback "success"', policy.replace("80", "0"), policy.replace("80", "-1"),
    policy.replace("80", "1.5"), policy.replace("80", "2147483648"),
    policy.replace('"Reference copied"', '""'), policy.replace("80", '"80"'),
    policy.replace("feedbackLabel ", "feedbackLabel = "),
  ]) {
    const invalid = parseMyelin(source.replaceAll(policy, replacement), "app.myl", "0.7");
    assert.ok(invalid.diagnostics.length > 0 || validateDocument(invalid.document!, { allowUnresolved: true })
      .diagnostics.some(({ code }) => code === "MYL2047"), replacement);
  }
  for (const text of [
    source.replaceAll('action "copyReference"', 'action "rename"'),
    source.replaceAll("button copy ", "button copy submit true "),
    source.replaceAll("button copy ", "text copy "),
    source.replace('copy "ORDER-1"', 'copy "ORDER-1"\n      copy "again"'),
  ]) {
    assert.ok(validateDocument(parseMyelin(text, "app.myl", "0.7").document!, { allowUnresolved: true })
      .diagnostics.some(({ code }) => code === "MYL2048"));
  }
  const proposed = source.replaceAll("feedbackDuration 80", "feedbackDuration 100");
  const review = createSemanticReview({
    base: { source, sourceFile: "app.myl", config, project: (await compiled).project },
    proposed: { source: proposed, sourceFile: "app.myl", config, project: (await compile(proposed)).project },
  });
  assert.ok(review.changes.some((change) => change.category === "structure"));
  assert.deepEqual((await compiled).files, (await compile()).files);
});

test("clipboard feedback waits for fulfillment, preserves focus, and restores current content at its deadline", async () => {
  const write = deferred();
  const values: string[] = [];
  const runtime = mount(await compiled, { clipboard: { writeText(value: string) { values.push(value); return write.promise; } } });
  try {
    assert.equal(runtime.root.dataset.myelinHydration, "validated");
    assert.equal(runtime.root.querySelector("#copy"), runtime.button);
    runtime.button.focus();
    runtime.activate();
    assert.deepEqual(values, ["ORDER-1"]);
    assert.equal(runtime.api.getState().count, 1, "state operations still commit synchronously");
    runtime.tick(500);
    assert.equal(runtime.button.textContent, "Copy reference");
    write.resolve();
    await flush();
    assert.equal(runtime.button.textContent, "Reference copied");
    assert.equal(runtime.button.getAttribute("aria-label"), "Copy order reference");
    assert.equal(runtime.window.document.activeElement, runtime.button);
    runtime.api.invoke("rename");
    assert.equal(runtime.button.textContent, "Reference copied");
    runtime.tick(79);
    assert.equal(runtime.button.textContent, "Reference copied");
    runtime.tick(1);
    assert.equal(runtime.button.textContent, "New reference");
    assert.equal(runtime.window.document.activeElement, runtime.button);
    assert.equal(runtime.timers.size, 0);
    assert.deepEqual(runtime.failures, []);
  } finally { runtime.close(); }
});

test("clipboard failures and untrusted invocation cannot display success or escape as exceptions", async () => {
  const hosts = [
    {},
    { clipboard: {} },
    { get clipboard() { throw new Error("private getter"); } },
    { clipboard: { writeText() { throw new Error("private method"); } } },
    { clipboard: { writeText: () => Promise.reject(new Error("private denial")) } },
  ];
  for (const [index, host] of hosts.entries()) {
    const runtime = mount(await compiled, host);
    try {
      runtime.activate();
      await flush();
      assert.deepEqual(runtime.failures, [index < 2 ? "unavailable" : "rejected"]);
      assert.equal(runtime.button.textContent, "Copy reference");
      assert.equal(runtime.timers.size, 0);
    } finally { runtime.close(); }
  }
  let writes = 0;
  const runtime = mount(await compiled, { clipboard: { writeText: async () => { writes++; } } });
  try {
    runtime.activate(runtime.button, false);
    runtime.api.invoke("copyReference");
    vm.runInContext('myelin.invoke("copyReference", "$app", undefined, true)', runtime.context);
    await flush();
    assert.equal(writes, 0);
    assert.deepEqual(runtime.failures, Array(3).fill("user-activation-required"));
    assert.equal(runtime.button.textContent, "Copy reference");
  } finally { runtime.close(); }
});

test("latest activation suppresses stale settlement and resets without shortening a newer success", async () => {
  const writes = [deferred(), deferred(), deferred(), deferred()];
  let index = 0;
  const runtime = mount(await compiled, { clipboard: { writeText: () => writes[index++]!.promise } });
  try {
    runtime.activate();
    runtime.activate();
    writes[1]!.resolve();
    await flush();
    runtime.tick(40);
    writes[0]!.reject();
    await flush();
    assert.deepEqual(runtime.failures, []);
    assert.equal(runtime.button.textContent, "Reference copied");
    runtime.activate();
    assert.equal(runtime.button.textContent, "Copy reference");
    assert.equal(runtime.timers.size, 0);
    writes[2]!.resolve();
    await flush();
    runtime.tick(40);
    assert.equal(runtime.button.textContent, "Reference copied");
    runtime.tick(39);
    assert.equal(runtime.button.textContent, "Reference copied");
    runtime.tick(1);
    assert.equal(runtime.button.textContent, "Copy reference");
    runtime.activate();
    writes[3]!.reject();
    await flush();
    assert.deepEqual(runtime.failures, ["rejected"]);
  } finally { runtime.close(); }
});

test("controls and component instances isolate feedback, removal revokes pending ownership", async () => {
  const writes: ReturnType<typeof deferred>[] = [];
  const runtime = mount(await compiled, { clipboard: { writeText() { const write = deferred(); writes.push(write); return write.promise; } } });
  try {
    const buttons = [...runtime.root.querySelectorAll<HTMLElement>("button")];
    runtime.activate(buttons[0]);
    runtime.activate(buttons[1]);
    runtime.activate(buttons[2]);
    writes[0]!.resolve();
    writes[2]!.resolve();
    await flush();
    assert.deepEqual(buttons.map((button) => button.textContent), ["Reference copied", "Other", "Reference copied", "ORDER-2"]);
    runtime.api.invoke("hide");
    runtime.api.invoke("show");
    const recreated = [...runtime.root.querySelectorAll<HTMLElement>("button")][2]!;
    assert.notEqual(recreated, buttons[2]);
    assert.equal(recreated.textContent, "Copy reference");
    runtime.activate(recreated);
    runtime.api.invoke("hide");
    runtime.api.invoke("show");
    writes[3]!.resolve();
    await flush();
    assert.equal([...runtime.root.querySelectorAll<HTMLElement>("button")][2]!.textContent, "Copy reference");
    runtime.api.cancelOwner("$app");
    writes[1]!.resolve();
    await flush();
    assert.equal(buttons[1]!.textContent, "Other");
    assert.equal(runtime.timers.size, 0);
  } finally { runtime.close(); }
});

test("pagehide, destroy and runtime replacement release timers and suppress late promises", async () => {
  for (const phase of ["pending", "visible"]) {
    for (const cleanup of ["destroy", "pagehide", "replacement"]) {
      const write = deferred();
      const runtime = mount(await compiled, { clipboard: { writeText: () => write.promise } });
      try {
        runtime.activate();
        if (phase === "visible") { write.resolve(); await flush(); }
        if (cleanup === "pagehide") runtime.lifecycle.get("pagehide")?.({});
        else if (cleanup === "replacement") runtime.reload();
        else runtime.api.destroy();
        runtime.api.destroy();
        write.resolve();
        await flush();
        runtime.tick(100);
        assert.equal(runtime.button.textContent, "Copy reference");
        assert.equal(runtime.timers.size, 0);
        assert.deepEqual(runtime.failures, []);
      } finally { runtime.close(); }
    }
  }
  const write = deferred();
  const detached = mount(await compiled, { clipboard: { writeText: () => write.promise } });
  try {
    detached.activate();
    detached.root.remove();
    write.resolve();
    await flush();
    assert.equal(detached.button.textContent, "Copy reference");
    assert.equal(detached.timers.size, 0);
  } finally { detached.close(); }
});

test("guard skip, rollback and hydration mismatch cannot start clipboard feedback", async () => {
  for (const text of [
    source.replace("    action copyReference\n      copy", "    action copyReference when false\n      copy"),
    source + '  invariant "rollback" after copyReference assert false\n',
  ]) {
    let writes = 0;
    const runtime = mount(await compile(text), { clipboard: { writeText: async () => { writes++; } } });
    try {
      runtime.activate();
      await flush();
      assert.equal(writes, 0);
      assert.equal(runtime.timers.size, 0);
      assert.equal(runtime.api.getState().count, 0);
    } finally { runtime.close(); }
  }
  const output = await compiled;
  const runtime = mount({ ...output, html: output.html.replace(">Copy reference</button>", ">Tampered</button>") }, {});
  try {
    assert.equal(runtime.root.dataset.myelinHydration, "mismatch");
    runtime.activate();
    assert.equal(runtime.timers.size, 0);
  } finally { runtime.close(); }
});

test("keyed reorders retain feedback while conditional removal and recreated keys revoke it", async () => {
  const keyed = source
    .replace(`      when visible
        use Reference first
          input reference = caption`, `      when visible
        button conditional "Conditional" action "copyReference" ${policy}
      for reference in references key reference
        use Reference item
          input reference = reference`)
    .replace('    count: number = 0', '    count: number = 0\n    references: list<string> = ["A", "B"]')
    .replace('    action rename', '    action reorder\n      set references = ["B", "A"]\n    action remove\n      set references = ["B"]\n    action rename');
  const pending: ReturnType<typeof deferred>[] = [];
  const runtime = mount(await compile(keyed), { clipboard: { writeText() {
    const write = deferred(); pending.push(write); return write.promise;
  } } });
  try {
    const buttons = [...runtime.root.querySelectorAll<HTMLElement>("button")];
    const conditional = runtime.root.querySelector<HTMLElement>("#conditional")!;
    const first = buttons.find((button) => button.textContent === "A")!;
    runtime.activate(first);
    pending[0]!.resolve();
    await flush();
    runtime.api.invoke("reorder");
    assert.ok(runtime.root.contains(first));
    assert.equal(first.textContent, "Reference copied");
    runtime.activate(conditional);
    runtime.api.invoke("hide");
    runtime.api.invoke("show");
    pending[1]!.resolve();
    await flush();
    assert.equal(runtime.root.querySelector("#conditional")!.textContent, "Conditional");
    runtime.activate(first);
    runtime.api.invoke("remove");
    runtime.api.invoke("reorder");
    pending[2]!.resolve();
    await flush();
    assert.ok(!runtime.root.contains(first));
    assert.ok([...runtime.root.querySelectorAll("button")].some((button) => button.textContent === "A"));
    assert.equal(runtime.timers.size, 0);
  } finally { runtime.close(); }
});

test("reentrant failure handling, component string checks, and unannotated copy retain bounded behavior", async () => {
  const first = deferred();
  const second = deferred();
  let calls = 0;
  const runtime = mount(await compiled, { clipboard: { writeText: () => (++calls === 1 ? first.promise : second.promise) } });
  try {
    runtime.root.addEventListener("myelin:clipboard-failure", () => runtime.activate(), { once: true });
    runtime.activate();
    first.reject();
    await flush();
    assert.equal(calls, 2);
    second.resolve();
    await flush();
    assert.equal(runtime.button.textContent, "Reference copied");
    assert.equal(runtime.timers.size, 1);
    runtime.tick(80);
    assert.equal(runtime.button.textContent, "Copy reference");
  } finally { runtime.close(); }
  const project = structuredClone((await compiled).project);
  const invalid = parseMyelin(source.replace("copy reference", "copy 42"), "app.myl", "0.7").document!;
  project.documents.set(project.graph.entry, invalid);
  project.entry = invalid;
  assert.ok(validateProject(project).diagnostics.some(({ code, message }) => code === "MYL3003" && message.includes("Clipboard content")));

  const legacy = mount(await compile(source.replaceAll(` ${policy}`, "")), { clipboard: { writeText: async () => undefined } });
  try {
    legacy.activate();
    await flush();
    assert.equal(legacy.button.textContent, "Copy reference");
    assert.equal(legacy.api.getState().count, 1);
    assert.equal(legacy.timers.size, 0);
    assert.equal(legacy.observerCount(), 0);
  } finally { legacy.close(); }
});

test("observed root removal irrevocably revokes pending and visible feedback without disabling reconnect", async () => {
  for (const phase of ["pending", "visible", "queued-success"]) {
    for (const [delivery, ancestor] of [
      ["same-batch", false], ["delivered", false], ["same-batch", true], ["delivered", true],
    ] as const) {
      const writes: ReturnType<typeof deferred>[] = [];
      const runtime = mount(await compiled, { clipboard: { writeText() {
        const write = deferred(); writes.push(write); return write.promise;
      } } });
      try {
        assert.equal(runtime.observers.size, 1);
        runtime.activate();
        if (phase === "visible") { writes[0]!.resolve(); await flush(); }
        if (phase === "queued-success") writes[0]!.resolve();
        const removed = ancestor ? runtime.root.parentElement! : runtime.root;
        const parent = removed.parentNode!;
        removed.remove();
        if (delivery === "delivered") await runtime.window.happyDOM.waitUntilComplete();
        parent.appendChild(removed);
        writes[0]!.resolve();
        await flush();
        await runtime.window.happyDOM.waitUntilComplete();
        assert.equal(runtime.button.textContent, "Copy reference", `${phase}/${delivery}/ancestor=${ancestor}`);
        assert.equal(runtime.timers.size, 0);
        runtime.activate();
        writes[1]!.resolve();
        await flush();
        assert.equal(runtime.button.textContent, "Reference copied");
        assert.equal(runtime.timers.size, 1);
        runtime.tick(80);
        assert.equal(runtime.button.textContent, "Copy reference");
        assert.equal(runtime.observerCount(), 1);
        runtime.api.destroy();
        assert.equal(runtime.observers.size, 0);
      } finally { runtime.close(); }
    }
  }
});

test("detached root reconciliation restores current content and ignores unrelated or contained mutations", async () => {
  const write = deferred();
  const runtime = mount(await compiled, { clipboard: { writeText: () => write.promise } });
  try {
    runtime.activate();
    const parent = runtime.root.parentNode!;
    runtime.root.remove();
    runtime.api.invoke("rename");
    assert.equal(runtime.api.getState().caption, "New reference");
    assert.equal(runtime.button.textContent, "New reference");
    parent.appendChild(runtime.root);
    write.resolve();
    await flush();
    assert.equal(runtime.button.textContent, "New reference");
    runtime.activate();
    await flush();
    assert.equal(runtime.button.textContent, "Reference copied");
    const unrelated = runtime.window.document.createComment("unrelated");
    parent.appendChild(unrelated);
    unrelated.remove();
    runtime.api.invoke("hide");
    runtime.api.invoke("show");
    await runtime.window.happyDOM.waitUntilComplete();
    assert.equal(runtime.button.textContent, "Reference copied");
    assert.equal(runtime.timers.size, 1);
    runtime.tick(80);
    assert.equal(runtime.button.textContent, "New reference");
    assert.equal(runtime.observerCount(), 1);
  } finally { runtime.close(); }
});

test("feedback fails closed with an explicit diagnostic if removal observation is unavailable", async () => {
  const runtime = mount(await compiled, { clipboard: { writeText: async () => undefined } }, false);
  try {
    runtime.activate();
    await flush();
    assert.deepEqual(runtime.feedbackFailures, ["mutation-observer-unavailable"]);
    assert.equal(runtime.button.textContent, "Copy reference");
    assert.equal(runtime.api.getState().count, 1);
    assert.equal(runtime.timers.size, 0);
    assert.equal(runtime.observerCount(), 0);
  } finally { runtime.close(); }
});
