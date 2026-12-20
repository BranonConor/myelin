# Learn Myelin locally

Eight small changes to one publishing desk, using the real current Myelin 0.6
compiler. Allow roughly **45-60 minutes** for the guided path; optional
exploration can take longer. No account, model, credentials, or external service
is needed. This is a course, not a general IDE.

## Start

From a source checkout with Node 20+ and dependencies installed (`npm ci`):

```bash
npm run course:dev
```

Open **<http://127.0.0.1:4176/myelin/learn/>**. The same server serves the unchanged
marketing site at <http://127.0.0.1:4176/> and
<http://127.0.0.1:4176/myelin/>. Direct lesson URLs such as
<http://127.0.0.1:4176/myelin/learn/rules/> work on refresh.

Use the exact `127.0.0.1` URL, not a LAN address or hostname alias. If that port
is occupied, use `COURSE_PORT=4177 npm run course:dev`; do not stop another
project's server. Stop your server with Ctrl-C.

The command builds the existing site, then restores the canonical compiler
build (the site build uses a different intermediate compiler emission), then
starts the server. Course workers load the current source APIs through the
repository's existing `tsx` loader rather than relying on mutable `dist` files.
After changing compiler/server/curriculum files, restart the command. Host UI
files can be refreshed directly.

## The learning loop

Read the short explanation and prediction. Edit the labeled textarea.
**Run** checks/builds that exact source and starts a fresh interactive preview.
**Check task** also evaluates the lesson objective against parsed product facts
and actual emitted behavior. A valid build alone does not earn completion.
Check may exercise buttons; Run restarts the preview.

| Lesson | Small change |
| --- | --- |
| 1. Say what the product shows | Rename the visible heading, not the document |
| 2. Give the page a shape | Add guidance inside a semantic section |
| 3. Connect information to the page | Change information and follow its derived binding |
| 4. Make a click mean something | Make review visibly change a status |
| 5. Protect a product promise | Guard publishing; try and repair a real type error |
| 6. Reuse a card, keep your words | Add a distinct component instance and caller-owned slot |
| 7. Make a deliberate design change | Change a token and responsive breakpoint; inspect CSS |
| 8. Make the desk yours | Add a product promise and complete the reset behavior |

Lessons use independently runnable snapshots of the same evolving app. Your
edits stay with each lesson; they are not propagated into later snapshots.
You can always navigate ahead, reset, read a hint, or load a solution.
Equivalent typed expressions and personal copy are accepted where the task
allows them. Keep the named exercise IDs so the checks can find the product.

Drafts and earned completion are versioned in this browser's localStorage.
Edits invalidate completion. Reset lesson restores its starter; Reset all
course progress removes this version's saved drafts and completion. Storage
errors are visible; the current editor still works without persistence.
Nothing is synced or saved into the repository.

The output inspector shows **unmodified emitted `index.html`, `styles.css`,
and `app.js`**, tied to a SHA-256 of the current source. For display only, the
course repackages those files with a restrictive CSP and assessment bridge.
It never substitutes a canned preview or interprets Myelin with regexes.
Failed/stale runs cannot leave a previous successful preview looking current.

## Boundaries

- Local-only route, not a public backend. `site:build`, ordinary `site:dev`,
  Pages output and the npm package do not contain the course. No marketing
  navigation or frozen oracle files are changed.
- Server listens only on `127.0.0.1`, validates exact Host/Origin, denies
  cross-origin requests, and requires a per-server capability header for
  compilation. No host API CORS grants.
- Source only: at most 24 KB / 450 lines, a bounded parsed tree, two simultaneous
  builds, a 12-second child-process deadline and a 192 MiB V8 heap limit. The heap
  limit is not an OS memory sandbox. HTTP requests and returned files are
  bounded; busy/resource failures are visible.
- Each build uses its own parent-owned temporary directory, fixed compiler
  configuration/target/output, and only the shipped `./review-card.myl` import.
  Temporary source/output are removed before returning. No arbitrary config,
  filesystem paths, module resolution, host JavaScript, or shell interpolation.
- Source is compiled, not executed by Node. Actual emitted JavaScript runs in
  an opaque-origin iframe with only `allow-scripts`. No same-origin access,
  localStorage, fetch, workers, remote assets, forms, popups, clipboard grant,
  downloads, or top navigation. Preview link navigation is disabled. The
  browser sandbox/CSP, not a Node VM, provides the execution boundary.
- Soft choices, integrations, capabilities, and presentation attachments are
  deliberately unavailable here. They need accepted data or trusted project
  setup; the final lesson explains and links onward. Product example
  integrations remain deterministic mocks, not proven production services.
- Assessment is formative feedback, not an adversarial grading service or
  formal proof. It checks bounded scenarios and scaffold identities; it does
  not prove every possible product behavior or accessibility conformance.

Compilation is deterministic for its named inputs; arbitrary browser
scheduling is not. Browser rules are not server authorization. This course
does not change marketing replacement readiness, visual parity evidence, or
the accepted clipboard/pause limitations.

## Focused verification

```bash
npm run course:test
# After course:dev has built the marketing output:
npm run course:browser
# On non-macOS hosts, or to choose an already installed browser:
CHROME_BIN=/path/to/chrome npm run course:browser
```

The browser check launches an isolated temporary profile and downloads nothing.
It exercises all valid starters and solutions, wrong-but-compiling tasks, an
equivalent guard, real diagnostics, repeated/stale runs, source/output identity,
direct routes, resets, browser storage failure, a narrow viewport, compiled
responsive behavior, and the sandbox. It also checks the existing marketing
root and companion routes. This is practical Chrome coverage, not a browser
matrix or manual assistive-technology certification.

Do **not** run the full site suite in this worktree: it mutates frozen oracle
fixtures. Course verification does not require it.

Source layout: `lessons.mjs` owns the curriculum and approved module;
`compile.mjs`/`worker.mjs` own bounded real compilation;
`server.mjs`/`dev.mjs` own local serving; `app.mjs`, `preview.mjs`, and
`assess.mjs` own editor state, isolated display, and task feedback.
