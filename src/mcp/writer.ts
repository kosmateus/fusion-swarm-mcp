import type { Writable } from "node:stream";
import { MCP_MAX_STDOUT_FRAME_BYTES } from "./constants";
import type { JsonRpcResponse } from "./types";

const STDOUT_WRITE_TIMEOUT_MS = 30_000;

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
  #closeRequested = false;
  #streamClosed = false;
  #awaitingErrorEvent = false;
  #awaitingCloseAfterError = false;
  #inFlight = 0;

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
    this.#closed = true;
    this.#closeRequested = true;
    this.#removeListenersIfReady();
  }

  readonly #onError = (error: Error): void => {
    const notify = !this.#closed;
    this.#closed = true;
    this.#awaitingErrorEvent = false;
    this.#awaitingCloseAfterError = true;
    if (notify) this.#onClosed(error);
    this.#removeListenersIfReady();
  };

  readonly #onClose = (): void => {
    const notify = !this.#closed;
    this.#closed = true;
    this.#streamClosed = true;
    this.#awaitingErrorEvent = false;
    this.#awaitingCloseAfterError = false;
    if (notify) this.#onClosed();
    this.#removeListenersIfReady();
  };

  async #write(response: JsonRpcResponse): Promise<void> {
    if (this.#closed) return;
    let frame = serializeFrame(response);
    if (frame.length >= MCP_MAX_STDOUT_FRAME_BYTES) {
      frame = serializeFrame(oversizedResponse(response));
    }
    if (frame.length >= MCP_MAX_STDOUT_FRAME_BYTES)
      throw new Error("Bounded MCP error response exceeds the stdout limit");

    this.#inFlight++;
    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        let writeReturned = false;
        let callbackComplete = false;
        let needsDrain = false;
        let drainComplete = false;
        let timer: NodeJS.Timeout;
        const cleanup = () => {
          clearTimeout(timer);
          this.#output.removeListener("drain", onDrain);
          this.#output.removeListener("error", onError);
          this.#output.removeListener("close", onClose);
        };
        const finish = (error?: Error | null) => {
          if (settled) return;
          settled = true;
          cleanup();
          if (error && (error as NodeJS.ErrnoException).code !== "EPIPE")
            reject(error);
          else resolve();
        };
        const maybeFinish = () => {
          if (
            writeReturned &&
            callbackComplete &&
            (!needsDrain || drainComplete)
          )
            finish();
        };
        const onDrain = () => {
          drainComplete = true;
          maybeFinish();
        };
        const onError = (error: Error) => finish(error);
        const onClose = () =>
          finish(
            Object.assign(new Error("MCP stdout closed during write"), {
              code: "EPIPE",
            }),
          );
        const onWrite = (error?: Error | null) => {
          if (error) {
            this.#awaitingErrorEvent = true;
            this.#awaitingCloseAfterError = true;
            finish(error);
            return;
          }
          callbackComplete = true;
          maybeFinish();
        };
        timer = setTimeout(() => {
          const error = Object.assign(
            new Error("MCP stdout write timed out"),
            { code: "ETIMEDOUT" },
          );
          this.#closed = true;
          this.#awaitingErrorEvent = true;
          this.#awaitingCloseAfterError = true;
          this.#onClosed(error);
          this.#output.destroy(error);
          finish(error);
        }, STDOUT_WRITE_TIMEOUT_MS);
        this.#output.on("drain", onDrain);
        this.#output.on("error", onError);
        this.#output.on("close", onClose);
        try {
          const accepted = this.#output.write(frame, onWrite);
          needsDrain = !accepted;
          drainComplete = accepted;
          writeReturned = true;
          maybeFinish();
        } catch (error) {
          finish(error as Error);
        }
      });
    } finally {
      this.#inFlight--;
      this.#removeListenersIfReady();
    }
  }

  #removeListenersIfReady(): void {
    if (
      !this.#streamClosed &&
      (!this.#closeRequested ||
        this.#inFlight > 0 ||
        this.#awaitingErrorEvent ||
        this.#awaitingCloseAfterError)
    )
      return;
    this.#output.removeListener("error", this.#onError);
    this.#output.removeListener("close", this.#onClose);
  }
}
