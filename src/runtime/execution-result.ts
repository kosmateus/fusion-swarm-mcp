import type { DocumentPin } from "../contracts";
import type { TerminalExecution } from "../broker/executor";
import { decodeAdmissionJson } from "../native/admission-json";
import {
  decodeCloudFileInspectResult,
  decodeApplicationDocumentsDiscoveryResult,
  type JsonValue,
} from "../contracts";
import type { CloudFileInspectInput } from "../contracts";

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const exactIdentity = (value: unknown): value is string =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.length <= 256 &&
  !/\s/.test(value) &&
  !value.startsWith("-");

/** Native execute_python protocol, not arbitrary stdout interpreted as a receipt. */
export const decodeNativeExecution = (
  result: Record<string, unknown>,
  expected: { sourceHash: string; pid: number; document: DocumentPin }
): TerminalExecution => {
  const content = result["content"];
  if (
    !Array.isArray(content) ||
    content.length !== 1 ||
    !object(content[0]) ||
    content[0]["type"] !== "text" ||
    typeof content[0]["text"] !== "string"
  )
    throw new Error("Native execution response is not a single bound result");
  const payload = decodeAdmissionJson(content[0]["text"]);
  if (
    !object(payload) ||
    typeof payload["stdout"] !== "string" ||
    typeof payload["stderr"] !== "string" ||
    typeof payload["success"] !== "boolean"
  )
    throw new Error("Native execution result is incomplete");
  if (!payload["success"]) {
    if (result["isError"] !== true || typeof payload["error"] !== "string")
      throw new Error("Native execution failure is inconsistent");
    return {
      kind: "failed",
      error: {
        code: "PYTHON_EXECUTION_FAILED",
        message: payload["error"].slice(0, 8192),
      },
    };
  }
  if (
    result["isError"] !== false ||
    typeof payload["return_value"] !== "string"
  )
    throw new Error("Native execution success has no bound receipt");
  const receipt = decodeAdmissionJson(payload["return_value"]);
  const receiptDocument =
    object(receipt) && object(receipt["document"]) ? receipt["document"] : null;
  const resolvedCreationId = receiptDocument?.["creationId"];
  if (
    !object(receipt) ||
    receipt["swarmSourceHash"] !== expected.sourceHash ||
    receipt["pid"] !== expected.pid ||
    !receiptDocument ||
    receiptDocument["name"] !== expected.document.name ||
    !exactIdentity(resolvedCreationId) ||
    (expected.document.creationId !== undefined &&
      resolvedCreationId !== expected.document.creationId) ||
    (expected.document.creationId === undefined &&
      (receiptDocument["fileId"] !== expected.document.fileId ||
        receiptDocument["version"] !== expected.document.version)) ||
    !(
      receipt["returnValue"] === null ||
      typeof receipt["returnValue"] === "string"
    )
  )
    throw new Error(
      "Native execution receipt does not match source, runtime or target"
    );
  return {
    kind: "completed",
    result: {
      stdout: payload["stdout"],
      stderr: payload["stderr"],
      returnValue: receipt["returnValue"],
    },
    resolvedCreationId,
  };
};

/** Receipt for the fixed, host-owned application document discovery command. */
export const decodeNativeApplicationDocuments = (
  result: Record<string, unknown>,
  expected: {
    readonly sourceHash: string;
    readonly requestId: string;
    readonly pid: number;
  }
): TerminalExecution => {
  const content = result["content"];
  if (
    !Array.isArray(content) ||
    content.length !== 1 ||
    !object(content[0]) ||
    content[0]["type"] !== "text" ||
    typeof content[0]["text"] !== "string"
  )
    throw new Error(
      "Native application discovery response is not a single result"
    );
  const payload = decodeAdmissionJson(content[0]["text"]);
  if (
    !object(payload) ||
    typeof payload["stdout"] !== "string" ||
    typeof payload["stderr"] !== "string" ||
    typeof payload["success"] !== "boolean"
  )
    throw new Error("Native application discovery result is incomplete");
  if (!payload["success"]) {
    if (result["isError"] !== true || typeof payload["error"] !== "string")
      throw new Error("Native application discovery failure is inconsistent");
    return {
      kind: "failed",
      error: {
        code: "APPLICATION_DISCOVERY_FAILED",
        message: payload["error"].slice(0, 8192),
      },
    };
  }
  if (
    result["isError"] !== false ||
    typeof payload["return_value"] !== "string"
  )
    throw new Error("Native application discovery has no bound receipt");
  const receipt = decodeAdmissionJson(payload["return_value"]);
  if (
    !object(receipt) ||
    Object.keys(receipt).sort().join(",") !==
      "documents,pid,requestId,schema,sourceHash" ||
    receipt["schema"] !== "fmcad.application-documents.v1" ||
    receipt["sourceHash"] !== expected.sourceHash ||
    receipt["requestId"] !== expected.requestId ||
    receipt["pid"] !== expected.pid
  )
    throw new Error("Native application discovery receipt identity changed");
  const decoded = decodeApplicationDocumentsDiscoveryResult(
    {
      requestId: receipt["requestId"],
      documents: receipt["documents"],
    },
    expected.requestId
  );
  return {
    kind: "completed",
    result: decoded as unknown as JsonValue,
  };
};

/** Receipt for the fixed, host-owned application cloud metadata command. */
export const decodeNativeCloudFileInspect = (
  result: Record<string, unknown>,
  expected: {
    readonly sourceHash: string;
    readonly inputHash: string;
    readonly input: CloudFileInspectInput;
    readonly pid: number;
  }
): TerminalExecution => {
  const content = result["content"];
  if (
    !Array.isArray(content) ||
    content.length !== 1 ||
    !object(content[0]) ||
    content[0]["type"] !== "text" ||
    typeof content[0]["text"] !== "string"
  )
    throw new Error(
      "Native cloud file inspection response is not a single result"
    );
  const payload = decodeAdmissionJson(content[0]["text"]);
  if (
    !object(payload) ||
    typeof payload["stdout"] !== "string" ||
    typeof payload["stderr"] !== "string" ||
    typeof payload["success"] !== "boolean"
  )
    throw new Error("Native cloud file inspection result is incomplete");
  if (!payload["success"]) {
    if (result["isError"] !== true || typeof payload["error"] !== "string")
      throw new Error("Native cloud file inspection failure is inconsistent");
    return {
      kind: "failed",
      error: {
        code: "CLOUD_FILE_INSPECT_FAILED",
        message: payload["error"].slice(0, 8192),
      },
    };
  }
  if (
    result["isError"] !== false ||
    typeof payload["return_value"] !== "string"
  )
    throw new Error("Native cloud file inspection has no bound receipt");
  const receipt = decodeAdmissionJson(payload["return_value"]);
  if (
    !object(receipt) ||
    Object.keys(receipt).sort().join(",") !==
      "inputHash,pid,requestId,result,schema,sourceHash" ||
    receipt["schema"] !== "fmcad.cloud-file-inspect.v1" ||
    receipt["sourceHash"] !== expected.sourceHash ||
    receipt["inputHash"] !== expected.inputHash ||
    receipt["requestId"] !== expected.input.requestId ||
    receipt["pid"] !== expected.pid
  )
    throw new Error("Native cloud file inspection receipt identity changed");
  const decoded = decodeCloudFileInspectResult(
    receipt["result"],
    expected.input
  );
  return {
    kind: "completed",
    result: decoded as unknown as JsonValue,
  };
};
