import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  decodeApplicationDocumentsDiscoveryInput,
  decodeCloudFileInspectInput,
  decodeOperationRequest,
} from "../contracts";
import { ensurePrivateDirectory } from "./paths";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/** Captures only the typed source-free IPC calls needed by public-path tests. */
export const createCallerIpcCapture = (target: string | undefined) => {
  if (target === undefined) return undefined;
  const directory = path.resolve(target);
  ensurePrivateDirectory(directory);
  return (frame: Buffer) => {
    let request: unknown;
    try {
      request = JSON.parse(frame.toString("utf8"));
    } catch {
      return;
    }
    if (
      !isRecord(request) ||
      (request["method"] !== "discover-open-documents" &&
        request["method"] !== "cloud-file-inspect" &&
        request["method"] !== "cad-submit")
    )
      return;
    try {
      if (
        Object.keys(request).some(
          (key) => !["version", "method", "clientId", "input"].includes(key)
        ) ||
        request["version"] !== 1 ||
        typeof request["clientId"] !== "string" ||
        !request["clientId"].trim() ||
        request["clientId"].length > 256 ||
        !Object.hasOwn(request, "input")
      )
        throw new TypeError();
      if (request["method"] === "discover-open-documents")
        decodeApplicationDocumentsDiscoveryInput(request["input"]);
      else if (request["method"] === "cloud-file-inspect")
        decodeCloudFileInspectInput(request["input"]);
      else decodeOperationRequest(request["input"]);
    } catch {
      throw new Error(
        "Caller IPC capture received an invalid source-free frame"
      );
    }
    const bytes = Buffer.from(frame);
    const digest = createHash("sha256").update(bytes).digest("hex");
    const filename = `${digest}-${randomUUID()}.caller-ipc`;
    fs.writeFileSync(path.join(directory, filename), bytes, {
      flag: "wx",
      mode: 0o600,
    });
  };
};

/** Test opt-in: exact RPC/code only. Transport credentials never enter this API. */
export const createWireCapture = (target: string | undefined) => {
  if (target === undefined) return undefined;
  const directory = path.resolve(target);
  ensurePrivateDirectory(directory);
  return (payload: Record<string, unknown>) => {
    const params = payload["params"];
    if (
      !params ||
      typeof params !== "object" ||
      !("arguments" in params) ||
      !params.arguments ||
      typeof params.arguments !== "object" ||
      !("code" in params.arguments) ||
      typeof params.arguments.code !== "string"
    )
      throw new Error("Wire capture expected the final execute_python payload");
    const rpc = JSON.stringify(payload);
    const key = createHash("sha256").update(rpc).digest("hex");
    fs.writeFileSync(path.join(directory, `${key}.rpc.json`), rpc, {
      flag: "wx",
      mode: 0o600,
    });
    fs.writeFileSync(path.join(directory, `${key}.py`), params.arguments.code, {
      flag: "wx",
      mode: 0o600,
    });
  };
};
