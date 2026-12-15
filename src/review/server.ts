import { randomBytes } from "node:crypto";
import { createServer, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { appCss, appHtml, appScript } from "./web.js";
import type { SemanticReview } from "./model.js";

export interface ReviewServer {
  url: string;
  close(): Promise<void>;
}

export async function startReviewServer(
  review: SemanticReview,
  options: { host?: string; port?: number } = {},
): Promise<ReviewServer> {
  const serverCapability = randomBytes(24).toString("base64url");
  const capabilityPrefix = `/${serverCapability}`;
  let previewScriptOrigin = "";
  let allowedHost = "";
  const server = createServer((request, response) => {
    if (request.headers.host !== allowedHost) {
      return send(response, 421, "text/plain; charset=utf-8", "Misdirected request\n");
    }
    const url = new URL(request.url ?? "/", `http://${allowedHost}`);
    if (url.pathname !== capabilityPrefix && !url.pathname.startsWith(`${capabilityPrefix}/`)) {
      return send(response, 404, "text/plain; charset=utf-8", "Not found\n");
    }
    const route = url.pathname.slice(capabilityPrefix.length) || "/";
    if (route === "/") return send(response, 200, "text/html; charset=utf-8", appHtml);
    if (route === "/review.css") return send(response, 200, "text/css; charset=utf-8", appCss);
    if (route === "/review.js") return send(response, 200, "text/javascript; charset=utf-8", appScript);
    if (route === "/preview-bridge.js") {
      response.setHeader("Access-Control-Allow-Origin", "null");
      response.setHeader("Cache-Control", "no-store");
      return send(response, 200, "text/javascript; charset=utf-8", previewBridgeScript);
    }
    if (route === "/api/review") {
      response.setHeader("Cache-Control", "no-store");
      return send(
        response,
        200,
        "application/json; charset=utf-8",
        `${JSON.stringify(publicReview(review))}\n`,
      );
    }
    const preview = /^\/preview\/(base|proposed)\/(.+)$/.exec(route);
    if (preview) {
      const side = preview[1] === "base" ? review.base : review.proposed;
      const file = side.previewFiles[preview[2]!];
      if (file === undefined) return send(response, 404, "text/plain; charset=utf-8", "Not found\n");
      const content = preview[2] === "index.html"
        ? injectPreviewBridge(file)
        : file;
      response.setHeader(
        "Content-Security-Policy",
        `default-src 'none'; script-src ${previewScriptOrigin}; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; frame-ancestors 'self'`,
      );
      if (preview[2]!.endsWith(".js")) {
        response.setHeader("Access-Control-Allow-Origin", "null");
      }
      if (preview[2] === "index.html" || preview[2]!.endsWith(".js")) {
        response.setHeader("Cache-Control", "no-store");
      }
      return send(response, 200, contentType(preview[2]!), content);
    }
    return send(response, 404, "text/plain; charset=utf-8", "Not found\n");
  });

  const host = options.host ?? "127.0.0.1";
  if (host !== "127.0.0.1" && host !== "::1") {
    throw new Error("Semantic review must bind to an explicit loopback address.");
  }
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port ?? 0, host, resolve);
  });
  const address = server.address() as AddressInfo;
  const urlHost = host === "::1" ? "[::1]" : host;
  allowedHost = `${urlHost}:${address.port}`;
  previewScriptOrigin = `http://${allowedHost}`;
  return {
    url: `${previewScriptOrigin}${capabilityPrefix}/`,
    close: () => closeServer(server),
  };
}

function publicReview(review: SemanticReview) {
  return {
    ...review,
    base: { ...review.base, sources: Object.fromEntries(review.base.sources), previewFiles: {} },
    proposed: { ...review.proposed, sources: Object.fromEntries(review.proposed.sources), previewFiles: {} },
  };
}

const previewBridgeScript = `
const postState = () => parent.postMessage({
  type: "myelin-preview-state",
  state: JSON.stringify({
    state: globalThis.myelin?.getState?.() ?? JSON.parse(document.documentElement.dataset.myelinState || "{}"),
    tasks: globalThis.myelin?.getTasks?.() ?? [],
    trace: globalThis.myelin?.getTrace?.() ?? []
  })
}, "*");
addEventListener("message", (event) => {
  if (event.source !== parent) return;
  const message = event.data || {};
  if (message.type === "myelin-highlight") {
    document.querySelectorAll("[data-myelin-highlight]").forEach((node) => {
      node.style.outline = "";
      node.style.outlineOffset = "";
      node.removeAttribute("data-myelin-highlight");
    });
    const node = message.elementId && document.querySelector('[data-myelin-source="element:' + CSS.escape(message.elementId) + '"]');
    if (node) {
      node.dataset.myelinHighlight = "true";
      node.style.outline = "4px solid #ff7a59";
      node.style.outlineOffset = "4px";
      node.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }
  if (message.type === "myelin-action") {
    const trigger = document.querySelector('[data-action="' + CSS.escape(message.action) + '"]');
    if (trigger) trigger.click();
    setTimeout(postState);
  }
  if (message.type === "myelin-install-mock") {
    const installed = globalThis.myelin?.installMockAdapter?.(message.alias, message.script) ?? false;
    parent.postMessage({
      type: "myelin-mock-status",
      message: installed ? "Deterministic mock installed for " + message.alias + "." : "Mock installation was rejected by the checker-approved manifest."
    }, "*");
    postState();
  }
  if (message.type === "myelin-advance-mock") {
    globalThis.myelin?.advanceMockScheduler?.(message.turns ?? 1);
    postState();
  }
  if (message.type === "myelin-cancel-tasks") {
    globalThis.myelin?.cancelOwner?.("$app", "target-shutdown");
    postState();
  }
});
addEventListener("click", () => setTimeout(postState));
addEventListener("load", postState, { once: true });
setTimeout(postState);
`;

function injectPreviewBridge(html: string): string {
  return html.replace(
    "</body>",
    `<script src="../../preview-bridge.js"></script>\n</body>`,
  );
}

function send(
  response: ServerResponse,
  status: number,
  type: string,
  body: string,
): void {
  response.statusCode = status;
  response.setHeader("Content-Type", type);
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.end(body);
}

function contentType(file: string): string {
  if (file.endsWith(".html")) return "text/html; charset=utf-8";
  if (file.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (file.endsWith(".css")) return "text/css; charset=utf-8";
  if (file.endsWith(".json")) return "application/json; charset=utf-8";
  return "text/plain; charset=utf-8";
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
}
