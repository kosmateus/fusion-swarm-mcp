import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { createHash, randomUUID } from "node:crypto";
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

const error = (code: string, message: string): CodedError =>
  Object.assign(new Error(message), { code });

const errorCode = (value: unknown): string | undefined => {
  if (value === null || typeof value !== "object") return undefined;
  const code = (value as { code?: unknown }).code;
  return typeof code === "string" && /^[A-Z][A-Z0-9_]{0,127}$/.test(code)
    ? code
    : undefined;
};

const sameSocket = (file: string, expected: fs.Stats): boolean => {
  try {
    const current = fs.lstatSync(file);
    return (
      current.isSocket() &&
      !current.isSymbolicLink() &&
      current.dev === expected.dev &&
      current.ino === expected.ino
    );
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw cause;
  }
};

const sameEndpointLink = (
  endpoint: string,
  expected: fs.Stats,
  socketPath: string
): boolean => {
  try {
    const current = fs.lstatSync(endpoint);
    return (
      current.isSymbolicLink() &&
      current.dev === expected.dev &&
      current.ino === expected.ino &&
      fs.readlinkSync(endpoint) === socketPath
    );
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw cause;
  }
};

const endpointKey = (endpoint: string): string =>
  createHash("sha256")
    .update(`${process.getuid?.() ?? process.pid}\0${endpoint}`)
    .digest("hex")
    .slice(0, 16);

const legacyEndpointSocketPath = (endpoint: string): string => {
  const key = createHash("sha256").update(endpoint).digest("hex").slice(0, 8);
  return path.join(path.dirname(endpoint), `.s${key}`);
};

const fallbackSocketDirectory = (endpoint: string): string =>
  path.join(
    fs.realpathSync(os.tmpdir()),
    `fmcad-ipc-${process.getuid?.() ?? process.pid}-${endpointKey(endpoint)}`
  );

/** Each server gets a pathname Node can safely remove when that server closes. */
const endpointSocketPath = (endpoint: string): string => {
  const basename = `.s${endpointKey(endpoint)}-${randomUUID()}`;
  const local = path.join(path.dirname(endpoint), basename);
  if (Buffer.byteLength(local, "utf8") <= 103) return local;

  const directory = fallbackSocketDirectory(endpoint);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  ensurePrivateSocketDirectory(directory);
  const fallback = path.join(directory, basename);
  if (Buffer.byteLength(fallback, "utf8") > 103)
    throw error(
      "IPC_ENDPOINT_TOO_LONG",
      "Broker backing socket path exceeds 103 bytes"
    );
  return fallback;
};

const isBackingSocketPath = (endpoint: string, socketPath: string): boolean => {
  if (socketPath === legacyEndpointSocketPath(endpoint)) return true;
  const basename = path.basename(socketPath);
  if (
    !new RegExp(`^\\.s${endpointKey(endpoint)}-[a-f0-9-]{36}$`, "i").test(
      basename
    )
  )
    return false;
  return (
    path.dirname(socketPath) === path.dirname(endpoint) ||
    path.dirname(socketPath) === fallbackSocketDirectory(endpoint)
  );
};

const ensurePrivateSocketDirectory = (directory: string): void => {
  try {
    const stat = fs.lstatSync(directory);
    if (
      !stat.isDirectory() ||
      stat.isSymbolicLink() ||
      (stat.mode & 0o077) !== 0 ||
      (process.getuid && stat.uid !== process.getuid())
    )
      throw error(
        "UNSAFE_DIRECTORY",
        "Broker IPC socket directory is not private and owned"
      );
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause;
    throw error(
      "IPC_DIRECTORY_UNAVAILABLE",
      "Broker IPC socket directory is unavailable"
    );
  }
};

const closeServer = async (
  server: net.Server,
  assertOwner: () => void
): Promise<void> => {
  let ownerError: unknown;
  try {
    assertOwner();
  } catch (cause) {
    ownerError = cause;
  }
  let closeError: Error | undefined;
  await new Promise<void>((resolve) => {
    server.close((cause) => {
      closeError = cause;
      resolve();
    });
  });
  if (closeError) throw closeError;
  if (ownerError !== undefined) throw ownerError;
  assertOwner();
};

/** Reclaim a stale private socket only after a refused probe and inode recheck. */
const removeStaleSocket = async (
  endpoint: string,
  assertOwner: () => void,
  allowListening = false
): Promise<void> => {
  let original: fs.Stats;
  try {
    original = fs.lstatSync(endpoint);
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return;
    throw cause;
  }
  if (!original.isSocket())
    throw error(
      "IPC_ENDPOINT_CHANGED",
      "Broker backing path is not a Unix socket"
    );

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
      finish(() =>
        reject(error("IPC_PROBE_TIMEOUT", "Could not determine endpoint state"))
      );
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
  if (listening && !allowListening)
    throw error("EADDRINUSE", "Broker backing socket is already listening");
  if (listening) return;

  assertOwner();
  if (!sameSocket(endpoint, original))
    throw error(
      "IPC_ENDPOINT_CHANGED",
      "Broker endpoint changed during startup"
    );
  fs.unlinkSync(endpoint);
};

const removeStaleBackingSockets = async (
  directory: string,
  prefix: string,
  assertOwner: () => void
): Promise<void> => {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isSocket() || !entry.name.startsWith(prefix)) continue;
    await removeStaleSocket(
      path.join(directory, entry.name),
      assertOwner,
      true
    );
  }
};

const installEndpointLink = async (
  endpoint: string,
  socketPath: string,
  assertOwner: () => void
): Promise<fs.Stats> => {
  assertOwner();
  let current: fs.Stats | undefined;
  let previousPath: string | undefined;
  try {
    current = fs.lstatSync(endpoint);
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause;
  }

  if (current?.isSymbolicLink()) {
    previousPath = fs.readlinkSync(endpoint);
    if (!isBackingSocketPath(endpoint, previousPath))
      throw error(
        "IPC_ENDPOINT_CHANGED",
        "Broker endpoint link is not recognized"
      );
    await removeStaleSocket(previousPath, assertOwner, true);
    assertOwner();
    if (!sameEndpointLink(endpoint, current, previousPath))
      throw error(
        "IPC_ENDPOINT_CHANGED",
        "Broker endpoint changed during startup"
      );

    const temporaryLink = path.join(
      path.dirname(endpoint),
      `.${path.basename(endpoint)}-${randomUUID()}`
    );
    fs.symlinkSync(socketPath, temporaryLink);
    const temporaryIdentity = fs.lstatSync(temporaryLink);
    try {
      assertOwner();
      if (!sameEndpointLink(endpoint, current, previousPath))
        throw error(
          "IPC_ENDPOINT_CHANGED",
          "Broker endpoint changed during startup"
        );
      fs.renameSync(temporaryLink, endpoint);
    } finally {
      if (sameEndpointLink(temporaryLink, temporaryIdentity, socketPath)) {
        fs.unlinkSync(temporaryLink);
      }
    }
  } else if (current?.isSocket()) {
    await removeStaleSocket(endpoint, assertOwner);
    assertOwner();
    fs.symlinkSync(socketPath, endpoint);
  } else {
    if (current)
      throw error(
        "IPC_ENDPOINT_CHANGED",
        "Broker endpoint is not a Unix socket link"
      );
    fs.symlinkSync(socketPath, endpoint);
  }

  assertOwner();
  let identity: fs.Stats;
  try {
    identity = fs.lstatSync(endpoint);
  } catch {
    throw error(
      "IPC_ENDPOINT_CHANGED",
      "Broker endpoint changed during startup"
    );
  }
  if (!identity.isSymbolicLink() || fs.readlinkSync(endpoint) !== socketPath)
    throw error(
      "IPC_ENDPOINT_CHANGED",
      "Broker endpoint is not this broker's link"
    );
  assertOwner();
  return identity;
};

const encodeReply = (reply: Reply): string => {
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
};

/**
 * A bounded one-request-per-connection JSON transport. Dispatch is injected by
 * the broker composition; disconnecting a peer never cancels accepted work.
 */
export const listenBrokerIpc = async (
  endpoint: string,
  handle: (message: BrokerIpcRequest) => Promise<unknown>,
  options: BrokerIpcServerOptions
): Promise<BrokerIpcServer> => {
  if (process.platform === "win32")
    throw error(
      "UNSUPPORTED_HOST",
      "Broker IPC currently requires Unix sockets"
    );
  const requestedEndpoint = path.resolve(endpoint);
  const endpointPath = path.join(
    fs.realpathSync(path.dirname(requestedEndpoint)),
    path.basename(requestedEndpoint)
  );
  if (Buffer.byteLength(endpointPath, "utf8") > 103)
    throw error(
      "IPC_ENDPOINT_TOO_LONG",
      "Broker Unix socket path exceeds 103 bytes"
    );
  if (
    !Number.isSafeInteger(
      options.socketTimeoutMs ?? DEFAULT_SOCKET_TIMEOUT_MS
    ) ||
    (options.socketTimeoutMs ?? DEFAULT_SOCKET_TIMEOUT_MS) < 1 ||
    (options.socketTimeoutMs ?? DEFAULT_SOCKET_TIMEOUT_MS) > 2_147_483_647
  )
    throw error(
      "INVALID_TIMEOUT",
      "IPC socket timeout must be a bounded positive integer"
    );

  options.assertOwner();
  ensurePrivateSocketDirectory(path.dirname(endpointPath));
  const socketPath = endpointSocketPath(endpointPath);
  if (socketPath === endpointPath)
    throw error(
      "IPC_ENDPOINT_TOO_LONG",
      "Broker backing socket path collides with its endpoint"
    );
  if (Buffer.byteLength(socketPath, "utf8") > 103)
    throw error(
      "IPC_ENDPOINT_TOO_LONG",
      "Broker backing socket path exceeds 103 bytes"
    );
  ensurePrivateSocketDirectory(path.dirname(socketPath));
  await removeStaleBackingSockets(
    path.dirname(socketPath),
    `.s${endpointKey(endpointPath)}-`,
    options.assertOwner
  );
  options.assertOwner();

  const sockets = new Set<net.Socket>();
  const pendingReplies = new Set<net.Socket>();
  let closing: Promise<void> | undefined;
  let endpointIdentity: fs.Stats | undefined;
  const server = net.createServer({ allowHalfOpen: true }, (socket) => {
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
    socket.setTimeout(
      options.socketTimeoutMs ?? DEFAULT_SOCKET_TIMEOUT_MS,
      () => socket.destroy()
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
        json = JSON.parse(
          input.subarray(0, newline).toString("utf8")
        ) as unknown;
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
          error: {
            code: "INVALID_REQUEST",
            message: "Invalid typed broker IPC request",
          },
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
            })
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
    server.listen(socketPath);
  });

  let socketIdentity: fs.Stats;
  try {
    options.assertOwner();
    socketIdentity = fs.lstatSync(socketPath);
    if (!socketIdentity.isSocket())
      throw error(
        "IPC_ENDPOINT_CHANGED",
        "Bound broker endpoint is not a Unix socket"
      );
    fs.chmodSync(socketPath, 0o600);
    if (!sameSocket(socketPath, socketIdentity))
      throw error(
        "IPC_ENDPOINT_CHANGED",
        "Broker socket changed while setting permissions"
      );
    endpointIdentity = await installEndpointLink(
      endpointPath,
      socketPath,
      options.assertOwner
    );
    if (!sameEndpointLink(endpointPath, endpointIdentity, socketPath))
      throw error(
        "IPC_ENDPOINT_CHANGED",
        "Broker endpoint changed while binding"
      );
    options.assertOwner();
  } catch (cause) {
    try {
      await closeServer(server, options.assertOwner);
    } catch {
      // Keep the startup failure; the public endpoint link is never removed here.
    }
    throw cause;
  }

  return {
    onError: (listener) => {
      server.on("error", listener);
    },
    close: () => {
      if (closing) return closing;
      closing = new Promise<void>((resolve, reject) => {
        for (const socket of sockets)
          if (!pendingReplies.has(socket)) socket.destroySoon();
        void closeServer(server, options.assertOwner).then(resolve, reject);
      });
      return closing;
    },
  };
};

/** Resolve and validate an endpoint path supplied by trusted local composition. */
export const resolveBrokerIpcEndpoint = (directory: string): string => {
  const endpoint = path.join(path.resolve(directory), "broker.sock");
  if (Buffer.byteLength(endpoint, "utf8") > 103)
    throw error(
      "IPC_ENDPOINT_TOO_LONG",
      "Broker Unix socket path exceeds 103 bytes"
    );
  return endpoint;
};
