# RFC 0008: Typed deterministic assets

**Status:** Implemented convergence slice

**Target:** Language version 0.7

## Summary

Myelin 0.7 image elements may reference a trusted asset identity instead of a
deployment path:

```myelin
image brand-icon src "asset:myelin-icon" alt "" width 32 height 32
```

Trusted configuration binds that identity to exact bytes, SHA-256 integrity,
media type, intrinsic dimensions, allowed decorative/content roles, fitting
semantics, and optional named variants. A binding may read only a portable path
under the project root or the installed compiler package root. Absolute paths,
traversal, symlink escape, stale bytes, dimension spoofing, undecodable PNG
streams or chunk/CRC structure, active SVG/CSS content, external SVG
references, and ambient unused
bindings fail the build.

The compiler emits assets under content-addressed names and rewrites authored
identities to output-relative URLs. The same output therefore works at a local
root, a package install, and a repository Pages subpath without route-specific
copying or path escape. The generated `myelin.assets.json` records exact bytes,
media type, dimensions, emitted path, roles, alt/decorative use, authored
dimensions, fitting, variants, favicon identity, project graph, target, and a
manifest digest. `myelin.manifest.json` embeds the same public manifest.
Authored dimensions and trusted fitting are materialized identically in
prerendered and hydrated image markup.

SVG is treated as code-bearing input. The first slice permits inert local SVG
and PNG bytes only; scripts, event handlers, external or data URLs,
`foreignObject`, embedded documents/media, declarations, and entities are
rejected. Asset bytes remain reviewable package files and are never replaced by
handcrafted raster screenshots or conformance captures.
