import type { DocumentPin } from "../contracts";
import type { TerminalExecution } from "../broker/executor";
import { decodeAdmissionJson } from "../native/admission-json";

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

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
  if (
    !object(receipt) ||
    receipt["swarmSourceHash"] !== expected.sourceHash ||
    receipt["pid"] !== expected.pid ||
    !object(receipt["document"]) ||
    receipt["document"]["name"] !== expected.document.name ||
    receipt["document"]["creationId"] !== expected.document.creationId ||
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
  };
};
