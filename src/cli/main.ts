import fs from "node:fs/promises";
import path from "node:path";
import {
  capabilityProbeFromCli,
  inspectFromCli,
  isCapabilityInspectionRoute,
  isCapabilityProbeRoute,
} from "./capabilities";
import { capabilityInventory } from "../catalog/inventory";
import { executeCapabilityProbe } from "../catalog/capability-probe";
import { createBrokerSdkProbePort } from "../cad/capability-probe";
import {
  decodeCoordinatorRequest,
  decodeApplicationDocumentsDiscoveryInput,
  decodeExecuteRequest,
  decodeOperationRequest,
  type OperationPort,
} from "../contracts";
import { createPackagedCadRuntime } from "../cad/compiler";
import { serveStdio } from "../mcp";
import {
  createCoordinatorPort,
  createLocalCoordinatorPort,
} from "../composition/coordinators";
import { startBrokerRuntime } from "../runtime/broker";
import { defaultQueueDirectory } from "../runtime/paths";
import { connectBroker } from "./client";
import { createLazyBrokerPort } from "./lazy-broker";
import type { SourceFence } from "../runtime/source";

const help = `Usage: fs-cli <command> [--directory PATH]

  serve [--start-paused]  Start the shared broker, optionally holding dispatch
  mcp                     Serve public MCP over stdin/stdout
  capabilities inspect    Search catalog metadata offline [--data JSON] [--json]
  coordinator OPERATION --input JSON
                           Run a registered coordinator through the shared entrypoint
  coordinator batch.summary --input JSON [--json]
                           Read local history (TEXT by default)
  capabilities probe     Request one read-only Fusion SDK capability probe through the broker
  execute REQUEST.json    Submit pinned Python (code, requestId, document)
  cad REQUEST.json        Submit operation/data for host-side CAD compilation
  cad-file REQUEST.json   Compile a local Python file against registered helpers and operations
  get REQUEST_ID          Read this CLI client's request
  discover-open-documents REQUEST_ID
                           Read open Fusion document identities through the shared queue
  cancel REQUEST_ID       Cancel without replaying execution
  status                  Read queue status
  pause REQUEST_ID        Pause dispatch, idempotently
  resume REQUEST_ID       Resume dispatch, idempotently

Broker commands connect to the shared broker, starting it when needed.
Capability inspection stays local without connecting to the broker.
Capability probe submits one read-only SDK observation through the broker.
Execution request JSON requires document.name and an exact creationId or fileId.
`;

const writeCoordinatorResult = (result: unknown): void =>
  void process.stdout.write(JSON.stringify(result, null, 2) + "\n");

const formatBatchSummaryText = (report: unknown): string => {
  const summary =
    report !== null && typeof report === "object" && !Array.isArray(report)
      ? (report as Record<string, unknown>)
      : {};
  const text = (value: unknown): string => JSON.stringify(value ?? null);
  const steps = (summary["steps"] || []) as Record<string, unknown>[];
  return (
    [
      "Historical reported outcome; not current model validation (modelValidated=false).",
      `status=${String(summary["status"] || (summary["success"] ? "input-validated-only" : "failed"))} runId=${text(summary["runId"])} reportPath=${text(summary["reportPath"])}`,
      ...(summary["error"] ? [`error=${text(summary["error"])}`] : []),
      ...steps.map(
        (step) =>
          `step=${String(step["step"])} id=${text(step["id"])} status=${String(step["status"])}${step["result"] ? ` result=${text(step["result"])}` : ""}${step["error"] ? ` error=${text(step["error"])}` : ""}`
      ),
    ].join("\n") + "\n"
  );
};

const writeCapabilityInspection = async (args: readonly string[]) => {
  const result = await inspectFromCli(args, createLocalCoordinatorPort());
  if (result === undefined) process.stdout.write(help);
  else writeCoordinatorResult(result);
};

const coordinatorRequestFromCli = (args: readonly string[]) => {
  const operationId = args[1];
  if (!operationId) throw new Error("coordinator requires an operation id");
  let input: unknown;
  let hasInput = false;
  let json = false;
  for (let index = 2; index < args.length; index++) {
    const flag = args[index];
    if (flag === "--json" && operationId === "batch.summary") {
      if (json) throw new Error("Duplicate flag: --json");
      json = true;
      continue;
    }
    if (flag !== "--input")
      throw new Error("Unknown coordinator flag: " + flag);
    if (hasInput) throw new Error("Duplicate flag: --input");
    const raw = args[++index];
    if (raw === undefined) throw new Error("Missing value for --input");
    input = JSON.parse(raw) as unknown;
    hasInput = true;
  }
  if (!hasInput) throw new Error("coordinator requires --input JSON");
  return {
    request: decodeCoordinatorRequest({ operationId, input }),
    outputFormat: operationId === "batch.summary" && !json ? "text" : "json",
  } as const;
};

const cadFileRequestFromCli = (input: unknown) => {
  if (input === null || typeof input !== "object" || Array.isArray(input))
    throw new TypeError("Invalid CAD file request");
  const value = input as Record<string, unknown>;
  const keys = ["requestId", "sourceFile", "document", "timeoutMs"];
  if (
    Object.keys(value).some((key) => !keys.includes(key)) ||
    typeof value["sourceFile"] !== "string" ||
    !value["sourceFile"].trim()
  )
    throw new TypeError("Invalid CAD file request");
  const decoded = decodeExecuteRequest({
    requestId: value["requestId"],
    code: "pass\n",
    document: value["document"],
    ...(value["timeoutMs"] === undefined
      ? {}
      : { timeoutMs: value["timeoutMs"] }),
  });
  return {
    requestId: decoded.requestId,
    sourceFile: value["sourceFile"],
    document: decoded.document,
    ...(decoded.timeoutMs === undefined
      ? {}
      : { timeoutMs: decoded.timeoutMs }),
  };
};

const writeCapabilityProbe = async (
  args: readonly string[],
  configuredDirectory = defaultQueueDirectory()
): Promise<void> => {
  const parsed = capabilityProbeFromCli(args);
  if (!parsed) {
    process.stdout.write(help);
    return;
  }
  const directory =
    parsed.directory === undefined
      ? configuredDirectory
      : path.resolve(parsed.directory);
  const broker = createLazyBrokerPort(() => connectBroker(directory));
  const clientId = `fs-cli:${process.getuid?.() ?? "local"}`;
  const result = await executeCapabilityProbe(
    capabilityInventory,
    parsed.invocation,
    (target) => createBrokerSdkProbePort(broker, clientId, target)
  );
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  process.exitCode = result.success ? 0 : 1;
};

export const main = async (source: SourceFence) => {
  source.assert();
  const args = process.argv.slice(2);
  if (args.length === 0 || args[0] === "--help" || args[0] === "-h") {
    process.stdout.write(help);
    return;
  }
  // Parse local option values before interpreting global-looking tokens.
  if (isCapabilityProbeRoute(args)) {
    await writeCapabilityProbe(args);
    return;
  }
  if (isCapabilityInspectionRoute(args)) {
    await writeCapabilityInspection(args);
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
    await writeCapabilityInspection(args);
    return;
  }
  if (isCapabilityProbeRoute(args)) {
    await writeCapabilityProbe(args, directory);
    return;
  }
  const startPausedCount = args.filter(
    (argument) => argument === "--start-paused"
  ).length;
  if (startPausedCount > 1) throw new Error("Duplicate flag: --start-paused");
  const startPaused = startPausedCount === 1;
  if (startPaused) args.splice(args.indexOf("--start-paused"), 1);
  if (args.includes("--help") || args.includes("-h")) {
    process.stdout.write(help);
    return;
  }
  const [command, argument] = args;
  if (startPaused && command !== "serve")
    throw new Error("--start-paused is only supported by serve");
  const coordinatorRequest =
    command === "coordinator" ? coordinatorRequestFromCli(args) : undefined;
  if (command !== "coordinator" && args.length > 2)
    throw new Error("Unexpected command arguments");
  if (command === "serve") {
    if (argument !== undefined)
      throw new Error("serve takes no positional arguments");
    const runtime = await startBrokerRuntime({
      root: path.resolve(__dirname, "../.."),
      directory,
      source,
      startPaused,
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
    ![
      "mcp",
      "execute",
      "cad",
      "cad-file",
      "discover-open-documents",
      "get",
      "cancel",
      "status",
      "pause",
      "resume",
      "coordinator",
    ].includes(command ?? "")
  )
    throw new Error(`Unknown command: ${command ?? ""}`);
  const needsArgument = [
    "execute",
    "cad",
    "cad-file",
    "discover-open-documents",
    "get",
    "cancel",
    "pause",
    "resume",
  ].includes(command!);
  if (command !== "coordinator" && needsArgument !== (argument !== undefined))
    throw new Error(
      needsArgument
        ? "This command requires an argument"
        : "This command takes no argument"
    );
  // Input is validated before startup; malformed calls cannot cause SDK work.
  const request =
    command === "execute"
      ? decodeExecuteRequest(
          JSON.parse(await fs.readFile(argument!, "utf8")) as unknown
        )
      : undefined;
  const cadFileInput =
    command === "cad-file"
      ? cadFileRequestFromCli(
          JSON.parse(await fs.readFile(argument!, "utf8")) as unknown
        )
      : undefined;
  const cadFileSource =
    cadFileInput === undefined
      ? undefined
      : await fs.readFile(path.resolve(cadFileInput.sourceFile), "utf8");
  const operation =
    command === "cad"
      ? decodeOperationRequest(
          JSON.parse(await fs.readFile(argument!, "utf8")) as unknown
        )
      : undefined;
  const discoveryRequest =
    command === "discover-open-documents"
      ? decodeApplicationDocumentsDiscoveryInput({ requestId: argument })
      : undefined;
  let connection: ReturnType<typeof connectBroker> | undefined;
  const connect = () => (connection ??= connectBroker(directory));
  const broker = createLazyBrokerPort(connect);
  const operations: OperationPort = {
    submitOperation: async (clientId, input) =>
      (await connect()).submitOperation(clientId, input),
  };
  if (command === "mcp") {
    await serveStdio(broker, {
      operations,
      createCoordinatorPort: (clientId) =>
        createCoordinatorPort({
          broker,
          clientId,
          sourceRoot: path.resolve(__dirname, "../.."),
        }),
      createCapabilityProbePort: (probeClientId, invocation) =>
        createBrokerSdkProbePort(broker, probeClientId, invocation),
    }).closed;
    return;
  }
  const clientId = `fs-cli:${process.getuid?.() ?? "local"}`;
  const coordinators =
    command === "coordinator"
      ? createCoordinatorPort({
          broker,
          clientId,
          sourceRoot: path.resolve(__dirname, "../.."),
        })
      : undefined;
  let result: unknown;
  let coordinatorOutput: string | undefined;
  switch (command) {
    case "cad":
      result = await operations.submitOperation(clientId, operation!);
      break;
    case "cad-file": {
      const sourceRoot = path.resolve(__dirname, "../..");
      const runtime = createPackagedCadRuntime();
      const prepared = runtime.prepareScript({
        source: cadFileSource!,
        filename: path.resolve(cadFileInput!.sourceFile),
        document: cadFileInput!.document,
        requestId: cadFileInput!.requestId,
        ...(cadFileInput!.timeoutMs === undefined
          ? {}
          : { timeoutMs: cadFileInput!.timeoutMs }),
      });
      if (prepared.typeCheckPrelude !== undefined)
        throw new Error(
          "This CAD file requires host-side compilation and admission."
        );
      source.assert();
      if (source.root !== sourceRoot)
        throw new Error("CAD file compiler belongs to another source root");
      result = await broker.submit(clientId, prepared.request);
      break;
    }
    case "coordinator": {
      const summary = await coordinators!.execute(coordinatorRequest!.request);
      result = summary;
      if (coordinatorRequest!.request.operationId === "batch.summary") {
        coordinatorOutput =
          coordinatorRequest!.outputFormat === "json"
            ? JSON.stringify(summary) + "\n"
            : formatBatchSummaryText(summary);
        if (
          summary !== null &&
          typeof summary === "object" &&
          !Array.isArray(summary) &&
          "success" in summary &&
          summary["success"] === false
        )
          process.exitCode = 1;
      }
      break;
    }
    case "execute":
      result = await broker.submit(clientId, request!);
      break;
    case "discover-open-documents":
      result = await broker.discoverOpenDocuments(
        clientId,
        discoveryRequest!.requestId
      );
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
  process.stdout.write(coordinatorOutput ?? JSON.stringify(result) + "\n");
};
