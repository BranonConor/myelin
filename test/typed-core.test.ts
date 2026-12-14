import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { buildDocument } from "../src/build.js";
import type { MyelinConfig } from "../src/config.js";
import { formatMyelin } from "../src/formatter.js";
import { parseMyelin } from "../src/parser.js";
import { validateDocument } from "../src/validate.js";

const config: MyelinConfig = {
  languageVersion: "0.2",
  entries: ["typed.myl"],
  targets: [{ id: "web", type: "vanilla", outDir: "dist", styling: "css-files", script: "module" }],
  resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
};

const typedSource = `app "Typed core"
  structure
    screen home
      heading title content = "Count: \${label}" level 1
      when canAdvance
        button advance "Advance" disabled = not canAdvance action advance
      unless canAdvance
        text done "Done"
  state
    count: number = 0
    profile: record { name: string, active: boolean }? = none
    tags: list<string> = ["typed", "deterministic"]
  derived
    label: string = if profile is not none then profile.name else "0"
    canAdvance: boolean = count < 4 and contains(tags, "typed")
  behavior
    action advance when canAdvance
      set count = count + 1
      set count = count + 1
    action guarded unless canAdvance
      set count = 99
    action violate
      set count = -1
    action overflow
      set count = 99999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999
      set count = count * count
  invariant "math is stable" static assert round(-1.5) == -1
  invariant "count is nonnegative" always assert count >= 0
  invariant "advance changes by two" after advance assert
    changed(count) and after.count == before.count + 2
`;

test("parses the accepted type and expression grammar with fixed precedence", () => {
  const parsed = parseMyelin(typedSource, "typed.myl", "0.2");
  assert.deepEqual(parsed.diagnostics, []);
  const document = parsed.document!;
  assert.equal(document.state[1]?.valueType.kind, "optional");
  assert.equal(document.state[2]?.valueType.kind, "list");
  assert.equal(document.derived[0]?.expression.kind, "conditional");
  assert.equal(document.actions[0]?.guard?.mode, "when");
  assert.equal(document.invariants[2]?.class, "after");

  const precedence = parseMyelin(`app "Precedence"
  state
    value: number = 1 + 2 * 3
`, "precedence.myl", "0.2").document!.state[0]!.initial;
  assert.equal(precedence.kind, "binary");
  assert.equal(precedence.kind === "binary" && precedence.operator, "+");
  assert.equal(precedence.kind === "binary" && precedence.right.kind, "binary");
});

test("checks scalar, optional, list, record, narrowing, functions, bindings, guards, and invariants", () => {
  const document = parseMyelin(typedSource, "typed.myl", "0.2").document!;
  const validation = validateDocument(document, { languageVersion: "0.2", allowUnresolved: true });
  assert.deepEqual(validation.diagnostics, []);
});

test("covers every 0.2 operator family and pure standard function", () => {
  const source = `app "Expression coverage"
  state
    names: list<string> = ["Ada", "Lin"]
    profile: record { name: string }? = none
  derived
    arithmetic: number = abs(-2) + min(1, 2) * max(3, round(3.5))
    comparison: boolean = arithmetic >= 1 and arithmetic <= 20
    ordering: boolean = arithmetic > 0 and arithmetic < 30
    equality: boolean = { value: 1 } == { value: 1 } and names != ["Other"]
    logic: boolean = not false and true or false implies true
    fallback: string = names[9] ?? "missing"
    safeName: string? = profile?.name
    textFunctions: boolean = contains("typed", "type") and startsWith("typed", "ty") and endsWith("typed", "ed")
    listFunction: boolean = contains(names, "Ada")
    trimmed: string = trim("  value  ")
    measured: number = length("😀") + length(names)
    conditional: string? = if comparison then "ok" else none
`;
  const document = parseMyelin(source, "coverage.myl", "0.2").document!;
  assert.deepEqual(validateDocument(document, { languageVersion: "0.2", allowUnresolved: true }).diagnostics, []);
});

test("reserves each typed checker diagnostic family for its accepted failure", () => {
  const source = `app "Diagnostic coverage"
  structure
    screen home
      text body content = "a" content = "b"
  state
    count: number = 0
    maybe: number? = none
  derived
    mismatch: string = 1
    operator: number = "x" + 1
    optionalUse: number = maybe + 1
    unavailable: number = random()
    badIndex: string = ["x"]["bad"] ?? ""
    branches: string = if true then "x" else 1
    interpolation: string = "\${1}"
    duplicate: record { value: number } = { value: 1, value: 2 }
  invariant "not constant" static assert count == 0
  invariant "not boolean" always assert 1
`;
  const document = parseMyelin(source, "diagnostics.myl", "0.2").document!;
  const codes = validateDocument(document, { languageVersion: "0.2", allowUnresolved: true }).diagnostics.map(({ code }) => code);
  for (const code of ["MYL3002", "MYL3003", "MYL3005", "MYL3006", "MYL3007", "MYL3009", "MYL3010", "MYL3012", "MYL3014", "MYL3017"]) {
    assert.ok(codes.includes(code), `expected ${code}; got ${codes.join(", ")}`);
  }

  const unknownClass = parseMyelin(`app "Unknown class"
  invariant "future" temporal assert true
`, "unknown-class.myl", "0.2");
  assert.ok(unknownClass.diagnostics.some((diagnostic) => diagnostic.code === "MYL3011"));

  const overflow = parseMyelin(`app "Overflow"
  invariant "finite" static assert 99999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999 * 99999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999 > 0
`, "overflow.myl", "0.2").document!;
  assert.ok(validateDocument(overflow, { languageVersion: "0.2", allowUnresolved: true }).diagnostics.some((diagnostic) => diagnostic.code === "MYL3020"));

  const derivedOverflow = parseMyelin(`app "Derived overflow"
  derived
    value: number = 99999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999 * 99999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999
`, "derived-overflow.myl", "0.2").document!;
  assert.ok(validateDocument(derivedOverflow, { languageVersion: "0.2", allowUnresolved: true }).diagnostics.some((diagnostic) => diagnostic.code === "MYL3020"));
});

test("emits stable MYL3xxx diagnostics at the establishing expression", () => {
  const source = `app "Invalid typed core"
  structure
    screen home
      text body unknown = missing
      when 1
        text child "Child"
  state
    maybe: record { name: string }? = none
  derived
    a: number = b
    b: number = a
    unsafe: string = maybe.name
  behavior
    action run when 1
      set maybe = { name: 1 }
  invariant "legacy" assert true
  invariant "false" static assert false
  invariant "missing action" after nope assert true
`;
  const document = parseMyelin(source, "invalid.myl", "0.2").document!;
  const diagnostics = validateDocument(document, { languageVersion: "0.2", allowUnresolved: true }).diagnostics;
  const codes = diagnostics.map((diagnostic) => diagnostic.code);
  for (const code of ["MYL3001", "MYL3004", "MYL3006", "MYL3008", "MYL3013", "MYL3015", "MYL3016", "MYL3021"]) {
    assert.ok(codes.includes(code), `expected ${code}; got ${codes.join(", ")}`);
  }
  const unknown = diagnostics.find((diagnostic) => diagnostic.code === "MYL3001" && diagnostic.message.includes("missing"));
  assert.deepEqual(unknown?.span && {
    line: unknown.span.start.line,
    column: unknown.span.start.column,
    endColumn: unknown.span.end.column,
  }, { line: 4, column: 27, endColumn: 34 });
});

test("preserves explicit 0.1 compatibility and rejects 0.2 syntax without opt-in", () => {
  const legacy = parseMyelin(`app "Legacy"
  state
    ready: boolean = false
  behavior
    action toggleReady
      toggle ready
  invariant "metadata only" assert ready = true
`, "legacy.myl", "0.1").document!;
  assert.equal(validateDocument(legacy, { languageVersion: "0.1", allowUnresolved: true }).valid, true);

  const typed = parseMyelin(typedSource, "typed.myl", "0.1").document!;
  const diagnostics = validateDocument(typed, { languageVersion: "0.1", allowUnresolved: true }).diagnostics;
  assert.ok(diagnostics.some((diagnostic) => diagnostic.code === "MYL3018"));
});

test("formats 0.2 expressions canonically and idempotently", () => {
  const source = `app "Format"
  state
    value :record{name:string,active:boolean}?= none
  derived
    label:string=if value is not none then value?.name??"" else ""
`;
  const first = formatMyelin(source, "format-typed.myl");
  assert.deepEqual(first.diagnostics, []);
  assert.match(first.formatted!, /value: record \{ name: string, active: boolean\}\? = none/u);
  assert.match(first.formatted!, /label: string = if value is not none then value\?\.name \?\? "" else ""/u);
  const second = formatMyelin(first.formatted!, "format-typed.myl");
  assert.equal(second.changed, false);
  assert.equal(second.formatted, first.formatted);
});

test("generates versioned manifests and expression, binding, condition, and invariant source maps", async () => {
  const document = parseMyelin(typedSource, "/private/typed.myl", "0.2").document!;
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-typed-"));
  try {
    await buildDocument(document, undefined, config, root, true);
    const manifest = JSON.parse(await readFile(path.join(root, "dist/myelin.manifest.json"), "utf8"));
    const sourceMap = JSON.parse(await readFile(path.join(root, "dist/myelin.sources.json"), "utf8"));
    assert.equal(manifest.languageVersion, "0.2");
    assert.equal(manifest.semanticSupport, "typed-core");
    assert.equal(manifest.semantics.transactions, "atomic-fifo-one-render");
    assert.equal(sourceMap.version, 2);
    assert.equal(sourceMap.source.file, "typed.myl");
    assert.ok(sourceMap.bindings.length > 0);
    assert.ok(sourceMap.conditions.length > 0);
    assert.equal(sourceMap.invariants["invariant-3"].class, "after");
    assert.ok(sourceMap.actions.advance.guard);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("enforces guards, sequential working state, rollback, redacted events, FIFO, and one render", async () => {
  const document = parseMyelin(typedSource, "typed.myl", "0.2").document!;
  const rootDirectory = await mkdtemp(path.join(os.tmpdir(), "myelin-runtime-"));
  try {
    await buildDocument(document, undefined, config, rootDirectory, true);
    const script = await readFile(path.join(rootDirectory, "dist/app.js"), "utf8");
    const events: Array<{ type: string; detail: Record<string, unknown> }> = [];
    let contained = true;
    let focusCount = 0;
    const root = {
      dataset: {} as Record<string, string>,
      innerHTML: "",
      dispatchEvent(event: { type: string; detail: Record<string, unknown> }) {
        events.push({ type: event.type, detail: event.detail });
        if (event.type === "myelin:invariant-violation") {
          documentStub.activeElement = { id: "advance", parentElement: root };
          contained = false;
          context.myelin.invoke("advance");
        }
        return true;
      },
      focus() {
        focusCount += 1;
      },
    };
    const documentStub = {
      documentElement: root,
      activeElement: null as null | { id: string; parentElement: typeof root },
      querySelector: () => root,
      addEventListener() {},
      contains: () => contained,
      getElementById: () => undefined,
    };
    const context = vm.createContext({
      document: documentStub,
      CustomEvent: class {
        type: string;
        detail: Record<string, unknown>;
        constructor(type: string, options: { detail: Record<string, unknown> }) {
          this.type = type;
          this.detail = options.detail;
        }
      },
      Error,
      JSON,
      Math,
      Number,
      Object,
      Array,
      String,
      Boolean,
    }) as vm.Context & {
      myelin: { invoke(name: string): void; getState(): Record<string, unknown>; getRenderCount(): number };
    };
    vm.runInContext(script, context);
    assert.deepEqual({ ...context.myelin.getState() }, { count: 0, profile: null, tags: ["typed", "deterministic"] });
    assert.equal(context.myelin.getRenderCount(), 1);

    context.myelin.invoke("guarded");
    assert.equal(context.myelin.getRenderCount(), 1);
    assert.equal(context.myelin.getState().count, 0);

    context.myelin.invoke("advance");
    assert.equal(context.myelin.getState().count, 2);
    assert.equal(context.myelin.getRenderCount(), 2);
    assert.match(root.innerHTML, /Advance/u);

    context.myelin.invoke("violate");
    assert.equal(events.at(-1)?.type, "myelin:invariant-violation");
    assert.deepEqual({ ...events.at(-1)?.detail }, { code: "MYLR3001", invariant: "invariant-2", action: "violate" });
    assert.equal(context.myelin.getState().count, 4, "queued advance runs after rollback");
    assert.equal(context.myelin.getRenderCount(), 3);
    assert.match(root.innerHTML, />Done</u);
    assert.doesNotMatch(root.innerHTML, />Advance</u);
    assert.equal(focusCount, 1, "focus moves to the programmatically focusable app root");
    assert.ok(!JSON.stringify(events.at(-1)?.detail).includes("count is nonnegative"));
    assert.ok(!("value" in events.at(-1)!.detail));

    context.myelin.invoke("overflow");
    assert.equal(events.at(-1)?.type, "myelin:evaluation-failure");
    assert.deepEqual({ ...events.at(-1)?.detail }, { code: "MYLR3003", action: "overflow" });
    assert.equal(context.myelin.getState().count, 4);
    assert.equal(context.myelin.getRenderCount(), 3);
  } finally {
    await rm(rootDirectory, { recursive: true, force: true });
  }
});

test("rolls back when a derived view expression fails before commit", async () => {
  const source = `app "View failure"
  structure
    screen home
      when visible
        text visibleText "Visible"
  state
    count: number = 0
  derived
    explosive: number = count * 99999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999
    visible: boolean = explosive >= 0
  behavior
    action failView
      set count = 99999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999999
`;
  const document = parseMyelin(source, "view-failure.myl", "0.2").document!;
  const rootDirectory = await mkdtemp(path.join(os.tmpdir(), "myelin-view-failure-"));
  try {
    await buildDocument(document, undefined, config, rootDirectory, true);
    const script = await readFile(path.join(rootDirectory, "dist/app.js"), "utf8");
    const events: Array<{ type: string; detail: Record<string, unknown> }> = [];
    const root = {
      dataset: {} as Record<string, string>,
      innerHTML: "",
      focus() {},
      dispatchEvent(event: { type: string; detail: Record<string, unknown> }) {
        events.push(event);
        return true;
      },
    };
    const context = vm.createContext({
      document: {
        documentElement: root,
        activeElement: null,
        querySelector: () => root,
        addEventListener() {},
        contains: () => true,
        getElementById: () => undefined,
      },
      CustomEvent: class {
        type: string;
        detail: Record<string, unknown>;
        constructor(type: string, options: { detail: Record<string, unknown> }) {
          this.type = type;
          this.detail = options.detail;
        }
      },
      Error,
      JSON,
      Math,
      Number,
      Object,
      Array,
      String,
      Boolean,
    }) as vm.Context & {
      myelin: { invoke(name: string): void; getState(): Record<string, unknown>; getRenderCount(): number };
    };
    vm.runInContext(script, context);
    const initialHtml = root.innerHTML;
    context.myelin.invoke("failView");
    assert.equal(context.myelin.getState().count, 0);
    assert.equal(context.myelin.getRenderCount(), 1);
    assert.equal(root.innerHTML, initialHtml);
    assert.deepEqual({ ...events.at(-1)?.detail }, { code: "MYLR3003", action: "failView" });
  } finally {
    await rm(rootDirectory, { recursive: true, force: true });
  }
});
