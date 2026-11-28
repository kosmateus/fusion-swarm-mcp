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

export function unknownOutcome(
  message: string,
  code: string,
): Error & { code: string } {
  return Object.assign(
    new Error(`${message}; outcome unknown; inspect before retry`),
    { code },
  );
}

export function parse(raw: string): unknown {
  const text = raw.trim();
  if (!text) return null;
  if (text.startsWith("{") || text.startsWith("[")) return parseJson(text);

  let response: unknown = null;
  let last: unknown = null;
  for (const event of text.split(/\r?\n\r?\n/)) {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n");
    if (!data) continue;
    const value = parseJson(data);
    last = value;
    if (
      value !== null &&
      typeof value === "object" &&
      Object.hasOwn(value, "id")
    )
      response = value;
  }
  if (response === null && last === null)
    throw unknownOutcome("Missing MCP response event", "EPROTO");
  return response ?? last;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw unknownOutcome("Malformed backend JSON response", "EPROTO");
  }
}
