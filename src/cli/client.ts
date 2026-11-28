import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createBrokerIpcClient, resolveBrokerIpcEndpoint } from "../ipc";
import { ensurePrivateDirectory } from "../runtime/paths";

/** Retries only the read-only readiness probe. It never retries submit/cancel. */
export const connectBroker = async (directory: string) => {
  const endpoint = resolveBrokerIpcEndpoint(directory);
  const probe = createBrokerIpcClient(endpoint, { rpcTimeoutMs: 500 });
  try {
    await probe.status();
    return createBrokerIpcClient(endpoint);
  } catch {
    // Startup races are resolved by the daemon's exact PID/birth owner lock.
  }
  ensurePrivateDirectory(directory);
  const log = fs.openSync(
    path.join(directory, "daemon.log"),
    fs.constants.O_WRONLY |
      fs.constants.O_APPEND |
      fs.constants.O_CREAT |
      fs.constants.O_NOFOLLOW,
    0o600
  );
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(
      process.execPath,
      [path.join(__dirname, "index.js"), "serve", "--directory", directory],
      { detached: true, stdio: ["ignore", "ignore", log] }
    );
  } finally {
    fs.closeSync(log);
  }
  let launchError: Error | undefined;
  let exited = false;
  child.once("error", (error) => {
    launchError = error;
  });
  child.once("exit", () => {
    exited = true;
  });
  child.unref();
  const deadline = performance.now() + 120_000;
  while (performance.now() < deadline) {
    if (launchError) throw launchError;
    try {
      await probe.status();
      return createBrokerIpcClient(endpoint);
    } catch {
      if (exited && !fs.existsSync(path.join(directory, "broker.lock")))
        throw new Error(
          `Broker startup failed; inspect ${path.join(directory, "daemon.log")}`
        );
      await delay(100);
    }
  }
  throw new Error(
    `Broker did not become ready; inspect ${path.join(directory, "daemon.log")}`
  );
};
