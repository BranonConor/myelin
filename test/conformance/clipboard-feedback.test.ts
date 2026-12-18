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

async function compile(text = source) {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-feedback-"));
  try {
    await writeFile(path.join(root, "app.myl"), text);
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
