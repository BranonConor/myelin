import { ArtifactError, canonicalJson, compareUtf8, pointerChild, type Json } from "./canonical.js";

// One definition drives TypeScript inference, runtime validation and published JSON Schema.
export interface Schema<T> {
  readonly json: Json;
  readonly read: (value: unknown, pointer: string) => T;
}
export type Infer<S> = S extends Schema<infer T> ? T : never;

function schema<T>(json: Json, read: Schema<T>["read"]): Schema<T> { return { json, read }; }
function invalid(pointer: string, message: string): never { throw new ArtifactError(pointer, message); }

export const literal = <const T extends string | number | boolean | null>(value: T): Schema<T> =>
  schema({ const: value }, (input, pointer) => input === value ? value : invalid(pointer, "Unsupported constant or version."));

export const text = (pattern?: string, maxLength = 4096): Schema<string> =>
  schema({ type: "string", maxLength, ...(pattern ? { pattern } : {}) }, (input, pointer) => {
    if (typeof input !== "string" || [...input].length > maxLength || (pattern && !new RegExp(pattern, "u").test(input))) {
      return invalid(pointer, "String does not match the schema.");
    }
    return input;
  });

export const number = (minimum: number, maximum: number, integer = false): Schema<number> =>
  schema({ type: integer ? "integer" : "number", minimum, maximum }, (input, pointer) =>
    typeof input === "number" && Number.isFinite(input) && !Object.is(input, -0)
      && input >= minimum && input <= maximum && (!integer || Number.isSafeInteger(input))
      ? input : invalid(pointer, "Number outside the schema range."));
export const uint = number(0, Number.MAX_SAFE_INTEGER, true);
export const boolean = schema<boolean>({ type: "boolean" }, (input, pointer) =>
  typeof input === "boolean" ? input : invalid(pointer, "Expected boolean."));

export function object<const P extends Record<string, Schema<unknown>>>(properties: P): Schema<{ [K in keyof P]: Infer<P[K]> }> {
  return schema({
    type: "object", additionalProperties: false,
    properties: Object.fromEntries(Object.entries(properties).map(([key, value]) => [key, value.json])),
    required: Object.keys(properties),
  }, (input, pointer) => {
    if (!input || typeof input !== "object" || Array.isArray(input)) return invalid(pointer, "Expected object.");
    const record = input as Record<string, unknown>;
    for (const key of Object.keys(record)) {
      if (!Object.hasOwn(properties, key)) invalid(pointerChild(pointer, key), "Unknown field.");
    }
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(properties)) {
      if (!Object.hasOwn(record, key)) invalid(pointerChild(pointer, key), "Missing required field.");
      result[key] = value.read(record[key], pointerChild(pointer, key));
    }
    return result as { [K in keyof P]: Infer<P[K]> };
  });
}

export function union<const S extends readonly Schema<unknown>[]>(...variants: S): Schema<Infer<S[number]>> {
  return schema({ anyOf: variants.map((variant) => variant.json) }, (input, pointer) => {
    const errors: ArtifactError[] = [];
    for (const variant of variants) {
      try { return variant.read(input, pointer) as Infer<S[number]>; }
      catch (error) {
        if (!(error instanceof ArtifactError)) throw error;
        errors.push(error);
      }
    }
    // Prefer the branch matching its discriminant, preserving the precise nested pointer.
    const matching = variants.findIndex((variant) => {
      const json = variant.json as { properties?: Record<string, { const?: Json }> };
      return input !== null && typeof input === "object" && json.properties
        && Object.entries(json.properties).some(([key, field]) =>
          field.const !== undefined && (input as Record<string, unknown>)[key] === field.const);
    });
    throw errors[matching >= 0 ? matching : 0]!;
  });
}
export const nullable = <T>(value: Schema<T>): Schema<T | null> => union(literal(null), value);

export function array<T>(
  item: Schema<T>,
  maxItems = 10000,
  sortBy?: readonly string[],
): Schema<T[]> {
  return schema({
    type: "array", items: item.json, maxItems,
    ...(sortBy ? { uniqueItems: true, "x-myelin-sort": [...sortBy] } : {}),
  }, (input, pointer) => {
    if (!Array.isArray(input) || input.length > maxItems) return invalid(pointer, "Invalid array or item limit exceeded.");
    const result = input.map((value, i) => item.read(value, pointerChild(pointer, i)));
    if (sortBy) {
      for (let i = 1; i < result.length; i++) {
        const order = compareRecords(result[i - 1], result[i], sortBy);
        if (order >= 0) {
          const code = order === 0 && pointer === "/intents" ? "MYL2201"
            : order === 0 && pointer === "/decisions" ? "MYL2202" : "MYL2200";
          throw new ArtifactError(pointerChild(pointer, i), "Set is not strictly sorted or contains a duplicate identity.", code);
        }
      }
    }
    return result;
  });
}

export function compareRecords(left: unknown, right: unknown, fields: readonly string[]): number {
  if (!fields.length) return compareUtf8(canonicalJson(left), canonicalJson(right));
  for (const field of fields) {
    const get = (value: unknown): string => {
      for (const key of field.split(".")) value = (value as Record<string, unknown>)[key];
      return typeof value === "string" ? value : canonicalJson(value);
    };
    const order = compareUtf8(get(left), get(right));
    if (order) return order;
  }
  return 0;
}

export const set = <T>(item: Schema<T>, maxItems = 10000): Schema<T[]> => array(item, maxItems, []);

export function parseSchema<T>(schema: Schema<T>, value: unknown): T {
  canonicalJson(value);
  return schema.read(value, "");
}

export function schemaDocument(id: string, definition: Schema<unknown>): Json {
  return {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    $id: `https://myelin.dev/schemas/resolution/${id}.json`,
    ...(definition.json as Record<string, Json>),
  };
}
