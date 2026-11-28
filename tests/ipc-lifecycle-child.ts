import * as net from "node:net";
import { claimBrokerLifetime } from "../src/lifecycle/broker-lifetime";
import { lifecycleStore } from "./ipc-lifecycle-support";

const [mode, directory] = process.argv.slice(2);
if (!directory) throw new Error("fixture directory is required");

if (mode === "claim" || mode === "claim-exit") {
  const lifetime = claimBrokerLifetime({ dir: directory, store: lifecycleStore });
  if (mode === "claim-exit") process.exit(0);
  process.send?.({ event: "ready", owner: lifetime.owner });
  process.on("message", (message: unknown) => {
    if (!message || typeof message !== "object") return;
    const command = (message as { command?: unknown }).command;
    if (command === "assert" || command === "release") {
      try {
        if (command === "assert") lifetime.assertOwned();
        else lifetime.release();
        process.send?.({ command, ok: true });
      } catch (cause) {
        process.send?.({
          command,
          ok: false,
          code: (cause as NodeJS.ErrnoException).code ?? "ERROR",
        });
      }
    } else if (command === "exit") {
      process.exit(0);
    }
  });
} else if (mode === "stale-socket") {
  const server = net.createServer();
  server.listen(directory, () => {
    process.send?.({ event: "ready" });
    process.on("message", () => process.exit(0));
  });
} else {
  throw new Error(`unknown fixture mode: ${mode}`);
}
