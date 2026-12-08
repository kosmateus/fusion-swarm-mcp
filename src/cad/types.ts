import type {
  BrokerPort,
  DocumentPin,
  ExecuteRequest,
  JobView,
  JsonValue,
  ResultMode,
} from "../contracts";
import type { PreparedPythonArtifact } from "../python/types";
import type { CadObservedPlanner } from "./observed-advance";
import type { CadObservedBuildFence } from "./observed-build";
import type { CadOperationInput } from "./operation-input";

export type { CadOperationInput } from "./operation-input";

export interface CadSourceDependency {
  readonly symbol: string;
  readonly when?: string;
}

export interface CadSourceDefinition {
  readonly symbol: string;
  readonly sourceId: string;
  readonly dependencies: readonly CadSourceDependency[];
}

export interface CadSourceReference {
  readonly id: string;
  readonly filename: string;
  readonly symbol: string;
  readonly importName?: string;
  readonly guard?: string;
  readonly typeOnly?: boolean;
  readonly nullArguments?: readonly string[];
  readonly members?: readonly string[];
  readonly typingMembers?: readonly string[];
  readonly typeOnlyClassName?: string;
  readonly typeOnlyProtocol?: boolean;
  readonly bindings?: Readonly<Record<string, Readonly<Record<string, null>>>>;
  /** Explicit type-variable specialization; runtime statements are unchanged. */
  readonly annotationBindings?: readonly {
    readonly symbol: string;
    readonly replacement: string;
    readonly kind?: "concrete" | "concreteBound";
    readonly when?: string;
  }[];
}

export interface CadMethodBuildInput {
  readonly data: JsonValue;
  readonly document: DocumentPin;
}

export interface CadDocumentMethodTarget {
  readonly kind: "document";
}

export interface CadApplicationMethodTarget {
  readonly kind: "application";
}

export type CadMethodTarget =
  CadDocumentMethodTarget | CadApplicationMethodTarget;

/** Application builders receive application scope, never a synthetic document pin. */
export interface CadApplicationMethodBuildInput {
  readonly data: JsonValue;
  readonly target: CadApplicationMethodTarget;
  readonly document?: never;
}

interface CadMethodModuleDefinition<Input> {
  readonly operation: string;
  readonly resultMode?: ResultMode;
  readonly roots: readonly string[] | ((input: Input) => readonly string[]);
  readonly conditions:
    | Readonly<Record<string, boolean>>
    | ((input: Input) => Readonly<Record<string, boolean>>);
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly selectSourcePlan?: (
    input: Input
  ) => Pick<CadSourcePlan, "definitions" | "sources">;
  readonly typingSources?:
    | readonly CadSourceReference[]
    | ((input: Input) => readonly CadSourceReference[]);
  readonly typeCheckSources?:
    | readonly CadSourceReference[]
    | ((input: Input) => readonly CadSourceReference[]);
  readonly buildWrapper: (input: Input) => string;
}

/** One independently-owned document CAD operation module and its source plan. */
export interface CadMethodModule extends CadMethodModuleDefinition<CadMethodBuildInput> {
  readonly target?: CadDocumentMethodTarget;
  /** Host-only planner inputs; never accepted from an OperationRequest. */
  readonly createObservedPlanner?: (options: {
    readonly sourceRoot: string;
    readonly build: CadObservedBuildFence;
  }) => CadObservedPlanner;
  readonly activateDocument?: boolean;
  readonly documentBinding?: ExecuteRequest["documentBinding"];
}

export interface CadFileHelper {
  /** Public member name below the registered file facade. */
  readonly name: string;
  /** Trusted generated expression used to bind this helper into the facade. */
  readonly expression?: string;
  /** Exact static type annotation for this generated facade member. */
  readonly typeAnnotation?: string;
  readonly roots?: readonly string[];
  /** `dispatch` helpers require statically resolved operation calls. */
  readonly kind: "value" | "property" | "callable" | "dispatch";
}

export interface CadFileHelperRegistry {
  readonly facadeName: string;
  readonly importedModuleName: string;
  readonly runtimeFacadeName: string;
  readonly helpers: readonly CadFileHelper[];
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typingSources?: readonly CadSourceReference[];
}

/** Application modules use the same registry but never receive a document pin. */
export interface CadApplicationMethodModule extends CadMethodModuleDefinition<CadApplicationMethodBuildInput> {
  readonly target: CadApplicationMethodTarget;
}

export type CadRegisteredMethodModule =
  CadMethodModule | CadApplicationMethodModule;

/** A document method after method-specific source selection is resolved. */
export type CadSourcePlan = Omit<
  CadMethodModule,
  | "conditions"
  | "roots"
  | "selectSourcePlan"
  | "typingSources"
  | "typeCheckSources"
> & {
  readonly roots: readonly string[];
  readonly conditions: Readonly<Record<string, boolean>>;
  readonly typingSources?: readonly CadSourceReference[];
  readonly typeCheckSources?: readonly CadSourceReference[];
};

export interface PreparedCadMethod {
  readonly operation: string;
  readonly artifact: PreparedPythonArtifact;
  readonly sourceHash: string;
  /** Host-only declarations; never a public ExecuteRequest field. */
  readonly typeCheckPrelude?: string;
}

export interface PreparedCadOperation {
  readonly operation: string;
  readonly request: ExecuteRequest;
  readonly artifact: PreparedPythonArtifact;
  readonly sourceHash: string;
  /** Host-only declarations; never a public ExecuteRequest field. */
  readonly typeCheckPrelude?: string;
}

export interface CadScriptInput {
  readonly source: string;
  readonly filename: string;
  readonly document: DocumentPin;
  readonly requestId: string;
  readonly timeoutMs?: number;
}

export interface PreparedCadScript extends PreparedCadOperation {
  readonly sourceFilename: string;
  readonly callPlans: readonly {
    readonly operation: string;
    readonly data: JsonValue;
    readonly operationSourceHash: string;
    readonly callSiteCount: number;
  }[];
}

export interface CadScriptExecution extends PreparedCadScript {
  readonly job: JobView;
}

export interface CadApplicationMethodPreparationOptions {
  readonly sourceRoot: string;
  readonly detachTypeCheckSources?: boolean;
  readonly method: CadApplicationMethodModule;
  readonly input: CadApplicationMethodBuildInput;
}

export interface CadExecution extends PreparedCadOperation {
  readonly job: JobView;
}

export interface CadRuntime {
  prepare(input: CadOperationInput): PreparedCadOperation;
  /** Caller preflight only; the host repeats compilation and trusted admission. */
  validateScriptSource(source: string): void;
  prepareScript(input: CadScriptInput): PreparedCadScript;
  execute(
    broker: BrokerPort,
    clientId: string,
    input: CadOperationInput
  ): Promise<CadExecution>;
  executeScript(
    broker: BrokerPort,
    clientId: string,
    input: CadScriptInput
  ): Promise<CadScriptExecution>;
}

export interface CadRuntimeOptions {
  readonly sourceRoot: string;
  readonly methods: readonly CadMethodModule[];
  readonly fileHelperRegistry?: CadFileHelperRegistry;
  /** Host admission only; legacy callers retain self-contained typing guards. */
  readonly detachTypeCheckSources?: boolean;
}
