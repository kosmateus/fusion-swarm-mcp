export type BrokerIpcRequest =
  | {
      readonly version: 1;
      readonly method: "submit";
      readonly clientId: string;
      readonly input: unknown;
    }
  | {
      readonly version: 1;
      readonly method: "get" | "cancel";
      readonly clientId: string;
      readonly input: { readonly requestId: string };
    }
  | { readonly version: 1; readonly method: "status" }
  | {
      readonly version: 1;
      readonly method: "control";
      readonly input: {
        readonly action: "pause" | "resume";
        readonly requestId: string;
      };
    };

function fail(): never {
  throw Object.assign(new TypeError("Invalid typed broker IPC request"), {
    code: "INVALID_REQUEST",
  });
}

function record(
  value: unknown,
  keys: readonly string[],
): Record<string, unknown> {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    return fail();
  return value as Record<string, unknown>;
}

function text(value: unknown): value is string {
  return typeof value === "string" && !!value.trim() && value.length <= 256;
}

function requestId(input: unknown): { readonly requestId: string } {
  const value = record(input, ["requestId"]);
  if (!text(value["requestId"])) return fail();
  return Object.freeze({ requestId: value["requestId"] });
}

/** Restricts public frames to BrokerPort methods; composition validates DTOs. */
export function decodeBrokerIpcRequest(input: unknown): BrokerIpcRequest {
  const value = record(input, ["version", "method", "clientId", "input"]);
  if (value["version"] !== 1) return fail();
  switch (value["method"]) {
    case "submit":
      if (!text(value["clientId"]) || !("input" in value)) return fail();
      return Object.freeze({
        version: 1,
        method: "submit",
        clientId: value["clientId"],
        input: value["input"],
      });
    case "get":
    case "cancel":
      if (!text(value["clientId"]) || !("input" in value)) return fail();
      return Object.freeze({
        version: 1,
        method: value["method"],
        clientId: value["clientId"],
        input: requestId(value["input"]),
      });
    case "status":
      if ("clientId" in value || "input" in value) return fail();
      return Object.freeze({ version: 1, method: "status" });
    case "control": {
      if ("clientId" in value || !("input" in value)) return fail();
      const control = record(value["input"], ["action", "requestId"]);
      if (
        (control["action"] !== "pause" && control["action"] !== "resume") ||
        !text(control["requestId"])
      )
        return fail();
      return Object.freeze({
        version: 1,
        method: "control",
        input: Object.freeze({
          action: control["action"],
          requestId: control["requestId"],
        }),
      });
    }
    default:
      return fail();
  }
}
