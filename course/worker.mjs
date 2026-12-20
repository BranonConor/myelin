import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseMyelin } from "../src/parser.ts";
import { loadProject } from "../src/project.ts";
import { buildDocument } from "../src/build.ts";
import { MyelinError } from "../src/diagnostics.ts";
import { cardSource } from "./lessons.mjs";

const root = process.argv[2];
const boundary = (message) => ({ severity: "error", code: "COURSE_BOUNDARY", message });

process.once("message", async ({ source }) => {
  try {
    const parsed = parseMyelin(source, "app.myl", "0.6");
    const diagnostics = [...parsed.diagnostics];
    const document = parsed.document;
    if (!document || diagnostics.some((item) => item.severity === "error")) {
      return process.send({ ok: false, diagnostics }, () => process.disconnect());
    }
    if (document.moduleKind !== "app") diagnostics.push(boundary("Start with an app declaration."));
    if (document.imports.some((item) => item.specifier !== "./review-card.myl")) {
      diagnostics.push(boundary("Only the shipped ./review-card.myl module may be imported in this course."));
    }
    if (document.softIntents.length || document.integrations.length || document.capabilities.length
      || document.capabilityRequirements.length || document.presentationAttachments.length) {
      diagnostics.push(boundary("This local course runs strict UI source only: no soft choices, integrations, capabilities, or attachments. See lesson 8 for where trusted setup fits."));
    }
    const queue = [document];
    let nodes = 0;
    while (queue.length && nodes <= 12_000) {
      const next = queue.pop();
      if (next && typeof next === "object") {
        nodes++;
        for (const [key, value] of Object.entries(next)) if (key !== "span" && !key.endsWith("Span")) queue.push(value);
      }
    }
    if (nodes > 12_000) diagnostics.push(boundary("This exercise is too complex. Keep it to a small UI change."));
    if (diagnostics.some((item) => item.severity === "error")) {
      return process.send({ ok: false, diagnostics }, () => process.disconnect());
    }
    await writeFile(path.join(root, "app.myl"), source);
    await writeFile(path.join(root, "review-card.myl"), cardSource);
    const project = await loadProject("app.myl", root, "0.6");
    await buildDocument(project.entry, undefined, {
      languageVersion: "0.6",
      entries: ["app.myl"],
      targets: [{ id: "course", type: "vanilla", outDir: "output", styling: "css-files", script: "classic" }],
      resolution: { provider: { adapter: "mock" }, harness: { mode: "cli" } },
    }, root, false, project);
    const files = {};
    for (const name of ["index.html", "styles.css", "app.js"]) {
      files[name] = await readFile(path.join(root, "output", name), "utf8");
    }
    const facts = {
      structure: document.structure, information: document.information,
      rules: document.rules, responsive: document.responsive, tokens: document.designTokens,
    };
    const result = { ok: true, diagnostics, files, facts };
    if (Buffer.byteLength(JSON.stringify(result)) > 2_000_000) throw new Error("Generated output exceeds the course's 2 MB budget.");
    process.send(result, () => process.disconnect());
  } catch (error) {
    const diagnostics = error instanceof MyelinError ? error.diagnostics
      : [{ severity: "error", code: "COURSE_BUILD", message: error.message }];
    process.send({ ok: false, diagnostics }, () => process.disconnect());
  }
});
