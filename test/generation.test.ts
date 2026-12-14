import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildDocument } from "../src/build.js";
import type { PromptScriptConfig } from "../src/config.js";
import { parsePromptScript } from "../src/parser.js";
import { createResolutionLock, MockResolver } from "../src/resolver.js";

test("generates deterministic vanilla HTML, CSS, JS, and a manifest", async () => {
  const source = `app "Generated" {
    feel "calm"
    structure {
      screen home {
        heading title "Hello" level 1
        button open "Open" action openPanel
      }
    }
    state {
      open: boolean = false
    }
    behavior {
      action openPanel {
        toggle open
      }
    }
  }`;
  const document = parsePromptScript(source, "generated.ps").document!;
  const resolution = await createResolutionLock(document, new MockResolver(), {
    projectRoot: ".",
    targetIds: ["web"],
  });
  const root = await mkdtemp(path.join(os.tmpdir(), "promptscript-"));
  const config: PromptScriptConfig = {
    entries: ["generated.ps"],
    targets: [{ id: "web", type: "vanilla", outDir: "dist-web", styling: "css-files" }],
    resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
  };

  const first = await buildDocument(document, resolution, config, root);
  const html = await readFile(path.join(root, "dist-web/index.html"), "utf8");
  const css = await readFile(path.join(root, "dist-web/styles.css"), "utf8");
  const js = await readFile(path.join(root, "dist-web/app.js"), "utf8");
  const manifest = await readFile(path.join(root, "dist-web/promptscript.manifest.json"), "utf8");
  const second = await buildDocument(document, resolution, config, root);

  assert.deepEqual(first, second);
  assert.match(html, /data-action="openPanel"/);
  assert.match(css, /--ps-color-background: #f5f2ea/);
  assert.match(js, /state\["open"\] = !state\["open"\]/);
  assert.match(manifest, new RegExp(document.sourceHash));
});
