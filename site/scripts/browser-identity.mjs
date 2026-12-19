import assert from "node:assert/strict";
import { readFile, realpath } from "node:fs/promises";
import { sha } from "./artifacts.mjs";

export async function browserIdentity(cdp, launcher) {
  const version = await cdp.send("Browser.getVersion");
  const commandLine = await cdp.send("Browser.getBrowserCommandLine");
  const executable = await realpath(commandLine.arguments[0]);
  const identity = {
    version, commandLine, launcher,
    executable, executableSha256: sha(await readFile(executable)),
  };
  assert.equal(version.product, "Chrome/159.0.8154.59", "Unapproved live browser.");
  assert.equal(identity.executableSha256, "5cece4d8ec2b7cbd8234951dfb3cc15010a31b51e24dd2710db11e22d4e9e315",
    "Unapproved actual executable; a wrapper/version string is not sufficient.");
  return identity;
}
