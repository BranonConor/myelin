# Neutral presentation examples

These development-only 0.8 examples use the same typed vocabulary for reading,
an operational queue, and a settings workflow. No template is selected by name
or ID. All content, palette, density and composition choices are authored here.

Build from each example directory:

```sh
node --import tsx ../../../src/cli.ts build app.myl --config myelin.config.json
```

From the repository root, serve the parent directory to follow links between
the examples:

```sh
node scripts/serve-static.mjs examples/neutral-presentation 4188
```

Open `/reading/dist/`, `/operations/dist/`, or `/settings/dist/`.
Do not edit generated output. The queue exercises component-local responsive
rules, keyed state, imports and slot projection. The settings guard is local
product behavior, not authorization.

See [RFC 0010](../../docs/rfcs/0010-neutral-typed-presentation.md) for the exact
typed contract, opt-in motion, compatibility and limitations. Three contrasting
interfaces do not prove arbitrary-interface completeness. The marketing site
and decorative attachments remain explicit legacy/follow-on work.

## Reproduce focused native evidence

After `npm run build`, set `CHROME_BIN` to an already installed Chrome executable:

```sh
CHROME_BIN="/path/to/chrome" node scripts/neutral-presentation-browser.mjs
```

The harness builds isolated copies, measures authored changes in a native
browser and checks absent effects, responsive precedence, interaction, focus,
no-JavaScript content, reduction/pause and teardown. It downloads no browser,
does not use the site oracle, and removes its temporary builds and profile.
An optional final argument writes the JSON evidence receipt. The ordinary
compiler and editor workflow remains `npm run test:all`.
