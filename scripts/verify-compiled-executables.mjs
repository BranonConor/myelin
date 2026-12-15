import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export async function verifyCompiledExecutables(root) {
  const canonicalRoot = await mkdtemp(path.join(os.tmpdir(), "myelin-compiled-identity-"));
  try {
    await execFileAsync(process.execPath, [
      path.join(root, "node_modules/typescript/bin/tsc"),
      "-p",
      path.join(root, "tsconfig.json"),
      "--outDir",
      canonicalRoot,
    ], { cwd: root });
    const files = await collectJavaScriptFiles(canonicalRoot);
    assert.ok(files.length > 0, "Canonical TypeScript build produced no executable JavaScript");
    for (const relative of files) {
      assertExactBytes(
        await readFile(path.join(canonicalRoot, relative)),
        await readFile(path.join(root, "dist", relative)),
        `npm executable ${relative}`,
      );
    }
  } finally {
    await rm(canonicalRoot, { recursive: true, force: true });
  }
}

export function assertExactBytes(expected, actual, label) {
  assert.equal(actual.length, expected.length, `${label} byte length differs from canonical build`);
  assert.ok(actual.equals(expected), `${label} bytes differ from canonical build`);
}

async function collectJavaScriptFiles(root) {
  const files = [];
  const visit = async (directory) => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) await visit(absolute);
      else if (entry.isFile() && entry.name.endsWith(".js")) {
        files.push(path.relative(root, absolute));
      }
    }
  };
  await visit(root);
  return files.sort();
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await verifyCompiledExecutables(path.resolve(import.meta.dirname, ".."));
}
