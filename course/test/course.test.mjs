import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { request } from "node:http";
import test from "node:test";
import { compile, sourceHash } from "../compile.mjs";
import { lessons } from "../lessons.mjs";
import { startServer } from "../server.mjs";

test("all starters and solutions use the real current compiler and output identity", async () => {
  for (const lesson of lessons) {
    for (const variant of ["starter", "solution"]) {
      const result = await compile(lesson[variant]);
      assert.equal(result.ok, true, `${lesson.id}/${variant}: ${JSON.stringify(result.diagnostics)}`);
      assert.equal(result.sourceHash, sourceHash(lesson[variant]));
      assert.deepEqual(Object.keys(result.files), ["index.html", "styles.css", "app.js"]);
      assert.match(result.files["index.html"], /data-myelin-prerender/);
      assert.match(result.files["app.js"], /myelin/);
    }
  }
});

test("real diagnostics, equivalent edits, determinism, and bounded execution", async () => {
  const lesson = lessons.find((item) => item.id === "rules");
  const invalid = await compile(lesson.error);
  assert.equal(invalid.ok, false);
  assert.ok(invalid.diagnostics.some((item) => item.code.startsWith("MYL") && item.span?.start.line));
  const equivalent = await compile(lesson.solution.replace("unless reviewStatus = reviewed", 'unless not (reviewStatus == "draft")'));
  assert.equal(equivalent.ok, true);
  const first = await compile(lessons[0].solution);
  const second = await compile(lessons[0].solution);
  assert.deepEqual(first.files, second.files);
  await assert.rejects(compile("x".repeat(24_001)), /24 KB/);
  await assert.rejects(compile(lessons[0].starter, { timeoutMs: 1 }), /exceeded/);
  const jobs = [compile(lessons[0].starter), compile(lessons[1].starter)];
  await assert.rejects(compile(lessons[0].starter), /already running/);
  assert.ok((await Promise.all(jobs)).every((result) => result.ok));
  assert.equal((await compile(lessons[0].starter)).ok, true, "capacity recovers after failures");
});

test("source cannot choose imports, soft decisions, or host capabilities", async () => {
  for (const declaration of [
    'import { Secret } from "../secret.myl"',
    'import { Secret } from "/etc/passwd"',
    'feel "make something up"',
    `integration service
    class network
    requires authority remote
    load data
      accepts record {}
      returns string
      may be unavailable`,
  ]) {
    const result = await compile(lessons[0].starter.replace("  structure", `  ${declaration}\n  structure`));
    assert.equal(result.ok, false, declaration);
    assert.ok(result.diagnostics.length);
  }
});

test("loopback endpoints enforce origin, host, capability, size, paths and route boundaries", async () => {
  const server = await startServer({ port: 0 });
  try {
    const bootstrap = await fetch(`${server.url}api/bootstrap`).then((response) => response.json());
    const headers = { origin: server.origin, "content-type": "application/json", "x-course-capability": bootstrap.capability };
    const post = (body, extraHeaders = headers) => fetch(`${server.url}api/compile`, {
      method: "POST", headers: extraHeaders, body: typeof body === "string" ? body : JSON.stringify(body),
    });
    assert.equal((await post({ source: lessons[0].starter, lesson: "intent" })).status, 200);
    assert.equal((await post({ source: lessons[0].starter, lesson: "intent", config: {} })).status, 400);
    assert.equal((await post("{")).status, 400);
    assert.equal((await post("x".repeat(32_001))).status, 413);
    assert.equal((await post({}, { ...headers, origin: "https://untrusted.invalid" })).status, 403);
    assert.equal((await post({}, { ...headers, "x-course-capability": "wrong" })).status, 403);
    assert.equal((await post({}, { "content-type": "application/json", "x-course-capability": bootstrap.capability })).status, 403);
    const wrongHost = await new Promise((resolve, reject) => {
      const req = request(server.url, { headers: { host: "untrusted.invalid" } }, (response) => {
        response.resume(); response.once("end", () => resolve(response.statusCode));
      });
      req.once("error", reject); req.end();
    });
    assert.equal(wrongHost, 421);
    assert.equal((await fetch(server.url, { headers: { "sec-fetch-site": "cross-site" } })).status, 403);
    assert.equal((await fetch(`${server.url}..%2f..%2fpackage.json`)).status, 403);
    assert.equal((await fetch(`${server.url}worker.mjs`)).status, 404);
    assert.equal((await fetch(`${server.url}unknown/`)).status, 404);
    for (const lesson of lessons) {
      const response = await fetch(`${server.url}${lesson.id}/`);
      assert.equal(response.status, 200);
      assert.match(await response.text(), /Your Myelin source/);
    }
    assert.equal((await fetch(server.url)).headers.get("access-control-allow-origin"), null);
    const before = await fetch(`${server.url}api/compile`, { headers }).then((response) => response.status);
    assert.equal(before, 405);
  } finally { await server.close(); }
});

test("course is outside published build and npm allowlist", async () => {
  const pkg = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8"));
  assert.ok(!pkg.files.some((file) => file === "." || file.startsWith("course") || file === "*"));
  const build = await readFile(new URL("../../site/scripts/build.mjs", import.meta.url), "utf8");
  assert.ok(!build.includes("course"));
  const pages = await readFile(new URL("../../.github/workflows/pages.yml", import.meta.url), "utf8");
  assert.match(pages, /path: site\/dist/);
  const shell = await readFile(new URL("../app.mjs", import.meta.url), "utf8");
  assert.match(shell, /sandbox", "allow-scripts"/);
  assert.ok(!shell.includes("allow-same-origin"));
});
