import { randomUUID } from "node:crypto";
import type { Readable, Writable } from "node:stream";
import type { BrokerPort } from "../contracts";
import { createMcpDispatcher } from "./dispatcher";
import { JsonLineDecoder, type InputFrame } from "./frames";
import { MCP_MAX_PENDING_REQUESTS } from "./constants";
import { parseJsonRpcRequest } from "./jsonrpc";
import { McpFrameWriter } from "./writer";
import type { McpStdioOptions, McpStdioSession } from "./stdio-types";

export type { McpStdioOptions, McpStdioSession } from "./stdio-types";

const diagnostic = (stderr: Pick<Writable, "write">, message: string): void => {
  try {
    stderr.write(`fusion-swarm-mcp: ${message}\n`);
  } catch {
    // Diagnostics cannot affect protocol output or broker work.
  }
};

/**
 * Serves one JSONL MCP transport. Its client identity is generated once here,
 * never accepted from protocol input, and reused for this transport's lifetime.
 */
export const serveStdio = (
  broker: BrokerPort,
  options: McpStdioOptions
): McpStdioSession => {
  const input: Readable = options.input ?? process.stdin;
  const output: Writable = options.output ?? process.stdout;
  const stderr = options.stderr ?? process.stderr;
  const clientId = randomUUID();
  const coordinators = options.createCoordinatorPort(clientId);
  const createCapabilityProbePort = options.createCapabilityProbePort;
  const dispatch = createMcpDispatcher(
    broker,
    clientId,
    coordinators,
    options.operations,
    {
      ...(options.observedOperations
        ? { observedOperations: options.observedOperations }
        : {}),
      ...(createCapabilityProbePort
        ? {
            createCapabilityProbePort: (invocation) =>
              createCapabilityProbePort(clientId, invocation),
          }
        : {}),
    }
  );
  const decoder = new JsonLineDecoder();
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

  const stopInput = (): void => {
    if (!accepting) return;
    accepting = false;
    input.pause();
    decoder.discard();
    input.destroy();
    void finish(false);
  };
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
      error instanceof Error &&
        (error as NodeJS.ErrnoException).code === "EPIPE"
        ? "stdout closed"
        : "MCP request handling failed"
    );
    stopInput();
  };

  const admit = async (frame: InputFrame): Promise<void> => {
    if (frame.kind === "line" && !frame.text.trim()) return;
    while (pending.size >= MCP_MAX_PENDING_REQUESTS && accepting)
      await Promise.race(pending);
    if (!accepting) return;

    const work = Promise.resolve()
      .then(() => handle(frame))
      .catch((error: unknown) => reportHandlerFailure(error));
    pending.add(work);
    void work.then(
      () => pending.delete(work),
      () => pending.delete(work)
    );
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
    close: () => {
      stopInput();
      void finish(false);
    },
  };
};
