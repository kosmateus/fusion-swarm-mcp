import {
  decodeApplicationDocumentsDiscoveryInput,
  decodeCadFileSubmission,
  decodeExecuteRequest,
  decodeOperationRequest,
} from "../contracts";
import type {
  ApplicationDocumentsDiscoveryInput,
  CadFileSubmission,
  ExecuteRequest,
  OperationRequest,
} from "../contracts";

export type BrokerIpcRequest =
  | {
      readonly version: 1;
      readonly method: "cad-submit";
      readonly clientId: string;
      readonly input: OperationRequest;
    }
  | {
      readonly version: 1;
      readonly method: "cad-file-submit";
      readonly clientId: string;
      readonly input: CadFileSubmission;
    }
  | {
      readonly version: 1;
      readonly method: "submit";
      readonly clientId: string;
      readonly input: ExecuteRequest;
    }
  | {
      readonly version: 1;
      readonly method: "discover-open-documents";
      readonly clientId: string;
      readonly input: ApplicationDocumentsDiscoveryInput;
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

const fail = (): never => {
  throw Object.assign(new TypeError("Invalid typed broker IPC request"), {
    code: "INVALID_REQUEST",
  });
};

const record = (
  value: unknown,
  keys: readonly string[]
): Record<string, unknown> => {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    return fail();
  return value as Record<string, unknown>;
};

const text = (value: unknown): value is string =>
  typeof value === "string" && !!value.trim() && value.length <= 256;

const requestId = (input: unknown): { readonly requestId: string } => {
  const value = record(input, ["requestId"]);
  if (!text(value["requestId"])) return fail();
  return Object.freeze({ requestId: value["requestId"] });
};

/** Public frames carry raw execution, source-free operations, or literal files, never trusted context. */
export const decodeBrokerIpcRequest = (input: unknown): BrokerIpcRequest => {
  const value = record(input, ["version", "method", "clientId", "input"]);
  if (value["version"] !== 1) return fail();
  switch (value["method"]) {
    case "cad-submit":
      if (!text(value["clientId"]) || !("input" in value)) return fail();
      try {
        return Object.freeze({
          version: 1,
          method: "cad-submit",
          clientId: value["clientId"],
          input: decodeOperationRequest(value["input"]),
        });
      } catch {
        return fail();
      }
    case "cad-file-submit":
      if (!text(value["clientId"]) || !("input" in value)) return fail();
      try {
        return Object.freeze({
          version: 1,
          method: "cad-file-submit",
          clientId: value["clientId"],
          input: decodeCadFileSubmission(value["input"]),
        });
      } catch {
        return fail();
      }
    case "submit":
      if (!text(value["clientId"]) || !("input" in value)) return fail();
      try {
        return Object.freeze({
          version: 1,
          method: "submit",
          clientId: value["clientId"],
          input: decodeExecuteRequest(value["input"]),
        });
      } catch {
        return fail();
      }
    case "discover-open-documents":
      if (!text(value["clientId"]) || !("input" in value)) return fail();
      try {
        return Object.freeze({
          version: 1,
          method: "discover-open-documents",
          clientId: value["clientId"],
          input: decodeApplicationDocumentsDiscoveryInput(value["input"]),
        });
      } catch {
        return fail();
      }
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
};
