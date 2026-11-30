import { decodeCoordinatorRequest } from "../contracts";
import type { CoordinatorPort, CoordinatorRequest } from "../contracts";
import {
  decodeCapabilityProbeInvocation,
  type CapabilityProbeInvocation,
} from "../catalog/capability-probe";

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

export const isCapabilityProbeRoute = (args: readonly string[]) => {
  const route = args[0] === "cad" ? args.slice(1) : args;
  return route[0] === "capabilities" && route[1] === "probe";
};

/** Parse only the public probe route. Broker startup is the caller's choice. */
export const capabilityProbeFromCli = (
  args: readonly string[]
):
  | {
      readonly invocation: CapabilityProbeInvocation;
      readonly directory?: string;
    }
  | undefined => {
  const route = args[0] === "cad" ? args.slice(1) : args;
  if (route[0] !== "capabilities" || route[1] !== "probe")
    throw new Error("Expected capabilities probe");
  const input: Record<string, unknown> = {};
  let directory: string | undefined;
  const fields = new Map([
    ["--data", "data"],
    ["--doc", "doc"],
    ["--doc-id", "docId"],
    ["--doc-file-id", "docFileId"],
    ["--directory", "directory"],
  ]);
  const seen = new Set<string>();
  for (let index = 2; index < route.length; index++) {
    const flag = route[index]!;
    if (seen.has(flag)) throw new Error("Duplicate flag: " + flag);
    seen.add(flag);
    if (flag === "--help" || flag === "-h") return undefined;
    if (flag === "--json") continue;
    const key = fields.get(flag);
    if (!key) throw new Error("Unknown capability flag: " + flag);
    const value = route[++index];
    if (value === undefined) throw new Error("Missing value for " + flag);
    if (key === "directory") {
      if (!value || value.startsWith("-"))
        throw new Error("--directory requires a path");
      directory = value;
      continue;
    }
    input[key] = key === "data" ? JSON.parse(value) : value;
  }
  if (!Object.hasOwn(input, "data"))
    throw new Error("Capability probe requires --data");
  return {
    invocation: decodeCapabilityProbeInvocation(input),
    ...(directory === undefined ? {} : { directory }),
  };
};
