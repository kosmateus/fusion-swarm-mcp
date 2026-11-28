import { readFile } from "node:fs/promises";
import path from "node:path";
import { refresh, verifyCache } from "./refresh.mts";

const main = async () => {
  const args = process.argv.slice(2);
  if (args.length === 3 && args[0] === "--pinned") {
    const value = JSON.parse(await readFile(path.resolve(args[1]), "utf8"));
    if (
      !value ||
      typeof value !== "object" ||
      typeof value.commit !== "string" ||
      typeof value.snapshot !== "string"
    )
      throw new Error("Invalid SDK API lock file");
    const manifest = await refresh(path.resolve(args[2]), value);
    console.error(
      `Refreshed Autodesk SDK definitions at ${manifest.commit}; ${manifest.apiRelease}; rights unverified`
    );
    return;
  }
  if (args.length === 2 && args[0] === "--verify") {
    const { manifest } = await verifyCache(path.resolve(args[1]));
    console.error(
      `Verified Autodesk SDK definitions at ${manifest.commit}; ${manifest.apiRelease}; rights unverified`
    );
    return;
  }
  throw new Error(
    "Usage: node --experimental-strip-types scripts/sdk/cli.mjs --pinned scripts/sdk/api-lock.json runtime/python/typing"
  );
};

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
