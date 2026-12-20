import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compile, sourceProblem } from "./compile.mjs";
import { lessons, cardSource, courseVersion } from "./lessons.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const base = "/myelin/learn/";
const assets = new Set(["app.mjs", "assess.mjs", "preview.mjs", "style.css"]);
const mime = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript",
  ".mjs": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".txt": "text/plain" };
const shellCsp = "default-src 'none'; script-src 'self' data:; style-src 'self' data: 'unsafe-inline'; img-src 'self'; connect-src 'self'; frame-src 'self' about:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export async function startServer({ port = 4176 } = {}) {
  const capability = randomBytes(32).toString("hex");
  let origin;
  const server = createServer(async (request, response) => {
    const send = (status, body, type = "text/plain") => {
      response.writeHead(status, { "content-type": `${type}; charset=utf-8`,
        "cache-control": "no-store", "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer", "x-frame-options": "DENY" });
      response.end(body);
    };
    try {
      if (request.headers.host !== new URL(origin).host) return send(421, "Use the exact 127.0.0.1 URL printed by the course server.");
      if (request.headers["sec-fetch-site"] === "cross-site"
        || (request.headers.origin && request.headers.origin !== origin)) return send(403, "Cross-origin requests are not allowed.");
      const rawPath = decodeURIComponent((request.url ?? "/").split("?")[0]);
      if (rawPath.includes("\\") || rawPath.includes("\0") || rawPath.split("/").some((part) => part === "." || part === "..")) {
        return send(403, "Invalid path.");
      }
      const pathname = new URL(request.url, origin).pathname;
      if (pathname === `${base}api/compile`) {
        if (request.method !== "POST") return send(405, "Use POST.");
        if (request.headers.origin !== origin || request.headers["x-course-capability"] !== capability
          || request.headers["content-type"] !== "application/json") return send(403, "Reload the course page before running source.");
        const input = await readJson(request);
        if (!input || Array.isArray(input) || typeof input !== "object"
          || Object.keys(input).some((key) => !["source", "lesson"].includes(key))
          || !lessons.some((lesson) => lesson.id === input.lesson)) return send(400, "Provide source and a known lesson only.");
        const problem = sourceProblem(input.source);
        if (problem) return send(400, problem);
        const result = await compile(input.source);
        return send(200, JSON.stringify(result), "application/json");
      }
      if (request.method !== "GET") return send(405, "Use GET.");
      if (pathname === "/myelin" || pathname === "/myelin/learn") {
        response.writeHead(302, { location: `${pathname}/` }); return response.end();
      }
      if (pathname.startsWith(base)) {
        response.setHeader("content-security-policy", shellCsp);
        const route = pathname.slice(base.length);
        if (route === "api/bootstrap") return send(200, JSON.stringify({ capability, lessons, cardSource, courseVersion }), "application/json");
        const lessonRoute = route.replace(/\/$/, "");
        if (route === "" || lessons.some((lesson) => lesson.id === lessonRoute)) {
          return send(200, await readFile(path.join(root, "course/index.html"), "utf8"), "text/html");
        }
        if (route === "icon.svg") return send(200, await readFile(path.join(root, "brand/assets/myelin-icon-flat.svg"), "utf8"), "image/svg+xml");
        if (!assets.has(route)) return send(404, "Course page not found. Open /myelin/learn/.");
        return send(200, await readFile(path.join(root, "course", route), "utf8"), mime[path.extname(route)]);
      }
      const directory = path.join(root, "site/dist");
      const relative = pathname.startsWith("/myelin/") ? pathname.slice("/myelin/".length) : pathname.slice(1);
      let candidate = path.resolve(directory, relative || "index.html");
      if (!candidate.startsWith(`${directory}${path.sep}`)) return send(403, "Forbidden.");
      if ((await stat(candidate)).isDirectory()) candidate = path.join(candidate, "index.html");
      if (await realpath(candidate) !== candidate) return send(403, "Symlinks are not served.");
      if ((await stat(candidate)).size > 5_000_000) return send(413, "File too large.");
      send(200, await readFile(candidate), mime[path.extname(candidate)] ?? "application/octet-stream");
    } catch (error) {
      const status = error.status ?? (["ENOENT", "ENOTDIR"].includes(error.code) ? 404 : error instanceof URIError ? 400 : 500);
      if (status === 500) console.error("Course server:", error);
      if (!response.headersSent) send(status, status === 404 ? "Not found. Start from /myelin/learn/." : error.message);
      if (status === 413) response.once("finish", () => request.destroy());
    }
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  server.maxRequestsPerSocket = 100;
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  return { origin, url: `${origin}${base}`, close: () => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeIdleConnections();
  }) };
}

function readJson(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let bytes = 0;
    request.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > 32_000) {
        request.pause();
        reject(Object.assign(new Error("Request exceeds 32 KB."), { status: 413 }));
      } else chunks.push(chunk);
    });
    request.once("error", reject);
    request.once("aborted", () => reject(Object.assign(new Error("Request cancelled."), { status: 400 })));
    request.once("end", () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
      catch { reject(Object.assign(new Error("Expected valid JSON."), { status: 400 })); }
    });
  });
}
