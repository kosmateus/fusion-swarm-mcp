import type { ChildProcessWithoutNullStreams } from "node:child_process";

export type ObjectValue = Record<string, unknown>;

export interface Server {
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly timeoutMs?: number;
  readonly maxBuffer?: number;
  readonly curlPath?: string;
}

export interface Response {
  readonly status: number;
  readonly sessionId?: string | undefined;
  readonly raw: string;
}

export interface RequestOptions {
  readonly sessionId?: string | undefined;
  readonly protocolVersion?: string | undefined;
  readonly signal?: AbortSignal | undefined;
}

export type Spawn = (
  executable: string,
  args: readonly string[],
  options: {
    shell: false;
    windowsHide: true;
    stdio: ["pipe", "pipe", "pipe"];
  },
) => ChildProcessWithoutNullStreams;

export { parse, unknownOutcome } from "./response.js";
