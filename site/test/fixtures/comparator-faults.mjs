import { registerHooks } from "node:module";
import { appendFileSync } from "node:fs";

const fault = process.env.MYELIN_TEST_FAULT;
globalThis.__recordComparatorCall = (event) =>
  appendFileSync(process.env.MYELIN_TEST_CALLS, JSON.stringify(event) + "\n");
globalThis.__captureProbe = (cdp, side) => new Proxy(cdp, {
  get(target, key) {
    if (key === "send") return async (method, ...args) => {
      if (method === "Page.captureScreenshot") globalThis.__recordComparatorCall({ kind: "raster-start", side });
      const result = await target.send(method, ...args);
      if (method === "Page.captureScreenshot") globalThis.__recordComparatorCall({ kind: "raster-complete", side });
      return result;
    };
    const value = Reflect.get(target, key);
    return typeof value === "function" ? value.bind(target) : value;
  },
});
registerHooks({
  load(url, context, next) {
    const result = next(url, context);
    if (!url.endsWith("/site/scripts/focus-capture.mjs") && !url.endsWith("/site/scripts/visual-conformance.mjs")) return result;
    let source = String(result.source);
    const inject = (needle, insertion) => {
      if (source.split(needle).length !== 2) throw new Error(`Comparator fixture anchor drift: ${needle}`);
      source = source.replace(needle, needle + insertion);
    };
    if (url.endsWith("/site/scripts/focus-capture.mjs")) {
      inject("export async function captureFocus(cdp, origin, route, selector) {", `
        globalThis.__recordComparatorCall({kind:"focus-capture", selector});
        if (${JSON.stringify(fault)} === "empty" ||
            (${JSON.stringify(fault)} === "individual" && !globalThis.__firstFocusFault)) {
          globalThis.__firstFocusFault = true;
          throw new Error("Controlled focus capture failure");
        }
      `);
    }
    if (url.endsWith("/site/scripts/visual-conformance.mjs")) {
      inject("async function preparePage(cdp, origin, route, mode, requiredSelectors, harnessToken) {", `
        globalThis.__recordComparatorCall({kind:"prepare", side:harnessToken ? "candidate" : "oracle"});
        if (["both", "empty"].includes(${JSON.stringify(fault)}) ||
            (${JSON.stringify(fault)} === "one" && harnessToken))
          throw new Error("Controlled shared preparation failure");
        if (${JSON.stringify(fault)} === "individual") return;
      `);
      inject("async function captureRegion(cdp, selector, setup, includePixels, viewport, routePrefix, javaScript) {", `
        globalThis.__recordComparatorCall({kind:"region-capture", side:routePrefix ? "candidate" : "oracle", includePixels});
        if (${JSON.stringify(fault)} === "individual") throw new Error("Controlled individual capture failure");
        cdp = globalThis.__captureProbe(cdp, routePrefix ? "candidate" : "oracle");
      `);
      inject("async function captureAttachmentTeardown(cdp) {", `
        globalThis.__recordComparatorCall({kind:"lifecycle"});
        if (${JSON.stringify(fault)} === "individual") throw new Error("Controlled lifecycle failure");
      `);
    }
    return { ...result, source };
  },
});
