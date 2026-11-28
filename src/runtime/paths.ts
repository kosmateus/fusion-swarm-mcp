import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const defaultQueueDirectory = () =>
  path.join(
    process.env["XDG_STATE_HOME"] ?? path.join(os.homedir(), ".local/state"),
    "fusion-swarm-mcp"
  );

export const ensurePrivateDirectory = (directory: string) => {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(directory);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    fs.realpathSync(directory) !== directory ||
    stat.uid !== process.getuid?.() ||
    (stat.mode & 0o077) !== 0
  )
    throw new Error("Broker directory must be private, owned and canonical");
};
