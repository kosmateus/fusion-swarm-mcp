import type {
  BrokerSnapshot,
  BrokerPort,
  JobState,
  JobView,
  JsonValue,
  OperationPort,
  ObservedOperationPort,
  ObservedOperationView,
} from "../contracts";
import {
  decodeExecuteRequest,
  decodeOperationRequest,
  hostOperationRequestId,
} from "../contracts";
import * as net from "node:net";
import { MAX_BROKER_IPC_BYTES } from "./server";
import type { BrokerIpcRequest } from "./protocol";

const DEFAULT_RPC_TIMEOUT_MS = 30_000;

type WireError = Error & { code?: string };
type BrokerIpcMethod = BrokerIpcRequest["method"];
type Reply =
  | { readonly ok: true; readonly result: unknown }
  | {
      readonly ok: false;
      readonly error: { readonly code: string; readonly message: string };
    };

const JOB_STATES: readonly JobState[] = [
  "preparing",
  "queued",
  "running",
  "sending",
  "needs_reconciliation",
  "succeeded",
  "failed",
  "cancelled",
  "expired",
];

export interface BrokerIpcClientOptions {
  rpcTimeoutMs?: number;
}

/** Typed client-side transport; it exposes no shell, path, or arbitrary RPC call. */
export type BrokerIpcClient = BrokerPort &
  OperationPort &
  ObservedOperationPort;

const fail = (code: string, message: string): WireError =>
  Object.assign(new Error(message), { code });

const validText = (value: string, label: string): void => {
  if (typeof value !== "string" || !value.trim() || value.length > 256)
    throw fail("INVALID_REQUEST", `${label} must be a bounded nonempty string`);
};

const isRecord = (
  value: unknown,
  allowedKeys: readonly string[]
): value is Record<string, unknown> =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.keys(value).every((key) => allowedKeys.includes(key));

const isJsonValue = (value: unknown, depth = 0): value is JsonValue => {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return true;
  if (typeof value === "number") return Number.isFinite(value);
  if (depth >= 128) return false;
  if (Array.isArray(value))
    return value.every((item) => isJsonValue(item, depth + 1));
  if (typeof value !== "object") return false;
  return (
    Object.getPrototypeOf(value) === Object.prototype &&
    Object.values(value).every((item) => isJsonValue(item, depth + 1))
  );
};

const decodeJobView = (value: unknown, expectedRequestId: string): JobView => {
  if (
    !isRecord(value, [
      "id",
      "requestId",
      "state",
      "sourceHash",
      "result",
      "error",
    ]) ||
    !("id" in value) ||
    !("requestId" in value) ||
    !("state" in value) ||
    !("sourceHash" in value)
  )
    throw new TypeError("Invalid broker job view");
  const id = value["id"];
  const requestId = value["requestId"];
  const sourceHash = value["sourceHash"];
  const state = value["state"];
  if (
    typeof id !== "string" ||
    !id.trim() ||
    id.length > 256 ||
    requestId !== expectedRequestId ||
    typeof sourceHash !== "string" ||
    !sourceHash.trim() ||
    sourceHash.length > 256 ||
    typeof state !== "string" ||
    !JOB_STATES.includes(state as JobState) ||
    ("result" in value && !isJsonValue(value["result"]))
  )
    throw new TypeError("Invalid broker job view");
  if ("error" in value) {
    const issue = value["error"];
    if (
      !isRecord(issue, ["code", "message"]) ||
      typeof issue["code"] !== "string" ||
      !/^[A-Z][A-Z0-9_]{0,127}$/.test(issue["code"]) ||
      typeof issue["message"] !== "string" ||
      issue["message"].length > 2_048
    )
      throw new TypeError("Invalid broker job error");
  }
  return value as unknown as JobView;
};

const decodeBrokerSnapshot = (value: unknown): BrokerSnapshot => {
  if (
    !isRecord(value, [
      "instanceId",
      "generation",
      "paused",
      "active",
      "unresolved",
    ]) ||
    !("instanceId" in value) ||
    !("generation" in value) ||
    !("paused" in value) ||
    !("active" in value) ||
    !("unresolved" in value) ||
    typeof value["instanceId"] !== "string" ||
    !value["instanceId"].trim() ||
    value["instanceId"].length > 256 ||
    !Number.isSafeInteger(value["generation"]) ||
    Number(value["generation"]) < 0 ||
    typeof value["paused"] !== "boolean" ||
    (value["active"] !== null &&
      (typeof value["active"] !== "string" ||
        !value["active"].trim() ||
        value["active"].length > 256)) ||
    !Number.isSafeInteger(value["unresolved"]) ||
    Number(value["unresolved"]) < 0
  )
    throw new TypeError("Invalid broker snapshot");
  return value as unknown as BrokerSnapshot;
};

const decodeObservedOperationView = (value: unknown): ObservedOperationView => {
  const checkedRequestId = (value: unknown): value is string =>
    typeof value === "string" && /^cad-checked:[a-f0-9]{64}$/.test(value);
  if (
    isRecord(value, ["state", "requestId"]) &&
    value["state"] === "needs_reconciliation" &&
    checkedRequestId(value["requestId"])
  ) {
    validText(value["requestId"], "requestId");
    return {
      state: "needs_reconciliation",
      requestId: value["requestId"],
    };
  }
  if (
    isRecord(value, ["state", "job"]) &&
    (value["state"] === "pending" ||
      value["state"] === "observed" ||
      value["state"] === "finished") &&
    isRecord(value["job"], [
      "id",
      "requestId",
      "state",
      "sourceHash",
      "result",
      "error",
    ]) &&
    checkedRequestId(value["job"]["requestId"])
  )
    return {
      state: value["state"],
      job: decodeJobView(value["job"], value["job"]["requestId"]),
    };
  throw new TypeError("Invalid observed operation reply");
};

const parseReply = (bytes: Buffer): Reply => {
  const newline = bytes.indexOf(10);
  if (newline < 1 || newline !== bytes.length - 1)
    throw fail(
      "IPC_OUTCOME_UNKNOWN",
      "Broker reply was incomplete; operation outcome is unknown"
    );
  let value: unknown;
  try {
    value = JSON.parse(bytes.subarray(0, newline).toString("utf8"));
  } catch {
    throw fail(
      "IPC_OUTCOME_UNKNOWN",
      "Broker reply was invalid; operation outcome is unknown"
    );
  }
  if (!isRecord(value, ["ok", "result", "error"]))
    throw fail(
      "IPC_OUTCOME_UNKNOWN",
      "Broker reply was invalid; operation outcome is unknown"
    );
  if (value["ok"] === true && "result" in value && !("error" in value))
    return value as Reply;
  if (
    value["ok"] === false &&
    !("result" in value) &&
    isRecord(value["error"], ["code", "message"]) &&
    typeof value["error"]["code"] === "string" &&
    /^[A-Z][A-Z0-9_]{0,127}$/.test(value["error"]["code"]) &&
    typeof value["error"]["message"] === "string" &&
    value["error"]["message"].length <= 2_048
  )
    return value as Reply;
  throw fail(
    "IPC_OUTCOME_UNKNOWN",
    "Broker reply was invalid; operation outcome is unknown"
  );
};

/**
 * Creates the public BrokerPort adapter. The host supplies client identity as
 * part of its trusted context; calls cannot select an endpoint or wire method.
 */
export const createBrokerIpcClient = (
  endpoint: string,
  options: BrokerIpcClientOptions = {}
): BrokerIpcClient => {
  const timeoutMs = options.rpcTimeoutMs ?? DEFAULT_RPC_TIMEOUT_MS;
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 2_147_483_647
  )
    throw fail(
      "INVALID_TIMEOUT",
      "IPC RPC timeout must be a bounded positive integer"
    );

  const call = async <T>(
    clientId: string | undefined,
    method: BrokerIpcMethod,
    input: unknown,
    decode: (value: unknown) => T
  ): Promise<T> => {
    if (clientId !== undefined) validText(clientId, "clientId");
    const request = {
      version: 1,
      method,
      ...(clientId === undefined ? {} : { clientId }),
      ...(input === undefined ? {} : { input }),
    };
    let frame: Buffer;
    try {
      frame = Buffer.from(`${JSON.stringify(request)}\n`, "utf8");
    } catch {
      throw fail("INVALID_REQUEST", "IPC request is not JSON serializable");
    }
    if (frame.length > MAX_BROKER_IPC_BYTES)
      throw fail(
        "MESSAGE_TOO_LARGE",
        "Broker request exceeds the supported IPC limit"
      );

    return new Promise<T>((resolve, reject) => {
      const socket = net.createConnection(endpoint);
      let sent = false;
      let settled = false;
      let output = Buffer.alloc(0);
      const finish = (cause?: unknown, result?: T) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        if (cause !== undefined) reject(cause);
        else resolve(result as T);
      };
      socket.setTimeout(timeoutMs, () =>
        finish(
          fail(
            sent ? "IPC_OUTCOME_UNKNOWN" : "IPC_UNAVAILABLE",
            sent
              ? "Broker reply timed out; operation outcome is unknown and was not retried"
              : "Broker IPC connection timed out before the request was sent"
          )
        )
      );
      socket.once("connect", () => {
        sent = true;
        socket.end(frame);
      });
      socket.on("data", (chunk: Buffer) => {
        if (settled) return;
        if (output.length + chunk.length > MAX_BROKER_IPC_BYTES) {
          finish(
            fail(
              "IPC_OUTCOME_UNKNOWN",
              "Broker reply exceeded the supported limit; operation outcome is unknown"
            )
          );
          return;
        }
        output = Buffer.concat([output, chunk]);
      });
      socket.once("end", () => {
        if (settled) return;
        try {
          const reply = parseReply(output);
          if (reply.ok) {
            try {
              finish(undefined, decode(reply.result));
            } catch {
              finish(
                fail(
                  "IPC_OUTCOME_UNKNOWN",
                  "Broker reply did not match the requested contract; operation outcome is unknown"
                )
              );
            }
          } else finish(fail(reply.error.code, reply.error.message));
        } catch (cause) {
          finish(cause);
        }
      });
      socket.once("error", (cause: NodeJS.ErrnoException) => {
        finish(
          fail(
            sent ? "IPC_OUTCOME_UNKNOWN" : "IPC_UNAVAILABLE",
            sent
              ? "Broker connection ended after send; operation outcome is unknown and was not retried"
              : `Broker IPC is unavailable (${cause.code ?? "socket error"})`
          )
        );
      });
    });
  };

  const client: BrokerIpcClient = {
    advanceOperation: (clientId, request) =>
      call(
        clientId,
        "cad-advance",
        decodeOperationRequest(request),
        decodeObservedOperationView
      ),
    submitOperation: (clientId, request) => {
      const decoded = decodeOperationRequest(request);
      return call(clientId, "cad-submit", decoded, (value) =>
        decodeJobView(
          value,
          hostOperationRequestId(clientId, decoded.requestId)
        )
      );
    },
    submit: (clientId, request) => {
      const decoded = decodeExecuteRequest(request);
      return call(clientId, "submit", decoded, (value) =>
        decodeJobView(value, decoded.requestId)
      );
    },
    get: (clientId, requestId) => {
      validText(requestId, "requestId");
      return call(clientId, "get", { requestId }, (value) =>
        decodeJobView(value, requestId)
      );
    },
    cancel: (clientId, requestId) => {
      validText(requestId, "requestId");
      return call(clientId, "cancel", { requestId }, (value) =>
        decodeJobView(value, requestId)
      );
    },
    status: () => call(undefined, "status", undefined, decodeBrokerSnapshot),
    control: (action, requestId) => {
      if (action !== "pause" && action !== "resume")
        throw fail("INVALID_REQUEST", "Unknown broker control action");
      validText(requestId, "requestId");
      return call(
        undefined,
        "control",
        { action, requestId },
        decodeBrokerSnapshot
      );
    },
  };
  return Object.freeze(client);
};
