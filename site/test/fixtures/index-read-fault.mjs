import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
const read = fs.readFile;
fs.readFile = async (file, ...args) => {
  if (String(file).endsWith("/current-run.json")) {
    throw Object.assign(new Error("Controlled unreadable index EIO"), { code: "EIO" });
  }
  return read(file, ...args);
};
syncBuiltinESMExports();
