import { decodeCoordinatorRequest } from "../contracts";
import type { CoordinatorPort, CoordinatorRequest } from "../contracts";

export const isCapabilityInspectionRoute = (args: readonly string[]) => {
  const route = args[0] === "cad" ? args.slice(1) : args;
  return route[0] === "capabilities" && route[1] === "inspect";
};

/** Parse only this operation's existing CLI route and flags. */
export const capabilityRequestFromCli = (
  args: readonly string[]
): CoordinatorRequest | undefined => {
  const route = args[0] === "cad" ? args.slice(1) : args;
  if (route[0] !== "capabilities" || route[1] !== "inspect")
    throw new Error("Expected capabilities inspect");
  const input: Record<string, unknown> = { data: {} };
  const fields = new Map([
    ["--data", "data"],
    ["--doc", "doc"],
    ["--doc-id", "docId"],
    ["--doc-file-id", "docFileId"],
    ["--component", "component"],
    ["--project-id", "projectId"],
    ["--purpose", "purpose"],
    ["--directory", "directory"],
  ]);
  const seen = new Set<string>();
  for (let index = 2; index < route.length; index++) {
    const flag = route[index]!;
    if (seen.has(flag)) throw new Error("Duplicate flag: " + flag);
    seen.add(flag);
    if (flag === "--help" || flag === "-h") return undefined;
    if (flag === "--json") continue;
    if (flag === "--preview") {
      input["preview"] = true;
      continue;
    }
    const key = fields.get(flag);
    if (!key) throw new Error("Unknown capability flag: " + flag);
    const value = route[++index];
    if (value === undefined) throw new Error("Missing value for " + flag);
    if (key === "directory") {
      if (!value || value.startsWith("-"))
        throw new Error("--directory requires a path");
      continue;
    }
    input[key] = key === "data" ? JSON.parse(value) : value;
  }
  return decodeCoordinatorRequest({
    operationId: "capabilities.inspect",
    input,
  });
};

export const inspectFromCli = async (
  args: readonly string[],
  coordinators: CoordinatorPort
) => {
  const request = capabilityRequestFromCli(args);
  return request === undefined ? undefined : coordinators.execute(request);
};
