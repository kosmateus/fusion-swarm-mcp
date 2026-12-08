export interface FixtureTemplateBindings {
  readonly [placeholder: string]: string;
}

export interface DocumentPin {
  readonly name: string;
  readonly creationId: string;
}

export interface JobView {
  readonly id: string;
  readonly requestId: string;
  readonly state: string;
  readonly sourceHash: string;
  readonly result?: unknown;
  readonly error?: { readonly code: string; readonly message: string };
}

export interface RootGrantBinding {
  readonly sourcePin: Record<string, unknown>;
  readonly rootGrant: Record<string, unknown>;
}

export declare const CASES: readonly {
  readonly id: string;
  readonly data: Record<string, unknown>;
}[];

export declare const FUTURE_HOST_COMMIT: string;

export declare const PROTECTED_ANCHOR: DocumentPin;

export declare function assertMethodResult(
  result: unknown,
  fractions: readonly number[],
  oracleSamples: readonly unknown[],
  caseId: string
): void;

export declare function decodeSdkReturnValue(
  job: JobView,
  expectedPhase: string
): Record<string, unknown>;

export declare function makeExecuteRequest(
  requestId: string,
  code: string,
  document: DocumentPin
): {
  readonly requestId: string;
  readonly code: string;
  readonly document: DocumentPin;
  readonly timeoutMs: number;
  readonly resultMode: "capture";
  readonly activateDocument: false;
  readonly documentBinding: "__swarm_document__";
};

export declare function makeGuardedCloseRequest(
  requestId: string,
  code: string,
  ownedFixture: DocumentPin,
  protectedAnchor: DocumentPin
): ReturnType<typeof makeExecuteRequest>;

export declare function renderFixtureTemplate(
  name: string,
  bindings: FixtureTemplateBindings
): string;

export declare function validateRootGrantBinding(
  sourcePin: unknown,
  rootGrant: unknown,
  options: {
    readonly sourcePinSha256: string;
    readonly sessionID: string | undefined;
    readonly confirmedGrantId: string;
  }
): RootGrantBinding;
