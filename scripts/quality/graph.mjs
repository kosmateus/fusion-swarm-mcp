import { readMadgeGraph } from "./dependency-graph/runner.mjs";

const adapterFamilies = new Set([
  "ipc",
  "mcp",
  "native",
  "python",
  "transport",
]);

const storageNames = new Set([
  "file-system",
  "filesystem",
  "fs",
  "persistence",
  "store",
  "stores",
  "storage",
]);

const adapterDirectories = new Set(["adapter", "adapters"]);
const contractNames = new Set(["contract", "contracts", "port", "ports"]);
const coreNames = new Set([
  "broker",
  "core",
  "engine",
  "request-identity",
  "reference-worker",
  "reference-layout",
  "scheduler",
  "session",
  "state",
]);

const normalizeName = (name) =>
  name
    .replace(/\.[cm]?[jt]sx?$/i, "")
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .toLowerCase()
    .replaceAll("_", "-");

const partsOf = (name) =>
  name.replaceAll("\\", "/").split("/").filter(Boolean).map(normalizeName);

export const classifyModule = (filename) => {
  const parts = partsOf(filename);
  const topLevel = parts.find((part) => part !== "." && part !== "..");

  if (
    parts.includes("broker") &&
    parts.at(-1) === "persistence" &&
    !parts.includes("adapters")
  ) {
    return { kind: "contracts" };
  }

  if (
    parts.some(
      (part) =>
        storageNames.has(part) ||
        /(?:^|-)(?:file-system|filesystem|persistence|storage|stores?)(?:-|$)/.test(
          part
        )
    )
  ) {
    return { kind: "adapter", family: "storage" };
  }

  if (
    topLevel === "cli" ||
    topLevel === "runtime" ||
    topLevel === "composition"
  ) {
    return { kind: "composition" };
  }

  // CAD modules compile source-bound Python payloads; they share the Python
  // adapter boundary, not the broker's shared/core domain.
  if (topLevel === "cad") {
    return { kind: "adapter", family: "python" };
  }

  const adapter = parts.find((part) => adapterFamilies.has(part));
  if (adapter) {
    return { kind: "adapter", family: adapter };
  }

  if (parts.some((part) => adapterDirectories.has(part))) {
    return { kind: "adapter", family: "storage" };
  }

  if (parts.some((part) => contractNames.has(part))) {
    return { kind: "contracts" };
  }

  if (parts.some((part) => coreNames.has(part))) {
    return { kind: "core" };
  }

  return { kind: "shared" };
};

const forbiddenTarget = (source, target) => {
  if (source.kind === "composition") {
    return false;
  }
  if (target.kind === "composition") {
    return true;
  }
  if (source.kind === "contracts") {
    return target.kind === "adapter";
  }
  if (source.kind === "core") {
    return target.kind === "adapter";
  }
  if (source.kind === "adapter" && source.family === "mcp") {
    return (
      target.kind === "core" ||
      (target.kind === "adapter" && target.family !== "mcp")
    );
  }
  if (
    source.kind === "adapter" &&
    source.family === "native" &&
    target.kind === "adapter" &&
    target.family === "transport"
  ) {
    return false;
  }
  if (source.kind === "adapter") {
    return (
      target.kind === "core" ||
      (target.kind === "adapter" && source.family !== target.family)
    );
  }
  return target.kind === "core" || target.kind === "adapter";
};

export const findBoundaryViolations = (graph) => {
  const violations = [];
  const reachableCache = new Map();

  const reachableFrom = (source) => {
    const cached = reachableCache.get(source);
    if (cached) {
      return cached;
    }

    const reachable = new Set();
    const pending = [...(graph[source] ?? [])];
    while (pending.length > 0) {
      const target = pending.pop();
      if (reachable.has(target)) {
        continue;
      }
      reachable.add(target);
      pending.push(...(graph[target] ?? []));
    }
    reachableCache.set(source, reachable);
    return reachable;
  };

  for (const source of Object.keys(graph).sort()) {
    const sourceLayer = classifyModule(source);
    for (const target of [...reachableFrom(source)].sort()) {
      const targetLayer = classifyModule(target);
      if (forbiddenTarget(sourceLayer, targetLayer)) {
        violations.push({
          source,
          target,
          sourceLayer,
          targetLayer,
        });
      }
    }
  }
  return violations;
};

export const readDependencyGraph = readMadgeGraph;
