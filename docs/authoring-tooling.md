# Authoring tooling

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
  operations and requested authority.

Run its focused checks with:

```bash
npm run check --workspace @myelin/language-server
npm test --workspace @myelin/language-server
npm run build --workspace @myelin/language-server
```

The compiled standalone entry point is `packages/language-server/dist/server.js`.

## VS Code development host

The extension in `packages/vscode-extension` registers the `myelin` language ID for `.myl`, contributes a TextMate grammar and indentation configuration, and starts the bundled language server.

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

- Diagnostics and formatting are single-file; there is no project index or cross-file navigation.
- Completion and hover cover implemented syntax constructs, not context-aware symbols, references, or inferred values.
- Formatting refuses parser-invalid source rather than attempting speculative recovery.
- The extension has no preview, visual editor, canvas, refactoring, rename, code actions, or marketplace release pipeline.
- Invariant expressions remain preserved metadata and do not receive expression-level semantic intelligence.
- Syntax highlighting is lexical and can highlight words that the parser later rejects in their current context.
