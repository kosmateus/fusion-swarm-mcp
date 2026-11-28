import type { Writable } from "node:stream";
import { MCP_MAX_STDOUT_FRAME_BYTES } from "./constants";
import type { JsonRpcResponse } from "./types";

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const serializeFrame = (response: JsonRpcResponse): Buffer =>
  Buffer.from(`${JSON.stringify(response)}\n`, "utf8");

const oversizedResponse = (response: JsonRpcResponse): JsonRpcResponse => {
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
};

export class McpFrameWriter {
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
