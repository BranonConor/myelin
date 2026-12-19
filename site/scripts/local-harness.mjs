import assert from "node:assert/strict";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, realpath, rm, stat } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { browserIdentity } from "./browser-identity.mjs";
import { root } from "./artifacts.mjs";

export async function mountedServer(artifact) {
  const mounts = [
    ...(artifact.id === "enhanced-local" ? [{ route: "/myelin/enhanced-local/", directory: artifact.output }] : []),
    { route: "/myelin/myelin-compiled/", directory: "site/dist/myelin-compiled" },
    { route: "/myelin/myelin-reference/", directory: "site/dist/myelin-reference" },
    { route: "/myelin/", directory: "site/dist" },
  ];
  const server = createServer(async (request, response) => {
    try {
      const pathname = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname);
      if (artifact.id !== "enhanced-local" && pathname.startsWith("/myelin/enhanced-local/")) {
        response.writeHead(404).end("Not found"); return;
      }
      const mount = mounts.find(({ route }) => pathname.startsWith(route));
      if (!mount) { response.writeHead(404).end("Not found"); return; }
      const directory = path.join(root, mount.directory);
      const candidate = path.resolve(directory, pathname.slice(mount.route.length) || "index.html");
      if (!candidate.startsWith(directory + path.sep) && candidate !== directory) {
        response.writeHead(403).end("Forbidden"); return;
      }
      const info = await stat(candidate);
      const file = info.isDirectory() ? path.join(candidate, "index.html") : candidate;
      if ((await realpath(file)) !== file) { response.writeHead(403).end("Symlink forbidden"); return; }
      if ((await stat(file)).size > 5_000_000) { response.writeHead(413).end("Too large"); return; }
      response.writeHead(200, {
        "content-type": { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
          ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".txt": "text/plain" }[path.extname(file)]
          ?? "application/octet-stream",
        "content-security-policy": "default-src 'self'; script-src 'self' 'unsafe-inline' blob:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'none'; frame-src 'none'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
        "cache-control": "no-store", "x-content-type-options": "nosniff",
      });
      createReadStream(file).pipe(response);
    } catch (error) {
      if (!["ENOENT", "ENOTDIR"].includes(error.code)) process.stderr.write(`Local serving failure: ${error.stack}\n`);
      response.writeHead(["ENOENT", "ENOTDIR"].includes(error.code) ? 404 : 500).end("Unavailable");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { mounts, origin: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())) };
}

export async function launchNativeBrowser() {
  const launcher = process.env.CHROME_BIN;
  assert.ok(launcher, "Set CHROME_BIN to the approved Chrome launcher.");
  const profile = await mkdtemp(path.join(os.tmpdir(), "myelin-enhanced-browser-"));
  const browser = spawn(launcher, [
    "--headless=new", "--enable-automation", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
    "--no-first-run", "--no-default-browser-check", "--disable-background-networking", "--disable-component-update",
    "--disable-sync", "--enable-webgl", "--enable-unsafe-swiftshader", "--use-angle=swiftshader",
    "--force-color-profile=srgb", "--lang=en-US", "about:blank",
  ], { stdio: "ignore", env: { ...process.env, TZ: "UTC", LANG: "en_US.UTF-8" } });
  let cdp;
  const exited = new Promise((resolve) => browser.once("exit", resolve));
  const close = async () => {
    cdp?.close();
    if (browser.exitCode === null) { browser.kill("SIGTERM"); await exited; }
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  };
  try {
    let port;
    for (let attempt = 0; attempt < 200; attempt++) {
      try { port = Number((await readFile(path.join(profile, "DevToolsActivePort"), "utf8")).split("\n")[0]); break; }
      catch (error) { if (error.code !== "ENOENT") throw error; await new Promise((resolve) => setTimeout(resolve, 50)); }
    }
    assert.ok(port, "Chrome did not start.");
    const target = await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" }).then((response) => response.json());
    cdp = await connect(target.webSocketDebuggerUrl);
    const identity = await browserIdentity(cdp, launcher);
    for (const method of ["Page.enable", "Runtime.enable", "DOM.enable", "Accessibility.enable"]) await cdp.send(method);
    return { cdp, identity, close };
  } catch (error) { await close(); throw error; }
}

async function connect(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(String(data));
    if (!message.id) return;
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    clearTimeout(request.timer);
    if (message.error) request.reject(new Error(message.error.message));
    else request.resolve(message.result);
  });
  return {
    send(method, params = {}) {
      const requestId = ++id;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { pending.delete(requestId); reject(new Error(`CDP timeout: ${method}`)); }, 30_000);
        pending.set(requestId, { resolve, reject, timer });
        socket.send(JSON.stringify({ id: requestId, method, params }));
      });
    },
    async evaluate(expression, awaitPromise = false) {
      const result = await this.send("Runtime.evaluate", { expression, awaitPromise, returnByValue: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    },
    close() {
      for (const request of pending.values()) { clearTimeout(request.timer); request.reject(new Error("CDP closed")); }
      pending.clear(); socket.close();
    },
  };
}
