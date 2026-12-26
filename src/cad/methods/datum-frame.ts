import type { JsonValue } from "../../contracts";
import {
  cadAliasObservationGuardLines,
  createCadAliasObservationPreparer,
} from "../alias-observation-preparer";
import {
  cadObservedBasicReferenceSourcePlan,
  type CadBasicReferenceContextProjection,
} from "../basic-reference-plan";
import { createCadRuntime } from "../compiler";
import {
  cadObservedChildRequestId,
  type CadObservedRoot,
} from "../observed-advance";
import { createCadObservedAliasPlanner } from "../observed-alias-planner";
import {
  discoverCadReferenceObservations,
  type CadAliasSnapshot,
} from "../routing/alias-observations";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
} from "./shared/document";
import {
  cadEntityAliasDefinitions,
  cadEntityAliasSources,
  cadEntityContextDefinitions,
  cadEntityContextMethodProjection,
  cadEntityContextSources,
  cadEntityQueryContextDefinitions,
  cadEntityQueryContextSources,
} from "./shared/entity-context";
import {
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
  cadEntityQueryTypingSources,
} from "./shared/entity-query";
import { cadObservedReferenceQueryComposition } from "./shared/reference-query-composer";

const filename = "src/cad/methods/datum-frame.py";
const requiredFields = ["name", "origin", "xAxis", "yAxis"] as const;
const allowedFields = new Set([
  ...requiredFields,
  "schemaVersion",
  "mode",
  "confirm",
  "frame",
  "onExisting",
]);

type DatumFramePlan = {
  readonly data: { readonly [key: string]: JsonValue };
};

type FrameReferenceSlot = {
  readonly reference: JsonValue;
  readonly expectedKind: "component" | "occurrence" | "sketch";
};

type FrameTransformKind = "identity" | "sketch" | "scope" | "datum";

type DatumFrameSourcePlan = {
  readonly roots: readonly string[];
  readonly conditions: Readonly<Record<string, boolean>>;
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typingSources: readonly CadSourceReference[];
  readonly typeCheckSources: readonly CadSourceReference[];
  readonly basicResolverSource: string;
  readonly rootSerializerSymbol: string;
  readonly aliasSnapshotExpression?: string;
  readonly trackProfileSelections: boolean;
  readonly frameTransformKind: FrameTransformKind;
  readonly queryResolverSource?: string;
};

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isReference = (value: JsonValue): boolean =>
  typeof value === "string" || isRecord(value);

const pythonList = (values: readonly string[]) =>
  `[${values.map((value) => `'${value}'`).join(", ")}]`;

const frameValue = (data: { readonly [key: string]: JsonValue }): JsonValue =>
  Object.hasOwn(data, "frame") ? data["frame"]! : "component";

const frameTransformKind = (frame: JsonValue): FrameTransformKind => {
  if (typeof frame === "string") {
    if (frame === "component" || frame === "context" || frame === "root")
      return "identity";
    throw new Error(
      "frame must be context, component, root, or a frame descriptor"
    );
  }
  if (!isRecord(frame))
    throw new Error(
      "frame must be context, component, root, or a frame descriptor"
    );
  if (Object.hasOwn(frame, "sketch")) return "sketch";
  if (Object.hasOwn(frame, "datum")) return "datum";
  return "scope";
};

const frameReferenceSlots = (data: {
  readonly [key: string]: JsonValue;
}): readonly FrameReferenceSlot[] => {
  const frame = frameValue(data);
  if (typeof frame === "string") {
    if (frame !== "component" && frame !== "context" && frame !== "root")
      throw new Error(
        "frame must be context, component, root, or a frame descriptor"
      );
    return [];
  }
  if (!isRecord(frame))
    throw new Error(
      "frame must be context, component, root, or a frame descriptor"
    );

  const keys = Object.keys(frame);
  const sketch = Object.hasOwn(frame, "sketch");
  const allowed = sketch
    ? new Set(["sketch"])
    : new Set(["component", "occurrence", "datum"]);
  const unsupported = keys.some((key) => !allowed.has(key));
  if (unsupported || keys.length === 0)
    throw new Error("Invalid datum.frame descriptor fields");
  if (sketch) {
    const reference = frame["sketch"]!;
    if (!isReference(reference))
      throw new Error("frame.sketch must be a component reference");
    if (
      isRecord(reference) &&
      Object.hasOwn(reference, "kind") &&
      reference["kind"] !== "sketch"
    )
      throw new Error("frame.sketch reference kind must be sketch");
    return [{ reference, expectedKind: "sketch" }];
  }
  if (Object.hasOwn(frame, "datum") && typeof frame["datum"] !== "string")
    throw new Error("frame.datum must be a frame name");

  const slots: FrameReferenceSlot[] = [];
  for (const [key, expectedKind] of [
    ["component", "component"],
    ["occurrence", "occurrence"],
  ] as const) {
    if (!Object.hasOwn(frame, key)) continue;
    const reference = frame[key]!;
    if (!isReference(reference))
      throw new Error(`frame.${key} must be a ${expectedKind} reference`);
    if (
      isRecord(reference) &&
      Object.hasOwn(reference, "kind") &&
      reference["kind"] !== expectedKind
    )
      throw new Error(`frame.${key} reference kind must be ${expectedKind}`);
    slots.push({ reference, expectedKind });
  }
  return slots;
};

const readInput = (value: JsonValue): DatumFramePlan => {
  if (!isRecord(value)) throw new Error("Command data must be an object");
  const missing = requiredFields.filter(
    (field) => !Object.hasOwn(value, field)
  );
  const unknown = Object.keys(value)
    .filter((field) => !allowedFields.has(field))
    .sort();
  if (missing.length || unknown.length)
    throw new Error(
      `Missing inputs: ${pythonList(missing)}; unsupported inputs: ${pythonList(unknown)}`
    );

  if (
    Object.hasOwn(value, "schemaVersion") &&
    (typeof value["schemaVersion"] !== "number" ||
      !Number.isInteger(value["schemaVersion"]) ||
      value["schemaVersion"] !== 1)
  )
    throw new Error("GM04 schemaVersion must be 1");
  if (Object.hasOwn(value, "mode") && value["mode"] !== "metadata")
    throw new Error("Only frame mode metadata is supported");
  if (Object.hasOwn(value, "confirm") && typeof value["confirm"] !== "boolean")
    throw new Error("confirm must be boolean");

  frameReferenceSlots(value);

  const policy = Object.hasOwn(value, "onExisting")
    ? value["onExisting"]
    : "error";
  if (policy !== "error" && policy !== "reuse" && policy !== "update")
    throw new Error("onExisting must be error, reuse or update");

  return {
    data: value,
  };
};

const datumFrameContextProjection =
  (includeScope: boolean) =>
  (
    requestedMembers: readonly string[],
    constructorBindings: Readonly<Record<string, null>> = {}
  ): CadBasicReferenceContextProjection => {
    const bindings = Object.fromEntries(
      Object.entries(constructorBindings).filter(
        ([parameter]) => parameter !== "track_reference_scope"
      )
    );
    return cadEntityContextMethodProjection(
      [...new Set([...requestedMembers, ...(includeScope ? ["_scope"] : [])])],
      bindings
    );
  };

const uniqueDefinitions = (
  groups: readonly (readonly CadSourceDefinition[])[]
): readonly CadSourceDefinition[] => {
  const selected = new Map<string, CadSourceDefinition>();
  for (const definition of groups.flat()) {
    const previous = selected.get(definition.symbol);
    if (!previous) {
      selected.set(definition.symbol, definition);
      continue;
    }
    if (previous.sourceId !== definition.sourceId)
      throw new Error(
        `Conflicting datum.frame source definition: ${definition.symbol}`
      );
    const dependencies = new Map(
      previous.dependencies.map((dependency) => [
        `${dependency.symbol}\u0000${dependency.when ?? ""}`,
        dependency,
      ])
    );
    for (const dependency of definition.dependencies)
      dependencies.set(
        `${dependency.symbol}\u0000${dependency.when ?? ""}`,
        dependency
      );
    selected.set(definition.symbol, {
      ...previous,
      dependencies: [...dependencies.values()],
    });
  }
  return [...selected.values()];
};

const mergeBindings = (
  left: CadSourceReference["bindings"],
  right: CadSourceReference["bindings"]
): CadSourceReference["bindings"] => {
  const result: Record<string, Record<string, null>> = {};
  for (const bindings of [left, right]) {
    for (const [owner, values] of Object.entries(bindings ?? {})) {
      result[owner] ??= {};
      Object.assign(result[owner]!, values);
    }
  }
  return Object.keys(result).length ? result : undefined;
};

const uniqueSources = (
  groups: readonly (readonly CadSourceReference[])[]
): readonly CadSourceReference[] => {
  const selected = new Map<string, CadSourceReference>();
  for (const source of groups.flat()) {
    const previous = selected.get(source.id);
    if (!previous) {
      selected.set(source.id, source);
      continue;
    }
    if (
      previous.filename !== source.filename ||
      previous.symbol !== source.symbol ||
      previous.importName !== source.importName ||
      previous.guard !== source.guard ||
      previous.typeOnly !== source.typeOnly ||
      previous.typeOnlyClassName !== source.typeOnlyClassName ||
      previous.typeOnlyProtocol !== source.typeOnlyProtocol
    )
      throw new Error(`Conflicting datum.frame source reference: ${source.id}`);
    const members = [
      ...new Set([...(previous.members ?? []), ...(source.members ?? [])]),
    ];
    const typingMembers = [
      ...new Set([
        ...(previous.typingMembers ?? []),
        ...(source.typingMembers ?? []),
      ]),
    ];
    const bindings = mergeBindings(previous.bindings, source.bindings);
    selected.set(source.id, {
      ...previous,
      ...(members.length ? { members } : {}),
      ...(typingMembers.length ? { typingMembers } : {}),
      ...(bindings === undefined ? {} : { bindings }),
    });
  }
  return [...selected.values()];
};

const uniqueTypingSources = (references: readonly CadSourceReference[]) =>
  uniqueSources([references]);

const datumDefinitions = [
  {
    symbol: "_datum_frame_point",
    sourceId: "datum.frame.point",
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "math" },
      { symbol: "re" },
    ],
  },
  {
    symbol: "_DATUM_FRAME_LIMITATION",
    sourceId: "datum.frame.limitation",
    dependencies: [],
  },
  {
    symbol: "_datum_frame_vector",
    sourceId: "datum.frame.vector",
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_cad_direction" },
      { symbol: "math" },
    ],
  },
  {
    symbol: "_datum_frame_basis",
    sourceId: "datum.frame.basis",
    dependencies: [{ symbol: "_entity_matrix" }],
  },
  {
    symbol: "_datum_frame_sketch_matrix",
    sourceId: "datum.frame.sketch-matrix",
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_cad_owner" },
      { symbol: "_entity_matrix" },
      { symbol: "_entity_sketch_model_point" },
    ],
  },
  {
    symbol: "_datum_frame_scope_matrix",
    sourceId: "datum.frame.scope-matrix",
    dependencies: [
      { symbol: "_ENTITY_IDENTITY" },
      { symbol: "_cad_context_scope" },
    ],
  },
  {
    symbol: "_datum_frame_named_matrix",
    sourceId: "datum.frame.named-matrix",
    dependencies: [
      { symbol: "_ENTITY_FRAME_GROUP" },
      { symbol: "_cad_cast" },
      { symbol: "_entity_matrix" },
      { symbol: "json" },
    ],
  },
  {
    symbol: "_datum_frame_contract",
    sourceId: "datum.frame.contract",
    dependencies: [{ symbol: "_DATUM_FRAME_LIMITATION" }],
  },
  {
    symbol: "datum_frame_error",
    sourceId: "datum.frame.error",
    dependencies: [
      { symbol: "_cad_require_result" },
      { symbol: "_datum_frame_basis" },
      { symbol: "_datum_frame_contract" },
      { symbol: "_datum_frame_point" },
      { symbol: "_datum_frame_vector" },
      { symbol: "_ENTITY_FRAME_GROUP" },
      { symbol: "_entity_xyz" },
      { symbol: "json" },
    ],
  },
] as const;

const datumSources = [
  { id: "datum.frame.point", filename, symbol: "_datum_frame_point" },
  {
    id: "datum.frame.limitation",
    filename,
    symbol: "_DATUM_FRAME_LIMITATION",
  },
  { id: "datum.frame.vector", filename, symbol: "_datum_frame_vector" },
  { id: "datum.frame.basis", filename, symbol: "_datum_frame_basis" },
  {
    id: "datum.frame.sketch-matrix",
    filename,
    symbol: "_datum_frame_sketch_matrix",
  },
  {
    id: "datum.frame.scope-matrix",
    filename,
    symbol: "_datum_frame_scope_matrix",
  },
  {
    id: "datum.frame.named-matrix",
    filename,
    symbol: "_datum_frame_named_matrix",
  },
  { id: "datum.frame.contract", filename, symbol: "_datum_frame_contract" },
  { id: "datum.frame.error", filename, symbol: "datum_frame_error" },
] as const;

const documentPlan = (input: CadMethodBuildInput) =>
  cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const typedReference = (slot: FrameReferenceSlot): JsonValue => {
  if (typeof slot.reference === "string")
    return { name: slot.reference, kind: slot.expectedKind };
  if (isRecord(slot.reference) && !Object.hasOwn(slot.reference, "kind"))
    return { ...slot.reference, kind: slot.expectedKind };
  return slot.reference;
};

const aliasRoots = (snapshot: CadAliasSnapshot): readonly string[] => {
  const values = Object.values(snapshot);
  return values.length === 0
    ? []
    : [
        "_cad_alias_snapshot",
        ...(values.some((value) => value !== null)
          ? ["_cad_alias_assert_current"]
          : []),
        ...(values.includes(null) ? ["_cad_alias_assert_absent"] : []),
      ];
};

const sourcePlan = (
  input: CadMethodBuildInput,
  snapshot: CadAliasSnapshot
): DatumFrameSourcePlan => {
  const inputPlan = readInput(input.data);
  const slots = frameReferenceSlots(inputPlan.data);
  const frameTransform = frameTransformKind(frameValue(inputPlan.data));
  const includeScope =
    frameTransform === "scope" ||
    (frameTransform === "datum" && slots.length > 0);
  const projectContext = datumFrameContextProjection(includeScope);
  const basicReferences: JsonValue = [
    { name: "root", kind: "component" },
    ...slots.map(typedReference),
  ];
  const basicPlan = cadObservedBasicReferenceSourcePlan(
    basicReferences,
    snapshot,
    projectContext,
    undefined,
    false,
    { useRootCandidateSources: true }
  );

  const discovered = slots.map(({ reference, expectedKind }) =>
    discoverCadReferenceObservations(reference, snapshot, expectedKind)
  );
  const missing = [
    ...new Set(discovered.flatMap(({ missing: names }) => names)),
  ];
  if (missing.length)
    throw new Error(
      "datum.frame frame references require observed aliases: " +
        missing.sort().join(", ")
    );
  const queries = discovered.flatMap(({ queries: values }) => values);
  const queryComposition =
    queries.length > 0
      ? cadObservedReferenceQueryComposition(slots, snapshot)
      : undefined;
  const pin = documentPlan(input);
  const referenceRoots = [...basicPlan.roots, "_cad_basic_reference_ref_root"];
  const frameRoots =
    frameTransform === "sketch"
      ? ["_datum_frame_sketch_matrix"]
      : frameTransform === "scope"
        ? ["_datum_frame_scope_matrix", "_cad_basic_reference_scope"]
        : frameTransform === "datum"
          ? [
              "_datum_frame_named_matrix",
              ...(slots.length > 0
                ? ["_cad_context_scope", "_cad_basic_reference_scope"]
                : []),
            ]
          : ["_ENTITY_IDENTITY"];
  const aliasPlanRoots = aliasRoots(snapshot);
  const roots = [
    "datum_frame_error",
    "json",
    "_cad_document_design",
    ...pin.roots,
    ...referenceRoots,
    ...frameRoots,
    ...aliasPlanRoots,
    ...(queryComposition?.roots ?? []),
  ];
  const definitions = uniqueDefinitions([
    cadDocumentPinDefinitions,
    cadEntityAliasDefinitions,
    cadEntityQueryContextDefinitions,
    cadEntityQueryDefinitions,
    datumDefinitions,
    basicPlan.definitions,
    ...(queryComposition ? [queryComposition.definitions] : []),
  ]);
  const sources = uniqueSources([
    cadDocumentPinSources,
    cadEntityAliasSources,
    cadEntityQueryContextSources,
    cadEntityQuerySources,
    datumSources,
    basicPlan.sources,
    ...(queryComposition ? [queryComposition.sources] : []),
  ]);
  const typingSources = uniqueTypingSources([
    ...cadDocumentPinTypingSources,
    ...basicPlan.typeCheckSources,
    ...(queryComposition?.typingSources ?? []),
    ...cadEntityQueryTypingSources.filter(
      ({ symbol }) => symbol === "Iterable"
    ),
    {
      id: "shared.document.type._CadProducts",
      filename: "src/cad/methods/shared/document.py",
      symbol: "_CadProducts",
      guard: "_CAD_TYPE_CHECKING",
    },
  ]);
  return {
    roots: [...new Set(roots)],
    conditions: {
      ...pin.conditions,
      ...basicPlan.conditions,
    },
    definitions,
    sources,
    typingSources,
    typeCheckSources: uniqueTypingSources(basicPlan.typeCheckSources),
    basicResolverSource: basicPlan.resolverSource,
    rootSerializerSymbol: "_cad_basic_reference_ref_root",
    ...(basicPlan.aliasSnapshotExpression === undefined
      ? {}
      : { aliasSnapshotExpression: basicPlan.aliasSnapshotExpression }),
    trackProfileSelections: basicPlan.trackProfileSelections,
    frameTransformKind: frameTransform,
    ...(queryComposition === undefined
      ? {}
      : { queryResolverSource: queryComposition.resolverSource }),
  };
};

const buildWrapper = (
  input: CadMethodBuildInput,
  snapshot: CadAliasSnapshot
): string => {
  const inputPlan = readInput(input.data);
  const plan = sourcePlan(input, snapshot);
  const pin = documentPlan(input);
  const data = JSON.stringify(JSON.stringify(inputPlan.data));
  const document = JSON.stringify(input.document);
  if (!data || !document)
    throw new Error("datum.frame input could not be serialized");
  const constructorArguments = [
    plan.queryResolverSource === undefined
      ? "_cad_basic_reference_resolver"
      : "_datum_frame_reference_resolver",
    plan.rootSerializerSymbol,
  ];
  if (plan.aliasSnapshotExpression !== undefined || plan.trackProfileSelections)
    constructorArguments.push(plan.aliasSnapshotExpression ?? "None");
  if (plan.trackProfileSelections) constructorArguments.push("True");
  const queryResolver = plan.queryResolverSource
    ? [
        'def _datum_frame_reference_resolver(ctx: "CadContext", reference: object, kind: "str | None" = None) -> "CadEntity":',
        "    if isinstance(reference, dict) and 'query' in reference:",
        "        return _reference_query_resolve_composed(ctx, _cad_cast('JsonObject', reference), kind)",
        "    return _cad_basic_reference_resolver(ctx, _cad_cast('JsonObject | str', reference), kind)",
        "",
      ]
    : [];
  const matrixLines =
    plan.frameTransformKind === "sketch"
      ? [
          'matrix = _datum_frame_sketch_matrix(ctx, _cad_cast("JsonObject", data["frame"])["sketch"])',
        ]
      : plan.frameTransformKind === "scope"
        ? [
            'matrix = _datum_frame_scope_matrix(ctx, _cad_cast("JsonObject", data["frame"]))',
          ]
        : plan.frameTransformKind === "datum"
          ? [
              ...(frameReferenceSlots(inputPlan.data).length > 0
                ? [
                    'component, _ = _cad_context_scope(ctx, _cad_cast("JsonObject", data["frame"]))',
                  ]
                : ["component = ctx.component"]),
              'matrix = _datum_frame_named_matrix(component, _cad_cast("str", _cad_cast("JsonObject", data["frame"])["datum"]))',
            ]
          : ["matrix = _ENTITY_IDENTITY"];
  return [
    "import adsk.core",
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${document}`,
    ...pin.selectionLines({ app: "app", pin: "document_pin" }),
    'doc = _cad_cast("adsk.core.Document", doc)',
    "design = _cad_document_design(doc)",
    plan.basicResolverSource,
    ...(plan.queryResolverSource === undefined
      ? []
      : [plan.queryResolverSource]),
    ...queryResolver,
    `ctx = CadContext(doc, design, ${constructorArguments.join(", ")})`,
    "ctx.assert_identity()",
    ...cadAliasObservationGuardLines(snapshot),
    `data = _cad_cast("JsonObject", json.loads(${data}))`,
    ...matrixLines,
    "result = datum_frame_error(ctx, data, matrix)",
    "ctx.assert_identity()",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

const methodFor = (snapshot: CadAliasSnapshot): CadMethodModule => ({
  ...cadMethod,
  roots: (input) => sourcePlan(input, snapshot).roots,
  conditions: (input) => sourcePlan(input, snapshot).conditions,
  selectSourcePlan: (input) => {
    const plan = sourcePlan(input, snapshot);
    return { definitions: plan.definitions, sources: plan.sources };
  },
  typingSources: (input) => sourcePlan(input, snapshot).typingSources,
  buildWrapper: (input) => buildWrapper(input, snapshot),
});

export const cadMethod: CadMethodModule = {
  operation: "datum.frame",
  resultMode: "none",
  roots: (input) => sourcePlan(input, {}).roots,
  conditions: (input) => sourcePlan(input, {}).conditions,
  selectSourcePlan: (input) => {
    const plan = sourcePlan(input, {});
    return { definitions: plan.definitions, sources: plan.sources };
  },
  definitions: [
    ...cadDocumentPinDefinitions,
    ...cadEntityContextDefinitions,
    ...cadEntityAliasDefinitions,
    ...cadEntityQueryContextDefinitions,
    ...cadEntityQueryDefinitions,
    ...datumDefinitions,
  ],
  sources: [
    ...cadDocumentPinSources,
    ...cadEntityContextSources,
    ...cadEntityAliasSources,
    ...cadEntityQueryContextSources,
    ...cadEntityQuerySources,
    ...datumSources,
  ],
  typingSources: (input) => sourcePlan(input, {}).typingSources,
  buildWrapper: (input) => buildWrapper(input, {}),
  createObservedPlanner: ({ sourceRoot, build }) => {
    const observation = createCadAliasObservationPreparer({ sourceRoot });
    return {
      currentBuildId: () => build.currentBuildId(),
      withBuild: (expected, admit) => build.withBuild(expected, admit),
      next: (root: CadObservedRoot, observations) => {
        const slots = frameReferenceSlots(readInput(root.input.data).data);
        const reference: JsonValue = slots.map(typedReference);
        const prefix = createCadObservedAliasPlanner({
          build,
          reference: () => reference,
          observation,
          execution: (observedRoot, aliases, _queries, index) => {
            const input = {
              operation: observedRoot.input.operation,
              data: observedRoot.input.data,
              document: observedRoot.input.document,
              requestId: cadObservedChildRequestId(observedRoot, index),
              ...(observedRoot.input.timeoutMs === undefined
                ? {}
                : { timeoutMs: observedRoot.input.timeoutMs }),
            };
            const runtime = createCadRuntime({
              sourceRoot,
              methods: [methodFor(aliases)],
            });
            return runtime.prepare(input);
          },
        }).next(root, observations);
        return prefix;
      },
    };
  },
};
