import { createPackagedCadRuntime } from "./compiler";
import type { BrokerPort } from "../contracts";
import type { CadOperationInput, CadRuntime } from "./types";

export {
  createCadRuntime,
  createPackagedCadRuntime,
  loadCadMethodModules,
  loadPackagedCadMethodModules,
} from "./compiler";
export { planPayloadDependencies } from "./source-registry";
export type {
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
} from "./types";

const packagedRuntime: CadRuntime = createPackagedCadRuntime();

export const prepareCadOperation = (input: CadOperationInput) =>
  packagedRuntime.prepare(input);

export const executeCadOperation = (
  broker: BrokerPort,
  clientId: string,
  input: CadOperationInput
) => packagedRuntime.execute(broker, clientId, input);
