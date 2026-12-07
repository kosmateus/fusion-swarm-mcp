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

/** One independently-owned CAD operation module and its exact Python source plan. */
export interface CadMethodModule {
  readonly operation: string;
  /** Host-only planner inputs; never accepted from an OperationRequest. */
  readonly createObservedPlanner?: (options: {
    readonly sourceRoot: string;
    readonly build: CadObservedBuildFence;
  }) => CadObservedPlanner;
  readonly resultMode?: ResultMode;
  readonly activateDocument?: boolean;
  readonly documentBinding?: ExecuteRequest["documentBinding"];
  readonly roots:
    readonly string[] | ((input: CadMethodBuildInput) => readonly string[]);
  readonly conditions:
    | Readonly<Record<string, boolean>>
    | ((input: CadMethodBuildInput) => Readonly<Record<string, boolean>>);
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly selectSourcePlan?: (
    input: CadMethodBuildInput
  ) => Pick<CadSourcePlan, "definitions" | "sources">;
  readonly typingSources?:
    | readonly CadSourceReference[]
    | ((input: CadMethodBuildInput) => readonly CadSourceReference[]);
  readonly typeCheckSources?:
    | readonly CadSourceReference[]
    | ((input: CadMethodBuildInput) => readonly CadSourceReference[]);
  readonly buildWrapper: (input: CadMethodBuildInput) => string;
}

/** A method whose request-dependent roots and conditions are already resolved. */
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

export interface PreparedCadOperation {
  readonly operation: string;
  readonly request: ExecuteRequest;
  readonly artifact: PreparedPythonArtifact;
  readonly sourceHash: string;
  /** Host-only declarations; never a public ExecuteRequest field. */
  readonly typeCheckPrelude?: string;
}

export interface CadExecution extends PreparedCadOperation {
  readonly job: JobView;
}

export interface CadRuntime {
  prepare(input: CadOperationInput): PreparedCadOperation;
  execute(
    broker: BrokerPort,
    clientId: string,
    input: CadOperationInput
  ): Promise<CadExecution>;
}

export interface CadRuntimeOptions {
  readonly sourceRoot: string;
  readonly methods: readonly CadMethodModule[];
  /** Host admission only; legacy callers retain self-contained typing guards. */
  readonly detachTypeCheckSources?: boolean;
}
