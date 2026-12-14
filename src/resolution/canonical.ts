import { createHash } from "node:crypto";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
export const MAX_ENVELOPE_BYTES = 16 * 1024 * 1024;
export const MAX_JSON_DEPTH = 64;

export class ArtifactError extends Error {
  constructor(
    readonly pointer: string,
    message: string,
    readonly code = "MYL2200",
    readonly expectedDigest: string | null = null,
    readonly actualDigest: string | null = null,
    readonly dependencyPath: string[] = [],
  ) {
    super(`${pointer || "/"}: ${message}`);
    this.name = "ArtifactError";
  }
}

export function pointerChild(pointer: string, key: string | number): string {
  return `${pointer}/${String(key).replaceAll("~", "~0").replaceAll("/", "~1")}`;
}

function assertUnicode(value: string, pointer: string): void {
  if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/u.test(value)) {
    throw new ArtifactError(pointer, "Lone Unicode surrogate.");
  }
}

/** RFC 8785, with the RFC 0004 rejection profile. Never use legacy hashValue for v2. */
export function canonicalJson(value: unknown): string {
  const ancestors = new Set<object>();
  const encode = (input: unknown, pointer: string, depth: number): string => {
    if (depth > MAX_JSON_DEPTH) throw new ArtifactError(pointer, "JSON depth exceeds 64.");
    if (input === null) return "null";
    if (typeof input === "string") {
      assertUnicode(input, pointer);
      return JSON.stringify(input);
    }
    if (typeof input === "boolean") return input ? "true" : "false";
    if (typeof input === "number") {
      if (!Number.isFinite(input) || Object.is(input, -0)) {
        throw new ArtifactError(pointer, "Non-finite numbers and negative zero are forbidden.");
      }
      return JSON.stringify(input);
    }
    if (typeof input !== "object" || ancestors.has(input)) {
      throw new ArtifactError(pointer, "Expected acyclic JSON data.");
    }
    const prototype: unknown = Object.getPrototypeOf(input);
    if (!Array.isArray(input) && prototype !== Object.prototype && prototype !== null) {
      throw new ArtifactError(pointer, "Expected a plain JSON object.");
    }
    if (Object.getOwnPropertySymbols(input).length) throw new ArtifactError(pointer, "Symbol properties are forbidden.");
    ancestors.add(input);
    const descriptors = Object.getOwnPropertyDescriptors(input);
    for (const [key, descriptor] of Object.entries(descriptors)) {
      if (!("value" in descriptor) || (!descriptor.enumerable && !(Array.isArray(input) && key === "length"))) {
        throw new ArtifactError(pointer, "Accessors and hidden properties are forbidden.");
      }
    }
    let result: string;
    if (Array.isArray(input)) {
      if (Object.keys(input).length !== input.length) throw new ArtifactError(pointer, "Sparse or extended arrays are forbidden.");
      result = `[${Array.from({ length: input.length }, (_, i) =>
        encode(descriptors[String(i)]?.value, pointerChild(pointer, i), depth + 1)).join(",")}]`;
    } else {
      result = `{${Object.keys(input).sort().map((key) => {
        assertUnicode(key, pointer);
        return `${JSON.stringify(key)}:${encode(descriptors[key]!.value, pointerChild(pointer, key), depth + 1)}`;
      }).join(",")}}`;
    }
    ancestors.delete(input);
    return result;
  };
  const result = encode(value, "", 0);
  if (Buffer.byteLength(result) > MAX_ENVELOPE_BYTES) throw new ArtifactError("", "JSON envelope exceeds 16 MiB.");
  return result;
}

/** Parse before JSON.parse can erase duplicate keys, invalid UTF-8, or negative zero. */
export function parseStrictJson(input: string | Uint8Array): Json {
  if (Buffer.byteLength(input) > MAX_ENVELOPE_BYTES) throw new ArtifactError("", "JSON envelope exceeds 16 MiB.");
  let text: string;
  try {
    text = typeof input === "string" ? input : new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(input);
  } catch {
    throw new ArtifactError("", "Invalid UTF-8.");
  }
  assertUnicode(text, "");
  let offset = 0;
  let graphEdges = 0;
  const fail = (pointer: string): never => { throw new ArtifactError(pointer, "Invalid JSON syntax."); };
  const whitespace = (): void => { while (/[ \t\r\n]/u.test(text[offset] ?? "\0")) offset++; };
  const string = (pointer: string): string => {
    const start = offset++;
    while (offset < text.length) {
      const character = text[offset++]!;
      if (character === "\\") offset++;
      else if (character === '"') {
        let value: string;
        try { value = JSON.parse(text.slice(start, offset)) as string; } catch { return fail(pointer); }
        assertUnicode(value, pointer);
        return value;
      }
    }
    return fail(pointer);
  };
  const parse = (pointer: string, depth: number): Json => {
    if (depth > MAX_JSON_DEPTH) throw new ArtifactError(pointer, "JSON depth exceeds 64.");
    whitespace();
    const character = text[offset];
    if (character === '"') return string(pointer);
    if (character === "{" || character === "[") {
      const object = character === "{";
      const end = object ? "}" : "]";
      offset++;
      const record: { [key: string]: Json } = {};
      const array: Json[] = [];
      const keys = new Set<string>();
      whitespace();
      if (text[offset] === end) { offset++; return object ? record : array; }
      while (offset < text.length) {
        whitespace();
        if (object) {
          if (text[offset] !== '"') return fail(pointer);
          const key = string(pointer);
          const child = pointerChild(pointer, key);
          if (keys.has(key)) throw new ArtifactError(child, "Duplicate object key.");
          keys.add(key);
          whitespace();
          if (text[offset++] !== ":") return fail(child);
          Object.defineProperty(record, key, { value: parse(child, depth + 1), enumerable: true, writable: true, configurable: true });
        } else {
          const limit = pointer === "/decisions" || pointer === "/intents" ? 10000
            : pointer === "/context/nodes" ? 100000 : 1000000;
          if (array.length >= limit) throw new ArtifactError(pointer, "Array item limit exceeded.");
          if (/^\/(?:context\/nodes\/\d+\/dependencies|sourceGraph\/modules\/\d+\/imports)$/u.test(pointer)
            && ++graphEdges > 1000000) throw new ArtifactError(pointer, "Graph edge limit exceeded.");
          array.push(parse(pointerChild(pointer, array.length), depth + 1));
        }
        whitespace();
        if (text[offset] === end) { offset++; return object ? record : array; }
        if (text[offset++] !== ",") return fail(pointer);
      }
      return fail(pointer);
    }
    for (const [literal, value] of [["null", null], ["true", true], ["false", false]] as const) {
      if (text.startsWith(literal, offset)) { offset += literal.length; return value; }
    }
    const number = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/u.exec(text.slice(offset));
    if (!number) return fail(pointer);
    offset += number[0].length;
    const value = Number(number[0]);
    if (!Number.isFinite(value) || Object.is(value, -0)) {
      throw new ArtifactError(pointer, "Non-finite numbers and negative zero are forbidden.");
    }
    return value;
  };
  const value = parse("", 0);
  whitespace();
  if (offset !== text.length) fail("");
  return value;
}

export const DIGEST_DOMAINS = [
  "intent", "context-node", "context-direct", "context-transitive", "decision", "decisions",
  "proposal", "provenance", "source-graph", "config", "toolchain", "policy", "authority",
  "capability", "build-input", "output", "preview", "approval", "trust", "receipt", "entry",
  "schema", "attestation", "verification-context",
] as const;
export type DigestDomain = typeof DIGEST_DOMAINS[number];

export function resolutionDigest(domain: DigestDomain, value: unknown): string {
  if (!DIGEST_DOMAINS.includes(domain)) throw new ArtifactError("", "Unknown digest domain.");
  return rawDigest(Buffer.from(`myelin-resolution-v2/${domain}\n${canonicalJson(value)}`, "utf8"));
}

export function rawDigest(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

export function compareUtf8(left: string, right: string): number {
  return Buffer.compare(Buffer.from(left), Buffer.from(right));
}

export function attestationBytes(payload: unknown): Buffer {
  return Buffer.from(`myelin-attestation-v1\n${canonicalJson(payload)}`, "utf8");
}
