import fs from "node:fs/promises";
import path from "node:path";
import { inspectFromCli, isCapabilityInspectionRoute } from "./capabilities";
import { decodeExecuteRequest } from "../contracts";
import { serveStdio } from "../mcp";
import { startBrokerRuntime } from "../runtime/broker";
import { defaultQueueDirectory } from "../runtime/paths";
import { connectBroker } from "./client";
import { createLazyBrokerPort } from "./lazy-broker";
import type { SourceFence } from "../runtime/source";

const help = `Usage: fs-cli <command> [--directory PATH]

  serve                   Start the shared broker
  mcp                     Serve public MCP over stdin/stdout
  capabilities inspect    Search catalog metadata offline [--data JSON] [--json]
  execute REQUEST.json    Submit pinned Python (code, requestId, document)
  get REQUEST_ID          Read this CLI client's request
  cancel REQUEST_ID       Cancel without replaying execution
  status                  Read queue status
  pause REQUEST_ID        Pause dispatch, idempotently
  resume REQUEST_ID       Resume dispatch, idempotently

Broker commands connect to the shared broker, starting it when needed.
Capability inspection stays local without connecting to the broker.
Execution request JSON requires document.name and document.creationId.
`;

const writeCapabilityInspection = (args: readonly string[]): void => {
  const result = inspectFromCli(args);
  process.stdout.write(
    result === undefined ? help : JSON.stringify(result, null, 2) + "\n"
  );
};

const decodePublicExecuteRequest = (
  input: unknown
): ReturnType<typeof decodeExecuteRequest> => {
  if (
    typeof input === "object" &&
    input !== null &&
    Object.hasOwn(input, "typeCheckPrelude")
  )
    throw new TypeError("typeCheckPrelude is an internal admission field");
  return decodeExecuteRequest(input);
};

export const main = async (source: SourceFence) => {
  source.assert();
  const args = process.argv.slice(2);
  if (args.length === 0 || args[0] === "--help" || args[0] === "-h") {
    process.stdout.write(help);
    return;
  }
  // Parse local option values before interpreting global-looking tokens.
  if (isCapabilityInspectionRoute(args)) {
    writeCapabilityInspection(args);
    return;
  }
  let directory = defaultQueueDirectory();
  const flag = args.indexOf("--directory");
  if (flag !== -1) {
    const value = args[flag + 1];
    if (!value || value.startsWith("-"))
      throw new Error("--directory requires a path");
    directory = path.resolve(value);
    args.splice(flag, 2);
  }
  if (isCapabilityInspectionRoute(args)) {
    writeCapabilityInspection(args);
    return;
  }
  if (args.includes("--help") || args.includes("-h")) {
    process.stdout.write(help);
    return;
  }
  const [command, argument] = args;
  if (args.length > 2) throw new Error("Unexpected command arguments");
  if (command === "serve") {
    if (argument !== undefined)
      throw new Error("serve takes no positional arguments");
    const runtime = await startBrokerRuntime({
      root: path.resolve(__dirname, "../.."),
      directory,
      source,
    });
    const stop = () => {
      void runtime.close().then(
        () => {
          process.exitCode = 0;
        },
        (error: unknown) => {
          process.stderr.write(
            `${error instanceof Error ? error.message : "Broker shutdown failed"}\n`
          );
          process.exitCode = 1;
        }
      );
    };
    process.once("SIGTERM", stop);
    process.once("SIGINT", stop);
    await new Promise<void>(() => {});
    return;
  }
  if (
    !["mcp", "execute", "get", "cancel", "status", "pause", "resume"].includes(
      command ?? ""
    )
  )
    throw new Error(`Unknown command: ${command ?? ""}`);
  const needsArgument = [
    "execute",
    "get",
    "cancel",
    "pause",
    "resume",
  ].includes(command!);
  if (needsArgument !== (argument !== undefined))
    throw new Error(
      needsArgument
        ? "This command requires an argument"
        : "This command takes no argument"
    );
  // Input is validated before startup; malformed calls cannot cause SDK work.
  const request =
    command === "execute"
      ? decodePublicExecuteRequest(
          JSON.parse(await fs.readFile(argument!, "utf8")) as unknown
        )
      : undefined;
  const broker = createLazyBrokerPort(() => connectBroker(directory));
  if (command === "mcp") {
    await serveStdio(broker).closed;
    return;
  }
  const clientId = `fs-cli:${process.getuid?.() ?? "local"}`;
  let result: unknown;
  switch (command) {
    case "execute":
      result = await broker.submit(clientId, request!);
      break;
    case "get":
      result = await broker.get(clientId, argument!);
      break;
    case "cancel":
      result = await broker.cancel(clientId, argument!);
      break;
    case "status":
      result = await broker.status();
      break;
    case "pause":
      result = await broker.control("pause", argument!);
      break;
    case "resume":
      result = await broker.control("resume", argument!);
      break;
  }
  process.stdout.write(JSON.stringify(result) + "\n");
};
