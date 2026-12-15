import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { gunzipSync, inflateRawSync } from "node:zlib";

export interface PackageInventoryPolicy {
  profile: "myelin-resolution-v2-package-inventory/1";
  npm: string[];
  vsix: string[];
}

interface ArchiveEntry {
  path: string;
  digest: string;
  mode: number;
  bytes: Buffer;
}

export async function verifyPackageArchives(
  policyFile: string,
  npmArchives: readonly [string, string],
  vsixArchives: readonly [string, string],
): Promise<void> {
  const policy = JSON.parse(await readFile(policyFile, "utf8")) as PackageInventoryPolicy;
  assert.equal(policy.profile, "myelin-resolution-v2-package-inventory/1");
  assert.deepEqual([...policy.npm].sort(compareUtf8), policy.npm, "npm inventory policy must be sorted.");
  assert.deepEqual([...policy.vsix].sort(compareUtf8), policy.vsix, "VSIX inventory policy must be sorted.");
  assert.equal(new Set(policy.npm).size, policy.npm.length, "npm inventory policy contains duplicates.");
  assert.equal(new Set(policy.vsix).size, policy.vsix.length, "VSIX inventory policy contains duplicates.");

  const npmInventories = await Promise.all(npmArchives.map(readNpmArchive));
  assert.deepEqual(publicInventory(npmInventories[0]), publicInventory(npmInventories[1]),
    "Independent npm package reproductions differ.");
  assert.deepEqual(npmInventories[0].map((entry) => entry.path), policy.npm,
    "npm package inventory differs from protected policy.");
  verifyNpmPackageJson(npmInventories[0]);

  const vsixInventories = await Promise.all(vsixArchives.map(readZipArchive));
  assert.deepEqual(publicInventory(vsixInventories[0]), publicInventory(vsixInventories[1]),
    "Independent VSIX reproductions differ.");
  assert.deepEqual(vsixInventories[0].map((entry) => entry.path), policy.vsix,
    "VSIX inventory differs from protected policy.");
}

function publicInventory(entries: ArchiveEntry[]): Array<Omit<ArchiveEntry, "bytes">> {
  return entries.map(({ path, digest, mode }) => ({ path, digest, mode }));
}

function verifyNpmPackageJson(entries: ArchiveEntry[]): void {
  const packageJson = entries.find((entry) => entry.path === "package.json");
  assert.ok(packageJson, "npm package omits package.json.");
  const parsed = JSON.parse(packageJson.bytes.toString("utf8")) as {
    scripts?: Record<string, string>;
  };
  for (const lifecycle of ["preinstall", "install", "postinstall", "prepare"]) {
    assert.equal(parsed.scripts?.[lifecycle], undefined,
      `npm package must not publish the ${lifecycle} lifecycle script.`);
  }
}

async function readNpmArchive(file: string): Promise<ArchiveEntry[]> {
  const archive = gunzipSync(await readFile(file));
  const entries: ArchiveEntry[] = [];
  const paths = new Set<string>();
  let offset = 0;
  let pendingPax: Record<string, string> = {};
  while (offset + 512 <= archive.length) {
    const header = archive.subarray(offset, offset + 512);
    if (header.every((byte) => byte === 0)) break;
    const storedChecksum = parseOctal(header.subarray(148, 156));
    const checksumHeader = Buffer.from(header);
    checksumHeader.fill(0x20, 148, 156);
    assert.equal(checksumHeader.reduce((sum, byte) => sum + byte, 0), storedChecksum,
      "npm tar header checksum mismatch.");
    const size = parseOctal(header.subarray(124, 136));
    const type = String.fromCharCode(header[156] ?? 0);
    const bodyStart = offset + 512;
    const bodyEnd = bodyStart + size;
    assert.ok(bodyEnd <= archive.length, "npm tar entry exceeds archive bounds.");
    const body = archive.subarray(bodyStart, bodyEnd);
    const rawName = tarString(header.subarray(0, 100));
    const prefix = tarString(header.subarray(345, 500));
    const headerPath = prefix ? `${prefix}/${rawName}` : rawName;
    offset = bodyStart + Math.ceil(size / 512) * 512;

    if (type === "x") {
      pendingPax = parsePax(body);
      continue;
    }
    assert.ok(type === "\0" || type === "0" || type === "5",
      `npm archive rejects link or special entry ${headerPath}.`);
    const archivePath = pendingPax.path ?? headerPath;
    pendingPax = {};
    if (type === "5") continue;
    assert.ok(archivePath.startsWith("package/"), `npm archive entry lacks package/ prefix: ${archivePath}`);
    const normalized = normalizeArchivePath(archivePath.slice("package/".length));
    assert.ok(!paths.has(normalized), `npm archive contains duplicate entry ${normalized}.`);
    paths.add(normalized);
    entries.push({
      path: normalized,
      digest: sha256(body),
      mode: parseOctal(header.subarray(100, 108)) & 0o777,
      bytes: Buffer.from(body),
    });
  }
  assert.ok(offset <= archive.length, "npm tar archive is malformed.");
  return entries.sort((a, b) => compareUtf8(a.path, b.path));
}

async function readZipArchive(file: string): Promise<ArchiveEntry[]> {
  const archive = await readFile(file);
  const eocd = findEndOfCentralDirectory(archive);
  const count = archive.readUInt16LE(eocd + 10);
  const centralSize = archive.readUInt32LE(eocd + 12);
  const centralOffset = archive.readUInt32LE(eocd + 16);
  assert.notEqual(count, 0xffff, "ZIP64 VSIX archives are not supported.");
  assert.notEqual(centralSize, 0xffffffff, "ZIP64 VSIX archives are not supported.");
  assert.notEqual(centralOffset, 0xffffffff, "ZIP64 VSIX archives are not supported.");
  assert.ok(centralOffset + centralSize <= eocd, "VSIX central directory exceeds archive bounds.");
  const entries: ArchiveEntry[] = [];
  const paths = new Set<string>();
  let offset = centralOffset;
  for (let index = 0; index < count; index += 1) {
    assert.equal(archive.readUInt32LE(offset), 0x02014b50, "Malformed VSIX central directory.");
    const flags = archive.readUInt16LE(offset + 8);
    const method = archive.readUInt16LE(offset + 10);
    const compressedSize = archive.readUInt32LE(offset + 20);
    const uncompressedSize = archive.readUInt32LE(offset + 24);
    const nameLength = archive.readUInt16LE(offset + 28);
    const extraLength = archive.readUInt16LE(offset + 30);
    const commentLength = archive.readUInt16LE(offset + 32);
    const externalAttributes = archive.readUInt32LE(offset + 38);
    const localOffset = archive.readUInt32LE(offset + 42);
    const name = archive.subarray(offset + 46, offset + 46 + nameLength).toString("utf8");
    offset += 46 + nameLength + extraLength + commentLength;
    assert.equal(flags & 0x1, 0, `VSIX entry must not be encrypted: ${name}`);
    assert.ok(method === 0 || method === 8, `VSIX entry uses unsupported compression: ${name}`);
    if (name.endsWith("/")) continue;
    const normalized = normalizeArchivePath(name);
    const unixMode = externalAttributes >>> 16;
    const fileType = unixMode & 0o170000;
    assert.ok(fileType === 0 || fileType === 0o100000, `VSIX rejects link or special entry ${normalized}.`);
    assert.ok(!paths.has(normalized), `VSIX contains duplicate entry ${normalized}.`);
    paths.add(normalized);
    assert.equal(archive.readUInt32LE(localOffset), 0x04034b50, `VSIX local header missing for ${normalized}.`);
    const localNameLength = archive.readUInt16LE(localOffset + 26);
    const localExtraLength = archive.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + compressedSize;
    assert.ok(dataEnd <= archive.length, `VSIX entry exceeds archive bounds: ${normalized}.`);
    const compressed = archive.subarray(dataStart, dataEnd);
    const bytes = method === 0 ? Buffer.from(compressed) : inflateRawSync(compressed);
    assert.equal(bytes.length, uncompressedSize, `VSIX entry size mismatch: ${normalized}.`);
    entries.push({
      path: normalized,
      digest: sha256(bytes),
      mode: unixMode ? unixMode & 0o777 : 0o644,
      bytes,
    });
  }
  assert.equal(offset, centralOffset + centralSize, "VSIX central directory size mismatch.");
  return entries.sort((a, b) => compareUtf8(a.path, b.path));
}

function findEndOfCentralDirectory(archive: Buffer): number {
  const minimum = Math.max(0, archive.length - 65557);
  for (let offset = archive.length - 22; offset >= minimum; offset -= 1) {
    if (archive.readUInt32LE(offset) === 0x06054b50) return offset;
  }
  throw new Error("VSIX end-of-central-directory record is missing.");
}

function parsePax(bytes: Buffer): Record<string, string> {
  const output: Record<string, string> = {};
  let offset = 0;
  while (offset < bytes.length) {
    const space = bytes.indexOf(0x20, offset);
    assert.ok(space > offset, "Malformed npm PAX record.");
    const length = Number(bytes.subarray(offset, space).toString("ascii"));
    assert.ok(Number.isSafeInteger(length) && length > 0 && offset + length <= bytes.length,
      "Malformed npm PAX record length.");
    const record = bytes.subarray(space + 1, offset + length - 1).toString("utf8");
    const equals = record.indexOf("=");
    assert.ok(equals > 0, "Malformed npm PAX record field.");
    output[record.slice(0, equals)] = record.slice(equals + 1);
    offset += length;
  }
  return output;
}

function normalizeArchivePath(value: string): string {
  assert.ok(value.length > 0 && !value.includes("\0") && !value.includes("\\"),
    `Archive contains invalid path ${JSON.stringify(value)}.`);
  assert.ok(!value.startsWith("/") && !/^[A-Za-z]:/u.test(value), `Archive contains absolute path ${value}.`);
  const parts = value.split("/");
  assert.ok(parts.every((part) => part !== "" && part !== "." && part !== ".."),
    `Archive path escapes its root: ${value}.`);
  return parts.join("/");
}

function parseOctal(bytes: Buffer): number {
  const value = bytes.toString("ascii").replace(/\0.*$/u, "").trim();
  if (!/^[0-7]*$/u.test(value)) throw new Error("Malformed tar numeric field.");
  return value ? Number.parseInt(value, 8) : 0;
}

function tarString(bytes: Buffer): string {
  const end = bytes.indexOf(0);
  return bytes.subarray(0, end < 0 ? bytes.length : end).toString("utf8");
}

function sha256(bytes: Uint8Array): string {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function compareUtf8(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}
