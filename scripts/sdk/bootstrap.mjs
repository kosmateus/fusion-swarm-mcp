import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);
const require = createRequire(import.meta.url);

const main = async () => {
  const packagePath = require.resolve("basedpyright/package.json", {
    paths: [root],
  });
  const packageJson = JSON.parse(await readFile(packagePath, "utf8"));
  if (packageJson.version !== "1.40.2") {
    throw new Error(
      `Expected basedpyright@1.40.2, found ${String(packageJson.version)}`
    );
  }

  for (const args of [
    ["--pinned", "scripts/sdk/api-lock.json", "runtime/python/typing"],
    ["--verify", "runtime/python/typing"],
  ]) {
    const result = spawnSync(
      process.execPath,
      ["--experimental-strip-types", "scripts/sdk/cli.mjs", ...args],
      { cwd: root, stdio: "inherit" }
    );
    if (result.error) throw result.error;
    if (result.status !== 0)
      throw new Error(
        `SDK definitions command failed with status ${result.status}`
      );
  }
};

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
