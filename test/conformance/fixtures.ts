import type { ResolutionLock } from "../../src/types.js";

export interface RuntimeStep {
  action: string;
  state: Record<string, unknown>;
}

export interface ConformanceFixture {
  name: string;
  source: string;
  languageVersion?: "0.1" | "0.2";
  sourceFile?: string;
  resolution?: "mock" | ((sourceHash: string) => ResolutionLock);
  validation: {
    valid: boolean;
    codes?: string[];
  };
  parseCodes?: string[];
  generated?: Record<string, string[]>;
  absent?: Record<string, string[]>;
  json?: Record<string, Record<string, unknown>>;
  runtime?: {
    initial: Record<string, unknown>;
    steps: RuntimeStep[];
  };
}

const semanticSource = `app "Conformance"
  feel "calm and editorial"
  structure
    screen home
      section panel
        heading title "Conformance <proof>" level 1
        input email "Email" label "Email address"
        image logo src "./assets/logo.svg" alt "Myelin & friends"
        button toggle "Toggle" action togglePanel
        button confirm "Confirm" action confirmPanel
  state
    open: boolean = false
    status: string = "idle"
  behavior
    action togglePanel
      toggle open
    action confirmPanel
      set status = "confirmed"
  invariant "Confirmation remains singular" assert status = "confirmed"
  accessibility
    standard "WCAG 2.2 AA"
    require "programmatic-input-labels"
    require "visible-focus"
  responsive
    breakpoint compact max 640
      stack panel
      hide logo
  design
    token color.accent = "#123456"
`;

export const conformanceFixtures: ConformanceFixture[] = [
  {
    name: "typed 0.2 expressions, bindings, conditions, guards, and invariants",
    languageVersion: "0.2",
    source: `app "Typed conformance"
  structure
    screen home
      heading title content = "Count: \${label}" level 1
      when enabled
        button increment "Increment" disabled = not enabled action increment
  state
    count: number = 0
    names: list<string> = ["Ada"]
    profile: record { name: string }? = none
  derived
    label: string = if profile is not none then profile.name else names[0] ?? ""
    enabled: boolean = count < 2
  behavior
    action increment when enabled
      set count = count + 1
  invariant "constant" static assert 2 * 2 == 4
  invariant "nonnegative" always assert count >= 0
  invariant "changed" after increment assert changed(count)
`,
    validation: { valid: true },
    generated: {
      "app.js": ["const queue", "MYLR3001", "MYLR3002", "myelin:evaluation-failure"],
      "myelin.manifest.json": ['"languageVersion": "0.2"', '"mode": "enforced"', '"transactions": "atomic-fifo-one-render"'],
      "myelin.sources.json": ['"version": 2', '"conditions"', '"bindings"', '"invariant-3"'],
    },
  },
  {
    name: "typed 0.2 rejects legacy invariants and unsafe optional access",
    languageVersion: "0.2",
    source: `app "Invalid typed conformance"
  state
    profile: record { name: string }? = none
  derived
    name: string = profile.name
  invariant "legacy" assert true
`,
    validation: { valid: false, codes: ["MYL3006", "MYL3016"] },
  },
  {
    name: "reference semantics and runtime actions",
    source: semanticSource,
    sourceFile: "/private/work/fixtures/reference.myl",
    resolution: "mock",
    validation: { valid: true },
    generated: {
      "index.html": [
        "Conformance &lt;proof&gt;",
        'data-myelin-source="element:toggle"',
        '<label class="myelin-field">Email address<input',
        'src="./assets/logo.svg"',
        'alt="Myelin &amp; friends"',
      ],
      "styles.css": [
        "--myelin-color-accent: #123456;",
        "@media (max-width: 640px)",
        "#panel { display: flex; flex-direction: column; }",
        "#logo { display: none; }",
        "button:focus-visible, input:focus-visible",
      ],
      "app.js": [
        '"open": false',
        'state["open"] = !state["open"]',
        'state["status"] = "confirmed"',
      ],
      "myelin.manifest.json": [
        '"semanticBackendVersion": 2',
        '"mode": "declarative-only"',
        '"behaviorGuards": "unsupported"',
      ],
      "myelin.sources.json": [
        '"file": "reference.myl"',
        '"togglePanel"',
        '"line": 10',
      ],
    },
    absent: {
      "myelin.manifest.json": ["/private/work", "\\private\\work"],
      "myelin.sources.json": ["/private/work", "\\private\\work"],
    },
    json: {
      "myelin.manifest.json": {
        "compiler.name": "myelin",
        "compiler.version": "0.2.0-next.1",
        "semantics.invariants.mode": "declarative-only",
        "semantics.behaviorGuards": "unsupported",
        "semantics.accessibility.standard": "WCAG 2.2 AA",
      },
      "myelin.sources.json": {
        "version": 1,
        "elements.email.kind": "input",
        "actions.togglePanel.operations.0.kind": "toggle",
      },
    },
    runtime: {
      initial: { open: false, status: "idle" },
      steps: [
        { action: "togglePanel", state: { open: true, status: "idle" } },
        { action: "confirmPanel", state: { open: true, status: "confirmed" } },
      ],
    },
  },
  {
    name: "invariant violations remain observable but are not silently enforced",
    source: `app "Invariant boundary"
  structure
    screen home
      button violate "Violate" action violateCount
  state
    count: number = 1
  behavior
    action violateCount
      set count = 2
  invariant "Count remains one" assert count = 1
`,
    validation: { valid: true },
    generated: {
      "myelin.manifest.json": [
        '"description": "Count remains one"',
        '"expression": "count = 1"',
        '"mode": "declarative-only"',
      ],
    },
    runtime: {
      initial: { count: 1 },
      steps: [{ action: "violateCount", state: { count: 2 } }],
    },
  },
  {
    name: "complete approved soft resolution",
    source: semanticSource,
    resolution: "mock",
    validation: { valid: true },
  },
  {
    name: "missing soft resolution",
    source: semanticSource,
    validation: { valid: false, codes: ["MYL2100"] },
  },
  {
    name: "stale soft resolution",
    source: semanticSource,
    resolution: (sourceHash) => ({
      lockVersion: 1,
      sourceFile: "stale.myl",
      sourceHash: `${sourceHash}-stale`,
      resolver: { id: "fixture", version: "1" },
      decisions: [],
    }),
    validation: { valid: false, codes: ["MYL2101", "MYL2102"] },
  },
  {
    name: "behavior guards are rejected until the language supports them",
    source: `app "Unsupported guard"
  state
    ready: boolean = false
  behavior
    action guarded
      when ready
      set ready = true
`,
    parseCodes: ["MYL1148"],
    validation: { valid: false },
  },
  {
    name: "unsafe image protocols are rejected",
    source: `app "Unsafe URL"
  structure
    screen home
      image attack src "javascript:alert(1)" alt "Attack"
`,
    validation: { valid: false, codes: ["MYL2020"] },
  },
  {
    name: "unsafe CSS token syntax is rejected",
    source: `app "Unsafe CSS"
  structure
    screen home
  design
    token color.accent = "red; } body { display: none"
`,
    validation: { valid: false, codes: ["MYL2022"] },
  },
  {
    name: "text and attributes are escaped rather than interpreted",
    source: `app "Escaping"
  structure
    screen home
      text body "<script>alert(&quot;x&quot;)</script>"
      button actionButton "Run" label "<script>alert(1)</script>"
`,
    validation: { valid: true },
    generated: {
      "index.html": [
        "&lt;script&gt;alert(&amp;quot;x&amp;quot;)&lt;/script&gt;",
        'aria-label="&lt;script&gt;alert(1)&lt;/script&gt;"',
      ],
    },
  },
];
