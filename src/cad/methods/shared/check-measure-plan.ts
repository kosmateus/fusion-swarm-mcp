import type { JsonValue } from "../../../contracts";
import type { CadSourceDefinition, CadSourceReference } from "../../types";
import {
  cadObservedReferenceQueryPlans,
  type CadReferenceQueryPlan,
} from "./reference-query-plan";
import type { CadAliasSnapshot } from "../../routing/alias-observations";
import {
  cadEntityContextTypingSources,
  cadEntityContextDefinitions,
  cadEntityQueryContextDefinitions,
  cadEntityQueryContextSources,
  cadEntityContextSources,
} from "./entity-context";
import {
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
} from "./entity-query";
import { cadAliasObservationGuardLines } from "../../alias-observation-preparer";

const filename = "src/cad/methods/shared/check-measure.py";
const sourceId = (symbol: string) => `shared.check-measure.${symbol}`;

const operations = {
  "measure.diameter": {
    dimension: "length",
    internalUnits: "cm",
    required: ["ref"],
    optional: ["units"],
    symbol: "_measure_diameter",
  },
  "measure.radius": {
    dimension: "length",
    internalUnits: "cm",
    required: ["ref"],
    optional: ["units"],
    symbol: "_measure_radius",
  },
  "measure.distance": {
    dimension: "length",
    internalUnits: "cm",
    required: ["a", "b"],
    optional: ["mode", "direction", "units", "space"],
    symbol: "_measure_distance",
  },
  "measure.angle": {
    dimension: "angle",
    internalUnits: "rad",
    required: ["a", "b"],
    optional: ["c", "units"],
    symbol: "_measure_angle",
  },
  "measure.length": {
    dimension: "length",
    internalUnits: "cm",
    required: ["ref"],
    optional: ["units"],
    symbol: "_measure_length",
  },
  "measure.area": {
    dimension: "area",
    internalUnits: "cm^2",
    required: ["ref"],
    optional: ["units"],
    symbol: "_measure_area",
  },
  "measure.volume": {
    dimension: "volume",
    internalUnits: "cm^3",
    required: ["ref"],
    optional: ["units"],
    symbol: "_measure_volume",
  },
  "measure.mass": {
    dimension: "mass",
    internalUnits: "kg",
    required: ["ref"],
    optional: ["units"],
    symbol: "_measure_mass",
  },
  "measure.thickness": {
    dimension: "length",
    internalUnits: "cm",
    required: ["a", "b"],
    optional: ["units", "mode", "tolerance", "angleTolerance"],
    symbol: "_measure_thickness",
  },
} as const;

type MeasureOperation = keyof typeof operations;
type MeasureDimension = (typeof operations)[MeasureOperation]["dimension"];

export interface CadMeasureCheckReference {
  readonly path: string;
  readonly value: JsonValue;
  readonly expectedKind?: string;
}

export interface CadMeasureCheckEntry {
  readonly operation: MeasureOperation;
  readonly dimension: MeasureDimension;
  readonly internalUnits: string;
  readonly symbol: string;
  readonly check: Readonly<Record<string, JsonValue>>;
  readonly data: Readonly<Record<string, JsonValue>>;
  readonly references: readonly CadMeasureCheckReference[];
}

export interface CadMeasureCheckPlan {
  readonly entries: readonly CadMeasureCheckEntry[];
  readonly roots: readonly string[];
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly queryPlans: readonly CadReferenceQueryPlan[];
  readonly aliasGuards: readonly string[];
  readonly typingSources: readonly CadSourceReference[];
  readonly typeCheckSources: readonly CadSourceReference[];
}

type RecordValue = Readonly<Record<string, JsonValue>>;

const isRecord = (value: JsonValue | undefined): value is RecordValue =>
  value !== undefined &&
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value);

const exactFields = (
  value: RecordValue,
  required: readonly string[],
  optional: readonly string[],
  label: string
): void => {
  const keys = Object.keys(value);
  const allowed = new Set([...required, ...optional]);
  const missing = required.filter((key) => !Object.hasOwn(value, key));
  const unsupported = keys.filter((key) => !allowed.has(key));
  if (missing.length || unsupported.length)
    throw new Error(
      `${label} fields are invalid: missing ${missing.sort().join(",")}; unsupported ${unsupported.sort().join(",")}`
    );
};

const checkReferenceKind = (
  operation: MeasureOperation,
  data: RecordValue,
  field: string,
  aliases: CadAliasSnapshot
): string | undefined => {
  if (operation === "measure.thickness") return "face";
  const reference = data[field];
  const seen = new Set<string>();
  const kindFor = (value: JsonValue | undefined): string | undefined => {
    if (typeof value === "string") {
      if (["root", "XY", "XZ", "YZ", "X", "Y", "Z", "origin"].includes(value))
        return value === "root" ? "component" : undefined;
      if (seen.has(value) || !Object.hasOwn(aliases, value)) return undefined;
      seen.add(value);
      const observed = aliases[value];
      return typeof observed === "string"
        ? kindFor(JSON.parse(observed))
        : undefined;
    }
    if (!isRecord(value)) return undefined;
    if (typeof value["kind"] === "string") return value["kind"];
    if (Object.hasOwn(value, "query")) return kindFor(value["query"]);
    return typeof value["name"] === "string"
      ? kindFor(value["name"])
      : undefined;
  };
  if (isRecord(reference) && typeof reference["kind"] === "string")
    return reference["kind"];
  return kindFor(reference);
};

const referencesFor = (
  operation: MeasureOperation,
  data: RecordValue,
  aliases: CadAliasSnapshot
): readonly CadMeasureCheckReference[] => {
  const fields =
    operation === "measure.distance" ||
    operation === "measure.angle" ||
    operation === "measure.thickness"
      ? [
          "a",
          "b",
          ...(operation === "measure.angle" && Object.hasOwn(data, "c")
            ? ["c"]
            : []),
        ]
      : ["ref"];
  return fields
    .filter((field) => Object.hasOwn(data, field))
    .filter(
      (field) =>
        !(
          operation === "measure.distance" &&
          (data["mode"] === "projected" || data["mode"] === "axial") &&
          Array.isArray(data[field])
        )
    )
    .map((field) => {
      const expectedKind = checkReferenceKind(operation, data, field, aliases);
      return {
        path: field,
        value: data[field]!,
        ...(expectedKind === undefined ? {} : { expectedKind }),
      };
    });
};

const operationPlan = (
  operationValue: JsonValue | undefined
): {
  readonly operation: MeasureOperation;
  readonly dimension: MeasureDimension;
  readonly internalUnits: string;
} => {
  if (
    typeof operationValue !== "string" ||
    !Object.hasOwn(operations, operationValue)
  )
    throw new Error("check requires one of the nine scalar measure operations");
  const operation = operationValue as MeasureOperation;
  return {
    operation,
    dimension: operations[operation].dimension,
    internalUnits: operations[operation].internalUnits,
  };
};

const variantSymbol = (
  operation: MeasureOperation,
  data: RecordValue,
  aliases: CadAliasSnapshot
): string => {
  if (operation === "measure.distance") {
    const mode = data["mode"] ?? "minimum";
    if (mode === "minimum") return "_measure_distance_minimum";
    if (mode === "projected" || mode === "axial") {
      const points = [data["a"], data["b"]].map((point) =>
        Array.isArray(point) ? "coordinates" : "reference"
      );
      return `_measure_distance_${mode}_${points.join("_")}`;
    }
    return "_measure_distance_unsupported_mode";
  }
  if (operation === "measure.angle")
    return Object.hasOwn(data, "c")
      ? "_measure_angle_three_points"
      : "_measure_angle_two_points";
  if (operation === "measure.thickness")
    return (data["mode"] ?? "parallelPlanes") === "parallelPlanes"
      ? "_measure_thickness_parallel_planes"
      : "_measure_thickness_unsupported_mode";
  if (operation === "measure.area") {
    const kind = checkReferenceKind(operation, data, "ref", aliases);
    if (kind === "face") return "_measure_area_face";
    if (kind === "profile") return "_measure_area_profile";
    if (kind === "body" || kind === "component" || kind === "occurrence")
      return "_measure_area_physical";
    if (kind !== undefined) return "_measure_area_unsupported_kind";
    return "_measure_area_by_entity_kind";
  }
  if (
    operation === "measure.length" &&
    checkReferenceKind(operation, data, "ref", aliases) === "edge"
  )
    return "_measure_length_edge";
  if (operation === "measure.volume" || operation === "measure.mass") {
    const kind = checkReferenceKind(operation, data, "ref", aliases);
    if (kind === undefined)
      return `_${operation.slice("measure.".length)}_by_entity_kind`;
    if (kind === "body" || kind === "component" || kind === "occurrence")
      return operations[operation].symbol;
    return `_${operation.slice("measure.".length)}_unsupported_kind`;
  }
  return operations[operation].symbol;
};

const sourceDependencies: Readonly<Record<string, readonly string[]>> = {
  _measure_check: [
    "_measure_check_fields",
    "_measure_check_expression",
    "_cad_cast",
  ],
  _measure_check_fields: ["_cad_cast"],
  _measure_check_expression: ["_cad_cast"],
  _measure_check_math: [],
  _MEASURE_CHECK_LENGTH_UNITS: [],
  _MEASURE_CHECK_ANGLE_UNITS: [],
  _MEASURE_CHECK_AREA_UNITS: [],
  _MEASURE_CHECK_VOLUME_UNITS: [],
  _MEASURE_CHECK_MASS_UNITS: [],
  _measure_diameter: [
    "_measure_check_fields",
    "_cad_cast",
    "_measure_space",
    "_measure_check_value_length",
    "_measure_geometry",
    "_measure_scalar_result",
  ],
  _measure_radius: [
    "_measure_check_fields",
    "_cad_cast",
    "_measure_space",
    "_measure_check_value_length",
    "_measure_geometry",
    "_measure_scalar_result",
  ],
  _measure_space: ["_cad_cast", "_cad_kind", "_cad_items", "_cad_owner"],
  _measure_geometry: ["_cad_cast"],
  _measure_manager_arguments: [
    "_cad_cast",
    "_cad_kind",
    "_cad_owner",
    "_cad_items",
    "_cad_entity_proxy",
  ],
  _measure_scalar_result: ["_cad_cast"],
  _measure_projected_common: [
    "_cad_cast",
    "_measure_space",
    "_cad_owner",
    "_cad_direction",
  ],
  _measure_distance_projected: [
    "_measure_projected_common",
    "_measure_check_value_length",
  ],
  _measure_distance_axial: [
    "_measure_projected_common",
    "_measure_check_value_length",
  ],
  _measure_point_coordinates: ["_cad_cast"],
  _measure_point_reference: ["_cad_cast", "_measure_geometry"],
  _measure_distance_minimum: [
    "_measure_check_fields",
    "_cad_cast",
    "_measure_check_value_length",
    "_MEASURE_CHECK_LENGTH_UNITS",
    "_measure_space",
    "_measure_manager_arguments",
    "_cad_require_result",
  ],
  _measure_distance_projected_coordinates_coordinates: [
    "_measure_check_fields",
    "_measure_check_value_length",
    "_measure_distance_projected",
    "_measure_point_coordinates",
  ],
  _measure_distance_projected_coordinates_reference: [
    "_measure_check_fields",
    "_measure_check_value_length",
    "_measure_distance_projected",
    "_measure_point_coordinates",
    "_measure_point_reference",
  ],
  _measure_distance_projected_reference_coordinates: [
    "_measure_check_fields",
    "_measure_check_value_length",
    "_measure_distance_projected",
    "_measure_point_reference",
    "_measure_point_coordinates",
  ],
  _measure_distance_projected_reference_reference: [
    "_measure_check_fields",
    "_measure_check_value_length",
    "_measure_distance_projected",
    "_measure_point_reference",
  ],
  _measure_distance_axial_coordinates_coordinates: [
    "_measure_check_fields",
    "_measure_check_value_length",
    "_measure_distance_axial",
    "_measure_point_coordinates",
  ],
  _measure_distance_axial_coordinates_reference: [
    "_measure_check_fields",
    "_measure_check_value_length",
    "_measure_distance_axial",
    "_measure_point_coordinates",
    "_measure_point_reference",
  ],
  _measure_distance_axial_reference_coordinates: [
    "_measure_check_fields",
    "_measure_check_value_length",
    "_measure_distance_axial",
    "_measure_point_reference",
    "_measure_point_coordinates",
  ],
  _measure_distance_axial_reference_reference: [
    "_measure_check_fields",
    "_measure_check_value_length",
    "_measure_distance_axial",
    "_measure_point_reference",
  ],
  _measure_distance_unsupported_mode: [
    "_measure_check_fields",
    "_measure_check_value_length",
  ],
  _measure_angle_two_points: [
    "_measure_check_fields",
    "_cad_cast",
    "_measure_check_value_angle",
    "_measure_space",
    "_measure_manager_arguments",
    "_cad_require_result",
  ],
  _measure_angle_three_points: [
    "_measure_check_fields",
    "_cad_cast",
    "_measure_check_value_angle",
    "_measure_space",
    "_measure_manager_arguments",
    "_cad_require_result",
  ],
  _measure_length: [
    "_measure_check_fields",
    "_cad_cast",
    "_measure_space",
    "_measure_check_value_length",
    "_cad_kind",
    "_measure_scalar_result",
  ],
  _measure_length_edge: [
    "_measure_check_fields",
    "_cad_cast",
    "_measure_space",
    "_measure_check_value_length",
    "_measure_scalar_result",
  ],
  _measure_area_face: [
    "_measure_check_fields",
    "_cad_cast",
    "_measure_space",
    "_measure_check_value_area",
    "_measure_scalar_result",
  ],
  _measure_area_profile: [
    "_measure_check_fields",
    "_cad_cast",
    "_measure_space",
    "_measure_check_value_area",
    "_measure_scalar_result",
    "adsk",
  ],
  _measure_area_physical: [
    "_measure_check_fields",
    "_cad_cast",
    "_measure_space",
    "_measure_check_value_area",
    "_measure_scalar_result",
    "adsk",
  ],
  _measure_area_by_entity_kind: [
    "_measure_check_fields",
    "_cad_cast",
    "_measure_space",
    "_measure_check_value_area",
    "_measure_scalar_result",
    "_cad_kind",
    "adsk",
  ],
  _measure_area_unsupported_kind: [
    "_measure_check_fields",
    "_measure_space",
    "_measure_check_value_area",
  ],
  _measure_volume: [
    "_measure_check_fields",
    "_cad_cast",
    "_measure_space",
    "_measure_check_value_volume",
    "_measure_scalar_result",
    "adsk",
  ],
  _volume_by_entity_kind: [
    "_measure_check_fields",
    "_cad_cast",
    "_measure_space",
    "_measure_check_value_volume",
    "_measure_scalar_result",
    "_cad_kind",
    "adsk",
  ],
  _volume_unsupported_kind: [
    "_measure_check_fields",
    "_measure_space",
    "_measure_check_value_volume",
  ],
  _measure_mass: [
    "_measure_check_fields",
    "_cad_cast",
    "_measure_space",
    "_measure_check_value_mass",
    "_measure_scalar_result",
    "adsk",
  ],
  _mass_by_entity_kind: [
    "_measure_check_fields",
    "_cad_cast",
    "_measure_space",
    "_measure_check_value_mass",
    "_measure_scalar_result",
    "_cad_kind",
    "adsk",
  ],
  _mass_unsupported_kind: [
    "_measure_check_fields",
    "_measure_space",
    "_measure_check_value_mass",
  ],
  _measure_thickness_parallel_planes: [
    "_measure_check_fields",
    "_cad_cast",
    "_measure_space",
    "_measure_geometry",
    "_measure_check_expression",
    "_measure_check_value_length",
    "_measure_manager_arguments",
    "_cad_require_result",
    "_measure_check_math",
    "_cad_direction",
  ],
  _measure_thickness_unsupported_mode: ["_measure_check_fields"],
  _measure_check_value_length: [
    "_cad_cast",
    "_measure_check_math",
    "_MEASURE_CHECK_LENGTH_UNITS",
  ],
  _measure_check_value_angle: [
    "_cad_cast",
    "_measure_check_math",
    "_MEASURE_CHECK_ANGLE_UNITS",
  ],
  _measure_check_value_area: [
    "_cad_cast",
    "_measure_check_math",
    "_MEASURE_CHECK_AREA_UNITS",
  ],
  _measure_check_value_volume: [
    "_cad_cast",
    "_measure_check_math",
    "_MEASURE_CHECK_VOLUME_UNITS",
  ],
  _measure_check_value_mass: [
    "_cad_cast",
    "_measure_check_math",
    "_MEASURE_CHECK_MASS_UNITS",
  ],
};

const sourceReferences: readonly CadSourceReference[] = Object.keys(
  sourceDependencies
).map((symbol) => ({
  id: sourceId(symbol),
  filename,
  symbol,
  ...(symbol === "_measure_check_math" ? { importName: "math" } : {}),
  ...(symbol === "adsk" ? { importName: "adsk.fusion" } : {}),
}));

const sourceDefinitions: readonly CadSourceDefinition[] = Object.entries(
  sourceDependencies
).map(([symbol, dependencies]) => ({
  symbol,
  sourceId: sourceId(symbol),
  dependencies: dependencies.map((dependency) => ({ symbol: dependency })),
}));

const externalDefinitions = [
  ...cadEntityContextDefinitions,
  ...cadEntityQueryContextDefinitions,
  ...cadEntityQueryDefinitions,
];
const externalSources = [
  ...cadEntityContextSources,
  ...cadEntityQueryContextSources,
  ...cadEntityQuerySources,
];

const rootsFor = (
  entries: readonly CadMeasureCheckEntry[]
): readonly string[] => {
  if (!entries.length) return [];
  return [
    "_measure_check",
    ...new Set(
      entries.flatMap(({ operation, symbol }) => [
        symbol,
        `_measure_check_value_${operations[operation].dimension}`,
      ])
    ),
  ];
};

const closureFor = (roots: readonly string[]): readonly string[] => {
  const visited = new Set<string>();
  const definitions = new Map(
    [...sourceDefinitions, ...externalDefinitions].map((definition) => [
      definition.symbol,
      definition,
    ])
  );
  const visit = (symbol: string): void => {
    if (visited.has(symbol)) return;
    const definition = definitions.get(symbol);
    if (!definition) throw new Error(`Unknown check/measure source: ${symbol}`);
    visited.add(symbol);
    definition.dependencies.forEach(({ symbol: dependency }) =>
      visit(dependency)
    );
  };
  roots.forEach(visit);
  return [...visited];
};

const collectQueryPlans = (
  entries: readonly CadMeasureCheckEntry[],
  aliases: CadAliasSnapshot
): readonly CadReferenceQueryPlan[] => {
  const plans = new Map<string, CadReferenceQueryPlan>();
  for (const entry of entries) {
    for (const reference of entry.references) {
      for (const plan of cadObservedReferenceQueryPlans(
        reference.value,
        aliases,
        reference.expectedKind
      )) {
        const key = JSON.stringify([
          plan.queryKind,
          plan.queryFields,
          plan.filterKeys,
          plan.roots,
        ]);
        if (!plans.has(key)) plans.set(key, plan);
      }
    }
  }
  return [...plans.values()];
};

export const cadMeasureCheckPlan = (
  checks: JsonValue,
  aliases: CadAliasSnapshot = {}
): CadMeasureCheckPlan => {
  if (!Array.isArray(checks)) throw new TypeError("checks must be an array");
  const entries = checks.map((value, index): CadMeasureCheckEntry => {
    if (!isRecord(value))
      throw new TypeError(`check ${index} must be an object`);
    exactFields(
      value,
      ["measurement"],
      ["min", "max", "expected", "tolerance", "id", "source"],
      `check ${index}`
    );
    if (
      !Object.hasOwn(value, "min") &&
      !Object.hasOwn(value, "max") &&
      !Object.hasOwn(value, "expected")
    )
      throw new Error(`check ${index} requires min/max or expected`);
    if (
      (Object.hasOwn(value, "expected") &&
        (Object.hasOwn(value, "min") || Object.hasOwn(value, "max"))) ||
      (Object.hasOwn(value, "tolerance") && !Object.hasOwn(value, "expected"))
    )
      throw new Error(`check ${index} must use expected/tolerance or min/max`);
    const measurement = value["measurement"];
    if (!isRecord(measurement))
      throw new TypeError(`check ${index}.measurement must be an object`);
    exactFields(
      measurement,
      ["operation", "data"],
      [],
      `check ${index}.measurement`
    );
    const { operation, dimension, internalUnits } = operationPlan(
      measurement["operation"]
    );
    const data = measurement["data"];
    if (!isRecord(data))
      throw new TypeError(`check ${index}.measurement.data must be an object`);
    const definition = operations[operation];
    exactFields(data, definition.required, definition.optional, operation);
    return {
      operation,
      dimension,
      internalUnits,
      symbol: variantSymbol(operation, data, aliases),
      check: value,
      data,
      references: referencesFor(operation, data, aliases),
    };
  });
  const roots = rootsFor(entries);
  const queryPlans = collectQueryPlans(entries, aliases);
  const aliasRoots = [
    ...(entries.length && Object.values(aliases).some((value) => value !== null)
      ? ["_cad_alias_assert_current"]
      : []),
    ...(entries.length && Object.values(aliases).includes(null)
      ? ["_cad_alias_assert_absent"]
      : []),
  ];
  const combinedRoots = [
    ...new Set([
      ...roots,
      ...aliasRoots,
      ...queryPlans.flatMap((plan) => plan.roots),
    ]),
  ];
  const closure = closureFor(combinedRoots);
  const definitionBySymbol = new Map(
    [...sourceDefinitions, ...externalDefinitions].map((definition) => [
      definition.symbol,
      definition,
    ])
  );
  const sourceBySymbol = new Map(
    [...sourceReferences, ...externalSources].map((source) => [
      source.symbol,
      source,
    ])
  );
  const contextTypingSymbols = new Set([
    "Callable",
    "Mapping",
    "Sequence",
    "Protocol",
    "TypeAlias",
    "TypeVar",
    "JsonValue",
    "JsonObject",
    "JsonRecord",
    "CadEntity",
    "_CadItem",
    "_CadItemCo",
    "_CadItemCollection",
  ]);
  const contextTypingSources = cadEntityContextTypingSources.filter(
    ({ symbol, importName }) =>
      contextTypingSymbols.has(symbol) ||
      (symbol === "adsk" &&
        (importName === "adsk.core" || importName === "adsk.fusion"))
  );
  const typingSourcesById = new Map<string, CadSourceReference>();
  for (const source of queryPlans.flatMap(
    ({ typingSources }) => typingSources
  )) {
    const previous = typingSourcesById.get(source.id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(source))
      throw new Error(`Conflicting check/measure typing source: ${source.id}`);
    typingSourcesById.set(source.id, source);
  }
  const typeCheckSourcesById = new Map<string, CadSourceReference>();
  const measureContextType: CadSourceReference = {
    id: `${sourceId("typing")}._MeasureContext`,
    filename,
    symbol: "_MeasureContext",
    members: ["resolve", ...(Object.keys(aliases).length ? ["root"] : [])],
    typeOnly: true,
  };
  for (const source of [
    ...contextTypingSources,
    ...typingSourcesById.values(),
    measureContextType,
  ]) {
    const previous = typeCheckSourcesById.get(source.id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(source))
      throw new Error(`Conflicting check/measure typing source: ${source.id}`);
    typeCheckSourcesById.set(source.id, source);
  }
  const typeCheckSources = entries.length
    ? [...typeCheckSourcesById.values()]
    : [];
  return Object.freeze({
    entries: Object.freeze(entries),
    roots: Object.freeze(combinedRoots),
    definitions: Object.freeze(
      closure.map((symbol) => definitionBySymbol.get(symbol)!)
    ),
    sources: Object.freeze(
      closure.map((symbol) => sourceBySymbol.get(symbol)!)
    ),
    queryPlans: Object.freeze(queryPlans),
    typingSources: Object.freeze([]),
    typeCheckSources: Object.freeze(typeCheckSources),
    aliasGuards: Object.freeze(
      entries.length ? cadAliasObservationGuardLines(aliases) : []
    ),
  });
};
