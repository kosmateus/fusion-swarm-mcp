import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { BrokerPort } from "../contracts";
import { decodeExecuteRequest } from "../contracts";
import { preparePythonArtifact } from "../python/artifact";
import type {
  CadApplicationMethodModule,
  CadApplicationMethodPreparationOptions,
  CadApplicationOperationInput,
  CadApplicationRuntime,
  CadApplicationRuntimeOptions,
  CadExecution,
  CadMethodModule,
  CadMethodTarget,
  CadOperationInput,
  CadRegisteredMethodModule,
  CadRuntime,
  CadRuntimeOptions,
  CadSourcePlan,
  PreparedCadMethod,
  PreparedCadOperation,
} from "./types";
import { prepareRegisteredCadSources } from "./source-registry";

const wrapperUnit = (source: string) => ({
  id: "cad.wrapper",
  filename: "<cad-wrapper>",
  role: "wrapper" as const,
  source,
});

const loadCompiledModule = createRequire(__filename);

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

export const createCadApplicationRuntime = (
  options: CadApplicationRuntimeOptions
): CadApplicationRuntime => {
  const methods = new Map<string, CadApplicationMethodModule>();
  for (const method of options.methods) {
    if (getCadMethodTargetKind(method) !== "application")
      throw new Error(
        `Document-target CAD method cannot enter the application runtime: ${method.operation}`
      );
    if (!method.operation || methods.has(method.operation))
      throw new Error(`Duplicate or empty CAD operation: ${method.operation}`);
    methods.set(method.operation, method);
  }
  return Object.freeze({
    prepare: (input: CadApplicationOperationInput): PreparedCadMethod => {
      const method = methods.get(input.operation);
      if (!method) throw new Error(`Unknown CAD operation: ${input.operation}`);
      return prepareCadMethod({
        sourceRoot: options.sourceRoot,
        method,
        input: {
          data: input.data,
          target: { kind: "application" },
        },
        ...(options.detachTypeCheckSources === undefined
          ? {}
          : { detachTypeCheckSources: options.detachTypeCheckSources }),
      });
    },
  });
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

  return Object.freeze({
    prepare,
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
  });
};

export const loadPackagedCadMethodModules = (): readonly CadMethodModule[] =>
  loadCadMethodModules(join(__dirname, "methods"));

export const loadPackagedCadRegisteredMethodModules =
  (): readonly CadRegisteredMethodModule[] =>
    loadRegisteredCadMethodModules(join(__dirname, "methods"));

export const loadPackagedCadApplicationMethodModules =
  (): readonly CadApplicationMethodModule[] =>
    loadPackagedCadRegisteredMethodModules().filter(
      isCadApplicationMethodModule
    );

export const createPackagedCadRuntime = (): CadRuntime =>
  createCadRuntime({
    sourceRoot: resolve(__dirname, "../.."),
    methods: loadPackagedCadMethodModules(),
  });

export const createPackagedCadApplicationRuntime = (): CadApplicationRuntime =>
  createCadApplicationRuntime({
    sourceRoot: resolve(__dirname, "../.."),
    methods: loadPackagedCadApplicationMethodModules(),
  });
