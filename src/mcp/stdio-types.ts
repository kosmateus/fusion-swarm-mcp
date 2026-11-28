import type { Readable, Writable } from "node:stream";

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
