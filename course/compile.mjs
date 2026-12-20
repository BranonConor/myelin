import { fork } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

export const sourceHash = (source) => createHash("sha256").update(source).digest("hex");
export const limits = { sourceBytes: 24_000, lines: 450, timeoutMs: 12_000, concurrency: 2 };
const worker = fileURLToPath(new URL("./worker.mjs", import.meta.url));
let active = 0;

export function sourceProblem(source) {
  if (typeof source !== "string" || !source.trim()) return "Provide nonempty Myelin source.";
  if (Buffer.byteLength(source) > limits.sourceBytes || source.split("\n").length > limits.lines) {
    return "Keep this exercise below 24 KB and 450 lines.";
  }
  if (source.includes("\0")) return "Source cannot contain null characters.";
}

export async function compile(source, { timeoutMs = limits.timeoutMs } = {}) {
  const problem = sourceProblem(source);
  if (problem) throw Object.assign(new Error(problem), { status: 400 });
  if (active >= limits.concurrency) throw Object.assign(new Error("Two builds are already running. Wait a moment and Run again."), { status: 429 });
  active++;
  let directory;
  try {
    directory = await mkdtemp(path.join(tmpdir(), "myelin-course-"));
    const result = await new Promise((resolve, reject) => {
      const child = fork(worker, [directory], {
        execArgv: ["--max-old-space-size=192", "--import", import.meta.resolve("tsx")],
        cwd: fileURLToPath(new URL("../", import.meta.url)),
        stdio: ["ignore", "ignore", "pipe", "ipc"],
        env: { PATH: process.env.PATH, SYSTEMROOT: process.env.SYSTEMROOT, TMPDIR: tmpdir() },
      });
      let received;
      let failure;
      let stderr = "";
      child.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-2_000); });
      child.once("error", (error) => { failure = error; });
      child.once("message", (message) => { received = message; });
      const timer = setTimeout(() => {
        failure = new Error("Build exceeded 12 seconds. Simplify the source and Run again.");
        child.kill("SIGKILL");
      }, timeoutMs);
      child.once("close", (code) => {
        clearTimeout(timer);
        if (failure) reject(failure);
        else if (code !== 0 || !received) {
          console.error(`Course compiler exited (${code}): ${stderr}`);
          reject(new Error("Compiler process failed. Check the local server terminal, simplify the source, and retry."));
        } else resolve(received);
      });
      child.send({ source }, (error) => {
        if (error) { failure = error; child.kill("SIGKILL"); }
      });
    });
    return { ...result, sourceHash: sourceHash(source) };
  } finally {
    try {
      if (directory) await rm(directory, { recursive: true, force: true });
    } finally { active--; }
  }
}
