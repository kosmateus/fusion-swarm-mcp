import * as fs from "node:fs";
import * as net from "node:net";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { decodeBrokerIpcRequest } from "./protocol";
import type { BrokerIpcRequest } from "./protocol";

export const MAX_BROKER_IPC_BYTES = 16 * 1024 * 1024;
export const MAX_BROKER_IPC_CONNECTIONS = 64;
const DEFAULT_SOCKET_TIMEOUT_MS = 30_000;

type CodedError = Error & { code?: string };
type Reply =
  | { readonly ok: true; readonly result: unknown }
  | {
      readonly ok: false;
      readonly error: { readonly code: string; readonly message: string };
    };

export interface BrokerIpcServerOptions {
  /** The caller must still own the broker lock before any endpoint mutation. */
  assertOwner(): void;
  socketTimeoutMs?: number;
}

export interface BrokerIpcServer {
  onError(listener: (error: Error) => void): void;
  close(): Promise<void>;
}

function error(code: string, message: string): CodedError {
  return Object.assign(new Error(message), { code });
}

function errorCode(value: unknown): string | undefined {
  if (value === null || typeof value !== "object") return undefined;
  const code = (value as { code?: unknown }).code;
  return typeof code === "string" && /^[A-Z][A-Z0-9_]{0,127}$/.test(code)
    ? code
    : undefined;
}

function sameFile(file: string, expected: fs.Stats): boolean {
  try {
    const current = fs.lstatSync(file);
    return (
      current.isSocket() &&
      current.dev === expected.dev &&
      current.ino === expected.ino
    );
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw cause;
  }
}

interface EndpointClosePlan {
  readonly preservePath?: string;
  readonly failure?: unknown;
}

function detachEndpoint(
  endpoint: string,
  expected: fs.Stats | undefined,
  assertOwner: () => void,
): EndpointClosePlan {
  let ownerError: unknown;
  try {
    assertOwner();
  } catch (cause) {
    ownerError = cause;
  }

  try {
    fs.lstatSync(endpoint);
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause;
    return {
      failure:
        ownerError ??
        error("IPC_ENDPOINT_CHANGED", "Broker endpoint changed during shutdown"),
    };
  }

  const preservePath = `${endpoint}.${randomUUID()}.preserve`;
  fs.renameSync(endpoint, preservePath);
  const moved = fs.lstatSync(preservePath);
  const ownedEndpoint =
    expected !== undefined &&
    moved.isSocket() &&
    moved.dev === expected.dev &&
    moved.ino === expected.ino;
  if (!ownerError && ownedEndpoint) {
    try {
      assertOwner();
    } catch (cause) {
      return { preservePath, failure: cause };
    }
    fs.unlinkSync(preservePath);
    return {};
  }
  return {
    preservePath,
    failure:
      ownerError ??
      error("IPC_ENDPOINT_CHANGED", "Broker endpoint changed during shutdown"),
  };
}

function restoreEndpoint(endpoint: string, preservePath: string): void {
  try {
    fs.lstatSync(endpoint);
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") {
      fs.renameSync(preservePath, endpoint);
      return;
    }
    throw cause;
  }
  throw error(
    "IPC_ENDPOINT_CHANGED",
    "Cannot restore the preserved broker endpoint without replacing another file",
  );
}

async function closeServer(
  server: net.Server,
  endpoint: string,
  expected: fs.Stats | undefined,
  assertOwner: () => void,
): Promise<void> {
  const plan = detachEndpoint(endpoint, expected, assertOwner);
  let closeError: Error | undefined;
  await new Promise<void>((resolve) => {
    server.close((cause) => {
      closeError = cause;
      resolve();
    });
  });
  let restoreError: unknown;
  if (plan.preservePath) {
    try {
      restoreEndpoint(endpoint, plan.preservePath);
    } catch (cause) {
      restoreError = cause;
    }
  }
  if (closeError) throw closeError;
  if (restoreError !== undefined) throw restoreError;
  if (plan.failure !== undefined) throw plan.failure;
}

/** A socket path without our broker lock is never ours to remove. */
async function removeStaleEndpoint(
  endpoint: string,
  assertOwner: () => void,
): Promise<void> {
  let original: fs.Stats;
  try {
    original = fs.lstatSync(endpoint);
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return;
    throw cause;
  }
  if (!original.isSocket())
    throw error("IPC_ENDPOINT_CHANGED", "Broker endpoint is not a Unix socket");

  const listening = await new Promise<boolean>((resolve, reject) => {
    const probe = net.createConnection(endpoint);
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      callback();
    };
    probe.setTimeout(1_000, () => {
      probe.destroy();
      finish(() => reject(error("IPC_PROBE_TIMEOUT", "Could not determine endpoint state")));
    });
    probe.once("connect", () => {
      probe.destroy();
      finish(() => resolve(true));
    });
    probe.once("error", (cause: NodeJS.ErrnoException) => {
      if (cause.code === "ECONNREFUSED" || cause.code === "ENOENT")
        finish(() => resolve(false));
      else finish(() => reject(cause));
    });
  });
  if (listening)
    throw error("EADDRINUSE", "Broker endpoint is already listening");

  assertOwner();
  if (!sameFile(endpoint, original))
    throw error("IPC_ENDPOINT_CHANGED", "Broker endpoint changed during startup");
  fs.unlinkSync(endpoint);
}

function encodeReply(reply: Reply): string {
  let encoded = JSON.stringify(reply);
  if (Buffer.byteLength(encoded, "utf8") > MAX_BROKER_IPC_BYTES) {
    encoded = JSON.stringify({
      ok: false,
      error: {
        code: "RESPONSE_TOO_LARGE",
        message: "Response exceeds 16 MiB; use output file metadata",
      },
    });
  }
  return `${encoded}\n`;
}

/**
 * A bounded one-request-per-connection JSON transport. Dispatch is injected by
 * the broker composition; disconnecting a peer never cancels accepted work.
 */
export async function listenBrokerIpc(
  endpoint: string,
  handle: (message: BrokerIpcRequest) => Promise<unknown>,
  options: BrokerIpcServerOptions,
): Promise<BrokerIpcServer> {
  if (process.platform === "win32")
    throw error("UNSUPPORTED_HOST", "Broker IPC currently requires Unix sockets");
  if (Buffer.byteLength(endpoint, "utf8") > 103)
    throw error("IPC_ENDPOINT_TOO_LONG", "Broker Unix socket path exceeds 103 bytes");
  if (
    !Number.isSafeInteger(options.socketTimeoutMs ?? DEFAULT_SOCKET_TIMEOUT_MS) ||
    (options.socketTimeoutMs ?? DEFAULT_SOCKET_TIMEOUT_MS) < 1 ||
    (options.socketTimeoutMs ?? DEFAULT_SOCKET_TIMEOUT_MS) > 2_147_483_647
  )
    throw error("INVALID_TIMEOUT", "IPC socket timeout must be a bounded positive integer");

  options.assertOwner();
  await removeStaleEndpoint(endpoint, options.assertOwner);
  options.assertOwner();

  const sockets = new Set<net.Socket>();
  const pendingReplies = new Set<net.Socket>();
  let closing: Promise<void> | undefined;
  const server = net.createServer((socket) => {
    if (closing || sockets.size >= MAX_BROKER_IPC_CONNECTIONS) {
      socket.destroy();
      return;
    }
    try {
      options.assertOwner();
    } catch {
      socket.destroy();
      return;
    }
    sockets.add(socket);
    socket.on("close", () => {
      sockets.delete(socket);
      pendingReplies.delete(socket);
    });
    socket.on("error", () => {
      // Socket errors are reported by the server only when they affect listen().
    });
    socket.setTimeout(options.socketTimeoutMs ?? DEFAULT_SOCKET_TIMEOUT_MS, () =>
      socket.destroy(),
    );

    let input = Buffer.alloc(0);
    let consumed = false;
    const respond = (reply: Reply): void => {
      if (socket.destroyed) return;
      try {
        socket.end(encodeReply(reply));
      } catch {
        socket.destroy();
      } finally {
        pendingReplies.delete(socket);
      }
    };

    socket.on("data", (chunk) => {
      if (closing || consumed) return;
      if (input.length + chunk.length > MAX_BROKER_IPC_BYTES) {
        consumed = true;
        respond({
          ok: false,
          error: {
            code: "MESSAGE_TOO_LARGE",
            message: "Broker request exceeds the supported IPC limit",
          },
        });
        return;
      }
      input = Buffer.concat([input, chunk]);
      const newline = input.indexOf(10);
      if (newline < 0) return;
      consumed = true;
      socket.setTimeout(0);
      let json: unknown;
      try {
        json = JSON.parse(input.subarray(0, newline).toString("utf8")) as unknown;
      } catch {
        respond({
          ok: false,
          error: { code: "INVALID_JSON", message: "Invalid JSON request" },
        });
        return;
      }
      let message: BrokerIpcRequest;
      try {
        message = decodeBrokerIpcRequest(json);
      } catch {
        respond({
          ok: false,
          error: { code: "INVALID_REQUEST", message: "Invalid typed broker IPC request" },
        });
        return;
      }
      pendingReplies.add(socket);

      // Once accepted, dispatch owns the operation even if the peer disconnects.
      void Promise.resolve()
        .then(() => {
          options.assertOwner();
          return handle(message);
        })
        .then(
          (result) => respond({ ok: true, result }),
          (cause: unknown) =>
            respond({
              ok: false,
              error: {
                code: errorCode(cause) ?? "BROKER_ERROR",
                message: "Broker operation failed",
              },
            }),
        )
        .catch(() => socket.destroy());
    });
  });
  server.on("error", () => {
    // Startup failures are rejected below; runtime errors are forwarded on demand.
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (cause: Error) => {
      server.off("listening", onListening);
      reject(cause);
    };
    const onListening = () => {
      server.off("error", onError);
      resolve();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(endpoint);
  });

  let endpointIdentity: fs.Stats;
  let boundEndpoint: fs.Stats | undefined;
  try {
    options.assertOwner();
    boundEndpoint = fs.lstatSync(endpoint);
    if (!boundEndpoint.isSocket())
      throw error("IPC_ENDPOINT_CHANGED", "Bound broker endpoint is not a Unix socket");
    fs.chmodSync(endpoint, 0o600);
    if (!sameFile(endpoint, boundEndpoint))
      throw error("IPC_ENDPOINT_CHANGED", "Broker endpoint changed while setting permissions");
    options.assertOwner();
    endpointIdentity = boundEndpoint;
  } catch (cause) {
    try {
      await closeServer(server, endpoint, boundEndpoint, options.assertOwner);
    } catch {
      // Keep the startup failure; the endpoint is preserved if ownership was lost.
    }
    throw cause;
  }

  return {
    onError(listener) {
      server.on("error", listener);
    },
    close() {
      if (closing) return closing;
      closing = new Promise<void>((resolve, reject) => {
        for (const socket of sockets)
          if (!pendingReplies.has(socket)) socket.destroySoon();
        void closeServer(server, endpoint, endpointIdentity, options.assertOwner).then(
          resolve,
          reject,
        );
      });
      return closing;
    },
  };
}

/** Resolve and validate an endpoint path supplied by trusted local composition. */
export function resolveBrokerIpcEndpoint(directory: string): string {
  const endpoint = path.join(path.resolve(directory), "broker.sock");
  if (Buffer.byteLength(endpoint, "utf8") > 103)
    throw error("IPC_ENDPOINT_TOO_LONG", "Broker Unix socket path exceeds 103 bytes");
  return endpoint;
}
