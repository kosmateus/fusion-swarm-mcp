import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ensurePrivateDirectory } from "./paths";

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
