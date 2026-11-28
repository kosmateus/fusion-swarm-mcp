import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

/** Ordinary startup owns its prerequisites; callers do not assemble SDK caches. */
export const bootstrapPython = async (root: string): Promise<void> => {
  if (fs.existsSync(path.join(root, "runtime/python/typing/current.json")))
    return;
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        "--experimental-strip-types",
        path.join(root, "scripts/sdk/cli.mjs"),
        "--pinned",
        path.join(root, "scripts/sdk/api-lock.json"),
        path.join(root, "runtime/python/typing"),
      ],
      { cwd: root, stdio: ["ignore", "ignore", "pipe"] }
    );
    let size = 0;
    const timer = setTimeout(() => child.kill(), 120_000);
    child.stderr.on("data", (chunk: Buffer) => {
      size += chunk.byteLength;
      if (size > 1024 * 1024) child.kill();
    });
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("exit", (code) => {
      clearTimeout(timer);
      if (code === 0 && size <= 1024 * 1024) resolve();
      else
        reject(
          Object.assign(new Error("Pinned Python SDK bootstrap failed"), {
            code: "PYTHON_BOOTSTRAP_FAILED",
            notStarted: true,
          })
        );
    });
  });
};
