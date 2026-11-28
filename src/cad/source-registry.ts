import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import type { SourceInput } from "../python/artifact";
import type {
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "./types";

export const planPayloadDependencies = (
  definitions: readonly CadSourceDefinition[],
  roots: readonly string[],
  conditions: Readonly<Record<string, boolean>>
): readonly string[] => {
  const registry = new Map<string, CadSourceDefinition>();
  for (const definition of definitions) {
    if (!definition.symbol || registry.has(definition.symbol))
      throw new Error(
        `Duplicate or empty payload symbol: ${definition.symbol}`
      );
    registry.set(definition.symbol, definition);
  }
  const completed = new Set<string>();
  const active = new Set<string>();
  const symbols: string[] = [];
  const visit = (symbol: string): void => {
    if (completed.has(symbol)) return;
    if (active.has(symbol))
      throw new Error(`Cyclic payload dependency: ${symbol}`);
    const definition = registry.get(symbol);
    if (!definition) throw new Error(`Missing payload definition: ${symbol}`);
    active.add(symbol);
    for (const dependency of definition.dependencies) {
      if (dependency.when !== undefined) {
        if (!Object.hasOwn(conditions, dependency.when))
          throw new Error(`Unresolved payload condition: ${dependency.when}`);
        if (!conditions[dependency.when]) continue;
      }
      visit(dependency.symbol);
    }
    active.delete(symbol);
    completed.add(symbol);
    symbols.push(symbol);
  };
  roots.forEach(visit);
  return symbols;
};

export const loadCadSourceDefinitions = (
  sourceRoot: string,
  references: readonly CadSourceReference[]
): readonly SourceInput[] => {
  if (!references.length) return [];
  const ids = new Set<string>();
  const files = new Map<string, string>();
  const input = references.map((reference) => {
    if (ids.has(reference.id))
      throw new Error(`Duplicate canonical source ID: ${reference.id}`);
    ids.add(reference.id);
    if (isAbsolute(reference.filename))
      throw new Error("CAD source filename must be relative to the repository");
    const filename = resolve(sourceRoot, reference.filename);
    const path = relative(sourceRoot, filename);
    if (!path || path.startsWith("..") || isAbsolute(path))
      throw new Error("CAD source filename escapes the repository");
    let source = files.get(reference.filename);
    if (source === undefined) {
      source = readFileSync(filename, "utf8");
      files.set(reference.filename, source);
    }
    return { ...reference, source };
  });
  const encoded = JSON.stringify({ definitions: input });
  const parsed = spawnSync(
    "python3",
    ["-I", "-S", "-B", join(sourceRoot, "src/cad/payload_definitions.py")],
    {
      input: encoded,
      encoding: "utf8",
      timeout: 30000,
      maxBuffer: Math.max(1024 * 1024, Buffer.byteLength(encoded) * 2),
    }
  );
  if (parsed.error || parsed.status !== 0)
    throw new Error(
      "CAD source extraction failed: " +
        (parsed.error?.message ?? parsed.stderr)
    );
  const result: unknown = JSON.parse(parsed.stdout);
  if (!Array.isArray(result) || result.length !== references.length)
    throw new Error("Invalid CAD source extraction response");
  return references.map((reference, index) => {
    const item: unknown = result[index];
    if (
      typeof item !== "object" ||
      item === null ||
      !("id" in item) ||
      item.id !== reference.id ||
      !("source" in item) ||
      typeof item.source !== "string"
    )
      throw new Error("Invalid CAD source extraction identity");
    return {
      id: reference.id,
      filename: `${reference.filename}#${reference.id}`,
      source: item.source,
      role: "runtime",
    };
  });
};

export const resolveCadSourceClosure = (
  sourceRoot: string,
  method: CadMethodModule
): readonly SourceInput[] => {
  const symbols = planPayloadDependencies(
    method.definitions,
    method.roots,
    method.conditions
  );
  const byId = new Map<string, CadSourceReference>();
  for (const reference of method.sources) {
    if (byId.has(reference.id))
      throw new Error(`Duplicate canonical source reference: ${reference.id}`);
    byId.set(reference.id, reference);
  }
  const definitions = new Map(
    method.definitions.map((definition) => [definition.symbol, definition])
  );
  const sourceIds = new Set<string>();
  const selected = symbols.flatMap((symbol) => {
    const definition = definitions.get(symbol);
    if (!definition) throw new Error(`Missing payload definition: ${symbol}`);
    if (sourceIds.has(definition.sourceId)) return [];
    const reference = byId.get(definition.sourceId);
    if (!reference)
      throw new Error(
        `Missing canonical source reference: ${definition.sourceId}`
      );
    if (reference.symbol !== symbol)
      throw new Error(
        `Mismatched canonical source symbol: ${definition.sourceId}`
      );
    sourceIds.add(definition.sourceId);
    return [reference];
  });
  const loaded = new Map(
    loadCadSourceDefinitions(sourceRoot, selected).map((unit) => [
      unit.id,
      unit,
    ])
  );
  return [...sourceIds].map((id) => {
    const unit = loaded.get(id);
    if (!unit) throw new Error(`Missing loaded canonical source: ${id}`);
    return unit;
  });
};

export const prepareRegisteredCadSources = (
  sourceRoot: string,
  method: CadMethodModule,
  wrapperSource: string
): readonly SourceInput[] => {
  const units = [...resolveCadSourceClosure(sourceRoot, method)];
  const typingReferences = method.typingSources ?? [];
  if (!typingReferences.length) return units;

  const typing = loadCadSourceDefinitions(
    sourceRoot,
    typingReferences.map((reference) => ({ ...reference, typeOnly: true }))
  );
  const encoded = JSON.stringify({
    typingClosure: true,
    runtime: [...units.map((unit) => unit.source), wrapperSource],
    types: typing.map((unit, index) => ({
      symbol: typingReferences[index]!.symbol,
      source: unit.source,
    })),
  });
  const selection = spawnSync(
    "python3",
    ["-I", "-S", "-B", join(sourceRoot, "src/cad/payload_definitions.py")],
    {
      input: encoded,
      encoding: "utf8",
      timeout: 30000,
      maxBuffer: Math.max(1024 * 1024, Buffer.byteLength(encoded) * 2),
    }
  );
  if (selection.error || selection.status !== 0)
    throw new Error(
      "CAD typing closure failed: " +
        (selection.error?.message ?? selection.stderr)
    );
  const indices: unknown = JSON.parse(selection.stdout);
  if (
    !Array.isArray(indices) ||
    indices.some(
      (index) => !Number.isInteger(index) || index < 0 || index >= typing.length
    ) ||
    new Set(indices).size !== indices.length
  )
    throw new Error("Invalid CAD typing closure");
  if (!indices.length) return units;
  const declaration = indices
    .map((index: number) => typing[index]!)
    .map((unit) =>
      unit.source
        .trimEnd()
        .split("\n")
        .map((line) => (line ? `    ${line}` : ""))
        .join("\n")
    )
    .join("\n");
  const firstDefinition = units.findIndex(
    (unit) => !/^(import |from )/.test(unit.source)
  );
  units.splice(firstDefinition < 0 ? units.length : firstDefinition, 0, {
    id: "cad.registered-types",
    filename: "<cad-registered-types>",
    role: "runtime",
    source:
      "from typing import TYPE_CHECKING\nif TYPE_CHECKING:\n" +
      declaration +
      "\n",
  });
  return units;
};
