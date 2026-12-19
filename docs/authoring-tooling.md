# Authoring tooling

Explicit 0.7 page-motion pause shares checker diagnostics with CLI and editor.
`motionStatus` and the four `motion*Label` messages have completion and hover
documentation; target navigation/rename stays within the document's semantic
identities. The formatter preserves hyphenated element names in this property
grammar.
The hub-approved animation-only scope revision does not rename these
properties or add syntax/version support. Intended default/example wording is
"Pause animations", with authored guidance that navigation and scrolling
remain available. Runtime, executable examples and shared catalog wording
use that revised promise; editor completion/hover and semantic review retain
the authored messages and stable source identities. Tooling consistency alone
does not supply native or independent acceptance.

Myelin 0.7 tooling highlights and completes the closed `presentation` and
`attachment` vocabulary. Source maps include attachment contracts and spans;
semantic review shows the source request beside the trusted profile, exact
contract and implementation integrity, toolchain identity, typed inputs,
lifecycle, limits, fallback, resources, accessibility, and effective
authority.

The 0.7-only `feedback`, `feedbackLabel`, and `feedbackDuration` properties
share CLI/editor diagnostics, completion, hover and highlighting. Their
clipboard-success policy is visible in structural semantic review, including
label and duration changes. Formatting and source correspondence use the
existing property grammar; tooling does not imply aggregate action success or
grant clipboard authority.

Persistent `feedback "clipboard-status"` adds required `feedbackTarget`,
`feedbackPending`, `feedbackSuccess`, `feedbackFailure`, `feedbackRecovery`.
The same checker diagnoses version, literal shape, local action, target and
one-owner conflicts in the CLI and editor, including imported components and
caller projections. Catalog/hover/completion and VS Code grammar expose these
properties only as explicit 0.7 authoring constructs. Definition, references
and rename select the reference value or declaration identifier by cursor span
and lexical/projection owner, not a token-global name. Same-spelled actions
and component-private targets retain separate navigation. Action references
include same-owner button/event bindings and `cannot`/`after` product-rule
targets, including phase-qualified `after` rules; renames preserve full-project
rule validation without renaming the phase or a same-spelled status target.
Structural review
includes message changes and resolved source/instance/projection edges; source
maps include property spans. None of this grants DOM authority or proves AT
announcements.

Myelin's first authoring layer consists of a deterministic formatter, a language server, and a development-installable VS Code extension. These tools consume the same parser, checker, formatter, and shared construct metadata as the CLI.

## Formatter

The formatter produces canonical two-space indentation and spacing while preserving string contents, comment text, inline comments, and blank lines. It accepts consistently nested noncanonical indentation, validates the normalized source with the current parser, and does not return or write partial output when the source is malformed.

```bash
# Print canonical source to stdout.
npm run cli -- format examples/calm-journal.myl

# Fail when a file is not canonical; useful in CI.
npm run cli -- format examples/calm-journal.myl --check

# Update the file in place.
npm run cli -- format examples/calm-journal.myl --write
```

The public `formatMyelin(source, file?)` API returns the formatted text, diagnostics, and whether the source changed.

## Language server

`packages/language-server` uses the Language Server Protocol over stdio or IPC. It incrementally synchronizes open documents and currently provides:

- parser and semantic checker diagnostics with source ranges;
- whole-document formatting through the shared formatter;
- completion snippets for implemented declarations, operations, element kinds, and blocks;
- hover documentation for those shared constructs, including 0.4 capability
  operations, failures, permissions, policies, requested authority, and the
  closed 0.6 semantic-document, inline, list, link, and tab vocabulary;
- nearest-project-config-aware diagnostics using the configured entry and
  language version, including nested project roots;
- project-wide component, capability, 0.6 integration, configured authority,
  binding alias, status, operation, rule-phase, and product vocabulary
  completions; and
- cross-module definitions, references, product-first hover, and source-symbol
  rename for imported capability/component contracts and 0.6 product entities.

Run its focused checks with:

```bash
npm run check --workspace @myelin/language-server
npm test --workspace @myelin/language-server
npm run build --workspace @myelin/language-server
```

The compiled standalone entry point is `packages/language-server/dist/server.js`.

## VS Code development host

The extension in `packages/vscode-extension` registers the `myelin` language
ID for `.myl`, contributes a TextMate grammar and indentation configuration,
and starts the bundled language server. Its grammar recognizes the closed
semantic element kinds and tab policies; validation still comes from the
shared checker rather than lexical highlighting.

```bash
npm install
npm run build:tooling
code packages/vscode-extension
```

In the VS Code window that opens, press **F5** and choose **Run Extension** if prompted. The Extension Development Host opens with the local extension loaded. Open any `.myl` file to exercise highlighting, diagnostics, completion, hover, and **Format Document**.

To build an installable local package:

```bash
npm run package:vscode
code --install-extension packages/vscode-extension/dist/myelin-vscode.vsix
```

No marketplace publication is required. Re-run the package command after changing the extension or language server.

## Validation

The complete local authoring-tooling validation is:

```bash
npm run check
npm run test:tooling
npm run build:tooling
npm run package:vscode
```

## Current limitations

Explicit 0.5 supports [authored intent IDs and resolution v2](resolution-v2-foundation.md):
ID completion, hover, definition ranges, formatting, project-wide registry
diagnostics, proposal/trust inspection, exact approval, and vanilla build
binding. IDs are entry-only; imports and components never acquire resolver
authority. Older language modes are unchanged.

- Formatting remains whole-document and parser-valid only.
- General refactoring, code actions, inferred runtime values, and generated-file
  diagnostics are not implemented. Rename is bounded to checked source symbols.
- Formatting refuses parser-invalid source rather than attempting speculative recovery.
- The extension has no embedded semantic-review preview, visual editor, canvas,
  general code-action framework, or marketplace release pipeline. Rename is
  bounded to checked source symbols and does not edit trusted configuration.
- Syntax highlighting is lexical and can highlight words that the parser later rejects in their current context.
