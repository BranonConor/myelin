import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { RESOLUTION_SCHEMAS, PRESENTATION_CATALOG } from "../src/resolution/contracts.js";
import { canonicalJson, resolutionDigest } from "../src/resolution/canonical.js";
import { schemaDocument } from "../src/resolution/schema.js";
import { fixtureVectorValues, resolutionFixtures } from "../test/conformance/resolution-v2-fixture.js";

// Explicit maintainer command; tests compare these committed outputs and never regenerate them.
const schemas: Record<string, { digest: string; canonical: string }> = {};
for (const [id, schema] of Object.entries(RESOLUTION_SCHEMAS)) {
  const document = schemaDocument(id, schema);
  const file = `schemas/resolution/${id}.json`;
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, `${JSON.stringify(document, null, 2)}\n`);
  schemas[id] = { digest: resolutionDigest("schema", document), canonical: canonicalJson(document) };
}
await writeFile("schemas/resolution/catalog.json", `${JSON.stringify(PRESENTATION_CATALOG, null, 2)}\n`);
await mkdir("test/fixtures/resolution-v2", { recursive: true });
for (const [name, value] of Object.entries(resolutionFixtures())) {
  await writeFile(`test/fixtures/resolution-v2/${name}.json`, canonicalJson(value));
}
await writeFile("test/fixtures/resolution-v2/vectors.json", `${JSON.stringify({
  profile: "myelin-rfc-0004-layer-8a-vectors/1",
  warning: "Synthetic schema/signature vectors using the public RFC 8032 key. Authorization/quorum adversarial vectors are exercised separately; no vector is build acceptance.",
  fixtures: fixtureVectorValues(), schemas,
}, null, 2)}\n`);
