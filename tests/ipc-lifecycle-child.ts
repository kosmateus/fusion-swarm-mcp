import * as path from "node:path";
import { listenBrokerIpc } from "../src/ipc/server";
import { claimBrokerLifetime } from "../src/lifecycle/broker-lifetime";
import { lifecycleStore } from "./ipc-lifecycle-support";

const [mode, directory] = process.argv.slice(2);
if (!directory) throw new Error("fixture directory is required");

if (mode === "claim" || mode === "claim-exit") {
  const lifetime = claimBrokerLifetime({
    dir: directory,
    store: lifecycleStore,
  });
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
} else if (mode === "claim-wait") {
  process.send?.({ event: "ready" });
  process.on("message", (message: unknown) => {
    if (!message || typeof message !== "object") return;
    const command = (message as { command?: unknown }).command;
    if (command === "claim") {
      try {
        const lifetime = claimBrokerLifetime({
          dir: directory,
          store: lifecycleStore,
        });
        process.send?.({ command, ok: true, owner: lifetime.owner });
        process.on("message", (next: unknown) => {
          if (!next || typeof next !== "object") return;
          if ((next as { command?: unknown }).command === "assert") {
            try {
              lifetime.assertOwned();
              process.send?.({ command: "assert", ok: true });
            } catch (cause) {
              process.send?.({
                command: "assert",
                ok: false,
                code: (cause as NodeJS.ErrnoException).code ?? "ERROR",
              });
            }
          } else if ((next as { command?: unknown }).command === "release") {
            try {
              lifetime.release();
              process.send?.({ command: "release", ok: true });
            } catch (cause) {
              process.send?.({
                command: "release",
                ok: false,
                code: (cause as NodeJS.ErrnoException).code ?? "ERROR",
              });
            }
          } else if ((next as { command?: unknown }).command === "exit") {
            process.exit(0);
          }
        });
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
} else if (mode === "claim-crash-recovery") {
  const crashStore = Object.freeze({
    ...lifecycleStore,
    durable: (file: string, value: object, exclusive: true): void => {
      lifecycleStore.durable(file, value, exclusive);
      if (path.basename(file).startsWith("broker-recovery-")) process.exit(73);
    },
  });
  claimBrokerLifetime({ dir: directory, store: crashStore });
  throw new Error("crash fixture did not exit during recovery");
} else if (mode === "stale-socket") {
  const lifetime = claimBrokerLifetime({
    dir: directory,
    store: lifecycleStore,
  });
  const endpoint = path.join(directory, "broker.sock");
  void listenBrokerIpc(endpoint, async () => undefined, {
    assertOwner: lifetime.assertOwned,
  }).then(() => {
    process.send?.({ event: "ready" });
    process.on("message", () => process.exit(0));
  });
} else {
  throw new Error(`unknown fixture mode: ${mode}`);
}
