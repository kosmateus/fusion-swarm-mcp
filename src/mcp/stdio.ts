import { randomUUID } from "node:crypto";
import type { Readable, Writable } from "node:stream";
import type { BrokerPort } from "../contracts";
import {
  createMcpDispatcher,
  MCP_MAX_INPUT_FRAME_BYTES,
  MCP_MAX_PENDING_REQUESTS,
  MCP_MAX_STDOUT_FRAME_BYTES,
  parseJsonRpcRequest,
  type JsonRpcRequest,
  type JsonRpcResponse,
} from "./protocol";

type InputFrame =
  | { kind: "line"; text: string }
  | { kind: "invalid-utf8" }
  | { kind: "too-large" };

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function parseUtf8(bytes: Buffer): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

/** Incremental LF framing; only one bounded incomplete UTF-8 frame is retained. */
class JsonLineDecoder {
  readonly #maxFrameBytes: number;
  #partial = Buffer.alloc(0);
  #discarding = false;

  constructor(maxFrameBytes: number) {
    this.#maxFrameBytes = maxFrameBytes;
  }

  async push(
    chunk: Uint8Array,
    consume: (frame: InputFrame) => void | Promise<void>,
  ): Promise<void> {
    const bytes = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    let cursor = 0;
    while (cursor < bytes.length) {
      const newline = bytes.indexOf(0x0a, cursor);
      const end = newline < 0 ? bytes.length : newline;
      const segment = bytes.subarray(cursor, end);
      if (this.#discarding) {
        if (newline < 0) return;
        this.#discarding = false;
        this.#partial = Buffer.alloc(0);
        await consume({ kind: "too-large" });
        cursor = newline + 1;
        continue;
      }

      if (this.#partial.length + segment.length > this.#maxFrameBytes) {
        this.#partial = Buffer.alloc(0);
        if (newline < 0) {
          this.#discarding = true;
          return;
        }
        await consume({ kind: "too-large" });
        cursor = newline + 1;
        continue;
      }

      if (newline < 0) {
        if (segment.length)
          this.#partial = this.#partial.length
            ? Buffer.concat([this.#partial, segment])
            : Buffer.from(segment);
        return;
      }

      const line = this.#partial.length
        ? Buffer.concat([this.#partial, segment])
        : segment;
      this.#partial = Buffer.alloc(0);
      await this.#consumeLine(line, consume);
      cursor = newline + 1;
    }
  }

  async end(
    consume: (frame: InputFrame) => void | Promise<void>,
  ): Promise<void> {
    if (this.#discarding) {
      this.#discarding = false;
      this.#partial = Buffer.alloc(0);
      await consume({ kind: "too-large" });
      return;
    }
    if (!this.#partial.length) return;
    const line = this.#partial;
    this.#partial = Buffer.alloc(0);
    await this.#consumeLine(line, consume);
  }

  discard(): void {
    this.#partial = Buffer.alloc(0);
    this.#discarding = false;
  }

  async #consumeLine(
    bytes: Buffer,
    consume: (frame: InputFrame) => void | Promise<void>,
  ): Promise<void> {
    const line = bytes.at(-1) === 0x0d ? bytes.subarray(0, -1) : bytes;
    const text = parseUtf8(line);
    await consume(
      text === undefined ? { kind: "invalid-utf8" } : { kind: "line", text },
    );
  }
}

function serializeFrame(response: JsonRpcResponse): Buffer {
  return Buffer.from(`${JSON.stringify(response)}\n`, "utf8");
}

function oversizedResponse(response: JsonRpcResponse): JsonRpcResponse {
  let requestId: string | undefined;
  if ("result" in response && isObject(response.result)) {
    const structured = response.result["structuredContent"];
    if (isObject(structured) && typeof structured["requestId"] === "string")
      requestId = structured["requestId"];
  }
  return {
    jsonrpc: "2.0",
    id: response.id,
    error: {
      code: -32000,
      message:
        "MCP response exceeds the stdio frame limit; do not resubmit the request.",
      data: {
        retry: false,
        ...(requestId ? { requestId } : {}),
      },
    },
  };
}

class McpFrameWriter {
  readonly #output: Writable;
  readonly #onClosed: (error?: Error) => void;
  #tail = Promise.resolve();
  #closed = false;

  constructor(output: Writable, onClosed: (error?: Error) => void) {
    this.#output = output;
    this.#onClosed = onClosed;
    output.on("error", this.#onError);
    output.on("close", this.#onClose);
  }

  write(response: JsonRpcResponse): Promise<void> {
    const current = this.#tail.then(() => this.#write(response));
    this.#tail = current.catch(() => undefined);
    return current;
  }

  close(): void {
    if (this.#closed) return;
    this.#closed = true;
    this.#removeListeners();
  }

  readonly #onError = (error: Error): void => {
    this.#closed = true;
    this.#onClosed(error);
  };

  readonly #onClose = (): void => {
    this.#closed = true;
    this.#onClosed();
  };

  async #write(response: JsonRpcResponse): Promise<void> {
    if (this.#closed) return;
    let frame = serializeFrame(response);
    if (frame.length >= MCP_MAX_STDOUT_FRAME_BYTES) {
      frame = serializeFrame(oversizedResponse(response));
    }
    if (frame.length >= MCP_MAX_STDOUT_FRAME_BYTES)
      throw new Error("Bounded MCP error response exceeds the stdout limit");

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        this.#output.removeListener("drain", onDrain);
        this.#output.removeListener("error", onError);
        this.#output.removeListener("close", onClose);
      };
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (error && (error as NodeJS.ErrnoException).code !== "EPIPE")
          reject(error);
        else resolve();
      };
      const onDrain = () => finish();
      const onError = (error: Error) => finish(error);
      const onClose = () => finish();
      this.#output.once("drain", onDrain);
      this.#output.once("error", onError);
      this.#output.once("close", onClose);
      try {
        if (this.#output.write(frame)) finish();
      } catch (error) {
        finish(error as Error);
      }
    });
  }

  #removeListeners(): void {
    this.#output.removeListener("error", this.#onError);
    this.#output.removeListener("close", this.#onClose);
  }
}

export interface McpStdioOptions {
  input?: Readable;
  output?: Writable;
  stderr?: Pick<Writable, "write">;
}

export interface McpStdioSession {
  /** Resolves after input closes and all already-dispatched broker calls settle. */
  readonly closed: Promise<void>;
  /** Stops accepting input; it never cancels broker work already dispatched. */
  close(): void;
}

function diagnostic(
  stderr: Pick<Writable, "write">,
  message: string,
): void {
  try {
    stderr.write(`fusion-swarm-mcp: ${message}\n`);
  } catch {
    // Diagnostics cannot affect protocol output or broker work.
  }
}

/**
 * Serves one JSONL MCP transport. Its client identity is generated once here,
 * never accepted from protocol input, and reused for this transport's lifetime.
 */
export function serveStdio(
  broker: BrokerPort,
  options: McpStdioOptions = {},
): McpStdioSession {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;
  const clientId = randomUUID();
  const dispatch = createMcpDispatcher(broker, clientId);
  const decoder = new JsonLineDecoder(MCP_MAX_INPUT_FRAME_BYTES);
  const pending = new Set<Promise<void>>();
  let accepting = true;
  let inputEnded = false;
  let inputError: Error | undefined;
  let feedChain = Promise.resolve();
  let finalizing: Promise<void> | undefined;
  let settleClosed!: () => void;
  const closed = new Promise<void>((resolve) => {
    settleClosed = resolve;
  });

  let stopInput: () => void;
  const writer = new McpFrameWriter(output, (error) => {
    if (error && (error as NodeJS.ErrnoException).code !== "EPIPE")
      diagnostic(stderr, "stdout closed");
    stopInput();
  });

  const handle = async (frame: InputFrame): Promise<void> => {
    if (frame.kind === "too-large") {
      await writer.write({
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32600,
          message: "Input frame exceeds the configured byte limit",
        },
      });
      return;
    }
    if (frame.kind === "invalid-utf8") {
      await writer.write({
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Invalid UTF-8" },
      });
      return;
    }
    if (!frame.text.trim()) return;

    const parsed = parseJsonRpcRequest(frame.text);
    if ("error" in parsed) {
      await writer.write(parsed.error);
      return;
    }
    const response = await dispatch(parsed.request);
    if (response) await writer.write(response);
  };

  const reportHandlerFailure = (error: unknown): void => {
    diagnostic(
      stderr,
      error instanceof Error && (error as NodeJS.ErrnoException).code === "EPIPE"
        ? "stdout closed"
        : "MCP request handling failed",
    );
    stopInput();
  };

  const admit = async (frame: InputFrame): Promise<void> => {
    if (frame.kind === "line" && !frame.text.trim()) return;
    while (pending.size >= MCP_MAX_PENDING_REQUESTS && accepting)
      await Promise.race(pending);
    if (!accepting) return;

    let work: Promise<void>;
    work = Promise.resolve()
      .then(() => handle(frame))
      .catch((error: unknown) => reportHandlerFailure(error))
      .finally(() => pending.delete(work));
    pending.add(work);
  };

  const finish = (withFinalFrame: boolean): Promise<void> => {
    if (finalizing) return finalizing;
    input.pause();
    finalizing = feedChain
      .then(async () => {
        if (withFinalFrame && !inputError) await decoder.end(admit);
        else decoder.discard();
        accepting = false;
        await Promise.allSettled([...pending]);
        input.removeListener("data", onData);
        input.removeListener("end", onEnd);
        input.removeListener("close", onClose);
        input.removeListener("error", onError);
        writer.close();
        settleClosed();
      })
      .catch(() => {
        diagnostic(stderr, "MCP input handling failed");
        writer.close();
        settleClosed();
      });
    return finalizing;
  };

  stopInput = () => {
    if (!accepting) return;
    accepting = false;
    input.pause();
    decoder.discard();
    input.destroy();
    void finish(false);
  };

  const onData = (chunk: Buffer | Uint8Array): void => {
    input.pause();
    feedChain = feedChain
      .then(async () => {
        if (accepting) await decoder.push(chunk, admit);
      })
      .catch((error: unknown) => {
        reportHandlerFailure(error);
      })
      .then(() => {
        if (accepting) input.resume();
      });
  };

  const onEnd = (): void => {
    inputEnded = true;
    void finish(true);
  };
  const onClose = (): void => {
    void finish(inputEnded);
  };
  const onError = (error: Error): void => {
    inputError = error;
    stopInput();
  };

  input.on("data", onData);
  input.once("end", onEnd);
  input.once("close", onClose);
  input.once("error", onError);
  input.resume();

  return {
    closed,
    close() {
      stopInput();
      void finish(false);
    },
  };
}
