import type { JsonValue } from "../../contracts";
import {
  cadAliasObservationGuardLines,
  createCadAliasObservationPreparer,
} from "../alias-observation-preparer";
import { createCadRuntime } from "../compiler";
import { createCadObservedAliasPlanner } from "../observed-alias-planner";
import { cadObservedChildRequestId } from "../observed-advance";
import type { CadObservedRoot } from "../observed-advance";
import type { CadAliasSnapshot } from "../routing/alias-observations";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import { cadEntityContextMethodProjection } from "./shared/entity-context";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";

const filename = "src/cad/methods/sketch-dimension-plan.py";

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const contextPlan = cadEntityContextMethodProjection(["resolve", "ref"]);

type RelationMode = keyof typeof relationModes;

interface SketchDimensionRelation {
  readonly mode: RelationMode;
  readonly entities: readonly JsonValue[];
}

interface SketchDimensionPlanInput {
  readonly hasEntityReferences: boolean;
  readonly entities?: readonly JsonValue[];
  readonly relations: readonly SketchDimensionRelation[];
  readonly maximum: number;
  readonly seconds: number;
  readonly tolerance?: string;
  readonly options: Record<string, JsonValue>;
}

const relationModes = {
  horizontal: [1, "_sketch_plan_relation_horizontal"],
  vertical: [1, "_sketch_plan_relation_vertical"],
  parallel: [2, "_sketch_plan_relation_parallel"],
  perpendicular: [2, "_sketch_plan_relation_perpendicular"],
  concentric: [2, "_sketch_plan_relation_concentric"],
  equal: [2, "_sketch_plan_relation_equal"],
  coincident: [2, "_sketch_plan_relation_coincident"],
  horizontalPoints: [2, "_sketch_plan_relation_horizontal_points"],
  verticalPoints: [2, "_sketch_plan_relation_vertical_points"],
} as const;

const inputOptions = (input: CadMethodBuildInput): SketchDimensionPlanInput => {
  if (!record(input.data))
    throw new Error("sketch.dimension-plan data must be an object");
  const data = input.data as Record<string, JsonValue>;
  const allowed = new Set([
    "sketch",
    "schemaVersion",
    "entities",
    "relations",
    "tolerance",
    "maxEntities",
    "maxSeconds",
  ]);
  const unsupported = Object.keys(data)
    .filter((key) => !allowed.has(key))
    .sort();
  const missing = Object.hasOwn(data, "sketch") ? [] : ["sketch"];
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: [${missing.join(", ")}]; unsupported inputs: [${unsupported.join(", ")}]`
    );

  const schemaVersion = Object.hasOwn(data, "schemaVersion")
    ? data["schemaVersion"]
    : 1;
  if (schemaVersion !== 1)
    throw new Error("dimension-plan schemaVersion must be 1");

  const maximum = Object.hasOwn(data, "maxEntities")
    ? data["maxEntities"]
    : 200;
  if (
    typeof maximum !== "number" ||
    !Number.isInteger(maximum) ||
    maximum < 1 ||
    maximum > 1000
  )
    throw new Error("maxEntities must be an integer from 1 to 1000");

  const seconds = Object.hasOwn(data, "maxSeconds") ? data["maxSeconds"] : 10;
  if (
    typeof seconds !== "number" ||
    !Number.isFinite(seconds) ||
    seconds <= 0 ||
    seconds > 120
  )
    throw new Error("maxSeconds must be a positive number at most 120 seconds");

  const toleranceValue = data["tolerance"];
  if (
    toleranceValue !== undefined &&
    (typeof toleranceValue !== "string" || !toleranceValue.trim())
  )
    throw new Error("tolerance must be a nonempty length expression");

  const entitiesValue = data["entities"];
  if (entitiesValue !== undefined && !Array.isArray(entitiesValue))
    throw new Error("entities must be a nonempty array of references");
  const entities = Array.isArray(entitiesValue) ? entitiesValue : undefined;
  if (entities && entities.length === 0)
    throw new Error("entities must be a nonempty array of references");
  if (entities && entities.length > maximum)
    throw new Error(
      "Sketch recognition exceeds maxEntities; narrow the selection"
    );

  const relationsValue = data["relations"];
  if (relationsValue !== undefined && !Array.isArray(relationsValue))
    throw new Error("relations must be an array");
  const relations: SketchDimensionRelation[] = (
    Array.isArray(relationsValue) ? relationsValue : []
  ).map((value) => {
    if (!record(value))
      throw new Error(
        "Each relation must contain a supported type and entities"
      );
    const row = value as Record<string, JsonValue>;
    const mode = row["type"];
    if (typeof mode !== "string" || !Object.hasOwn(relationModes, mode))
      throw new Error("Unsupported relation or wrong entity count");
    const [entityCount] = relationModes[mode as RelationMode];
    const refs = row["entities"];
    if (!Array.isArray(refs) || refs.length !== entityCount)
      throw new Error("Unsupported relation or wrong entity count");
    if (Object.keys(row).some((key) => key !== "type" && key !== "entities"))
      throw new Error("Relation has unsupported inputs");
    return { mode: mode as RelationMode, entities: refs };
  });
  if (relations.length > maximum)
    throw new Error("Relations exceed maxEntities work budget");

  return {
    hasEntityReferences: entities !== undefined || relations.length > 0,
    ...(entities === undefined ? {} : { entities }),
    relations,
    maximum,
    seconds,
    ...(typeof toleranceValue === "string"
      ? { tolerance: toleranceValue }
      : {}),
    options: Object.fromEntries(
      Object.entries(data).filter(([key]) => key !== "sketch")
    ) as Record<string, JsonValue>,
  };
};

const recognitionCalls = (
  options: SketchDimensionPlanInput
): { readonly roots: readonly string[]; readonly lines: readonly string[] } => {
  if (options.entities === undefined)
    return {
      roots: ["_sketch_plan_recognize_all"],
      lines: ["_sketch_plan_recognize_all(ctx, work)"],
    };

  const circles: number[] = [];
  const ellipses: number[] = [];
  const lines: number[] = [];
  for (const [index, reference] of options.entities.entries()) {
    if (record(reference) && ("entity" in reference || "point" in reference))
      continue;
    if (!record(reference) || typeof reference["kind"] !== "string")
      return {
        roots: ["_sketch_plan_recognize_all"],
        lines: ["_sketch_plan_recognize_all(ctx, work)"],
      };
    if (reference["kind"] === "SketchCircle") circles.push(index);
    if (reference["kind"] === "SketchEllipse") ellipses.push(index);
    if (reference["kind"] === "SketchLine") lines.push(index);
  }

  const roots: string[] = [];
  const calls: string[] = [];
  if (circles.length) {
    roots.push("_sketch_plan_recognize_circle");
    calls.push(
      ...circles.map(
        (index) => `_sketch_plan_recognize_circle(ctx, work, curves[${index}])`
      )
    );
  }
  if (ellipses.length) {
    roots.push("_sketch_plan_recognize_ellipse");
    calls.push(
      ...ellipses.map(
        (index) => `_sketch_plan_recognize_ellipse(ctx, work, curves[${index}])`
      )
    );
  }
  if (lines.length >= 4) {
    roots.push("_sketch_plan_recognize_rectangles");
    calls.push(
      `_sketch_plan_recognize_rectangles(ctx, work, [${lines
        .map(
          (index) =>
            `_sketch_plan_cast("adsk.fusion.SketchLine", curves[${index}])`
        )
        .join(", ")}])`
    );
  }
  return { roots, lines: calls };
};

const documentPlan = (input: CadMethodBuildInput) =>
  cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const methodDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_SKETCH_RECOGNITION",
    sourceId: "sketch.dimension-plan.recognition",
    dependencies: [],
  },
  {
    symbol: "_SketchExisting",
    sourceId: "sketch.dimension-plan.existing-type",
    dependencies: [{ symbol: "_SketchPlanTypedDict" }],
  },
  {
    symbol: "_SketchPending",
    sourceId: "sketch.dimension-plan.pending-type",
    dependencies: [{ symbol: "_SketchPlanTypedDict" }],
  },
  {
    symbol: "_SketchPlanWork",
    sourceId: "sketch.dimension-plan.work-type",
    dependencies: [
      "_SketchExisting",
      "_SketchPending",
      "_SketchPlanCallable",
      "_SketchPlanTypedDict",
    ].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_sketch_plan_items",
    sourceId: "sketch.dimension-plan.items",
    dependencies: ["_SketchPlanSequence", "_sketch_plan_cast"].map(
      (symbol) => ({ symbol })
    ),
  },
  {
    symbol: "_sketch_plan_kind",
    sourceId: "sketch.dimension-plan.kind",
    dependencies: [{ symbol: "_sketch_plan_cast" }],
  },
  {
    symbol: "_sketch_plan_ref",
    sourceId: "sketch.dimension-plan.ref",
    dependencies: ["_sketch_plan_cast", "_sketch_plan_kind"].map((symbol) => ({
      symbol,
    })),
  },
  {
    symbol: "_sketch_plan_candidate_sketches",
    sourceId: "sketch.dimension-plan.candidate-sketches",
    dependencies: ["_sketch_plan_cast", "_sketch_plan_items"].map((symbol) => ({
      symbol,
    })),
  },
  {
    symbol: "_sketch_plan_candidate_points",
    sourceId: "sketch.dimension-plan.candidate-points",
    dependencies: ["_sketch_plan_cast", "_sketch_plan_items"].map((symbol) => ({
      symbol,
    })),
  },
  {
    symbol: "_sketch_plan_candidate_curves",
    sourceId: "sketch.dimension-plan.candidate-curves",
    dependencies: ["_sketch_plan_cast", "_sketch_plan_items"].map((symbol) => ({
      symbol,
    })),
  },
  {
    symbol: "_sketch_plan_alias_value_observed",
    sourceId: "sketch.dimension-plan.alias-value-observed",
    dependencies: [{ symbol: "_sketch_plan_cast" }],
  },
  {
    symbol: "_sketch_plan_alias_value_unobserved",
    sourceId: "sketch.dimension-plan.alias-value-unobserved",
    dependencies: [{ symbol: "_sketch_plan_cast" }],
  },
  {
    symbol: "_sketch_plan_unique",
    sourceId: "sketch.dimension-plan.unique",
    dependencies: [],
  },
  {
    symbol: "_sketch_plan_fields",
    sourceId: "sketch.dimension-plan.fields",
    dependencies: [{ symbol: "_sketch_plan_cast" }],
  },
  {
    symbol: "_sketch_plan_resolve_name_without_alias",
    sourceId: "sketch.dimension-plan.resolve-name-without-alias",
    dependencies: [{ symbol: "_sketch_plan_unique" }],
  },
  {
    symbol: "_sketch_plan_resolve_name_unobserved_alias",
    sourceId: "sketch.dimension-plan.resolve-name-unobserved-alias",
    dependencies: [
      "_sketch_plan_alias_value_unobserved",
      "_sketch_plan_unique",
    ].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_sketch_plan_resolve_name_alias_present_untyped",
    sourceId: "sketch.dimension-plan.resolve-name-alias-present-untyped",
    dependencies: [
      "_sketch_plan_cast",
      "_sketch_plan_alias_value_observed",
      "_sketch_plan_json_module",
      "_sketch_plan_unique",
    ].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_sketch_plan_resolve_name_alias_present_typed",
    sourceId: "sketch.dimension-plan.resolve-name-alias-present-typed",
    dependencies: [
      "_sketch_plan_cast",
      "_sketch_plan_alias_value_observed",
      "_sketch_plan_json_module",
      "_sketch_plan_kind",
      "_sketch_plan_unique",
    ].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_sketch_plan_entities",
    sourceId: "sketch.dimension-plan.entities",
    dependencies: ["_sketch_plan_cast", "_sketch_plan_fields"].map(
      (symbol) => ({ symbol })
    ),
  },
  {
    symbol: "_sketch_plan_target",
    sourceId: "sketch.dimension-plan.target",
    dependencies: [{ symbol: "_sketch_plan_cast" }],
  },
  {
    symbol: "_sketch_plan_identity",
    sourceId: "sketch.dimension-plan.identity",
    dependencies: [],
  },
  {
    symbol: "_sketch_plan_length",
    sourceId: "sketch.dimension-plan.length",
    dependencies: [
      "_sketch_plan_cast",
      "_sketch_plan_math",
      "_sketch_plan_re",
    ].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_sketch_plan_existing",
    sourceId: "sketch.dimension-plan.existing",
    dependencies: [
      "_SKETCH_RECOGNITION",
      "_sketch_plan_cast",
      "_sketch_plan_items",
      "_sketch_plan_kind",
      "_sketch_plan_ref",
    ].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_sketch_plan_same_entities",
    sourceId: "sketch.dimension-plan.same-entities",
    dependencies: [],
  },
  {
    symbol: "_sketch_plan_has_direct",
    sourceId: "sketch.dimension-plan.has-direct",
    dependencies: [
      "_SketchExisting",
      "_SketchPending",
      "_SketchPlanSequence",
      "_sketch_plan_same_entities",
    ].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_sketch_plan_has_radius",
    sourceId: "sketch.dimension-plan.has-radius",
    dependencies: [
      "_SketchExisting",
      "_SketchPending",
      "_SketchPlanCallable",
      "_SketchPlanSequence",
    ].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_sketch_plan_has_distance",
    sourceId: "sketch.dimension-plan.has-distance",
    dependencies: [
      "_SketchExisting",
      "_SketchPending",
      "_SketchPlanCallable",
      "_SketchPlanSequence",
      "_sketch_plan_kind",
    ].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_sketch_plan_rectangles",
    sourceId: "sketch.dimension-plan.rectangles",
    dependencies: [
      "_SketchPlanCallable",
      "_sketch_plan_math",
      "_sketch_plan_xyz",
    ].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_sketch_plan_propose_dimension",
    sourceId: "sketch.dimension-plan.propose-dimension",
    dependencies: [{ symbol: "_SketchPlanWork" }],
  },
  {
    symbol: "_sketch_plan_recognize_circle",
    sourceId: "sketch.dimension-plan.recognize-circle",
    dependencies: [
      "_SketchPlanWork",
      "_sketch_plan_cast",
      "_sketch_plan_has_radius",
      "_sketch_plan_propose_dimension",
      "_sketch_plan_ref",
    ].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_sketch_plan_recognize_ellipse",
    sourceId: "sketch.dimension-plan.recognize-ellipse",
    dependencies: [
      "_SketchPlanWork",
      "_sketch_plan_cast",
      "_sketch_plan_has_direct",
      "_sketch_plan_propose_dimension",
      "_sketch_plan_ref",
    ].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_sketch_plan_recognize_rectangles",
    sourceId: "sketch.dimension-plan.recognize-rectangles",
    dependencies: [
      "_SketchExisting",
      "_SketchPending",
      "_SketchPlanWork",
      "_sketch_plan_cast",
      "_sketch_plan_has_distance",
      "_sketch_plan_math",
      "_sketch_plan_rectangles",
      "_sketch_plan_ref",
      "_sketch_plan_xyz",
      "_sketch_plan_propose_dimension",
    ].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_sketch_plan_recognize_all",
    sourceId: "sketch.dimension-plan.recognize-all",
    dependencies: [
      "_SketchPlanWork",
      "_sketch_plan_kind",
      "_sketch_plan_recognize_circle",
      "_sketch_plan_recognize_ellipse",
      "_sketch_plan_recognize_rectangles",
    ].map((symbol) => ({ symbol })),
  },
  ...Object.values(relationModes).map(([, symbol]) => ({
    symbol,
    sourceId: `sketch.dimension-plan.${symbol}`,
    dependencies: [{ symbol: "_sketch_plan_kind" }],
  })),
  {
    symbol: "_sketch_plan_start",
    sourceId: "sketch.dimension-plan.start",
    dependencies: [
      "_SketchExisting",
      "_SketchPending",
      "_SketchPlanCallable",
      "_SketchPlanWork",
      "_sketch_plan_cast",
      "_sketch_plan_existing",
      "_sketch_plan_time",
    ].map((symbol) => ({ symbol })),
  },
  ...(["one", "two"] as const).map((count) => ({
    symbol: `_sketch_plan_add_relation_${count}`,
    sourceId: `sketch.dimension-plan.add-relation-${count}`,
    dependencies: [
      "_SketchPlanCallable",
      "_SketchPlanWork",
      "_sketch_plan_entities",
      "_sketch_plan_propose_constraint",
    ].map((symbol) => ({ symbol })),
  })),
  {
    symbol: "_sketch_plan_propose_constraint",
    sourceId: "sketch.dimension-plan.propose-constraint",
    dependencies: [
      "_SketchPlanWork",
      "_sketch_plan_has_direct",
      "_sketch_plan_ref",
    ].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_sketch_plan_finish",
    sourceId: "sketch.dimension-plan.finish",
    dependencies: [
      "_SketchPlanWork",
      "_sketch_plan_hashlib",
      "_sketch_plan_identity",
      "_sketch_plan_json_module",
      "_sketch_plan_ref",
      "_sketch_plan_state",
      "_sketch_plan_time",
    ].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_sketch_plan_xyz",
    sourceId: "sketch.dimension-plan.xyz",
    dependencies: [],
  },
  {
    symbol: "_sketch_plan_geometry",
    sourceId: "sketch.dimension-plan.geometry",
    dependencies: [
      "_sketch_plan_cast",
      "_sketch_plan_kind",
      "_sketch_plan_xyz",
    ].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_sketch_plan_curve_snapshot",
    sourceId: "sketch.dimension-plan.curve-snapshot",
    dependencies: [
      "_sketch_plan_cast",
      "_sketch_plan_geometry",
      "_sketch_plan_ref",
      "_sketch_plan_xyz",
    ].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_sketch_plan_state",
    sourceId: "sketch.dimension-plan.state",
    dependencies: [
      "_sketch_plan_cast",
      "_sketch_plan_curve_snapshot",
      "_sketch_plan_items",
      "_sketch_plan_ref",
      "_sketch_plan_xyz",
    ].map((symbol) => ({ symbol })),
  },
];

const methodSources: readonly CadSourceReference[] = methodDefinitions.map(
  ({ sourceId, symbol }) => ({
    id: sourceId,
    filename,
    symbol,
  })
);

const importReferences: readonly CadSourceReference[] = [
  {
    id: "sketch.dimension-plan.import.TypedDict",
    filename,
    symbol: "_SketchPlanTypedDict",
    importName: "typing.TypedDict",
  },
  {
    id: "sketch.dimension-plan.import.Callable",
    filename,
    symbol: "_SketchPlanCallable",
    importName: "collections.abc.Callable",
  },
  {
    id: "sketch.dimension-plan.import.Sequence",
    filename,
    symbol: "_SketchPlanSequence",
    importName: "collections.abc.Sequence",
  },
  {
    id: "sketch.dimension-plan.import.cast",
    filename,
    symbol: "_sketch_plan_cast",
    importName: "typing.cast",
  },
  {
    id: "sketch.dimension-plan.import.math",
    filename,
    symbol: "_sketch_plan_math",
    importName: "math",
  },
  {
    id: "sketch.dimension-plan.import.re",
    filename,
    symbol: "_sketch_plan_re",
    importName: "re",
  },
  {
    id: "sketch.dimension-plan.import.time",
    filename,
    symbol: "_sketch_plan_time",
    importName: "time",
  },
  {
    id: "sketch.dimension-plan.import.hashlib",
    filename,
    symbol: "_sketch_plan_hashlib",
    importName: "hashlib",
  },
  {
    id: "sketch.dimension-plan.import.json",
    filename,
    symbol: "_sketch_plan_json_module",
    importName: "json",
  },
];

const allMethodDefinitions = [
  ...contextPlan.definitions,
  ...cadDocumentPinDefinitions,
  ...methodDefinitions,
  ...importReferences.map(({ id, symbol }): CadSourceDefinition => ({
    symbol,
    sourceId: id,
    dependencies: [],
  })),
];

const allMethodSources = [
  ...contextPlan.sources,
  ...cadDocumentPinSources,
  ...methodSources,
  ...importReferences,
];

const refsFromData = (data: JsonValue): JsonValue[] => {
  if (!record(data)) return [];
  const refs: JsonValue[] = [];
  if (Object.hasOwn(data, "sketch")) refs.push(data["sketch"] as JsonValue);
  if (Array.isArray(data["entities"]))
    refs.push(...(data["entities"] as JsonValue[]).map(unwrapPointSelector));
  if (Array.isArray(data["relations"]))
    for (const relation of data["relations"])
      if (record(relation) && Array.isArray(relation["entities"]))
        refs.push(
          ...(relation["entities"] as JsonValue[]).map(unwrapPointSelector)
        );
  return refs;
};

const unwrapPointSelector = (value: JsonValue): JsonValue =>
  record(value) && Object.hasOwn(value, "entity")
    ? (value["entity"] as JsonValue)
    : value;

const reservedReferenceNames = new Set([
  "root",
  "XY",
  "XZ",
  "YZ",
  "X",
  "Y",
  "Z",
  "origin",
]);

const pythonTruthy = (value: unknown): boolean =>
  Array.isArray(value)
    ? value.length > 0
    : record(value)
      ? Object.keys(value).length > 0
      : Boolean(value);

interface SketchResolverPlan {
  readonly hasStringReference: boolean;
  readonly hasObjectReference: boolean;
  readonly hasInvalidReference: boolean;
  readonly objectFields: readonly string[];
  readonly hasDeclaredKind: boolean;
  readonly hasComponentReference: boolean;
  readonly hasOccurrenceReference: boolean;
  readonly hasPathReference: boolean;
  readonly hasTokenReference: boolean;
  readonly hasNameReference: boolean;
  readonly hasTokenBeforeTarget: boolean;
  readonly hasTokenAfterTarget: boolean;
  readonly tokenKinds: readonly (string | undefined)[];
  readonly nameKinds: readonly (string | undefined)[];
  readonly positiveAliasKinds: readonly (string | undefined)[];
  readonly nameValues: readonly string[];
  readonly declaredKinds: readonly string[];
  readonly aliasesObserved: boolean;
  readonly hasPositiveAlias: boolean;
}

const normalizedReferenceKind = (kind: string): string =>
  ({
    Component: "component",
    Occurrence: "occurrence",
    Sketch: "sketch",
    SketchPoint: "point",
  })[kind] ?? kind;

const referencePlanFor = (
  input: CadMethodBuildInput,
  aliases?: CadAliasSnapshot
): SketchResolverPlan => {
  const data = input.data;
  const references: {
    readonly value: JsonValue;
    readonly expectedKind?: string;
    readonly targetAvailable: boolean;
  }[] = [];
  if (record(data) && Object.hasOwn(data, "sketch"))
    references.push({
      value: data["sketch"] as JsonValue,
      expectedKind: "sketch",
      targetAvailable: false,
    });
  if (record(data) && Array.isArray(data["entities"]))
    references.push(
      ...(data["entities"] as JsonValue[]).map((value) => ({
        value: unwrapPointSelector(value),
        targetAvailable: true,
      }))
    );
  if (record(data) && Array.isArray(data["relations"]))
    for (const relation of data["relations"])
      if (record(relation) && Array.isArray(relation["entities"]))
        references.push(
          ...(relation["entities"] as JsonValue[]).map((value) => ({
            value: unwrapPointSelector(value),
            targetAvailable: true,
          }))
        );

  let hasStringReference = false;
  let hasObjectReference = false;
  let hasInvalidReference = false;
  let hasDeclaredKind = false;
  let hasComponentReference = false;
  let hasOccurrenceReference = false;
  let hasPathReference = false;
  let hasTokenReference = false;
  let hasNameReference = false;
  let hasTokenBeforeTarget = false;
  let hasTokenAfterTarget = false;
  const tokenKinds = new Set<string | undefined>();
  const nameKinds = new Set<string | undefined>();
  const positiveAliasKinds = new Set<string | undefined>();
  const nameValues = new Set<string>();
  const declaredKinds = new Set<string>();
  const objectFields = new Set<string>();
  const referenceFieldOrder = [
    "token",
    "kind",
    "name",
    "component",
    "occurrence",
    "path",
  ] as const;
  const visitedAliases = new Set<string>();
  const activeAliases = new Set<string>();
  let hasPositiveAlias = false;

  const visit = (
    reference: JsonValue,
    requiredKind: string | undefined,
    targetAvailable: boolean
  ): void => {
    if (typeof reference === "string") {
      hasStringReference = true;
      hasNameReference = true;
      nameValues.add(reference);
      nameKinds.add(requiredKind);
      if (reference) visitAlias(reference, targetAvailable, requiredKind);
      return;
    }
    if (!record(reference)) {
      hasInvalidReference = true;
      return;
    }
    hasObjectReference = true;
    for (const field of referenceFieldOrder)
      if (Object.hasOwn(reference, field)) objectFields.add(field);
    if (
      Object.keys(reference).some(
        (field) =>
          !referenceFieldOrder.includes(
            field as (typeof referenceFieldOrder)[number]
          )
      )
    ) {
      hasInvalidReference = true;
      return;
    }
    const declaredKind = reference["kind"];
    if (declaredKind !== null && declaredKind !== undefined) {
      hasDeclaredKind = true;
      if (typeof declaredKind !== "string") {
        hasInvalidReference = true;
        return;
      }
      if (!pythonTruthy(requiredKind)) declaredKinds.add(declaredKind);
    }
    const rawKind = pythonTruthy(requiredKind) ? requiredKind : declaredKind;
    if (
      rawKind !== null &&
      rawKind !== undefined &&
      typeof rawKind !== "string"
    ) {
      hasInvalidReference = true;
      return;
    }
    const expectedKind =
      typeof rawKind === "string"
        ? normalizedReferenceKind(rawKind)
        : undefined;
    const component = reference["component"];
    if (component !== null && component !== undefined) {
      hasComponentReference = true;
      visit(component as JsonValue, "component", targetAvailable);
    }
    const hasOccurrence =
      reference["occurrence"] !== null && reference["occurrence"] !== undefined;
    const hasPath =
      reference["path"] !== null && reference["path"] !== undefined;
    hasOccurrenceReference ||= hasOccurrence;
    hasPathReference ||= hasPath;
    if (hasOccurrence || hasPath) return;

    const token = reference["token"];
    if (pythonTruthy(token)) {
      hasTokenReference = true;
      tokenKinds.add(expectedKind);
      if (targetAvailable) hasTokenAfterTarget = true;
      else hasTokenBeforeTarget = true;
      return;
    }
    const name = reference["name"];
    if (typeof name === "string") {
      hasNameReference = true;
      nameValues.add(name);
      nameKinds.add(expectedKind);
      if (name) visitAlias(name, targetAvailable, expectedKind);
      return;
    }
    hasInvalidReference = true;
  };

  const visitAlias = (
    name: string,
    targetAvailable: boolean,
    expectedKind: string | undefined
  ): void => {
    if (reservedReferenceNames.has(name)) return;
    if (aliases === undefined) return;
    if (!Object.hasOwn(aliases, name))
      throw new Error(
        `Sketch resolver plan is missing observed alias: ${name}`
      );
    const value = aliases[name];
    if (value === null) {
      visitedAliases.add(name);
      return;
    }
    if (typeof value !== "string")
      throw new Error(`Invalid observed sketch alias: ${name}`);
    hasPositiveAlias = true;
    positiveAliasKinds.add(expectedKind);
    if (visitedAliases.has(name)) return;
    if (activeAliases.has(name))
      throw new Error(`Cyclic observed sketch alias: ${name}`);
    activeAliases.add(name);
    visit(JSON.parse(value) as JsonValue, undefined, targetAvailable);
    activeAliases.delete(name);
    visitedAliases.add(name);
  };

  for (const { value, expectedKind, targetAvailable } of references)
    visit(value, expectedKind, targetAvailable);

  return {
    hasStringReference,
    hasObjectReference,
    hasInvalidReference,
    objectFields: referenceFieldOrder.filter((field) =>
      objectFields.has(field)
    ),
    hasDeclaredKind,
    hasComponentReference,
    hasOccurrenceReference,
    hasPathReference,
    hasTokenReference,
    hasNameReference,
    hasTokenBeforeTarget,
    hasTokenAfterTarget,
    tokenKinds: [...tokenKinds],
    nameKinds: [...nameKinds],
    positiveAliasKinds: [...positiveAliasKinds],
    nameValues: [...nameValues],
    declaredKinds: [...declaredKinds],
    aliasesObserved: aliases !== undefined,
    hasPositiveAlias,
  };
};

/** Keep the resolver's definition closure tied to this input's reference graph. */
const resolverRoots = (plan: SketchResolverPlan): readonly string[] => {
  const roots = new Set<string>();
  if (plan.hasObjectReference) {
    roots.add("_sketch_plan_fields");
    roots.add("_sketch_plan_cast");
  }
  if (plan.hasDeclaredKind || plan.hasNameReference || plan.hasTokenReference)
    roots.add("_sketch_plan_cast");
  if (plan.hasNameReference) {
    roots.add("_sketch_plan_unique");
    const aliasableNames = plan.nameValues.filter(
      (name) => name && !reservedReferenceNames.has(name)
    );
    if (aliasableNames.length && !plan.aliasesObserved)
      roots.add("_sketch_plan_alias_value_unobserved");
    if (plan.hasPositiveAlias) {
      roots.add("_sketch_plan_alias_value_observed");
      if (plan.positiveAliasKinds.some((kind) => kind !== undefined))
        roots.add("_sketch_plan_resolve_name_alias_present_typed");
      else roots.add("_sketch_plan_resolve_name_alias_present_untyped");
    } else if (!plan.aliasesObserved && aliasableNames.length) {
      roots.add("_sketch_plan_resolve_name_unobserved_alias");
    }
    if (
      plan.nameValues.some((name) => reservedReferenceNames.has(name)) ||
      (plan.aliasesObserved && aliasableNames.length)
    )
      roots.add("_sketch_plan_resolve_name_without_alias");
    const kinds = new Set(plan.nameKinds);
    if (kinds.has("sketch")) roots.add("_sketch_plan_candidate_sketches");
    if (kinds.has("point") || kinds.has(undefined))
      roots.add("_sketch_plan_candidate_points");
    if (
      kinds.has(undefined) ||
      [...kinds].some(
        (kind) =>
          typeof kind === "string" &&
          kind.startsWith("Sketch") &&
          kind !== "SketchPoint"
      )
    )
      roots.add("_sketch_plan_candidate_curves");
    if (
      plan.hasPositiveAlias &&
      plan.positiveAliasKinds.some((kind) => kind !== undefined)
    )
      roots.add("_sketch_plan_kind");
  }
  if (plan.hasTokenReference) {
    roots.add("_sketch_plan_unique");
    if (plan.tokenKinds.some((kind) => kind !== undefined))
      roots.add("_sketch_plan_kind");
    if (plan.hasTokenAfterTarget) roots.add("_sketch_plan_cast");
  }
  if (plan.hasComponentReference) roots.add("_sketch_plan_cast");
  return [...roots];
};

const referenceCandidateCategory = (
  kind: string | undefined
): "untyped" | "component" | "sketch" | "point" | "curve" | "empty" => {
  if (kind === undefined) return "untyped";
  if (kind === "component") return "component";
  if (kind === "sketch") return "sketch";
  if (kind === "point") return "point";
  if (kind.startsWith("Sketch") && kind !== "SketchPoint") return "curve";
  return "empty";
};

/** Emit only the dispatch branches reachable from these references and aliases. */
const resolverSource = (plan: SketchResolverPlan): string => {
  const lines = [
    'def _sketch_plan_resolve(ctx: "CadContext", ref: object, kind: str | None = None) -> "adsk.core.Base":',
  ];
  const generalReferenceShape =
    plan.hasInvalidReference ||
    (plan.hasStringReference && plan.hasObjectReference);
  if (generalReferenceShape) {
    if (plan.hasStringReference)
      lines.push(
        "    if isinstance(ref, str):",
        '        data: dict[str, object] = {"name": ref}'
      );
    if (plan.hasObjectReference)
      lines.push(
        `    ${plan.hasStringReference ? "el" : ""}if isinstance(ref, dict):`,
        `        ${plan.hasStringReference ? "data" : "data: dict[str, object]"} = _sketch_plan_cast("dict[str, object]", ref)`
      );
    if (plan.hasStringReference || plan.hasObjectReference)
      lines.push(
        "    else:",
        '        raise TypeError("Entity reference must be a name or reference object")'
      );
    else
      lines.push(
        '    raise TypeError("Entity reference must be a name or reference object")'
      );
  } else if (plan.hasStringReference) {
    lines.push(
      '    data: dict[str, object] = {"name": _sketch_plan_cast("str", ref)}'
    );
  } else if (plan.hasObjectReference) {
    lines.push('    data = _sketch_plan_cast("dict[str, object]", ref)');
  } else {
    lines.push(
      '    raise TypeError("Entity reference must be a name or reference object")'
    );
  }

  if (plan.hasObjectReference)
    lines.push(
      "    _sketch_plan_fields(",
      "        data, (),",
      `        (${plan.objectFields.map((field) => JSON.stringify(field)).join(", ")}${plan.objectFields.length === 1 ? "," : ""}),`,
      "    )"
    );

  if (plan.hasDeclaredKind) {
    lines.push(
      '    declared_kind = data.get("kind")',
      "    if declared_kind is not None and not isinstance(declared_kind, str):",
      '        raise ValueError("Reference kind must be text")',
      "    expected_kind = kind or declared_kind"
    );
  } else {
    lines.push("    expected_kind = kind");
  }
  const kindAliases = new Map([
    ["Component", "component"],
    ["Occurrence", "occurrence"],
    ["Sketch", "sketch"],
    ["SketchPoint", "point"],
  ]);
  for (const [source, target] of kindAliases)
    if (plan.declaredKinds.includes(source))
      lines.push(
        `    if expected_kind == ${JSON.stringify(source)}:`,
        `        expected_kind = ${JSON.stringify(target)}`
      );

  if (plan.hasComponentReference)
    lines.push(
      '    component_ref = data.get("component")',
      "    if component_ref is not None:",
      '        component = ctx.resolve(component_ref, "component")',
      "        if component != ctx.component:",
      '            raise ValueError("Sketch references must be in the selected component")'
    );
  const nativeScopeChecks = [
    ...(plan.hasOccurrenceReference
      ? ['data.get("occurrence") is not None']
      : []),
    ...(plan.hasPathReference ? ['data.get("path") is not None'] : []),
  ];
  if (nativeScopeChecks.length)
    lines.push(
      `    if ${nativeScopeChecks.join(" or ")}:`,
      '        raise ValueError("Sketch dimension planning requires native sketch references")'
    );

  const candidateLines = (indent: string): string[] => {
    const categories = [
      ...new Set(plan.nameKinds.map(referenceCandidateCategory)),
    ];
    const assignmentFor = (
      category: ReturnType<typeof referenceCandidateCategory>,
      level: string
    ): string[] => {
      if (category === "component")
        return [
          `${level}candidates = _sketch_plan_cast("list[adsk.core.Base]", [ctx.root])`,
        ];
      if (category === "sketch")
        return [`${level}candidates = _sketch_plan_candidate_sketches(ctx)`];
      if (category === "point")
        return [`${level}candidates = _sketch_plan_candidate_points(ctx)`];
      if (category === "curve")
        return [`${level}candidates = _sketch_plan_candidate_curves(ctx)`];
      if (category === "untyped")
        return [
          `${level}candidates: list["adsk.core.Base"] = []`,
          `${level}candidates.extend(_sketch_plan_candidate_points(ctx))`,
          `${level}candidates.extend(_sketch_plan_candidate_curves(ctx))`,
        ];
      return [`${level}candidates = []`];
    };
    if (categories.length <= 1)
      return assignmentFor(categories[0] ?? "empty", indent);

    const result: string[] = [];
    categories.forEach((category, index) => {
      const kinds = plan.nameKinds.filter(
        (kind) => referenceCandidateCategory(kind) === category
      );
      const condition =
        category === "untyped"
          ? "expected_kind is None"
          : kinds.length === 1
            ? `expected_kind == ${JSON.stringify(kinds[0])}`
            : `expected_kind in (${kinds.map((kind) => JSON.stringify(kind)).join(", ")})`;
      result.push(
        `${indent}${index === 0 ? "if" : "elif"} ${condition}:`,
        ...assignmentFor(category, `${indent}    `)
      );
    });
    result.push(`${indent}else:`, `${indent}    candidates = []`);
    return result;
  };

  const nameResolutionLines = (indent: string): string[] => {
    const result = [
      `${indent}name = data.get("name")`,
      `${indent}if not isinstance(name, str) or not name:`,
      `${indent}    raise ValueError("Reference requires token or name")`,
      ...candidateLines(indent),
    ];
    const hasUntypedName = plan.nameKinds.includes(undefined);
    if (
      plan.nameValues.includes("root") &&
      hasUntypedName &&
      !plan.nameValues.every((name) => name === "root")
    )
      result.push(
        `${indent}if name == "root":`,
        `${indent}    candidates.append(ctx.root)`
      );
    else if (
      plan.nameValues.includes("root") &&
      hasUntypedName &&
      plan.nameValues.every((name) => name === "root")
    )
      result.push(`${indent}candidates.append(ctx.root)`);

    const aliasableNames = plan.nameValues.filter(
      (name) => name && !reservedReferenceNames.has(name)
    );
    const reservedNames = plan.nameValues.filter((name) =>
      reservedReferenceNames.has(name)
    );
    const aliasHelper = plan.hasPositiveAlias
      ? plan.positiveAliasKinds.some((kind) => kind !== undefined)
        ? "_sketch_plan_resolve_name_alias_present_typed"
        : "_sketch_plan_resolve_name_alias_present_untyped"
      : plan.aliasesObserved
        ? "_sketch_plan_resolve_name_without_alias"
        : "_sketch_plan_resolve_name_unobserved_alias";
    const physicalCall =
      "_sketch_plan_resolve_name_without_alias(name, candidates)";
    const aliasCall =
      aliasHelper === "_sketch_plan_resolve_name_alias_present_typed"
        ? `${aliasHelper}(ctx, name, expected_kind, candidates)`
        : aliasHelper === "_sketch_plan_resolve_name_without_alias"
          ? physicalCall
          : `${aliasHelper}(ctx, name, candidates)`;
    if (aliasableNames.length && reservedNames.length) {
      result.push(
        `${indent}if name in (${reservedNames.map((name) => JSON.stringify(name)).join(", ")}):`,
        `${indent}    return ${physicalCall}`,
        `${indent}return ${aliasCall}`
      );
    } else if (aliasableNames.length) {
      result.push(`${indent}return ${aliasCall}`);
    } else {
      result.push(`${indent}return ${physicalCall}`);
    }
    return result;
  };

  const tokenLines = (indent: string): string[] => {
    const result = [
      `${indent}if not isinstance(token, str):`,
      `${indent}    raise ValueError("Entity token must be text")`,
      `${indent}candidates = list(ctx.design.findEntityByToken(token))`,
    ];
    if (plan.tokenKinds.some((tokenKind) => tokenKind !== undefined)) {
      const level = plan.tokenKinds.includes(undefined)
        ? `${indent}    `
        : indent;
      if (plan.tokenKinds.includes(undefined))
        result.push(
          `${indent}if expected_kind is not None:`,
          `${level}candidates = [`,
          `${level}    entity for entity in candidates`,
          `${level}    if _sketch_plan_kind(entity) == expected_kind`,
          `${level}]`
        );
      else
        result.push(
          `${indent}candidates = [`,
          `${indent}    entity for entity in candidates`,
          `${indent}    if _sketch_plan_kind(entity) == expected_kind`,
          `${indent}]`
        );
    }
    const needsParentSketch =
      plan.hasTokenAfterTarget &&
      plan.tokenKinds.some((tokenKind) => tokenKind !== "sketch");
    if (needsParentSketch) {
      const conditionalTarget =
        plan.hasTokenBeforeTarget && plan.hasTokenAfterTarget;
      const targetIndent = conditionalTarget ? `${indent}    ` : indent;
      if (conditionalTarget)
        result.push(`${indent}if hasattr(ctx, "_sketch_plan_target"):`);
      result.push(
        `${targetIndent}target = _sketch_plan_cast(`,
        `${targetIndent}    "adsk.fusion.Sketch",`,
        `${targetIndent}    getattr(ctx, "_sketch_plan_target"),`,
        `${targetIndent})`
      );
      if (plan.tokenKinds.includes("sketch"))
        result.push(
          `${targetIndent}if expected_kind != "sketch":`,
          `${targetIndent}    candidates = [`,
          `${targetIndent}        entity for entity in candidates`,
          `${targetIndent}        if getattr(entity, "parentSketch", None) == target`,
          `${targetIndent}    ]`
        );
      else
        result.push(
          `${targetIndent}candidates = [`,
          `${targetIndent}    entity for entity in candidates`,
          `${targetIndent}    if getattr(entity, "parentSketch", None) == target`,
          `${targetIndent}]`
        );
    }
    result.push(
      `${indent}return _sketch_plan_unique(candidates, "Entity token")`
    );
    return result;
  };

  if (plan.hasTokenReference && plan.hasNameReference) {
    lines.push(
      '    token = data.get("token")',
      "    if token:",
      ...tokenLines("        "),
      "    else:",
      ...nameResolutionLines("        ")
    );
  } else if (plan.hasTokenReference) {
    lines.push(
      '    token = data.get("token")',
      '    if not token: raise ValueError("Reference requires token or name")',
      ...tokenLines("    ")
    );
  } else if (plan.hasNameReference) {
    lines.push(...nameResolutionLines("    "));
  } else {
    lines.push('    raise ValueError("Reference requires token or name")');
  }
  return lines.join("\n") + "\n";
};

const observedReference = (root: CadObservedRoot): JsonValue => {
  const plan = referencePlanFor({
    data: root.input.data,
    document: root.input.document,
  });
  if (plan.hasOccurrenceReference || plan.hasPathReference)
    throw new Error(
      "Sketch dimension planning requires native sketch references"
    );
  return {
    query: {
      kind: "sketch",
      filters: {
        adjacency: {
          refs: refsFromData(root.input.data),
        },
      },
    },
  };
};

const buildWrapper = (
  input: CadMethodBuildInput,
  aliases?: CadAliasSnapshot,
  resolverPlan = referencePlanFor(input, aliases)
): string => {
  const pin = documentPlan(input);
  const pinLiteral = JSON.stringify(input.document);
  const narrowNameCID = pin.conditions.documentPinNarrowNameCID;
  const documentType =
    input.document.version !== undefined && input.document.version !== null
      ? "_CadPinVersionDocument"
      : input.document.fileId !== undefined && input.document.fileId !== null
        ? "_CadPinFileIdDocument"
        : "_CadPinDocument";
  const app = narrowNameCID
    ? "app"
    : `cast("_CadPinApplication[${documentType}]", app)`;
  const options = inputOptions(input);
  const aliasesLiteral =
    aliases === undefined
      ? "None"
      : `{${Object.entries(aliases)
          .sort(([left], [right]) => left.localeCompare(right))
          .map(
            ([name, value]) =>
              `${JSON.stringify(name)}: ${value === null ? "None" : JSON.stringify(value)}`
          )
          .join(", ")}}`;
  const dataLiteral = JSON.stringify(JSON.stringify(input.data));
  const planOptionsLiteral = JSON.stringify(JSON.stringify(options.options));
  if (!pinLiteral || !dataLiteral || !planOptionsLiteral)
    throw new Error("sketch.dimension-plan requires JSON inputs");
  const tolerance =
    options.tolerance === undefined || options.tolerance === "0.000001 cm"
      ? ["tolerance = 0.000001"]
      : [
          'tolerance = _sketch_plan_length(ctx, data["tolerance"])',
          'if not 0 < tolerance <= 0.01: raise ValueError("Recognition tolerance must be positive and at most 0.01 cm")',
        ];
  const curves =
    options.entities === undefined
      ? [
          'curves = _sketch_plan_cast("list[adsk.core.Base]", _sketch_plan_items(sketch.sketchCurves))',
        ]
      : ['curves = _sketch_plan_entities(ctx, data["entities"], sketch)'];
  const relationCalls = options.relations.map(({ mode, entities }) => {
    const [entityCount, handler] = relationModes[mode];
    const countSuffix = entityCount === 1 ? "one" : "two";
    const refs = JSON.stringify(entities);
    if (!refs) throw new Error("Relation references must be JSON values");
    return `_sketch_plan_add_relation_${countSuffix}(ctx, sketch, work, ${JSON.stringify(mode)}, _sketch_plan_cast("object", _sketch_plan_json_module.loads(${JSON.stringify(refs)})), ${handler})`;
  });
  const recognition = recognitionCalls(options);
  const start = [
    "started = _sketch_plan_time.monotonic()",
    'sketch = _sketch_plan_target(ctx, data["sketch"])',
    "ctx.assert_identity()",
    ...curves,
  ];
  const workLines = [
    `work = _sketch_plan_start(ctx, sketch, curves, ${options.maximum}, tolerance, ${options.seconds}, started)`,
    ...recognition.lines,
    ...relationCalls,
    `result = _sketch_plan_finish(ctx, work, _sketch_plan_cast("JsonRecord", _sketch_plan_json_module.loads(${planOptionsLiteral})), ${options.relations.length})`,
  ];
  return [
    "import adsk.core",
    "import adsk.fusion",
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${pinLiteral}`,
    ...pin.selectionLines({ app, pin: "document_pin" }),
    "design = _cad_document_design(doc)",
    `data = _sketch_plan_cast("dict[str, object]", _sketch_plan_json_module.loads(${dataLiteral}))`,
    ...resolverSource(resolverPlan).trimEnd().split("\n"),
    `doc = _sketch_plan_cast("adsk.core.Document", doc)`,
    `ctx = CadContext(doc, design, _sketch_plan_resolve, _sketch_plan_ref, ${aliasesLiteral}, True, True)`,
    ...cadAliasObservationGuardLines(aliases ?? {}),
    ...tolerance,
    ...start,
    ...workLines,
    "ctx.assert_identity()",
    "print(_sketch_plan_json_module.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

const methodRootsFor = (
  input: CadMethodBuildInput,
  aliases?: CadAliasSnapshot
): readonly string[] => {
  const options = inputOptions(input);
  const recognition = recognitionCalls(options);
  return [
    "_sketch_plan_start",
    "_sketch_plan_finish",
    ...recognition.roots,
    "_sketch_plan_target",
    "CadContext",
    "_cad_document_design",
    ...documentPlan(input).roots,
    ...resolverRoots(referencePlanFor(input, aliases)),
    ...(options.hasEntityReferences ? ["_sketch_plan_entities"] : []),
    ...(options.tolerance === undefined || options.tolerance === "0.000001 cm"
      ? []
      : ["_sketch_plan_length"]),
    ...options.relations.flatMap(({ mode }) => {
      const [entityCount, handler] = relationModes[mode];
      return [
        `_sketch_plan_add_relation_${entityCount === 1 ? "one" : "two"}`,
        handler,
      ];
    }),
  ];
};

const withAliases = (
  input: CadMethodBuildInput,
  aliases: CadAliasSnapshot
): CadMethodModule => {
  const resolverPlan = referencePlanFor(input, aliases);
  return {
    ...cadMethod,
    roots: () => [
      ...methodRootsFor(input, aliases),
      ...(Object.values(aliases).some((value) => value !== null)
        ? ["_cad_alias_assert_current"]
        : []),
      ...(Object.values(aliases).includes(null)
        ? ["_cad_alias_assert_absent"]
        : []),
    ],
    buildWrapper: () => buildWrapper(input, aliases, resolverPlan),
  };
};

export const cadMethod: CadMethodModule = {
  operation: "sketch.dimension-plan",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  createObservedPlanner: ({ sourceRoot, build }) => {
    const observation = createCadAliasObservationPreparer({ sourceRoot });
    return createCadObservedAliasPlanner({
      build,
      reference: observedReference,
      observation,
      execution: (
        root: CadObservedRoot,
        aliases: CadAliasSnapshot,
        _queries: readonly JsonValue[],
        index: number
      ) => {
        const input: CadMethodBuildInput = {
          data: root.input.data,
          document: root.input.document,
        };
        const method = withAliases(input, aliases);
        return createCadRuntime({
          sourceRoot,
          methods: [method],
          detachTypeCheckSources: true,
        }).prepare({
          operation: root.input.operation,
          data: root.input.data,
          document: root.input.document,
          requestId: cadObservedChildRequestId(root, index),
          ...(root.input.timeoutMs === undefined
            ? {}
            : { timeoutMs: root.input.timeoutMs }),
        });
      },
    });
  },
  roots: (input) => methodRootsFor(input),
  conditions: (input) => documentPlan(input).conditions,
  definitions: allMethodDefinitions,
  sources: allMethodSources,
  typingSources: () => [
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(
      ({ symbol }) =>
        symbol === "_CAD_FUSION" ||
        symbol === "Callable" ||
        symbol === "_CadProducts"
    ),
    ...contextPlan.typeCheckSources,
  ],
  buildWrapper: (input) => buildWrapper(input),
};
