import type { JsonValue } from "../../contracts";
import {
  cadObservedBasicReferenceSourcePlan,
  type CadBasicReferenceSourcePlan,
} from "../basic-reference-plan";
import {
  cadObservedChildRequestId,
  type CadObservedPlanner,
  type CadObservedRoot,
} from "../observed-advance";
import type { CadObservedBuildFence } from "../observed-build";
import { createCadRuntime } from "../compiler";
import { reduceCadObservedAliasBatchPrefix } from "../observed-alias-prefix";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import {
  cadObservedReferenceQueryComposition,
  type CadReferenceQueryComposition,
} from "./shared/reference-query-composer";
import {
  discoverCadReferenceGraph,
  type CadAliasSnapshot,
} from "../routing/alias-observations";
import { planPayloadDependencies } from "../source-registry";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import { cadEntityContextMethodProjection } from "./shared/entity-context";
import { createCadAliasObservationPreparer } from "../alias-observation-preparer";
import { cadAliasObservationGuardLines } from "../alias-observation-preparer";

const operation = "measure.witness-check";
const filename = "src/cad/methods/measure-witness-check.py";
const emptyAliasSnapshot: CadAliasSnapshot = Object.freeze({});

type JsonObject = { readonly [key: string]: JsonValue };
type ReferenceSlot = {
  readonly reference: JsonValue;
  readonly expectedKind: "body" | "component";
};

interface WitnessInput {
  readonly data: JsonObject;
  readonly frame: JsonObject;
  readonly body: JsonValue;
  readonly witness: JsonValue;
  readonly expect: "material" | "void";
  readonly volumeTolerance: string;
  readonly kernelCalls: number;
  readonly outputBytes: number;
  readonly timeMs: number;
  readonly frameSpace: "assembly" | "component local";
}

interface WitnessPlan {
  readonly input: WitnessInput;
  readonly references: readonly ReferenceSlot[];
  readonly basic: CadBasicReferenceSourcePlan;
  readonly observedQueries: readonly JsonValue[];
  readonly querySymbols: ReadonlySet<string>;
  readonly queryComposition?: CadReferenceQueryComposition;
}

const isJsonObject = (value: JsonValue): value is JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const readInput = (input: CadMethodBuildInput): WitnessInput => {
  if (!isJsonObject(input.data))
    throw new Error("measure.witness-check data must be an object");
  const { data } = input;
  const required = ["body", "witness", "frame", "expect", "volumeTolerance"];
  const optional = ["limits"];
  const missing = required.filter((key) => !Object.hasOwn(data, key));
  const unknown = Object.keys(data)
    .filter((key) => !required.includes(key) && !optional.includes(key))
    .sort();
  if (missing.length || unknown.length)
    throw new Error(
      `Missing inputs: [${missing.map((key) => `'${key}'`).join(", ")}]; unsupported inputs: [${unknown.map((key) => `'${key}'`).join(", ")}]`
    );
  const body = data["body"]!;
  const witness = data["witness"]!;
  if (
    (typeof body !== "string" &&
      (body === null || typeof body !== "object" || Array.isArray(body))) ||
    (typeof witness !== "string" &&
      (witness === null ||
        typeof witness !== "object" ||
        Array.isArray(witness)))
  )
    throw new Error("body and witness must be explicit references");
  const frame = data["frame"]!;
  if (
    !isJsonObject(frame) ||
    Object.keys(frame).sort().join(",") !== "component,space" ||
    (frame["space"] !== "assembly" && frame["space"] !== "component local")
  )
    throw new Error(
      "frame must exactly identify assembly or component local space and component"
    );
  const component = frame["component"];
  if (
    typeof component !== "string" &&
    (component === null ||
      typeof component !== "object" ||
      Array.isArray(component))
  )
    throw new Error("frame.component must be an explicit component reference");
  const expect = data["expect"];
  if (expect !== "material" && expect !== "void")
    throw new Error("expect must be material or void");
  const volumeTolerance = data["volumeTolerance"];
  if (typeof volumeTolerance !== "string" || !volumeTolerance.trim())
    throw new Error("volumeTolerance must be an explicit volume expression");
  const limitsValue = data["limits"];
  let limits: JsonObject = {};
  if (limitsValue !== undefined) {
    if (!isJsonObject(limitsValue))
      throw new Error("Unsupported witness limits");
    limits = limitsValue;
  }
  const acceptedLimits = ["kernelCalls", "bytes", "timeMs"];
  if (Object.keys(limits).some((key) => !acceptedLimits.includes(key)))
    throw new Error("Unsupported witness limits");
  const defaults = { kernelCalls: 512, bytes: 1048576, timeMs: 30000 };
  const maxima = { kernelCalls: 4096, bytes: 4194304, timeMs: 120000 };
  const limit = (key: keyof typeof defaults): number => {
    const value = limits[key];
    if (value === undefined) return defaults[key];
    if (
      typeof value !== "number" ||
      !Number.isInteger(value) ||
      value < 1 ||
      value > maxima[key]
    )
      throw new Error("Invalid limit: " + key);
    return value;
  };
  return {
    data,
    frame,
    body,
    witness,
    expect,
    volumeTolerance,
    kernelCalls: limit("kernelCalls"),
    outputBytes: limit("bytes"),
    timeMs: limit("timeMs"),
    frameSpace: frame["space"],
  };
};

const referencesFor = (input: WitnessInput): readonly ReferenceSlot[] => [
  { reference: input.body, expectedKind: "body" },
  { reference: input.witness, expectedKind: "body" },
  {
    reference: input.frame["component"]!,
    expectedKind: "component",
  },
];

const referenceWithKind = (
  reference: JsonValue,
  kind: ReferenceSlot["expectedKind"]
): JsonValue => {
  if (typeof reference === "string") return { name: reference, kind };
  if (
    isJsonObject(reference) &&
    !Object.hasOwn(reference, "query") &&
    typeof reference["kind"] !== "string"
  )
    return { ...reference, kind };
  return reference;
};

const uniqueDefinitions = (
  groups: readonly (readonly CadSourceDefinition[])[]
): readonly CadSourceDefinition[] => {
  const definitions = new Map<string, CadSourceDefinition>();
  for (const definition of groups.flat())
    if (!definitions.has(definition.symbol))
      definitions.set(definition.symbol, definition);
  return [...definitions.values()];
};

const uniqueSources = (
  groups: readonly (readonly CadSourceReference[])[]
): readonly CadSourceReference[] => {
  const sources = new Map<string, CadSourceReference>();
  for (const source of groups.flat())
    if (!sources.has(source.id)) sources.set(source.id, source);
  return [...sources.values()];
};

const methodDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "json",
    sourceId: "measure.witness-check.json",
    dependencies: [],
  },
  {
    symbol: "math",
    sourceId: "measure.witness-check.math",
    dependencies: [],
  },
  {
    symbol: "time",
    sourceId: "measure.witness-check.time",
    dependencies: [],
  },
  {
    symbol: "_WitnessCallable",
    sourceId: "measure.witness-check.callable",
    dependencies: [],
  },
  {
    symbol: "_witness_cast",
    sourceId: "measure.witness-check.cast",
    dependencies: [],
  },
  {
    symbol: "adsk",
    sourceId: "measure.witness-check.fusion",
    dependencies: [],
  },
  {
    symbol: "_WitnessBudget",
    sourceId: "measure.witness-check.budget",
    dependencies: [{ symbol: "json" }, { symbol: "time" }],
  },
  {
    symbol: "_witness_number",
    sourceId: "measure.witness-check.number",
    dependencies: [{ symbol: "math" }],
  },
  {
    symbol: "_witness_verdict",
    sourceId: "measure.witness-check.verdict",
    dependencies: [{ symbol: "_witness_number" }],
  },
  {
    symbol: "_witness_base",
    sourceId: "measure.witness-check.base",
    dependencies: [],
  },
  {
    symbol: "_witness_owner",
    sourceId: "measure.witness-check.owner",
    dependencies: [{ symbol: "_witness_cast" }],
  },
  {
    symbol: "_witness_frame_assembly",
    sourceId: "measure.witness-check.frame-assembly",
    dependencies: [{ symbol: "_witness_cast" }, { symbol: "_witness_owner" }],
  },
  {
    symbol: "_witness_frame_component_local",
    sourceId: "measure.witness-check.frame-component-local",
    dependencies: [{ symbol: "_witness_owner" }, { symbol: "_witness_cast" }],
  },
  {
    symbol: "_witness_copy_bodies",
    sourceId: "measure.witness-check.copy-bodies",
    dependencies: [{ symbol: "adsk" }, { symbol: "_witness_cast" }],
  },
  {
    symbol: "_witness_boolean_material",
    sourceId: "measure.witness-check.boolean-material",
    dependencies: [{ symbol: "adsk" }, { symbol: "_witness_cast" }],
  },
  {
    symbol: "_witness_boolean_void",
    sourceId: "measure.witness-check.boolean-void",
    dependencies: [{ symbol: "adsk" }, { symbol: "_witness_cast" }],
  },
  {
    symbol: "measure_witness_check",
    sourceId: "measure.witness-check.handler",
    dependencies: [
      { symbol: "_WitnessBudget" },
      { symbol: "_WitnessCallable" },
      { symbol: "_witness_base" },
      { symbol: "_witness_copy_bodies" },
      { symbol: "_witness_number" },
      { symbol: "_witness_verdict" },
      { symbol: "_witness_cast" },
    ],
  },
  {
    symbol: "_witness_reference_resolver",
    sourceId: "measure.witness-check.reference-resolver",
    dependencies: [{ symbol: "_witness_cast" }],
  },
];

const importNames: Readonly<Record<string, string>> = {
  json: "json",
  math: "math",
  time: "time",
  _WitnessCallable: "typing.Callable",
  _witness_cast: "typing.cast",
  adsk: "adsk.fusion",
};

const methodSources: readonly CadSourceReference[] = methodDefinitions.map(
  ({ sourceId, symbol }) => ({
    id: sourceId,
    filename,
    symbol,
    ...(importNames[symbol] ? { importName: importNames[symbol] } : {}),
  })
);

const documentPlan = (input: CadMethodBuildInput) =>
  cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const documentRoots = (input: CadMethodBuildInput): readonly string[] => [
  ...documentPlan(input).roots,
  "_cad_document_design",
];

const documentTypeSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(({ symbol }) =>
    ["_CAD_FUSION", "Callable", "_CadProducts"].includes(symbol)
  ),
];

const aliasGuardRoots = (snapshot: CadAliasSnapshot): readonly string[] => [
  ...(Object.values(snapshot).some((value) => value !== null)
    ? ["_cad_alias_assert_current"]
    : []),
  ...(Object.values(snapshot).includes(null)
    ? ["_cad_alias_assert_absent"]
    : []),
];

const witnessPlan = (
  input: CadMethodBuildInput,
  snapshot: CadAliasSnapshot
): WitnessPlan => {
  const values = readInput(input);
  const references = referencesFor(values);
  const observedQueries = references.flatMap(({ reference, expectedKind }) => {
    const graph = discoverCadReferenceGraph(reference, snapshot, expectedKind);
    if (graph.missing.length)
      throw new Error(
        "measure.witness-check requires observed aliases: " +
          graph.missing.join(", ")
      );
    return graph.queries;
  });
  const queryComposition =
    observedQueries.length === 0
      ? undefined
      : cadObservedReferenceQueryComposition(references, snapshot);
  const querySymbols = queryComposition
    ? new Set(
        planPayloadDependencies(
          queryComposition.definitions,
          queryComposition.roots,
          {}
        )
      )
    : new Set<string>();
  const queryContextMembers = [
    ...(querySymbols.has("_cad_context_proxy") ? ["proxy"] : []),
    ...(querySymbols.has("_cad_context_scope") ? ["_scope"] : []),
    ...(querySymbols.has("_cad_context_entities") ? ["entities"] : []),
  ];
  const rootScopeRequired = [
    "_reference_query_scope_root",
    "_component_scope_root",
  ].some((symbol) => querySymbols.has(symbol));
  const projectContext = (
    requestedMembers: readonly string[],
    constructorBindings: Readonly<Record<string, null>> = {}
  ) => {
    const bindings = { ...constructorBindings };
    if (rootScopeRequired && bindings["track_reference_scope"] === null)
      delete bindings["track_reference_scope"];
    return cadEntityContextMethodProjection(
      [
        ...new Set([
          ...requestedMembers,
          ...queryContextMembers,
          "_expression",
        ]),
      ],
      bindings
    );
  };
  const basic = cadObservedBasicReferenceSourcePlan(
    references.map(({ reference, expectedKind }) =>
      referenceWithKind(reference, expectedKind)
    ),
    snapshot,
    projectContext,
    undefined,
    true,
    { useRootCandidateSources: true }
  );
  return {
    input: values,
    references,
    basic,
    observedQueries,
    querySymbols,
    ...(queryComposition === undefined ? {} : { queryComposition }),
  };
};

const selectedFrameSymbol = (input: WitnessInput): string =>
  input.frameSpace === "assembly"
    ? "_witness_frame_assembly"
    : "_witness_frame_component_local";

const selectedBooleanSymbol = (input: WitnessInput): string =>
  input.expect === "material"
    ? "_witness_boolean_material"
    : "_witness_boolean_void";

const buildWrapper = (
  input: CadMethodBuildInput,
  snapshot: CadAliasSnapshot
): string => {
  const plan = witnessPlan(input, snapshot);
  const pin = documentPlan(input);
  const resolver = plan.queryComposition
    ? "_witness_reference_resolver"
    : "_cad_basic_reference_resolver";
  const constructorArguments = [
    resolver,
    plan.basic.referenceSerializerSymbol ?? "None",
  ];
  if (plan.basic.aliasSnapshotExpression !== undefined)
    constructorArguments.push(plan.basic.aliasSnapshotExpression);
  const contextClass = plan.basic.roots.includes("_CadQueryContext")
    ? "_CadQueryContext"
    : "CadContext";
  const wrapper = [
    "import adsk.core",
    `data = _witness_cast("JsonObject", json.loads(${JSON.stringify(JSON.stringify(plan.input.data))}))`,
    `frame = _witness_cast("JsonObject", data["frame"])`,
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${JSON.stringify(input.document)}`,
    ...pin.selectionLines({ app: "app", pin: "document_pin" }),
    "design = _cad_document_design(doc)",
    plan.basic.resolverSource,
    ...(plan.queryComposition ? [plan.queryComposition.resolverSource] : []),
    `ctx = ${contextClass}(_witness_cast("adsk.core.Document", doc), design, ${constructorArguments.join(", ")})`,
    ...(plan.querySymbols.has("_cad_context_proxy")
      ? ["setattr(ctx, '_proxy', ctx.proxy)"]
      : []),
    "ctx.assert_identity()",
    ...cadAliasObservationGuardLines(snapshot),
    `result = measure_witness_check(ctx, data["body"], data["witness"], frame["component"], ${selectedFrameSymbol(plan.input)}, ${selectedBooleanSymbol(plan.input)}, ${JSON.stringify(plan.input.expect)}, ${JSON.stringify(plan.input.volumeTolerance)}, ${plan.input.kernelCalls}, ${plan.input.outputBytes}, ${plan.input.timeMs})`,
    "ctx.assert_identity()",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
  return wrapper;
};

export const createCadMeasureWitnessCheckMethod = (
  snapshot: CadAliasSnapshot = emptyAliasSnapshot
): CadMethodModule => ({
  operation,
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: (input) => {
    const plan = witnessPlan(input, snapshot);
    return [
      "measure_witness_check",
      selectedFrameSymbol(plan.input),
      selectedBooleanSymbol(plan.input),
      ...plan.basic.roots,
      ...(plan.queryComposition?.roots ?? []),
      ...(plan.queryComposition ? ["_witness_reference_resolver"] : []),
      ...documentRoots(input),
      ...aliasGuardRoots(snapshot),
    ];
  },
  conditions: (input) => documentPlan(input).conditions,
  definitions: [...cadDocumentPinDefinitions, ...methodDefinitions],
  sources: [...cadDocumentPinSources, ...methodSources],
  selectSourcePlan: (input) => {
    const plan = witnessPlan(input, snapshot);
    return {
      definitions: uniqueDefinitions([
        cadDocumentPinDefinitions,
        plan.basic.definitions,
        ...(plan.queryComposition ? [plan.queryComposition.definitions] : []),
        methodDefinitions,
      ]),
      sources: uniqueSources([
        cadDocumentPinSources,
        plan.basic.sources,
        ...(plan.queryComposition ? [plan.queryComposition.sources] : []),
        methodSources,
      ]),
    };
  },
  typeCheckSources: (input) => {
    const plan = witnessPlan(input, snapshot);
    return uniqueSources([
      documentTypeSources,
      plan.basic.typeCheckSources,
      ...(plan.queryComposition ? [plan.queryComposition.typingSources] : []),
    ]);
  },
  buildWrapper: (input) => buildWrapper(input, snapshot),
});

export interface CadMeasureWitnessCheckObservedPlannerOptions {
  readonly sourceRoot: string;
  readonly build: CadObservedBuildFence;
}

export const createCadObservedMeasureWitnessCheckPlanner = (
  options: CadMeasureWitnessCheckObservedPlannerOptions
): CadObservedPlanner => {
  const observation = createCadAliasObservationPreparer({
    sourceRoot: options.sourceRoot,
  });
  return {
    currentBuildId: () => options.build.currentBuildId(),
    withBuild: (expected, admit) => options.build.withBuild(expected, admit),
    next: (root: CadObservedRoot, observations) => {
      if (root.input.operation !== operation)
        throw new Error("Observed root is not measure.witness-check");
      const input: CadMethodBuildInput = {
        data: root.input.data,
        document: root.input.document,
      };
      const references = referencesFor(readInput(input));
      const prefix = reduceCadObservedAliasBatchPrefix(
        references,
        input.document,
        observations
      );
      if (prefix.kind === "observe") {
        if (!input.document.creationId)
          throw new Error(
            "measure.witness-check alias observations require a creationId document pin"
          );
        return {
          kind: "observe",
          prepared: observation(
            root,
            prefix.names,
            prefix.snapshot,
            prefix.consumed
          ),
        };
      }
      const plan = witnessPlan(input, prefix.snapshot);
      if (
        JSON.stringify(plan.observedQueries) !== JSON.stringify(prefix.queries)
      )
        throw new Error(
          "measure.witness-check observed query capabilities changed"
        );
      const runtime = createCadRuntime({
        sourceRoot: options.sourceRoot,
        methods: [createCadMeasureWitnessCheckMethod(prefix.snapshot)],
        detachTypeCheckSources: true,
      });
      const prepared = runtime.prepare({
        operation,
        data: root.input.data,
        document: root.input.document,
        requestId: cadObservedChildRequestId(root, prefix.consumed),
        ...(root.input.timeoutMs === undefined
          ? {}
          : { timeoutMs: root.input.timeoutMs }),
      });
      return { kind: "execute", prepared };
    },
  };
};

export const cadMethod = Object.assign(createCadMeasureWitnessCheckMethod(), {
  createObservedPlanner: createCadObservedMeasureWitnessCheckPlanner,
});
