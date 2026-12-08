import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { BrokerPort, JsonValue } from "../contracts";
import { decodeExecuteRequest } from "../contracts";
import { preparePythonArtifact } from "../python/artifact";
import type { SourceInput } from "../python/artifact";
import { cadFileHelperRegistry } from "./file-helper-registry";
import type {
  CadFileHelper,
  CadFileHelperRegistry,
  CadApplicationMethodModule,
  CadApplicationMethodPreparationOptions,
  CadExecution,
  CadMethodModule,
  CadMethodTarget,
  CadOperationInput,
  CadRegisteredMethodModule,
  CadRuntime,
  CadRuntimeOptions,
  CadScriptExecution,
  CadScriptInput,
  CadSourcePlan,
  PreparedCadMethod,
  PreparedCadOperation,
  PreparedCadScript,
} from "./types";
import {
  analyzeCadFileSource,
  compileCadFileCallWrappers,
  mergeCadFileTypeCheckPreludes,
  prepareRegisteredCadSources,
  validateCadFileSourceBindings,
} from "./source-registry";

const wrapperUnit = (source: string) => ({
  id: "cad.wrapper",
  filename: "<cad-wrapper>",
  role: "wrapper" as const,
  source,
});

const loadCompiledModule = createRequire(__filename);

const validateFileHelperRegistry = (registry: CadFileHelperRegistry): void => {
  for (const [label, name] of [
    ["facade", registry.facadeName],
    ["module", registry.importedModuleName],
    ["runtime facade", registry.runtimeFacadeName],
  ] as const) {
    if (!/^[A-Za-z_]\w*$/.test(name))
      throw new Error(`Invalid registered CAD file ${label} name`);
  }
  const helperNames = new Set<string>();
  for (const helper of registry.helpers) {
    if (!/^[A-Za-z_]\w*$/.test(helper.name) || helperNames.has(helper.name))
      throw new Error(`Duplicate or invalid CAD file helper: ${helper.name}`);
    helperNames.add(helper.name);
    if (
      helper.kind !== "dispatch" &&
      (!helper.expression?.trim() || !helper.typeAnnotation?.trim())
    )
      throw new Error(`Incomplete registered CAD file helper: ${helper.name}`);
    if (helper.kind === "dispatch" && helper.expression !== undefined)
      throw new Error(
        `Dispatch helper must be compiled from file call sites: ${helper.name}`
      );
  }
};

const fileFacadeSource = (
  registry: CadFileHelperRegistry,
  helpers: readonly CadFileHelper[]
): string => {
  const body: string[] = [];
  for (const helper of helpers) {
    switch (helper.kind) {
      case "value":
        body.push(
          `    ${helper.name}: "${helper.typeAnnotation}" = ${helper.expression}`
        );
        break;
      case "property":
        body.push(
          `    @property\n    def ${helper.name}(self) -> "${helper.typeAnnotation}":\n        return ${helper.expression}`
        );
        break;
      case "callable":
        body.push(
          `    ${helper.name}: "${helper.typeAnnotation}" = staticmethod(${helper.expression})`
        );
        break;
      case "dispatch":
        break;
    }
  }
  return [
    `class ${registry.runtimeFacadeName}:`,
    ...(body.length ? body : ["    pass"]),
    "",
    `${registry.facadeName} = ${registry.runtimeFacadeName}()`,
    "",
  ].join("\n");
};

const appendSourceUnit = (
  units: Map<string, SourceInput>,
  filenames: Set<string>,
  unit: SourceInput,
  owner: string
): void => {
  const source = unit.source.trim();
  if (
    unit.role === "runtime" &&
    /^(?:import |from )/.test(source) &&
    !source.includes("\n") &&
    [...units.values()].some(
      (candidate) =>
        candidate.role === "runtime" && candidate.source.trim() === source
    )
  )
    return;
  const previous = units.get(unit.id);
  if (previous) {
    if (
      previous.filename === unit.filename &&
      previous.source === unit.source &&
      previous.role === unit.role
    )
      return;
    if (unit.id !== "cad.registered-types")
      throw new Error(`Conflicting registered CAD source unit: ${unit.id}`);
    unit = {
      ...unit,
      id: `${unit.id}.${owner}`,
      filename: `${unit.filename}#${owner}`,
    };
  }
  if (filenames.has(unit.filename))
    throw new Error(`Duplicate composed CAD source filename: ${unit.filename}`);
  units.set(unit.id, unit);
  filenames.add(unit.filename);
};

const replaceFileCallSites = (
  source: string,
  header: string,
  calls: readonly {
    readonly operation: string;
    readonly data: import("../contracts").JsonValue;
    readonly startByte: number;
    readonly endByte: number;
  }[],
  names: ReadonlyMap<string, string>
): string => {
  const bodyBytes = Buffer.from(source, "utf8");
  const headerBytes = Buffer.byteLength(header, "utf8");
  const edits = calls.map((call) => {
    const key = JSON.stringify([call.operation, call.data]);
    const name = names.get(key);
    const startByte = call.startByte - headerBytes;
    const endByte = call.endByte - headerBytes;
    if (
      name === undefined ||
      startByte < 0 ||
      endByte <= startByte ||
      endByte > bodyBytes.byteLength
    )
      throw new Error("Invalid generated CAD file call source span");
    const start = bodyBytes.subarray(0, startByte).toString("utf8").length;
    const end = bodyBytes.subarray(0, endByte).toString("utf8").length;
    return { start, end, replacement: `${name}()` };
  });
  let result = source;
  for (const edit of edits.sort((a, b) => b.start - a.start))
    result =
      result.slice(0, edit.start) + edit.replacement + result.slice(edit.end);
  return result;
};

const removeUnusedFacadeImports = (
  source: string,
  aliases: readonly string[],
  facadeName: string
): string => {
  const prefixes = new Set(aliases.map((alias) => `${alias} = ${facadeName}`));
  return (source.match(/[^\n]*\n|[^\n]+$/g) ?? [])
    .map((line) => {
      const newline = line.endsWith("\r\n")
        ? "\r\n"
        : line.endsWith("\n")
          ? "\n"
          : "";
      const content = line.slice(0, line.length - newline.length);
      const prefix = [...prefixes].find((candidate) =>
        content.startsWith(candidate)
      );
      if (prefix === undefined) return line;
      const suffix = content.slice(prefix.length);
      if (suffix.trim() && !suffix.trimStart().startsWith("#"))
        throw new Error("Invalid generated CAD file import binding");
      const comment = suffix.trimStart();
      return `${comment.startsWith("#") ? comment : ""}${newline}`;
    })
    .join("");
};

const getCadMethodTargetKind = (method: unknown): CadMethodTarget["kind"] => {
  if (typeof method !== "object" || method === null)
    throw new Error("Unsupported CAD method target");
  if (!("target" in method)) return "document";

  const target = method.target;
  if (
    typeof target === "object" &&
    target !== null &&
    "kind" in target &&
    (target.kind === "document" || target.kind === "application")
  )
    return target.kind;

  throw new Error("Unsupported CAD method target");
};

export const isCadApplicationMethodModule = (
  method: CadRegisteredMethodModule
): method is CadApplicationMethodModule =>
  getCadMethodTargetKind(method) === "application";

export const isCadDocumentMethodModule = (
  method: CadRegisteredMethodModule
): method is CadMethodModule => getCadMethodTargetKind(method) === "document";

export const loadRegisteredCadMethodModules = (
  directory: string
): readonly CadRegisteredMethodModule[] =>
  readdirSync(directory)
    .filter((filename) => filename.endsWith(".js") && filename !== "index.js")
    .sort()
    .map((filename) => {
      const loaded: unknown = loadCompiledModule(join(directory, filename));
      if (
        typeof loaded !== "object" ||
        loaded === null ||
        !("cadMethod" in loaded)
      )
        throw new Error(
          `CAD method module has no cadMethod export: ${filename}`
        );
      const method = loaded.cadMethod;
      getCadMethodTargetKind(method);
      return method as CadRegisteredMethodModule;
    });

/** Backwards-compatible document runtime registry. */
export const loadCadMethodModules = (
  directory: string
): readonly CadMethodModule[] =>
  loadRegisteredCadMethodModules(directory).filter(isCadDocumentMethodModule);

interface CadCompilerMethod<Input> {
  readonly operation: string;
  readonly roots: readonly string[] | ((input: Input) => readonly string[]);
  readonly conditions:
    | Readonly<Record<string, boolean>>
    | ((input: Input) => Readonly<Record<string, boolean>>);
  readonly definitions: CadSourcePlan["definitions"];
  readonly sources: CadSourcePlan["sources"];
  readonly selectSourcePlan?: (
    input: Input
  ) => Pick<CadSourcePlan, "definitions" | "sources">;
  readonly typingSources?:
    | CadSourcePlan["typingSources"]
    | ((input: Input) => NonNullable<CadSourcePlan["typingSources"]>);
  readonly typeCheckSources?:
    | CadSourcePlan["typeCheckSources"]
    | ((input: Input) => NonNullable<CadSourcePlan["typeCheckSources"]>);
  readonly buildWrapper: (input: Input) => string;
}

const prepareMethodArtifact = <Input>(
  sourceRoot: string,
  method: CadCompilerMethod<Input>,
  input: Input,
  detachTypeCheckSources = false
): PreparedCadMethod => {
  const roots =
    typeof method.roots === "function" ? method.roots(input) : method.roots;
  const typingSources =
    typeof method.typingSources === "function"
      ? method.typingSources(input)
      : method.typingSources;
  const typeCheckSources =
    typeof method.typeCheckSources === "function"
      ? method.typeCheckSources(input)
      : method.typeCheckSources;
  const selectedSourcePlan = method.selectSourcePlan?.(input);
  const sourcePlan = {
    operation: method.operation,
    definitions: [...(selectedSourcePlan?.definitions ?? method.definitions)],
    sources: [...(selectedSourcePlan?.sources ?? method.sources)],
    roots: [...roots],
    conditions:
      typeof method.conditions === "function"
        ? method.conditions(input)
        : method.conditions,
    ...(typingSources === undefined ? {} : { typingSources }),
    ...(typeCheckSources === undefined ? {} : { typeCheckSources }),
  };
  const wrapperSource = method.buildWrapper(input);
  if (typeof wrapperSource !== "string" || !wrapperSource.trim())
    throw new Error(
      `CAD method returned an empty wrapper: ${method.operation}`
    );
  const sources = prepareRegisteredCadSources(
    sourceRoot,
    sourcePlan,
    wrapperSource,
    detachTypeCheckSources
  );
  const artifact = preparePythonArtifact([
    ...sources.sources,
    wrapperUnit(wrapperSource),
  ]);
  return Object.freeze({
    operation: method.operation,
    artifact,
    sourceHash: artifact.sha256,
    ...(sources.typeCheckPrelude === undefined
      ? {}
      : { typeCheckPrelude: sources.typeCheckPrelude }),
  });
};

/** Compile an application-target method through the shared registry and artifact compiler. */
export const prepareCadMethod = (
  options: CadApplicationMethodPreparationOptions
): PreparedCadMethod => {
  const { method, input } = options;
  if (
    method.target.kind !== "application" ||
    input.target.kind !== "application"
  )
    throw new Error("CAD method target does not match application input");
  if ("document" in input)
    throw new Error(
      "Application-target CAD input cannot include a document pin"
    );
  return prepareMethodArtifact(
    options.sourceRoot,
    method,
    input,
    options.detachTypeCheckSources
  );
};

export const createCadRuntime = (options: CadRuntimeOptions): CadRuntime => {
  const methods = new Map<string, CadMethodModule>();
  for (const method of options.methods) {
    if (getCadMethodTargetKind(method) === "application")
      throw new Error(
        `Application-target CAD method cannot enter the document runtime: ${method.operation}`
      );
    if (!method.operation || methods.has(method.operation))
      throw new Error(`Duplicate or empty CAD operation: ${method.operation}`);
    methods.set(method.operation, method);
  }
  const fileHelperRegistry =
    options.fileHelperRegistry ?? cadFileHelperRegistry;
  validateFileHelperRegistry(fileHelperRegistry);

  const prepare = (input: CadOperationInput): PreparedCadOperation => {
    const method = methods.get(input.operation);
    if (!method) throw new Error(`Unknown CAD operation: ${input.operation}`);
    const buildInput = {
      data: input.data,
      document: input.document,
    };
    const preparedMethod = prepareMethodArtifact(
      options.sourceRoot,
      method,
      buildInput,
      options.detachTypeCheckSources
    );
    const request = decodeExecuteRequest({
      requestId: input.requestId ?? randomUUID(),
      code: preparedMethod.artifact.script,
      document: input.document,
      ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
      ...(method.resultMode === undefined
        ? {}
        : { resultMode: method.resultMode }),
      ...(method.activateDocument === undefined
        ? {}
        : { activateDocument: method.activateDocument }),
      ...(method.documentBinding === undefined
        ? {}
        : { documentBinding: method.documentBinding }),
    });
    return Object.freeze({
      operation: input.operation,
      request,
      artifact: preparedMethod.artifact,
      sourceHash: preparedMethod.sourceHash,
      ...(preparedMethod.typeCheckPrelude === undefined
        ? {}
        : { typeCheckPrelude: preparedMethod.typeCheckPrelude }),
    });
  };

  const inspectScriptSource = (source: string) => {
    const analysis = analyzeCadFileSource(options.sourceRoot, source, {
      facadeName: fileHelperRegistry.facadeName,
      importedModuleName: fileHelperRegistry.importedModuleName,
      helpers: fileHelperRegistry.helpers.map(({ name, kind }) => ({
        name,
        kind,
      })),
      reservedNames: [
        fileHelperRegistry.runtimeFacadeName,
        ...fileHelperRegistry.definitions.map(({ symbol }) => symbol),
        ...fileHelperRegistry.sources.map(({ symbol }) => symbol),
        ...(fileHelperRegistry.typingSources ?? []).map(({ symbol }) => symbol),
      ],
    });
    for (const call of analysis.calls)
      if (!methods.has(call.operation))
        throw new Error(`Unknown CAD file operation: ${call.operation}`);
    return analysis;
  };

  const prepareScript = (input: CadScriptInput): PreparedCadScript => {
    if (!input.filename.trim())
      throw new Error("CAD file source filename must be nonempty");
    const helperRegistry = fileHelperRegistry;
    const analysis = inspectScriptSource(input.source);

    const orderedCalls = [...analysis.calls].sort(
      (left, right) => left.startByte - right.startByte
    );
    const uniqueCalls = new Map<
      string,
      {
        readonly operation: string;
        readonly data: JsonValue;
        readonly name: string;
      }
    >();
    const callSiteCounts = new Map<string, number>();
    for (const call of orderedCalls) {
      const key = JSON.stringify([call.operation, call.data]);
      if (!uniqueCalls.has(key))
        uniqueCalls.set(key, {
          operation: call.operation,
          data: call.data,
          name: `_swarm_file_call_${String(uniqueCalls.size).padStart(4, "0")}`,
        });
      callSiteCounts.set(key, (callSiteCounts.get(key) ?? 0) + 1);
    }

    const sourceUnits = new Map<string, SourceInput>();
    const sourceFilenames = new Set<string>();
    const wrapperInputs: { name: string; source: string }[] = [];
    const runtimeTypeSources: string[] = [];
    const operationTypeCheckPreludes: string[] = [];
    const callPlans: {
      operation: string;
      data: JsonValue;
      operationSourceHash: string;
      callSiteCount: number;
    }[] = [];
    for (const call of uniqueCalls.values()) {
      const prepared = prepare({
        operation: call.operation,
        data: call.data,
        document: input.document,
        requestId: input.requestId,
        ...(input.timeoutMs === undefined
          ? {}
          : { timeoutMs: input.timeoutMs }),
      });
      callPlans.push({
        operation: call.operation,
        data: call.data,
        operationSourceHash: prepared.sourceHash,
        callSiteCount: callSiteCounts.get(
          JSON.stringify([call.operation, call.data])
        )!,
      });
      if (prepared.request.activateDocument !== false)
        throw new Error(
          `CAD file operation requires non-activating execution: ${call.operation}`
        );
      const wrapper = prepared.artifact.units.find(
        (unit) => unit.id === "cad.wrapper"
      );
      if (!wrapper)
        throw new Error(
          `Missing compiled CAD file operation wrapper: ${call.operation}`
        );
      wrapperInputs.push({ name: call.name, source: wrapper.source });
      for (const unit of prepared.artifact.units) {
        if (unit.id === "cad.wrapper") continue;
        if (
          unit.id === "cad.registered-types" ||
          unit.id.startsWith("cad.registered-types.")
        ) {
          (options.detachTypeCheckSources
            ? operationTypeCheckPreludes
            : runtimeTypeSources
          ).push(unit.source);
          continue;
        }
        appendSourceUnit(sourceUnits, sourceFilenames, unit, call.name);
      }
      if (prepared.typeCheckPrelude)
        operationTypeCheckPreludes.push(prepared.typeCheckPrelude);
    }

    const compiledWrappers = compileCadFileCallWrappers(
      options.sourceRoot,
      wrapperInputs
    );
    const wrapperImportSources: string[] = [];
    wrapperInputs.forEach(({ name }, index) => {
      const wrapper = compiledWrappers[index];
      if (wrapper === undefined)
        throw new Error("Missing compiled CAD file operation wrapper");
      wrapperImportSources.push(...wrapper.imports);
      appendSourceUnit(
        sourceUnits,
        sourceFilenames,
        {
          id: `cad.file.call.${index}`,
          filename: `<cad-file-call-${index}>`,
          source: wrapper.source,
          role: "wrapper",
        },
        name
      );
    });

    const selectedHelpers = analysis.members.map((name) => {
      const helper = helperRegistry.helpers.find(
        (candidate) => candidate.name === name
      );
      if (!helper) throw new Error(`Unregistered CAD file helper: ${name}`);
      return helper;
    });
    const runtimeHelpers = selectedHelpers.filter(
      (helper) => helper.kind !== "dispatch"
    );
    const facadeCode =
      runtimeHelpers.length > 0
        ? fileFacadeSource(helperRegistry, runtimeHelpers)
        : "";
    if (runtimeHelpers.length) {
      const helperPlan = {
        operation: "cad.file.helpers",
        roots: runtimeHelpers.flatMap((helper) => helper.roots ?? []),
        conditions: {},
        definitions: helperRegistry.definitions,
        sources: helperRegistry.sources,
        typingSources: helperRegistry.typingSources ?? [],
        buildWrapper: () => facadeCode,
      };
      const preparedHelpers = prepareRegisteredCadSources(
        options.sourceRoot,
        helperPlan,
        facadeCode,
        options.detachTypeCheckSources
      );
      for (const unit of preparedHelpers.sources) {
        if (
          unit.id === "cad.registered-types" ||
          unit.id.startsWith("cad.registered-types.")
        ) {
          (options.detachTypeCheckSources
            ? operationTypeCheckPreludes
            : runtimeTypeSources
          ).push(unit.source);
          continue;
        }
        appendSourceUnit(sourceUnits, sourceFilenames, unit, "file-helpers");
      }
      if (preparedHelpers.typeCheckPrelude)
        operationTypeCheckPreludes.push(preparedHelpers.typeCheckPrelude);
    }

    const callNames = new Map(
      [...uniqueCalls].map(([key, call]) => [key, call.name] as const)
    );
    const rewrittenCalls = replaceFileCallSites(
      analysis.body,
      analysis.header,
      analysis.calls,
      callNames
    );
    const rewrittenBody =
      runtimeHelpers.length > 0
        ? rewrittenCalls
        : removeUnusedFacadeImports(
            rewrittenCalls,
            analysis.facadeAliases,
            helperRegistry.facadeName
          );
    const mergedPreludes = mergeCadFileTypeCheckPreludes(
      options.sourceRoot,
      runtimeTypeSources,
      operationTypeCheckPreludes,
      [
        input.source,
        ...[...sourceUnits.values()].map(({ source }) => source),
        ...(facadeCode ? [facadeCode] : []),
      ],
      wrapperImportSources
    );
    mergedPreludes.wrapperImports.forEach((source, index) => {
      appendSourceUnit(
        sourceUnits,
        sourceFilenames,
        {
          id: `cad.file.wrapper-import.${index}`,
          filename: `<cad-file-wrapper-import-${index}>`,
          source,
          role: "runtime",
        },
        "wrapper-import"
      );
    });
    if (facadeCode) {
      appendSourceUnit(
        sourceUnits,
        sourceFilenames,
        {
          id: "cad.file.facade",
          filename: "<cad-file-facade>",
          source: facadeCode,
          role: "wrapper",
        },
        "file-facade"
      );
    }
    const artifactSourceUnits = [...sourceUnits.values()];
    if (mergedPreludes.runtimePrelude) {
      const firstDefinition = artifactSourceUnits.findIndex(
        ({ source }) => !/^(?:import |from )/.test(source.trim())
      );
      artifactSourceUnits.splice(
        firstDefinition < 0 ? artifactSourceUnits.length : firstDefinition,
        0,
        {
          id: "cad.file.registered-types",
          filename: "<cad-file-registered-types>",
          source: mergedPreludes.runtimePrelude,
          role: "runtime",
        }
      );
    }
    validateCadFileSourceBindings(options.sourceRoot, input.source, [
      ...artifactSourceUnits.map(({ source }) => source),
      "run(None)\n",
    ]);
    const headerUnit: SourceInput | undefined = analysis.header
      ? {
          id: "cad.file.header",
          filename: `${input.filename}#header`,
          source: analysis.header,
          role: "user",
        }
      : undefined;
    const bodyUnit: SourceInput = {
      id: "cad.file.source",
      filename: `${input.filename}#source`,
      source: rewrittenBody,
      role: "user",
      sourceStartLine: analysis.header.split("\n").length,
    };
    const entrypointUnit: SourceInput = {
      id: "cad.file.entrypoint",
      filename: "<cad-file-entrypoint>",
      source: "run(None)\n",
      role: "wrapper",
    };
    const artifact = preparePythonArtifact([
      ...(headerUnit ? [headerUnit] : []),
      ...artifactSourceUnits,
      bodyUnit,
      entrypointUnit,
    ]);
    const request = decodeExecuteRequest({
      requestId: input.requestId,
      code: artifact.script,
      document: input.document,
      ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
      resultMode: "none",
      activateDocument: false,
      documentBinding: "__swarm_document__",
    });
    return Object.freeze({
      operation: "cad.file",
      request,
      artifact,
      sourceHash: artifact.sha256,
      sourceFilename: input.filename,
      callPlans: Object.freeze(callPlans.map((plan) => Object.freeze(plan))),
      ...(mergedPreludes.typeCheckPrelude
        ? { typeCheckPrelude: mergedPreludes.typeCheckPrelude }
        : {}),
    });
  };

  return Object.freeze({
    prepare,
    validateScriptSource: (source: string) => {
      inspectScriptSource(source);
    },
    prepareScript,
    execute: async (
      broker: BrokerPort,
      clientId: string,
      input: CadOperationInput
    ): Promise<CadExecution> => {
      const prepared = prepare(input);
      if (prepared.typeCheckPrelude !== undefined)
        throw new Error(
          "This CAD operation requires host-side compilation and admission."
        );
      const job = await broker.submit(clientId, prepared.request);
      return Object.freeze({ ...prepared, job });
    },
    executeScript: async (
      broker: BrokerPort,
      clientId: string,
      input: CadScriptInput
    ): Promise<CadScriptExecution> => {
      const prepared = prepareScript(input);
      if (prepared.typeCheckPrelude !== undefined)
        throw new Error(
          "This CAD file requires host-side compilation and admission."
        );
      const job = await broker.submit(clientId, prepared.request);
      return Object.freeze({ ...prepared, job });
    },
  });
};

export const loadPackagedCadMethodModules = (): readonly CadMethodModule[] =>
  loadCadMethodModules(join(__dirname, "methods"));

export const loadPackagedCadRegisteredMethodModules =
  (): readonly CadRegisteredMethodModule[] =>
    loadRegisteredCadMethodModules(join(__dirname, "methods"));

export const createPackagedCadRuntime = (): CadRuntime =>
  createCadRuntime({
    sourceRoot: resolve(__dirname, "../.."),
    methods: loadPackagedCadMethodModules(),
    fileHelperRegistry: cadFileHelperRegistry,
  });
