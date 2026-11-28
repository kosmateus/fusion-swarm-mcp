import type {
  BrokerPort,
  BrokerSnapshot,
  ExecuteRequest,
  JobView,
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

export interface BrokerIpcClientOptions {
  rpcTimeoutMs?: number;
}

/** Typed client-side transport; it exposes no shell, path, or arbitrary RPC call. */
export type BrokerIpcClient = BrokerPort;

function fail(code: string, message: string): WireError {
  return Object.assign(new Error(message), { code });
}

function validText(value: string, label: string): void {
  if (typeof value !== "string" || !value.trim() || value.length > 256)
    throw fail("INVALID_REQUEST", `${label} must be a bounded nonempty string`);
}

function parseReply(bytes: Buffer): Reply {
  const newline = bytes.indexOf(10);
  if (newline < 1 || newline !== bytes.length - 1)
    throw fail("IPC_OUTCOME_UNKNOWN", "Broker reply was incomplete; operation outcome is unknown");
  let value: unknown;
  try {
    value = JSON.parse(bytes.subarray(0, newline).toString("utf8"));
  } catch {
    throw fail("IPC_OUTCOME_UNKNOWN", "Broker reply was invalid; operation outcome is unknown");
  }
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw fail("IPC_OUTCOME_UNKNOWN", "Broker reply was invalid; operation outcome is unknown");
  const reply = value as Partial<Reply>;
  if (reply.ok === true && "result" in reply) return reply as Reply;
  if (
    reply.ok === false &&
    reply.error !== null &&
    typeof reply.error === "object" &&
    typeof reply.error.code === "string" &&
    typeof reply.error.message === "string"
  )
    return reply as Reply;
  throw fail("IPC_OUTCOME_UNKNOWN", "Broker reply was invalid; operation outcome is unknown");
}

/**
 * Creates the public BrokerPort adapter. The host supplies client identity as
 * part of its trusted context; calls cannot select an endpoint or wire method.
 */
export function createBrokerIpcClient(
  endpoint: string,
  options: BrokerIpcClientOptions = {},
): BrokerIpcClient {
  const timeoutMs = options.rpcTimeoutMs ?? DEFAULT_RPC_TIMEOUT_MS;
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 2_147_483_647
  )
    throw fail("INVALID_TIMEOUT", "IPC RPC timeout must be a bounded positive integer");

  async function call<T>(
    clientId: string | undefined,
    method: BrokerIpcMethod,
    input?: unknown,
  ): Promise<T> {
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
      throw fail("MESSAGE_TOO_LARGE", "Broker request exceeds the supported IPC limit");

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
              : "Broker IPC connection timed out before the request was sent",
          ),
        ),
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
              "Broker reply exceeded the supported limit; operation outcome is unknown",
            ),
          );
          return;
        }
        output = Buffer.concat([output, chunk]);
      });
      socket.once("end", () => {
        if (settled) return;
        try {
          const reply = parseReply(output);
          if (reply.ok) finish(undefined, reply.result as T);
          else finish(fail(reply.error.code, reply.error.message));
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
              : `Broker IPC is unavailable (${cause.code ?? "socket error"})`,
          ),
        );
      });
    });
  }

  const client: BrokerPort = {
    submit(clientId, request) {
      return call<JobView>(clientId, "submit", request);
    },
    get(clientId, requestId) {
      validText(requestId, "requestId");
      return call<JobView>(clientId, "get", { requestId });
    },
    cancel(clientId, requestId) {
      validText(requestId, "requestId");
      return call<JobView>(clientId, "cancel", { requestId });
    },
    status() {
      return call<BrokerSnapshot>(undefined, "status");
    },
    control(action, requestId) {
      if (action !== "pause" && action !== "resume")
        throw fail("INVALID_REQUEST", "Unknown broker control action");
      validText(requestId, "requestId");
      return call<BrokerSnapshot>(undefined, "control", { action, requestId });
    },
  };
  return Object.freeze(client);
}
