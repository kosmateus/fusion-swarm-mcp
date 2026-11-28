export type JsonValue =
  | null
  | boolean
  | number
  | string
  | readonly JsonValue[]
  | { readonly [key: string]: JsonValue };

/** A target pin, not permission to select another document after admission. */
export interface DocumentPin {
  readonly name: string;
  readonly creationId: string;
  readonly fileId?: string;
  readonly version?: number;
}

export interface ExecuteRequest {
  readonly requestId: string;
  readonly code: string;
  readonly document: DocumentPin;
  readonly timeoutMs?: number;
}

export type JobState =
  | "preparing"
  | "queued"
  | "running"
  | "sending"
  | "needs_reconciliation"
  | "succeeded"
  | "failed"
  | "cancelled"
  | "expired";

export interface JobView {
  readonly id: string;
  readonly requestId: string;
  readonly state: JobState;
  readonly sourceHash: string;
  readonly result?: JsonValue;
  readonly error?: { readonly code: string; readonly message: string };
}

export interface BrokerSnapshot {
  readonly instanceId: string;
  readonly generation: number;
  readonly paused: boolean;
  readonly active: string | null;
  readonly unresolved: number;
}

/** Client identity belongs to the host transport, never the execution payload. */
export interface BrokerPort {
  submit(clientId: string, request: ExecuteRequest): Promise<JobView>;
  get(clientId: string, requestId: string): Promise<JobView>;
  cancel(clientId: string, requestId: string): Promise<JobView>;
  status(): Promise<BrokerSnapshot>;
  control(action: "pause" | "resume", requestId: string): Promise<BrokerSnapshot>;
}

const record = (
  value: unknown,
  keys: readonly string[],
): Record<string, unknown> => {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    throw new TypeError("Request contains an invalid object or unknown field");
  return value as Record<string, unknown>;
}

const text = (value: unknown, name: string, max: number): string => {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new TypeError(`${name} must be a nonempty string of at most ${max} characters`);
  return value;
}

export const decodeExecuteRequest = (input: unknown): ExecuteRequest => {
  const value = record(input, ["requestId", "code", "document", "timeoutMs"]);
  const document = record(value["document"], ["name", "creationId", "fileId", "version"]);
  const requestId = text(value["requestId"], "requestId", 256);
  const code = text(value["code"], "code", 1_048_576);
  const name = text(document["name"], "document.name", 1024);
  const creationId = text(document["creationId"], "document.creationId", 256);
  const fileId = document["fileId"];
  const version = document["version"];
  const timeoutMs = value["timeoutMs"];
  if (/\s/.test(creationId) || creationId.startsWith("-"))
    throw new TypeError("document.creationId must be an exact identity");
  if (fileId !== undefined) {
    text(fileId, "document.fileId", 1024);
    if (typeof fileId !== "string" || /\s/.test(fileId) || fileId.startsWith("-"))
      throw new TypeError("document.fileId must be an exact identity");
  }
  if (
    version !== undefined &&
    (fileId === undefined || !Number.isSafeInteger(version) || Number(version) < 1)
  )
    throw new TypeError("document.version requires a file pin and a positive integer");
  if (
    timeoutMs !== undefined &&
    (!Number.isSafeInteger(timeoutMs) || Number(timeoutMs) < 1 || Number(timeoutMs) > 2_147_483_647)
  )
    throw new TypeError("timeoutMs must be a bounded positive integer");
  return Object.freeze({
    requestId,
    code,
    document: Object.freeze({
      name,
      creationId,
      ...(typeof fileId === "string" ? { fileId } : {}),
      ...(typeof version === "number" ? { version } : {}),
    }),
    ...(typeof timeoutMs === "number" ? { timeoutMs } : {}),
  });
}
