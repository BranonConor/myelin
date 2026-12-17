import { createHash } from "node:crypto";
import { readFileSync, realpathSync } from "node:fs";
import { readFile, realpath } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import type { AssetBindingConfig, AssetSourceConfig, MyelinConfig, TargetConfig } from "./config.js";
import { errorDiagnostic } from "./diagnostics.js";
import { hashValue } from "./hash.js";
import { sortProjectDiagnostics } from "./project.js";
import type { Diagnostic, MyelinProject, ResolvedMyelin, StructuralNode } from "./types.js";
import type { GeneratedFile } from "./targets/types.js";

export interface AssetManifestReference {
  module: string;
  element: string;
  role: "decorative" | "content";
  alt: string;
  width?: number;
  height?: number;
  fit: AssetBindingConfig["fit"];
}

export interface AssetManifestVariant {
  name: string;
  mediaType: AssetSourceConfig["mediaType"];
  integrity: string;
  digest: string;
  dimensions: AssetSourceConfig["dimensions"];
  emittedFile: string;
}

export interface AssetManifestEntry extends AssetManifestVariant {
  roles: AssetBindingConfig["roles"];
  references: AssetManifestReference[];
  variants: AssetManifestVariant[];
}

export interface AssetManifest {
  version: 1;
  target: { id: string; type: string };
  projectGraphDigest: string;
  entries: Record<string, AssetManifestEntry>;
  favicon?: string;
  digest: string;
}

export interface PreparedAssets {
  diagnostics: Diagnostic[];
  manifest?: AssetManifest;
  files: GeneratedFile[];
}

interface RequestedAsset {
  name: string;
  variant?: string;
  references: AssetManifestReference[];
}

const assetReferencePattern = /^asset:([A-Za-z][A-Za-z0-9_-]{0,63})(?:@([A-Za-z][A-Za-z0-9_-]{0,31}))?$/u;

export async function prepareAssets(
  project: MyelinProject,
  config: MyelinConfig,
  target: TargetConfig,
  root: string,
): Promise<PreparedAssets> {
  const diagnostics: Diagnostic[] = [];
  const requested = collectRequestedAssets(project, diagnostics);
  if (config.assets?.favicon) {
    const favicon = requested.get(config.assets.favicon) ?? {
      name: config.assets.favicon,
      references: [],
    };
    requested.set(config.assets.favicon, favicon);
  }
  if (requested.size === 0 && !config.assets) return { diagnostics, files: [] };
  const files: GeneratedFile[] = [];
  const entries: Record<string, AssetManifestEntry> = {};

  for (const request of [...requested.values()].sort((left, right) => left.name.localeCompare(right.name))) {
    const binding = config.assets?.bindings[request.name];
    if (!binding) {
      diagnostics.push(errorDiagnostic("MYL7030", `Asset \`${request.name}\` requires an exact trusted binding.`));
      continue;
    }
    if (request.references.some(({ role }) => !binding.roles.includes(role))) {
      diagnostics.push(errorDiagnostic("MYL7031", `Asset \`${request.name}\` is used with a role not allowed by its trusted binding.`));
      continue;
    }
    if (request.variant && !binding.variants?.[request.variant]) {
      diagnostics.push(errorDiagnostic("MYL7041", `Asset \`${request.name}\` requests undeclared variant \`${request.variant}\`.`));
      continue;
    }
    const loaded = await loadAssetSource(request.name, binding.source, root, diagnostics);
    if (!loaded) continue;
    const variants: AssetManifestVariant[] = [];
    for (const [variantName, source] of Object.entries(binding.variants ?? {}).sort(([left], [right]) => left.localeCompare(right))) {
      const variant = await loadAssetSource(`${request.name}@${variantName}`, source, root, diagnostics);
      if (!variant) continue;
      files.push({ path: variant.emittedFile, content: "", bytes: variant.bytes });
      variants.push({ name: variantName, ...variant.public });
    }
    files.push({ path: loaded.emittedFile, content: "", bytes: loaded.bytes });
    entries[request.name] = {
      name: request.name,
      ...loaded.public,
      roles: [...binding.roles],
      references: request.references.map((reference) => ({ ...reference, fit: binding.fit })),
      variants,
    };
  }

  for (const name of Object.keys(config.assets?.bindings ?? {})) {
    if (!requested.has(name)) diagnostics.push(errorDiagnostic("MYL7032", `Configured asset binding \`${name}\` is not requested by source or document metadata.`));
  }
  const ordered = sortProjectDiagnostics(diagnostics);
  if (ordered.some((diagnostic) => diagnostic.severity === "error")) return { diagnostics: ordered, files: [] };
  const base = {
    version: 1 as const,
    target: { id: target.id, type: target.type },
    projectGraphDigest: project.graph.hash,
    entries: Object.fromEntries(Object.entries(entries).sort(([left], [right]) => left.localeCompare(right))),
    ...(config.assets?.favicon ? { favicon: config.assets.favicon } : {}),
  };
  const manifest: AssetManifest = { ...base, digest: hashValue(base) };
  files.push({ path: "myelin.assets.json", content: `${JSON.stringify(manifest, null, 2)}\n` });
  return { diagnostics: ordered, manifest, files };
}

export function applyAssetManifest(program: ResolvedMyelin, manifest?: AssetManifest): void {
  if (!manifest) return;
  const documents = program.project ? [...program.project.documents.values()] : [program.document];
  for (const document of documents) {
    rewriteNodes(document.structure, manifest);
    for (const component of document.components) rewriteNodes(component.structure, manifest);
  }
}

function rewriteNodes(nodes: StructuralNode[], manifest: AssetManifest): void {
  for (const node of nodes) {
    if (node.nodeKind === "element" && node.kind === "image") {
      const source = node.properties.find((property) => property.name === "src");
      if (typeof source?.value === "string") {
        const reference = parseAssetReference(source.value);
        const entry = reference ? manifest.entries[reference.name] : undefined;
        const selected = reference?.variant
          ? entry?.variants.find(({ name }) => name === reference.variant)
          : entry;
        if (selected) source.value = `./${selected.emittedFile}`;
      }
    }
    rewriteNodes(node.children, manifest);
  }
}

function collectRequestedAssets(project: MyelinProject, diagnostics: Diagnostic[]): Map<string, RequestedAsset> {
  const requested = new Map<string, RequestedAsset>();
  for (const [module, document] of project.documents) {
    collectNodes(document.structure, module, requested, diagnostics);
    for (const component of document.components) collectNodes(component.structure, module, requested, diagnostics);
  }
  return requested;
}

function collectNodes(
  nodes: StructuralNode[],
  module: string,
  requested: Map<string, RequestedAsset>,
  diagnostics: Diagnostic[],
): void {
  for (const node of nodes) {
    if (node.nodeKind === "element" && node.kind === "image") {
      const properties = Object.fromEntries(node.properties.map((property) => [property.name, property.value]));
      if (typeof properties.src === "string" && properties.src.startsWith("asset:")) {
        const reference = parseAssetReference(properties.src);
        if (!reference) {
          diagnostics.push(errorDiagnostic("MYL7033", `Image \`${node.id}\` has an invalid typed asset reference.`, node.span));
        } else {
          const role = String(properties.alt ?? "") === "" ? "decorative" : "content";
          const request = requested.get(reference.name) ?? { name: reference.name, variant: reference.variant, references: [] };
          if (request.variant !== reference.variant) {
            diagnostics.push(errorDiagnostic("MYL7034", `Asset \`${reference.name}\` must use one deterministic variant per build.`, node.span));
          }
          request.references.push({
            module,
            element: node.id,
            role,
            alt: String(properties.alt ?? ""),
            ...(Number.isInteger(properties.width) && Number(properties.width) > 0 ? { width: Number(properties.width) } : {}),
            ...(Number.isInteger(properties.height) && Number(properties.height) > 0 ? { height: Number(properties.height) } : {}),
            fit: "fill",
          });
          requested.set(reference.name, request);
        }
      }
    }
    collectNodes(node.children, module, requested, diagnostics);
  }
}

function parseAssetReference(value: string): { name: string; variant?: string } | undefined {
  const match = assetReferencePattern.exec(value);
  return match ? { name: match[1]!, ...(match[2] ? { variant: match[2] } : {}) } : undefined;
}

async function loadAssetSource(
  identity: string,
  source: AssetSourceConfig,
  root: string,
  diagnostics: Diagnostic[],
): Promise<{
  bytes: Uint8Array;
  emittedFile: string;
  public: Omit<AssetManifestVariant, "name">;
} | undefined> {
  const packageAuthority = compilerPackageRoot();
  if (source.authority === "package" && !packageAuthority) {
    diagnostics.push(errorDiagnostic("MYL7040", `Asset \`${identity}\` requires a protected compiler package asset root.`));
    return undefined;
  }
  const configuredRoot = source.authority === "package" ? path.resolve(packageAuthority!) : path.resolve(root);
  const authorityRoot = source.authority === "package" ? configuredRoot : await realpath(configuredRoot);
  const candidate = path.resolve(authorityRoot, source.path);
  let resolved: string;
  try {
    resolved = await realpath(candidate);
  } catch {
    diagnostics.push(errorDiagnostic("MYL7035", `Asset \`${identity}\` source is missing.`));
    return undefined;
  }
  if (resolved !== authorityRoot && !resolved.startsWith(`${authorityRoot}${path.sep}`)) {
    diagnostics.push(errorDiagnostic("MYL7036", `Asset \`${identity}\` escapes its declared authority root.`));
    return undefined;
  }
  const bytes = await readFile(resolved);
  const digest = createHash("sha256").update(bytes).digest();
  const integrity = `sha256-${digest.toString("base64")}`;
  if (integrity !== source.integrity) {
    diagnostics.push(errorDiagnostic("MYL7037", `Asset \`${identity}\` has stale or substituted bytes.`));
    return undefined;
  }
  const dimensions = inspectDimensions(bytes, source.mediaType);
  if (!dimensions || dimensions.width !== source.dimensions.width || dimensions.height !== source.dimensions.height) {
    diagnostics.push(errorDiagnostic("MYL7038", `Asset \`${identity}\` intrinsic dimensions do not match its trusted binding.`));
    return undefined;
  }
  if (source.mediaType === "image/svg+xml" && !isSafeSvg(Buffer.from(bytes).toString("utf8"))) {
    diagnostics.push(errorDiagnostic("MYL7039", `Asset \`${identity}\` contains unsafe or externally mutable SVG content.`));
    return undefined;
  }
  const digestHex = digest.toString("hex");
  const extension = source.mediaType === "image/png" ? "png" : "svg";
  const emittedFile = `assets/${safeArtifactName(identity)}-${digestHex.slice(0, 16)}.${extension}`;
  return {
    bytes,
    emittedFile,
    public: {
      mediaType: source.mediaType,
      integrity,
      digest: `sha256:${digestHex}`,
      dimensions,
      emittedFile,
    },
  };
}

function compilerPackageRoot(): string | undefined {
  const roots = [process.env.MYELIN_COMPILER_PACKAGE_ROOT];
  const entrypoint = process.argv[1];
  if (entrypoint) {
    try {
      roots.push(packageRootForModule(realpathSync(path.resolve(entrypoint))));
    } catch {
      // Continue to package resolution for programmatic and non-symlinked callers.
    }
  }
  try {
    const resolved = createRequire(path.join(process.cwd(), "package.json")).resolve("myelin");
    roots.push(packageRootForModule(realpathSync(resolved)));
  } catch {
    // A package-owned asset will fail closed below when no protected root is available.
  }
  return roots.find((root): root is string => typeof root === "string" && isCompilerPackageRoot(root));
}

function packageRootForModule(modulePath: string): string | undefined {
  const directory = path.dirname(modulePath);
  return ["src", "dist"].includes(path.basename(directory)) ? path.dirname(directory) : undefined;
}

function isCompilerPackageRoot(root: string): boolean {
  try {
    const packageDocument = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { name?: unknown };
    return packageDocument.name === "myelin";
  } catch {
    return false;
  }
}

function inspectDimensions(bytes: Uint8Array, mediaType: AssetSourceConfig["mediaType"]): { width: number; height: number } | undefined {
  if (mediaType === "image/png") {
    if (bytes.length < 24 || Buffer.from(bytes.subarray(0, 8)).toString("hex") !== "89504e470d0a1a0a") return undefined;
    return {
      width: Buffer.from(bytes).readUInt32BE(16),
      height: Buffer.from(bytes).readUInt32BE(20),
    };
  }
  const source = Buffer.from(bytes).toString("utf8");
  const root = /^\s*<svg\b([^>]*)>/u.exec(source)?.[1] ?? "";
  const viewBox = /\bviewBox\s*=\s*["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*["']/u.exec(root);
  const width = /\bwidth\s*=\s*["']([\d.]+)(?:px)?["']/u.exec(root);
  const height = /\bheight\s*=\s*["']([\d.]+)(?:px)?["']/u.exec(root);
  const parsedWidth = Number(width?.[1] ?? viewBox?.[1]);
  const parsedHeight = Number(height?.[1] ?? viewBox?.[2]);
  return Number.isInteger(parsedWidth) && parsedWidth > 0 && Number.isInteger(parsedHeight) && parsedHeight > 0
    ? { width: parsedWidth, height: parsedHeight }
    : undefined;
}

function isSafeSvg(source: string): boolean {
  return /^\s*<svg\b/u.test(source)
    && !/<(?:script|foreignObject|iframe|object|embed|audio|video|image|use)\b/iu.test(source)
    && !/\bon[a-z]+\s*=/iu.test(source)
    && !/\b(?:href|src)\s*=\s*["']\s*(?:https?:|data:|javascript:|\/\/)/iu.test(source)
    && !/<!DOCTYPE|<!ENTITY/iu.test(source);
}

function safeArtifactName(value: string): string {
  return value.replace(/[^A-Za-z0-9_-]/gu, "-");
}
