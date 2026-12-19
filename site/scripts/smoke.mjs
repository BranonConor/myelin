import assert from "node:assert/strict";
import { createReadStream } from "node:fs";
import { readdir, stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { selectArtifact } from "./artifacts.mjs";
import { mountedServer } from "./local-harness.mjs";

const artifact = selectArtifact();
if (artifact.id === "enhanced-local") {
  const harness = await mountedServer(artifact);
  try {
    const base = `${harness.origin}/myelin/${artifact.route}`;
    const response = await fetch(base);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, /id="pause-motion"/);
    for (const [, reference] of html.matchAll(/\b(?:href|src)="([^"]+)"/gu)) {
      if (reference.startsWith("#") || /^[a-z]+:/iu.test(reference)) continue;
      const url = new URL(reference, base);
      assert.ok(url.pathname.startsWith("/myelin/"));
      assert.equal((await fetch(url)).status, 200, url.href);
    }
    const manifest = await (await fetch(new URL("myelin.manifest.json", base))).json();
    assert.equal(manifest.target, artifact.target);
    const publicHarness = await mountedServer(selectArtifact([]));
    try {
      assert.equal((await fetch(`${publicHarness.origin}/myelin/enhanced-local/`)).status, 404);
    } finally { await publicHarness.close(); }
    console.log(JSON.stringify({ artifact: artifact.id, mounts: harness.mounts, published: false }));
  } finally { await harness.close(); }
  process.exit(0);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const output = path.join(root, "site/dist");
const prefix = "/myelin/";
const mimeTypes = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
};

async function outputFiles(directory = output) {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await outputFiles(absolute));
    else files.push(path.relative(output, absolute));
  }
  return files.sort();
}

const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
    if (!pathname.startsWith(prefix)) {
      response.writeHead(404).end("Not found");
      return;
    }
    const relative = pathname.slice(prefix.length) || "index.html";
    const candidate = path.resolve(output, relative);
    if (candidate !== output && !candidate.startsWith(`${output}${path.sep}`)) {
      response.writeHead(403).end("Forbidden");
      return;
    }
    const info = await stat(candidate);
    const file = info.isDirectory() ? path.join(candidate, "index.html") : candidate;
    response.writeHead(200, { "content-type": mimeTypes[path.extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(response);
  } catch (error) {
    response.writeHead(error?.code === "ENOENT" ? 404 : 500).end("Not found");
  }
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
assert(address && typeof address === "object");
const origin = `http://127.0.0.1:${address.port}`;

try {
  assert.equal((await fetch(`${origin}/`)).status, 404);
  for (const file of await outputFiles()) {
    const response = await fetch(new URL(file, `${origin}${prefix}`));
    assert.equal(response.status, 200, `${prefix}${file} returned ${response.status}`);
  }
  const html = await (await fetch(`${origin}${prefix}`)).text();
  assert.match(html, /<title>Myelin/);
  assert.match(html, /src="\.\/main\.js"/);
  assert.match(html, /href="\.\/myelin-compiled\/"/);
  const compiledHtml = await (await fetch(`${origin}${prefix}myelin-compiled/`)).text();
  assert.match(compiledHtml, /<title>Myelin/);
  assert.match(compiledHtml, /src="\.\/app\.js"/);
  const manifest = await (await fetch(`${origin}${prefix}myelin-compiled/myelin.manifest.json`)).json();
  assert.equal(manifest.target, "marketing-compiled-candidate");
  console.log(`Smoke-tested handcrafted and compiled routes at ${origin}${prefix}`);
} finally {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
