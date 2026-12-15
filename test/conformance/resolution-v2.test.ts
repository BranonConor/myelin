import assert from "node:assert/strict";
import { createHash, verify } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createRequire } from "node:module";
import { Ajv2020 } from "ajv/dist/2020.js";
import {
  ArtifactError, attestationBytes, canonicalJson, DIGEST_DOMAINS, parseStrictJson, rawDigest, resolutionDigest,
} from "../../src/resolution/canonical.js";
import {
  assertArtifactDigest, decisionDigest, parseResolutionArtifact, parseWireArtifact, serializeWireArtifact, validateResolutionArtifact,
} from "../../src/resolution/artifact.js";
import {
  approvalPayloadSchema, attestationSchema, buildInputSchema, outputInventorySchema, previewSchema, proposalSchema,
  receiptSchema, RESOLUTION_SCHEMAS, stageReceiptSchema, trustPolicySchema, verificationContextSchema,
} from "../../src/resolution/contracts.js";
import { parseSchema, schemaDocument } from "../../src/resolution/schema.js";
import { fixturePublicKey, fixtureVectorValues, resolutionFixtures } from "./resolution-v2-fixture.js";
const canonicalize = createRequire(import.meta.url)("canonicalize") as (value: unknown) => string | undefined;

test("RFC 8785 section 3.2 and Appendix B canonicalization oracle", () => {
  const input = {
    numbers: [333333333.33333329, 1e30, 4.50, 2e-3, 0.000000000000000000000000001],
    string: "\u20ac$\u000f\nA'B\"\\\"/", literals: [null, true, false],
  };
  const expected = '{"literals":[null,true,false],"numbers":[333333333.3333333,1e+30,4.5,0.002,1e-27],"string":"€$\\u000f\\nA\'B\\"\\\\\\"/"}';
  assert.equal(canonicalJson(input), expected);
  assert.equal(canonicalize(input), expected);
  const properties = { "\u20ac": "Euro Sign", "\r": "Carriage Return", "\ufb33": "Hebrew Letter Dalet With Dagesh",
    "1": "One", "\ud83d\ude00": "Emoji: Grinning Face", "\u0080": "Control", "\u00f6": "Latin Small Letter O With Diaeresis" };
  assert.equal(canonicalJson(properties), canonicalize(properties));
  assert.deepEqual(Object.keys(JSON.parse(canonicalJson(properties))), ["1", "\r", "\u0080", "ö", "€", "😀", "דּ"]);
  const vectors = [
    ["0000000000000001", "5e-324"], ["8000000000000001", "-5e-324"],
    ["7fefffffffffffff", "1.7976931348623157e+308"], ["4340000000000000", "9007199254740992"],
    ["4430000000000000", "295147905179352830000"], ["44b52d02c7e14af5", "9.999999999999997e+22"],
    ["44b52d02c7e14af6", "1e+23"], ["44b52d02c7e14af7", "1.0000000000000001e+23"],
  ];
  for (const [hex, expected] of vectors) {
    const value = Buffer.from(hex!, "hex").readDoubleBE();
    assert.equal(canonicalJson(value), expected);
    assert.equal(canonicalize(value), expected);
  }
});

test("strict reader rejects parser ambiguity, invalid Unicode, limits and non-JSON values", () => {
  for (const input of [
    '{"a":1,"a":2}', '{"nested":{"\\u0061":1,"a":2}}', '["\\ud800"]', '"\\udfff"',
    "-0", "-0.0", "1e9999", '{"a":NaN}', '{"a":1,}', "[1,]", "01", "\ufeff{}", "{}true",
    "[".repeat(65) + "0" + "]".repeat(65),
  ]) assert.throws(() => parseStrictJson(input), ArtifactError, input);
  assert.throws(() => parseStrictJson(Uint8Array.from([0xc3, 0x28])), /UTF-8/);
  assert.throws(() => parseStrictJson('"\\' + "x".repeat(16 * 1024 * 1024)), /16 MiB/);
  for (const input of [undefined, NaN, Infinity, -0, "\ud800", new Date(), new Array(2),
    Object.defineProperty({}, "hidden", { value: 1 }), { get value() { throw new Error("must not execute"); } }]) {
    assert.throws(() => canonicalJson(input), ArtifactError);
  }
  const cyclic: unknown[] = []; cyclic.push(cyclic);
  assert.throws(() => canonicalJson(cyclic), /acyclic/);
  assert.equal(canonicalJson(parseStrictJson('{"__proto__":{"safe":true}}')), '{"__proto__":{"safe":true}}');
  assert.notEqual(canonicalJson("é"), canonicalJson("e\u0301"));
  assert.notEqual(rawDigest(Buffer.from("a\n")), rawDigest(Buffer.from("a\r\n")));
});

test("every digest domain is framed and independently reproducible", () => {
  const results = new Set<string>();
  for (const domain of DIGEST_DOMAINS) {
    const value = { z: 1, a: [true, "é"] };
    const expected = `sha256:${createHash("sha256").update(`myelin-resolution-v2/${domain}\n${canonicalize(value)}`).digest("hex")}`;
    assert.equal(resolutionDigest(domain, value), expected);
    results.add(expected);
    for (let i = 0; i < 10; i++) assert.equal(resolutionDigest(domain, { a: value.a, z: 1 }), expected);
  }
  assert.equal(results.size, DIGEST_DOMAINS.length);
  assert.notEqual(resolutionDigest("intent", ["a", "b"]), resolutionDigest("intent", ["b", "a"]));
});

test("complete RFC 0004 golden bytes, digests and RFC 8032 fixture signatures", async () => {
  const vectors = JSON.parse(await readFile(new URL("../fixtures/resolution-v2/vectors.json", import.meta.url), "utf8")) as {
    fixtures: ReturnType<typeof fixtureVectorValues>;
    schemas: Record<string, { digest: string; canonical: string }>;
  };
  assert.deepEqual(vectors.fixtures, fixtureVectorValues());
  for (const [name, value] of Object.entries(resolutionFixtures())) {
    const bytes = await readFile(new URL(`../fixtures/resolution-v2/${name}.json`, import.meta.url), "utf8");
    assert.equal(bytes, canonicalJson(value));
    assert.equal(bytes, canonicalize(value), `independent JCS: ${name}`);
    for (let i = 0; i < 10; i++) assert.equal(canonicalJson(parseStrictJson(bytes)), bytes);
    if ("kind" in value && value.kind === "myelin-attestation") {
      const artifact = parseSchema(attestationSchema, value);
      assert.equal(verify(null, attestationBytes(artifact.payload), fixturePublicKey,
        Buffer.from(artifact.signatures[0]!.signature, "base64url")), true);
      assert.equal(verify(null, Buffer.from(`${canonicalJson(artifact.payload)}`), fixturePublicKey,
        Buffer.from(artifact.signatures[0]!.signature, "base64url")), false, "signature domain is mandatory");
    }
  }
  for (const [id, schema] of Object.entries(RESOLUTION_SCHEMAS)) {
    const published = JSON.parse(await readFile(new URL(`../../schemas/resolution/${id}.json`, import.meta.url), "utf8"));
    const expected = schemaDocument(id, schema);
    assert.deepEqual(published, expected);
    assert.equal(canonicalize(published), vectors.schemas[id]!.canonical);
    assert.equal(resolutionDigest("schema", expected), vectors.schemas[id]!.digest);
  }
});

test("JSON Schema and runtime schemas agree on complete positive and closed negative records", () => {
  const ajv = new Ajv2020({ strict: false });
  const fixtures = resolutionFixtures();
  const cases = [
    [proposalSchema, fixtures.proposal], [attestationSchema, fixtures.producer], [attestationSchema, fixtures.approval],
    [trustPolicySchema, fixtures.trust], [previewSchema, fixtures.preview], [receiptSchema, fixtures.receipt],
    [stageReceiptSchema, fixtures.stageReceipt],
    [buildInputSchema, fixtures.input], [outputInventorySchema, fixtures.output],
    [verificationContextSchema, fixtures.verificationContext], [approvalPayloadSchema, fixtures.approval.payload],
  ] as const;
  for (const [schema, value] of cases) {
    assert.ok(schema.json && typeof schema.json === "object" && !Array.isArray(schema.json));
    const validator = ajv.compile(schema.json);
    assert.equal(validator(value), true, JSON.stringify(validator.errors));
    schema.read(value, "");
    const mutations = objectMutations(value);
    for (const mutation of mutations) {
      assert.equal(validator(mutation), false, "JSON Schema must reject nested unknown/missing fields");
      assert.throws(() => schema.read(mutation, ""), ArtifactError);
    }
  }
});

function objectMutations(value: unknown): unknown[] {
  const results: unknown[] = [];
  const visit = (node: unknown, path: Array<string | number>): void => {
    if (!node || typeof node !== "object") return;
    if (!Array.isArray(node)) {
      for (const operation of ["extra", "missing"] as const) {
        const clone = structuredClone(value);
        let target = clone as Record<string, unknown>;
        for (const key of path) target = target[key] as Record<string, unknown>;
        if (operation === "extra") target["unrecognized-metadata"] = true;
        else {
          const first = Object.keys(target)[0];
          if (!first) continue;
          delete target[first];
        }
        results.push(clone);
      }
    }
    for (const [key, child] of Object.entries(node)) visit(child, [...path, key]);
  };
  visit(value, []);
  return results;
}

test("version dispatch never confuses v1, graph-only locks, proposals or approvals", () => {
  const proposal = resolutionFixtures().proposal;
  assert.ok("artifactVersion" in parseResolutionArtifact(canonicalJson(proposal)));
  for (const value of [
    { lockVersion: 2 }, { ...proposal, lockVersion: 1 }, { ...proposal, approved: true },
    { ...proposal, artifactVersion: 3 }, { ...proposal, kind: "proposal" }, resolutionFixtures().approval,
  ]) assert.throws(() => validateResolutionArtifact(value), ArtifactError);
  assert.equal(parseWireArtifact(canonicalJson(resolutionFixtures().approval)).kind, "myelin-attestation");
  assert.equal(serializeWireArtifact(proposal), canonicalJson(proposal));
});

test("catalog boundaries, coverage, graph shape and digest corruption are rejected", () => {
  const fixture = resolutionFixtures().proposal;
  const mutate = (path: Array<string | number>, replacement: unknown, code?: string) => {
    const value: unknown = JSON.parse(canonicalJson(fixture));
    let target = value as Record<string | number, unknown>;
    for (const key of path.slice(0, -1)) target = target[key] as Record<string | number, unknown>;
    target[path.at(-1)!] = replacement;
    assert.throws(() => validateResolutionArtifact(value),
      (error: unknown) => error instanceof ArtifactError && (!code || error.code === code));
  };
  mutate(["intents", 0, "prompt"], "changed", "MYL2213");
  mutate(["catalog", "digest"], `sha256:${"0".repeat(64)}`, "MYL2213");
  mutate(["intents", 0, "schemaDigest"], `sha256:${"0".repeat(64)}`, "MYL2213");
  mutate(["decisions", 0, "intentDigest"], `sha256:${"0".repeat(64)}`, "MYL2213");
  mutate(["decisions", 0, "values", "color.accent"], "url(https://example.test)");
  mutate(["decisions", 0, "values", "permission.origin"], "https://example.test");
  for (const invalid of [-1, 25, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    mutate(["decisions", 0, "values", "radius.control", "value"], invalid);
  }
  mutate(["decisions", 1, "values", "font.body"], "external-font");
  mutate(["decisions"], fixture.decisions.slice(0, 1), "MYL2202");
  mutate(["intents", 0, "locator", "startOffset"], Number.MAX_SAFE_INTEGER + 1);
  mutate(["intents", 0, "locator", "endOffset"], 0);
  mutate(["intents"], [...fixture.intents].reverse());
  mutate(["decisions"], [...fixture.decisions, fixture.decisions[0]]);
  mutate(["intents", 0, "contextRoots"], ["z", "a"]);
  mutate(["sourceGraph", "modules", 0, "path"], "../escape.myl");
  mutate(["sourceGraph", "modules"], [...fixture.sourceGraph.modules, {
    path: "unread.myl", sourceHash: fixture.sourceGraph.modules[0]!.sourceHash, imports: [],
  }]);
  mutate(["sourceGraph", "modules", 0, "imports"], [{ specifier: "./app.myl", resolvedPath: "app.myl", names: [] }]);
  mutate(["decisions", 0, "rationale"], "é".repeat(3000));
  assert.throws(() => assertArtifactDigest("proposal", fixture, `sha256:${"0".repeat(64)}`), /Digest mismatch/);
  const edited = { ...fixture.decisions[0]!, rationale: "different prose", lineage: [] };
  assert.equal(decisionDigest(edited), decisionDigest(fixture.decisions[0]!));
  assert.notEqual(resolutionDigest("decisions", [edited]), resolutionDigest("decisions", [fixture.decisions[0]!]));
});
