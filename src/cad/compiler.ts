import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import type { BrokerPort } from "../contracts";
import { decodeExecuteRequest } from "../contracts";
import { preparePythonArtifact } from "../python/artifact";
import type {
  CadExecution,
  CadMethodModule,
  CadOperationInput,
  CadRuntime,
  CadRuntimeOptions,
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

export const loadCadMethodModules = (
  directory: string
): readonly CadMethodModule[] => {
  return readdirSync(directory)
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
      return loaded.cadMethod as CadMethodModule;
    });
};

export const createCadRuntime = (options: CadRuntimeOptions): CadRuntime => {
  const methods = new Map<string, CadMethodModule>();
  for (const method of options.methods) {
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
    const roots =
      typeof method.roots === "function"
        ? method.roots(buildInput)
        : method.roots;
    const typingSources =
      typeof method.typingSources === "function"
        ? method.typingSources(buildInput)
        : method.typingSources;
    const typeCheckSources =
      typeof method.typeCheckSources === "function"
        ? method.typeCheckSources(buildInput)
        : method.typeCheckSources;
    const selectedSourcePlan = method.selectSourcePlan?.(buildInput);
    const sourcePlan = {
      operation: method.operation,
      definitions: [...(selectedSourcePlan?.definitions ?? method.definitions)],
      sources: [...(selectedSourcePlan?.sources ?? method.sources)],
      buildWrapper: method.buildWrapper,
      roots: [...roots],
      conditions:
        typeof method.conditions === "function"
          ? method.conditions(buildInput)
          : method.conditions,
      ...(typingSources === undefined ? {} : { typingSources }),
      ...(typeCheckSources === undefined ? {} : { typeCheckSources }),
    };
    const wrapperSource = method.buildWrapper(buildInput);
    if (typeof wrapperSource !== "string" || !wrapperSource.trim())
      throw new Error(
        `CAD method returned an empty wrapper: ${input.operation}`
      );
    const sources = prepareRegisteredCadSources(
      options.sourceRoot,
      sourcePlan,
      wrapperSource,
      options.detachTypeCheckSources
    );
    const artifact = preparePythonArtifact([
      ...sources.sources,
      wrapperUnit(wrapperSource),
    ]);
    const request = decodeExecuteRequest({
      requestId: input.requestId ?? randomUUID(),
      code: artifact.script,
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
      artifact,
      sourceHash: artifact.sha256,
      ...(sources.typeCheckPrelude === undefined
        ? {}
        : { typeCheckPrelude: sources.typeCheckPrelude }),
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

export const createPackagedCadRuntime = (): CadRuntime =>
  createCadRuntime({
    sourceRoot: resolve(__dirname, "../.."),
    methods: loadPackagedCadMethodModules(),
  });
