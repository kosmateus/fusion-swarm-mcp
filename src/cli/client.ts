import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createBrokerIpcClient, resolveBrokerIpcEndpoint } from "../ipc";
import { ensurePrivateDirectory } from "../runtime/paths";
import { createCallerIpcCapture } from "../runtime/wire-capture";

/** Retries only the read-only readiness probe. It never retries submit/cancel. */
export const connectBroker = async (directory: string) => {
  const endpoint = resolveBrokerIpcEndpoint(directory);
  const captureRequestFrame = createCallerIpcCapture(
    process.env["FS_CLI_TEST_WIRE_DIRECTORY"]
  );
  const client = (rpcTimeoutMs?: number) =>
    createBrokerIpcClient(endpoint, {
      ...(rpcTimeoutMs === undefined ? {} : { rpcTimeoutMs }),
      ...(captureRequestFrame === undefined ? {} : { captureRequestFrame }),
    });
  const probe = client(500);
  try {
    await probe.status();
    return client();
  } catch (error) {
    // Startup races are resolved by the daemon's exact PID/birth owner lock.
    if (process.env["FS_CLI_NO_AUTOSTART"] === "1")
      throw new Error("Existing broker is unavailable; refusing to autostart", {
        cause: error,
      });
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
      return client();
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
