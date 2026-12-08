import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import type { JsonValue } from "../contracts";
import type { SourceInput } from "../python/artifact";
import type { CadSourceDefinition, CadSourceReference } from "./types";

interface CadSourceRegistryPlan {
  readonly operation: string;
  readonly roots: readonly string[];
  readonly conditions: Readonly<Record<string, boolean>>;
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typingSources?: readonly CadSourceReference[];
  readonly typeCheckSources?: readonly CadSourceReference[];
}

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
  const visited = new Set<string>();
  const symbols: string[] = [];
  const visit = (symbol: string): void => {
    if (visited.has(symbol)) return;
    const definition = registry.get(symbol);
    if (!definition) throw new Error(`Missing payload definition: ${symbol}`);
    // Recursive source references are valid; emit every registered symbol once.
    visited.add(symbol);
    for (const dependency of definition.dependencies) {
      if (dependency.when !== undefined) {
        if (!Object.hasOwn(conditions, dependency.when))
          throw new Error(`Unresolved payload condition: ${dependency.when}`);
        if (!conditions[dependency.when]) continue;
      }
      visit(dependency.symbol);
    }
    symbols.push(symbol);
  };
  roots.forEach(visit);
  return symbols;
};

export interface CadFileSourceAnalysis {
  readonly header: string;
  readonly body: string;
  readonly members: readonly string[];
  readonly calls: readonly {
    readonly operation: string;
    readonly data: JsonValue;
    readonly line: number;
    readonly column: number;
    readonly startByte: number;
    readonly endByte: number;
  }[];
  readonly facadeAliases: readonly string[];
}

export interface CompiledCadFileCallWrapper {
  readonly name: string;
  readonly source: string;
  readonly imports: readonly string[];
}

export interface MergedCadFileTypePreludes {
  readonly runtimePrelude: string;
  readonly typeCheckPrelude: string;
  readonly wrapperImports: readonly string[];
}

const runPayloadExtractor = (
  sourceRoot: string,
  request: unknown,
  task: string
): unknown => {
  const canonicalRoot = realpathSync(sourceRoot);
  const extractor = resolveSourcePath(
    canonicalRoot,
    "src/cad/payload_definitions.py"
  );
  const encoded = JSON.stringify(request);
  const result = spawnSync("python3", ["-I", "-S", "-B", extractor], {
    input: encoded,
    encoding: "utf8",
    timeout: 30000,
    maxBuffer: Math.max(1024 * 1024, Buffer.byteLength(encoded) * 2),
  });
  if (result.error || result.status !== 0)
    throw new Error(
      `${task} failed closed: ${result.error?.message ?? result.stderr}`
    );
  return JSON.parse(result.stdout) as unknown;
};

export const analyzeCadFileSource = (
  sourceRoot: string,
  source: string,
  registry: {
    readonly facadeName: string;
    readonly importedModuleName: string;
    readonly helpers: readonly {
      readonly name: string;
      readonly kind: "value" | "property" | "callable" | "dispatch";
    }[];
    readonly reservedNames: readonly string[];
  }
): CadFileSourceAnalysis => {
  const parsed = runPayloadExtractor(
    sourceRoot,
    {
      cadFileAnalysis: {
        source,
        facadeName: registry.facadeName,
        moduleName: registry.importedModuleName,
        helpers: registry.helpers,
        reservedNames: registry.reservedNames,
        reservedPrefix: "_swarm_file_call_",
      },
    },
    "CAD file analysis"
  );
  if (
    parsed === null ||
    typeof parsed !== "object" ||
    !("header" in parsed) ||
    typeof parsed.header !== "string" ||
    !("body" in parsed) ||
    typeof parsed.body !== "string" ||
    !("members" in parsed) ||
    !Array.isArray(parsed.members) ||
    parsed.members.some((name) => typeof name !== "string") ||
    new Set(parsed.members).size !== parsed.members.length ||
    !("calls" in parsed) ||
    !Array.isArray(parsed.calls) ||
    parsed.calls.some(
      (call) =>
        call === null ||
        typeof call !== "object" ||
        !("operation" in call) ||
        typeof call.operation !== "string" ||
        !("data" in call) ||
        !("line" in call) ||
        !Number.isInteger(call.line) ||
        !("column" in call) ||
        !Number.isInteger(call.column) ||
        !("startByte" in call) ||
        !Number.isInteger(call.startByte) ||
        !("endByte" in call) ||
        !Number.isInteger(call.endByte) ||
        call.startByte < 0 ||
        call.endByte <= call.startByte
    ) ||
    !("facadeAliases" in parsed) ||
    !Array.isArray(parsed.facadeAliases) ||
    parsed.facadeAliases.some((name) => typeof name !== "string") ||
    new Set(parsed.facadeAliases).size !== parsed.facadeAliases.length
  )
    throw new Error("Invalid CAD file analysis response");
  return parsed as CadFileSourceAnalysis;
};

export const compileCadFileCallWrappers = (
  sourceRoot: string,
  wrappers: readonly { readonly name: string; readonly source: string }[]
): readonly CompiledCadFileCallWrapper[] => {
  const parsed = runPayloadExtractor(
    sourceRoot,
    {
      cadFileCallWrappers: { wrappers },
    },
    "CAD file operation wrapper compilation"
  );
  if (
    !Array.isArray(parsed) ||
    parsed.length !== wrappers.length ||
    parsed.some(
      (wrapper) =>
        wrapper === null ||
        typeof wrapper !== "object" ||
        !("name" in wrapper) ||
        typeof wrapper.name !== "string" ||
        !("source" in wrapper) ||
        typeof wrapper.source !== "string" ||
        !("imports" in wrapper) ||
        !Array.isArray(wrapper.imports) ||
        wrapper.imports.some((source: unknown) => typeof source !== "string")
    )
  )
    throw new Error("Invalid CAD file operation wrapper response");
  return parsed as readonly CompiledCadFileCallWrapper[];
};

export const mergeCadFileTypeCheckPreludes = (
  sourceRoot: string,
  runtimeTypeSources: readonly string[],
  typeCheckSources: readonly string[],
  runtimeSources: readonly string[],
  wrapperImports: readonly string[]
): MergedCadFileTypePreludes => {
  const parsed = runPayloadExtractor(
    sourceRoot,
    {
      cadFileTypeCheckPreludes: {
        runtimeTypeSources,
        typeCheckSources,
        runtimeSources,
        wrapperImports,
      },
    },
    "CAD file type-check prelude merge"
  );
  if (
    parsed === null ||
    typeof parsed !== "object" ||
    !("runtimePrelude" in parsed) ||
    typeof parsed.runtimePrelude !== "string" ||
    !("typeCheckPrelude" in parsed) ||
    typeof parsed.typeCheckPrelude !== "string" ||
    !("wrapperImports" in parsed) ||
    !Array.isArray(parsed.wrapperImports) ||
    parsed.wrapperImports.some((source) => typeof source !== "string")
  )
    throw new Error("Invalid CAD file type-check prelude response");
  return parsed as MergedCadFileTypePreludes;
};

export const validateCadFileSourceBindings = (
  sourceRoot: string,
  source: string,
  generatedSources: readonly string[]
): void => {
  const parsed = runPayloadExtractor(
    sourceRoot,
    {
      cadFileBindings: { source, generatedSources },
    },
    "CAD file binding validation"
  );
  if (parsed !== true)
    throw new Error("Invalid CAD file binding validation response");
};

const resolveSourcePath = (sourceRoot: string, filename: string): string => {
  if (isAbsolute(filename))
    throw new Error("CAD source filename must be relative to the repository");
  const canonicalFilename = realpathSync(resolve(sourceRoot, filename));
  const path = relative(sourceRoot, canonicalFilename);
  if (!path || path.startsWith("..") || isAbsolute(path))
    throw new Error("CAD source filename escapes the repository");
  return canonicalFilename;
};

export const loadCadSourceDefinitions = (
  sourceRoot: string,
  references: readonly CadSourceReference[]
): readonly SourceInput[] => {
  if (!references.length) return [];
  const canonicalRoot = realpathSync(sourceRoot);
  const extractor = resolveSourcePath(
    canonicalRoot,
    "src/cad/payload_definitions.py"
  );
  const ids = new Set<string>();
  const files = new Map<string, string>();
  const input = references.map((reference) => {
    if (ids.has(reference.id))
      throw new Error(`Duplicate canonical source ID: ${reference.id}`);
    ids.add(reference.id);
    const filename = resolveSourcePath(canonicalRoot, reference.filename);
    let source = files.get(reference.filename);
    if (source === undefined) {
      source = readFileSync(filename, "utf8");
      files.set(reference.filename, source);
    }
    return { ...reference, source };
  });
  const encoded = JSON.stringify({ definitions: input });
  const parsed = spawnSync("python3", ["-I", "-S", "-B", extractor], {
    input: encoded,
    encoding: "utf8",
    timeout: 30000,
    maxBuffer: Math.max(1024 * 1024, Buffer.byteLength(encoded) * 2),
  });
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

export const resolveCadSourceClosure = <Plan extends CadSourceRegistryPlan>(
  sourceRoot: string,
  method: Plan
): readonly SourceInput[] => {
  return resolveRegisteredCadSourceClosure(
    sourceRoot,
    method.definitions,
    method.roots,
    method.conditions,
    method.sources
  );
};

export const resolveRegisteredCadSourceClosure = (
  sourceRoot: string,
  sourceDefinitions: readonly CadSourceDefinition[],
  roots: readonly string[],
  conditions: Readonly<Record<string, boolean>>,
  references: readonly CadSourceReference[]
): readonly SourceInput[] => {
  const symbols = planPayloadDependencies(sourceDefinitions, roots, conditions);
  const byId = new Map<string, CadSourceReference>();
  for (const reference of references) {
    if (byId.has(reference.id))
      throw new Error(`Duplicate canonical source reference: ${reference.id}`);
    byId.set(reference.id, reference);
  }
  const definitionsBySymbol = new Map(
    sourceDefinitions.map((definition) => [definition.symbol, definition])
  );
  const sourceIds = new Set<string>();
  const selected = symbols.flatMap((symbol) => {
    const definition = definitionsBySymbol.get(symbol);
    if (!definition) throw new Error(`Missing payload definition: ${symbol}`);
    const reference = byId.get(definition.sourceId);
    if (!reference)
      throw new Error(
        `Missing canonical source reference: ${definition.sourceId}`
      );
    if (reference.symbol !== symbol)
      throw new Error(
        `Mismatched canonical source symbol: ${definition.sourceId}`
      );
    if (sourceIds.has(definition.sourceId)) return [];
    sourceIds.add(definition.sourceId);
    const { annotationBindings: declaredBindings, ...baseReference } =
      reference;
    const annotationBindings = declaredBindings
      ?.filter((binding) => {
        if (!binding.when) return true;
        const enabled = conditions[binding.when];
        if (enabled !== undefined && typeof enabled !== "boolean")
          throw new Error(`Invalid annotation condition: ${binding.when}`);
        // A specialization is opt-in; legacy static plans have no such flag.
        return enabled === true;
      })
      .map(({ symbol, replacement, kind }) => ({
        symbol,
        replacement,
        ...(kind === undefined ? {} : { kind }),
      }));
    return [
      {
        ...baseReference,
        ...(annotationBindings?.length ? { annotationBindings } : {}),
      },
    ];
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

export const prepareRegisteredCadSources = <Plan extends CadSourceRegistryPlan>(
  sourceRoot: string,
  method: Plan,
  wrapperSource: string,
  detachTypeCheckSources = false
): {
  readonly sources: readonly SourceInput[];
  readonly typeCheckPrelude?: string;
} => {
  const canonicalRoot = realpathSync(sourceRoot);
  const extractor = resolveSourcePath(
    canonicalRoot,
    "src/cad/payload_definitions.py"
  );
  const units = [...resolveCadSourceClosure(canonicalRoot, method)];
  const selectTyping = (typingReferences: readonly CadSourceReference[]) => {
    if (!typingReferences.length) return "";
    const typing = loadCadSourceDefinitions(
      canonicalRoot,
      typingReferences.map((reference) => ({ ...reference, typeOnly: true }))
    );
    const encoded = JSON.stringify({
      typingClosure: true,
      runtime: [...units.map((unit) => unit.source), wrapperSource],
      types: typing.map((unit, index) => ({
        symbol:
          typingReferences[index]!.typeOnlyClassName ??
          typingReferences[index]!.symbol,
        source: unit.source,
      })),
    });
    const selection = spawnSync("python3", ["-I", "-S", "-B", extractor], {
      input: encoded,
      encoding: "utf8",
      timeout: 30000,
      maxBuffer: Math.max(1024 * 1024, Buffer.byteLength(encoded) * 2),
    });
    if (selection.error || selection.status !== 0)
      throw new Error(
        "CAD typing closure failed: " +
          (selection.error?.message ?? selection.stderr)
      );
    const indices: unknown = JSON.parse(selection.stdout);
    if (
      !Array.isArray(indices) ||
      indices.some(
        (index) =>
          !Number.isInteger(index) || index < 0 || index >= typing.length
      ) ||
      new Set(indices).size !== indices.length
    )
      throw new Error("Invalid CAD typing closure");
    return indices
      .map((index: number) => typing[index]!)
      .map((unit) =>
        unit.source
          .trimEnd()
          .split("\n")
          .map((line) => (line ? `    ${line}` : ""))
          .join("\n")
      )
      .join("\n");
  };
  const prelude = (references: readonly CadSourceReference[]) => {
    const declaration = selectTyping(references);
    return declaration.length
      ? "from typing import TYPE_CHECKING\nif TYPE_CHECKING:\n" +
          declaration +
          "\n"
      : undefined;
  };
  const runtimeTyping = prelude([
    ...(method.typingSources ?? []),
    ...(detachTypeCheckSources ? [] : (method.typeCheckSources ?? [])),
  ]);
  if (runtimeTyping) {
    const firstDefinition = units.findIndex(
      (unit) => !/^(import |from )/.test(unit.source)
    );
    units.splice(firstDefinition < 0 ? units.length : firstDefinition, 0, {
      id: "cad.registered-types",
      filename: "<cad-registered-types>",
      role: "runtime",
      source: runtimeTyping,
    });
  }
  const typeCheckPrelude = detachTypeCheckSources
    ? prelude(method.typeCheckSources ?? [])
    : undefined;
  return {
    sources: units,
    ...(typeCheckPrelude === undefined ? {} : { typeCheckPrelude }),
  };
};
