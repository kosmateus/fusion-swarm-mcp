import { createPackagedCadRuntime } from "./compiler";
import type { BrokerPort } from "../contracts";
import type { CadOperationInput, CadRuntime } from "./types";

export {
  createCadRuntime,
  createPackagedCadRuntime,
  loadCadMethodModules,
  loadPackagedCadMethodModules,
} from "./compiler";
export {
  analyzeCadFileSource,
  compileCadFileCallWrappers,
  planPayloadDependencies,
  resolveRegisteredCadSourceClosure,
} from "./source-registry";
export { cadFileHelperRegistry } from "./file-helper-registry";
export { advanceObservedCad } from "./observed-advance";
export { createCadObservedBuildFence } from "./observed-build";
export type { CadObservedBuildFence } from "./observed-build";
export type {
  CadObservationJournal,
  CadObservedAdvance,
  CadObservedPlanner,
  CadObservedRoot,
  CadObservedStep,
} from "./observed-advance";
export { createCadObservedAliasPlanner } from "./observed-alias-planner";
export type { CadObservedAliasPreparation } from "./observed-alias-planner";
export {
  reduceCadObservedAliasPrefix,
  reduceCadObservedAliasBatchPrefix,
} from "./observed-alias-prefix";
export type {
  CadObservedAliasPrefix,
  CadObservedAliasReference,
} from "./observed-alias-prefix";
export type {
  CadFileHelper,
  CadFileHelperRegistry,
  CadScriptExecution,
  CadScriptInput,
  CadExecution,
  CadMethodBuildInput,
  CadMethodModule,
  CadOperationInput,
  CadRuntime,
  CadRuntimeOptions,
  CadSourceDefinition,
  CadSourceDependency,
  CadSourceReference,
  PreparedCadOperation,
  PreparedCadScript,
} from "./types";

const packagedRuntime: CadRuntime = createPackagedCadRuntime();

export const prepareCadOperation = (input: CadOperationInput) =>
  packagedRuntime.prepare(input);

export const executeCadOperation = (
  broker: BrokerPort,
  clientId: string,
  input: CadOperationInput
) => packagedRuntime.execute(broker, clientId, input);
