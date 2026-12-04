import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ensurePrivateDirectory } from "./paths";

/** Captures only source-free application-discovery IPC frames for tests. */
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
      !request ||
      typeof request !== "object" ||
      Array.isArray(request) ||
      Object.keys(request).some(
        (key) => !["version", "method", "clientId", "input"].includes(key)
      ) ||
      !("version" in request) ||
      request.version !== 1 ||
      !("method" in request) ||
      request.method !== "discover-open-documents" ||
      !("clientId" in request) ||
      typeof request.clientId !== "string" ||
      !("input" in request) ||
      !request.input ||
      typeof request.input !== "object" ||
      Array.isArray(request.input) ||
      Object.keys(request.input).some((key) => key !== "requestId") ||
      !("requestId" in request.input) ||
      typeof request.input.requestId !== "string"
    )
      return;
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
