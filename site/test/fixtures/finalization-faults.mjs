import { registerHooks, syncBuiltinESMExports } from "node:module";
import fs from "node:fs/promises";
import path from "node:path";

const copy = fs.cp;
fs.cp = async (source, destination, options) => {
  if (process.env.FAULT_COPY && path.basename(destination) === process.env.FAULT_COPY
      && destination.includes(`/runs/`) && destination.includes(`/${process.env.FAULT_STAGE ?? "raw"}/`)) {
    throw Object.assign(new Error("Controlled evidence copy failure"), { code: "EIO" });
  }
  return copy(source, destination, options);
};
syncBuiltinESMExports();
registerHooks({
  load(url, context, next) {
    const result = next(url, context);
    if (!url.endsWith("/site/scripts/visual-certify.mjs")) return result;
    const needle = "async function run(executable, args, cwd, options = {}) {";
    const source = String(result.source);
    if (source.split(needle).length !== 2) throw new Error("Certifier fixture anchor drift.");
    return { ...result, source: source.replace(needle, needle + `
      if (executable === "npm" && args[0] === "ci") throw new Error("Controlled dependency setup failure");
      if (process.env.FAULT_CLEANUP && executable === "git" && args[0] === "worktree" && args[1] === "remove")
        throw new Error("Controlled worktree cleanup failure");
    `) };
  },
});
