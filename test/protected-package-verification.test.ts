import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { verifyPackageArchives } from "../scripts/protected-package-verification.js";

test("protected package verification compares exact independent npm and VSIX inventories", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-protected-package-"));
  try {
    const packageRoot = path.join(root, "npm", "package");
    const vsixRoot = path.join(root, "vsix");
    await mkdir(packageRoot, { recursive: true });
    await mkdir(path.join(vsixRoot, "extension"), { recursive: true });
    await writeFile(path.join(packageRoot, "package.json"), '{"name":"fixture","version":"1.0.0"}\n');
    await writeFile(path.join(packageRoot, "payload.js"), "export const value = 1;\n");
    await writeFile(path.join(vsixRoot, "extension", "payload.js"), "export const value = 1;\n");
    const npmA = path.join(root, "npm-a.tgz");
    const npmB = path.join(root, "npm-b.tgz");
    const vsixA = path.join(root, "a.vsix");
    const vsixB = path.join(root, "b.vsix");
    createTar(npmA, path.join(root, "npm"));
    execFileSync("zip", ["-q", "-r", vsixA, "."], { cwd: vsixRoot });
    await cp(npmA, npmB);
    await cp(vsixA, vsixB);
    const policy = path.join(root, "policy.json");
    await writeFile(policy, JSON.stringify({
      profile: "myelin-resolution-v2-package-inventory/1",
      npm: ["package.json", "payload.js"],
      vsix: ["extension/payload.js"],
    }));

    await verifyPackageArchives(policy, [npmA, npmB], [vsixA, vsixB]);

    await writeFile(path.join(packageRoot, "unexpected.sh"), "#!/bin/sh\nexit 1\n");
    createTar(npmB, path.join(root, "npm"));
    await assert.rejects(
      verifyPackageArchives(policy, [npmA, npmB], [vsixA, vsixB]),
      /Independent npm package reproductions differ/u,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("protected package verification rejects lifecycle scripts and archive links", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "myelin-protected-package-adversarial-"));
  try {
    const packageRoot = path.join(root, "npm", "package");
    const vsixRoot = path.join(root, "vsix");
    await mkdir(packageRoot, { recursive: true });
    await mkdir(path.join(vsixRoot, "extension"), { recursive: true });
    await writeFile(path.join(packageRoot, "package.json"),
      '{"name":"fixture","version":"1.0.0","scripts":{"postinstall":"node payload.js"}}\n');
    await writeFile(path.join(packageRoot, "payload.js"), "throw new Error('executed');\n");
    await writeFile(path.join(vsixRoot, "extension", "payload.js"), "export const value = 1;\n");
    const npmA = path.join(root, "npm-a.tgz");
    const npmB = path.join(root, "npm-b.tgz");
    const vsixA = path.join(root, "a.vsix");
    const vsixB = path.join(root, "b.vsix");
    createTar(npmA, path.join(root, "npm"));
    execFileSync("zip", ["-q", "-r", vsixA, "."], { cwd: vsixRoot });
    await cp(npmA, npmB);
    await cp(vsixA, vsixB);
    const policy = path.join(root, "policy.json");
    await writeFile(policy, JSON.stringify({
      profile: "myelin-resolution-v2-package-inventory/1",
      npm: ["package.json", "payload.js"],
      vsix: ["extension/payload.js"],
    }));
    await assert.rejects(
      verifyPackageArchives(policy, [npmA, npmB], [vsixA, vsixB]),
      /postinstall lifecycle script/u,
    );

    await writeFile(path.join(packageRoot, "package.json"), '{"name":"fixture","version":"1.0.0"}\n');
    await symlink("payload.js", path.join(packageRoot, "payload-link.js"));
    createTar(npmA, path.join(root, "npm"));
    await cp(npmA, npmB);
    await assert.rejects(
      verifyPackageArchives(policy, [npmA, npmB], [vsixA, vsixB]),
      /rejects link or special entry/u,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

function createTar(output: string, cwd: string): void {
  execFileSync("tar", ["-czf", output, "-C", cwd, "package"], {
    env: { ...process.env, COPYFILE_DISABLE: "1" },
  });
}
