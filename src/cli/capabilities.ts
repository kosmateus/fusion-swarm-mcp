import { executeCapabilityInspection } from "../catalog/inspect";

/** Parse only this operation's existing CLI route and flags. */
export const inspectFromCli = (args: readonly string[]) => {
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
  ]);
  const seen = new Set<string>();
  for (let index = 2; index < route.length; index++) {
    const flag = route[index]!;
    if (seen.has(flag)) throw new Error("Duplicate flag: " + flag);
    seen.add(flag);
    if (flag === "--json") continue;
    if (flag === "--preview") {
      input["preview"] = true;
      continue;
    }
    const key = fields.get(flag);
    if (!key) throw new Error("Unknown capability flag: " + flag);
    const value = route[++index];
    if (value === undefined) throw new Error("Missing value for " + flag);
    input[key] = key === "data" ? JSON.parse(value) : value;
  }
  return executeCapabilityInspection(input);
};
