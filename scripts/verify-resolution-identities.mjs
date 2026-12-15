import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { build } from "esbuild";
import yauzl from "yauzl";
import {
  assertExactBytes,
  verifyCompiledExecutables,
} from "./verify-compiled-executables.mjs";
import {
  getResolutionToolchainImplementationIdentities,
  TOOLCHAIN_IMPLEMENTATION_MANIFEST,
} from "../dist/index.js";

const execFileAsync = promisify(execFile);
const root = path.resolve(import.meta.dirname, "..");
const vsix = path.join(root, "packages/vscode-extension/dist/myelin-vscode.vsix");
await verifyCompiledExecutables(root);
const sourceProbe = [
  'import { getResolutionToolchainImplementationIdentities } from "./src/index.ts";',
  "process.stdout.write(JSON.stringify(getResolutionToolchainImplementationIdentities()));",
].join("");
const { stdout: sourceOutput } = await execFileAsync(process.execPath,
  ["--import", "tsx", "--input-type=module", "--eval", sourceProbe], { cwd: root });
const npmIdentities = getResolutionToolchainImplementationIdentities();
assert.deepEqual(JSON.parse(sourceOutput), npmIdentities);

const serverBytes = await readZipEntry(vsix, "extension/dist/server.cjs");
const extensionBytes = await readZipEntry(vsix, "extension/dist/extension.cjs");
const text = serverBytes.toString("utf8");
assert.ok(text.includes(TOOLCHAIN_IMPLEMENTATION_MANIFEST.profile), "VSIX server omits implementation profile");
assert.ok(text.includes(TOOLCHAIN_IMPLEMENTATION_MANIFEST.build.profile), "VSIX server omits build profile");
assert.ok(text.includes(TOOLCHAIN_IMPLEMENTATION_MANIFEST.build.inputs["package-lock.json"]),
  "VSIX server omits package-lock identity");

const temporary = await mkdtemp(path.join(os.tmpdir(), "myelin-vsix-identity-"));
try {
  const server = path.join(temporary, "server.cjs");
  const extension = path.join(temporary, "extension.cjs");
  await Promise.all([
    build({
      absWorkingDir: root,
      entryPoints: [path.join(root, "packages/language-server/src/server.ts")],
      bundle: true,
      platform: "node",
      format: "cjs",
      outfile: server,
    }),
    build({
      absWorkingDir: root,
      entryPoints: [path.join(root, "packages/vscode-extension/src/extension.ts")],
      bundle: true,
      platform: "node",
      format: "cjs",
      external: ["vscode"],
      outfile: extension,
    }),
  ]);
  const canonicalServer = await readFile(server);
  assertExactBytes(canonicalServer, serverBytes, "VSIX language server");
  assertExactBytes(await readFile(extension), extensionBytes, "VSIX extension host");
  const tamperedServer = Buffer.from(serverBytes);
  tamperedServer[tamperedServer.length - 1] ^= 1;
  assert.throws(() => assertExactBytes(canonicalServer, tamperedServer, "tampered VSIX language server"));
  const { stdout } = await execFileAsync(process.execPath, [server, "--resolution-implementation-identities"]);
  assert.deepEqual(JSON.parse(stdout), npmIdentities);
} finally {
  await rm(temporary, { recursive: true, force: true });
}

async function readZipEntry(file, expectedEntry) {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true }, (openError, zip) => {
      if (openError || !zip) {
        reject(openError ?? new Error("Unable to open VSIX."));
        return;
      }
      zip.readEntry();
      zip.on("entry", (entry) => {
        if (entry.fileName !== expectedEntry) {
          zip.readEntry();
          return;
        }
        zip.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) {
            reject(streamError ?? new Error(`Unable to read ${expectedEntry}.`));
            return;
          }
          const chunks = [];
          stream.on("data", (chunk) => chunks.push(chunk));
          stream.on("error", reject);
          stream.on("end", () => {
            zip.close();
            resolve(Buffer.concat(chunks));
          });
        });
      });
      zip.on("end", () => reject(new Error(`VSIX entry not found: ${expectedEntry}`)));
      zip.on("error", reject);
    });
  });
}
