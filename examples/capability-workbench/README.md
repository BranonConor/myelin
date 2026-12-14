# Myelin 0.4 capability workbench

This local-only example exercises every Current 0.4 capability class without
credentials, provider SDKs, paid services, ambient APIs, or generated-file
edits.

```bash
npm run example:capabilities
```

`browser.myl` demonstrates accessible native form submission, typed navigation,
canonical storage, an exact network operation, exhaustive outcomes, bounded
retry, timeout, explicit cancellation, and `latest` concurrency.
`high-risk.myl` demonstrates consented analytics, safe public authentication
sessions, observable payment confirmation, bounded user-mediated files, and a
registered custom class with `all` concurrency and an opaque key.

The build produces `myelin.manifest.json`, `myelin.capabilities.json`,
`myelin.authority.json`, `myelin.csp.json`, and `myelin.sources.json` beside the
runtime assets. These reports contain effective authority, identities,
integrity, source mappings, and metadata-only redaction classifications; they
contain no credentials, tokens, file contents, provider assertions, payment
details, or raw effect payloads.

The local semantic reviewer supports the same 0.4 contracts. In its preview,
install deterministic JSON mock scripts, run actions, advance logical turns,
cancel application tasks, and inspect state, task records, and metadata-only
traces. The sandbox has no network connectivity and cannot invoke real
high-risk authority.

Example mock script for `directory`:

```json
[
  {
    "operation": "load",
    "afterTurns": 1,
    "outcome": {
      "kind": "success",
      "value": { "message": "Loaded from deterministic mock" }
    }
  }
]
```

All adapter identities and grants are created from the parsed local contracts
by `build.ts`; source still cannot create or widen them.
