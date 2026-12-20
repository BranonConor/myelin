import { spawnSync } from "node:child_process";
import { access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { startServer } from "./server.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
try {
  await access(new URL("../node_modules/tsx/package.json", import.meta.url));
  for (const script of ["site:build", "build"]) {
    const result = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["run", script], { cwd: root, stdio: "inherit" });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(`${script} failed. Fix the reported build error before starting the course.`);
  }
  const port = process.env.COURSE_PORT === undefined ? 4176 : Number(process.env.COURSE_PORT);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("COURSE_PORT must be an integer from 1024 to 65535.");
  const server = await startServer({ port });
  console.log(`\nMyelin course (local only): ${server.url}\nMarketing site: ${server.origin}/myelin/\nCtrl-C stops this server. No course files are published.`);
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, async () => {
    try { await server.close(); }
    catch (error) { console.error("Unable to stop course server:", error); process.exitCode = 1; }
  });
} catch (error) {
  console.error(error.code === "ENOENT" ? "Missing local dependencies. From the repository root run npm ci, then npm run course:dev."
    : error.code === "EADDRINUSE" ? "Course port is in use. Run COURSE_PORT=4177 npm run course:dev (do not stop another session's server)."
      : error.message);
  process.exitCode = 1;
}
