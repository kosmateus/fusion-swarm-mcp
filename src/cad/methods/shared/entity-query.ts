import type { CadSourceDefinition, CadSourceReference } from "../../types";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
  cadEntityQueryContextDefinitions,
  cadEntityQueryContextSources,
} from "./entity-context";
import {
  cadEntityStatisticsDefinitions,
  cadEntityStatisticsDefinitionsForKind,
  cadEntityStatisticsHasMetrics,
  cadEntityStatisticsSources,
  cadEntityStatisticsTypingSources,
} from "./query-statistics";

const filename = "src/cad/methods/shared/entity-query.py";

const geometryKinds = [
  "plane",
  "cylinder",
  "cone",
  "sphere",
  "torus",
  "circle",
  "ellipse",
  "line",
  "point",
  "nurbsCurve",
  "nurbsSurface",
] as const;

const geometrySymbol = (kind: string): string =>
  `_ENTITY_GEOMETRY_${kind.replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase()}`;

export const entityGeometrySourceSymbol = (kind: unknown): string => {
  if (typeof kind !== "string" || !geometryKinds.some((item) => item === kind))
    throw new Error("Unsupported geometry type");
  return geometrySymbol(kind);
};

/** The caller supplies the concrete interval, not a whole-query fallback flag. */
export const entityCountIntervalSourceSymbol = (value: unknown): string => {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    return "_entity_count_interval_exact";
  const keys = Object.keys(value);
  if (keys.length === 0 || keys.some((key) => key !== "min" && key !== "max"))
    throw new Error("Count interval requires only min and/or max bounds.");
  return Object.hasOwn(value, "min")
    ? Object.hasOwn(value, "max")
      ? "_entity_count_interval_bounds"
      : "_entity_count_interval_min"
    : "_entity_count_interval_max";
};

const geometryDefinitions: readonly CadSourceDefinition[] = geometryKinds.map(
  (kind) => ({
    symbol: geometrySymbol(kind),
    sourceId: `shared.entity-query.geometry.${kind}`,
    dependencies: [],
  })
);

const referenceFilterDependencies: Readonly<Record<string, readonly string[]>> =
  {
    _reference_query_filter_fields: ["_entity_json_object"],
    _reference_query_filter_name: ["_entity_name_filter"],
    _reference_query_filter_attributes: ["_entity_attribute_filters"],
    _reference_query_filter_geometry: ["_entity_geometry_filter"],
    _reference_query_filter_nonnegative_interval: [
      "_entity_interval_limits",
      "_reference_query_context_length",
    ],
    _reference_query_filter_signed_interval: [
      "_entity_interval_limits",
      "_reference_query_context_length",
    ],
    _reference_query_context_length: ["_cad_cast"],
    _reference_query_context_angle: ["_cad_cast"],
    _reference_query_context_point: ["_cad_cast"],
    _reference_query_filter_tolerance: ["_reference_query_context_length"],
    _reference_query_filter_angle_tolerance: ["_reference_query_context_angle"],
    _reference_query_filter_validate_tolerances: ["math"],
    _reference_query_filter_axis: ["_cad_direction"],
    _reference_query_filter_position: [
      "_cad_xyz",
      "_reference_query_context_point",
    ],
    _reference_query_filter_bbox: [
      "_cad_xyz",
      "_entity_fields",
      "_entity_json_object",
      "_reference_query_context_point",
    ],
    _reference_query_filter_level: [
      "_entity_fields",
      "_entity_json_object",
      "_reference_query_filter_signed_interval",
    ],
    _reference_query_filter_adjacency_fields: [
      "_entity_fields",
      "_entity_json_object",
    ],
    _reference_query_filter_name_reasons: ["_entity_name_reasons"],
    _reference_query_filter_attributes_reasons: ["_entity_attribute_reasons"],
    _reference_query_filter_geometry_reasons: ["_entity_geometry_type_reasons"],
    _reference_query_filter_radius_reasons: ["_cad_cast", "_entity_in", "math"],
    _reference_query_filter_length_reasons: [
      "_cad_cast",
      "_entity_in",
      "_entity_quantity",
    ],
    _reference_query_filter_axis_reasons: ["_cad_direction", "math"],
    _reference_query_filter_position_reasons: [
      "_entity_axis_position_distance",
      "_entity_plane_position_distance",
      "_entity_point_position_distance",
      "_entity_position_delta",
    ],
    _reference_query_filter_bbox_reasons: [
      "_entity_bbox_inside",
      "_entity_bbox_intersects",
    ],
    _reference_query_filter_level_reasons: [
      "_entity_in",
      "_entity_level_center",
      "_entity_level_endpoint",
    ],
    _reference_query_filter_adjacency_reasons: [
      "_cad_cast",
      "_entity_in",
      "_entity_neighbors",
    ],
    _reference_query_filter_geometry_expected: [],
  };

const referenceFilterDefinitions: readonly CadSourceDefinition[] =
  Object.entries(referenceFilterDependencies).map(([symbol, dependencies]) => ({
    symbol,
    sourceId: `shared.entity-query.reference-filter.${symbol}`,
    dependencies: dependencies.map((dependency) => ({ symbol: dependency })),
  }));

const referenceCandidateDependencies: Readonly<
  Record<string, readonly string[]>
> = {
  _reference_query_scope_root: ["_cad_cast"],
  _reference_query_scope: [
    "_cad_context_scope",
    "_entity_fields",
    "_entity_json_object",
  ],
  _reference_query_context_resolve: ["_cad_cast"],
  _reference_query_context_ref: ["_cad_cast"],
  _reference_query_context_root: ["_cad_cast"],
  _reference_query_context_design: ["_cad_cast"],
  _reference_query_entity_valid: [],
  _reference_query_geometry: [],
  _reference_query_geometry_type: ["_cad_type", "_reference_query_geometry"],
  _reference_query_geometry_member: ["_reference_query_geometry"],
  _reference_query_entity_length: ["_cad_cast"],
  _reference_query_entity_bounds: ["_cad_cast", "_cad_xyz", "_entity_xyz"],
  _reference_query_entity_bounds_sketch: [
    "_cad_cast",
    "_cad_xyz",
    "_entity_sketch_model_point",
    "_entity_xyz",
  ],
  _reference_query_entity_bounds_profile: [
    "_cad_cast",
    "_cad_xyz",
    "_entity_sketch_model_point",
    "_entity_xyz",
  ],
  _reference_query_entity_vector: [
    "_cad_cast",
    "_cad_direction",
    "_cad_xyz",
    "_entity_xyz",
    "_reference_query_geometry_member",
  ],
  _reference_query_entity_position: [
    "_cad_xyz",
    "_entity_xyz",
    "_reference_query_geometry_member",
  ],
  _reference_query_validate_kind: [],
  _reference_query_validate_group_by: ["_cad_cast"],
  _reference_query_assert_identity: ["_cad_cast"],
  _reference_query_filter_nested_adjacency: ["_entity_json_object"],
  _reference_query_target_reference: ["_entity_json_object"],
  _reference_query_scope_body: [
    "_cad_cast",
    "_cad_context_scope",
    "_cad_owner",
    "_entity_fields",
    "_entity_json_object",
    "_reference_query_context_resolve",
    "_reference_query_target_reference",
  ],
  _reference_query_scope_feature: [
    "_cad_cast",
    "_cad_context_scope",
    "_cad_owner",
    "_entity_fields",
    "_entity_json_object",
    "_reference_query_context_resolve",
    "_reference_query_target_reference",
  ],
  _reference_query_instances: ["_cad_items", "_reference_query_context_root"],
  _reference_query_candidates_single: [],
  _reference_query_candidates_instances: [
    "_cad_items",
    "_reference_query_instances",
  ],
  _reference_query_target_candidates_single: [],
  _reference_query_target_candidates_instances: [
    "_cad_items",
    "_reference_query_instances",
  ],
  _reference_query_topology_candidates: [
    "_cad_cast",
    "_cad_items",
    "_cad_context_proxy",
    "_cad_entity_candidate_bodies",
  ],
  _reference_query_candidates_body: [
    "_cad_context_proxy",
    "_cad_entity_candidate_bodies",
  ],
  _reference_query_candidates_member: [
    "_cad_cast",
    "_cad_context_proxy",
    "_cad_items",
  ],
  _reference_query_candidates_profile: ["_cad_context_proxy", "_cad_items"],
  _reference_query_candidates_point: ["_cad_context_proxy", "_cad_items"],
  _reference_query_candidates_parameter: [
    "_cad_items",
    "_reference_query_context_design",
  ],
  _reference_query_candidates_occurrence_scoped: [
    "_cad_items",
    "_reference_query_context_root",
  ],
  _reference_query_candidates_occurrence_instances: [],
  _reference_query_candidates_target_body: ["_cad_context_proxy"],
  _reference_query_candidates_target_feature: ["_cad_context_proxy"],
  _reference_query_candidates_target_feature_collection: [
    "_cad_cast",
    "_cad_context_proxy",
    "_cad_items",
  ],
  _reference_query_candidates_target_body_topology: [
    "_cad_cast",
    "_cad_context_proxy",
    "_cad_items",
  ],
  _reference_query_candidates_target_feature_topology: [
    "_cad_cast",
    "_cad_context_proxy",
    "_cad_items",
  ],
  _reference_query_candidates_target_invalid_body: [],
  _reference_query_candidates_target_invalid_feature: [],
  _reference_query_candidates_invalid_kind: [],
};

const referenceCandidateDefinitions: readonly CadSourceDefinition[] =
  Object.entries(referenceCandidateDependencies).map(
    ([symbol, dependencies]) => ({
      symbol,
      sourceId: `shared.entity-query.reference-candidate.${symbol}`,
      dependencies: dependencies.map((dependency) => ({ symbol: dependency })),
    })
  );

export const cadEntityQueryFacetDefinitions: readonly CadSourceDefinition[] = [
  ...geometryDefinitions,
  {
    symbol: "_entity_input_keys",
    sourceId: "shared.entity-query.input-keys",
    dependencies: [],
  },
  {
    symbol: "_entity_object",
    sourceId: "shared.entity-query.object",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_entity_interval_limits",
    sourceId: "shared.entity-query.interval-limits",
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_entity_object" },
      { symbol: "_entity_input_keys" },
    ],
  },
  {
    symbol: "_entity_count",
    sourceId: "shared.entity-query.count",
    dependencies: [],
  },
  {
    symbol: "_entity_count_interval",
    sourceId: "shared.entity-query.count-interval",
    dependencies: [
      { symbol: "_entity_count_interval_exact" },
      { symbol: "_entity_count_interval_min" },
      { symbol: "_entity_count_interval_max" },
      { symbol: "_entity_count_interval_bounds" },
      { symbol: "_entity_object" },
      { symbol: "_entity_input_keys" },
    ],
  },
  {
    symbol: "_entity_count_interval_exact",
    sourceId: "shared.entity-query.count-interval-exact",
    dependencies: [{ symbol: "_entity_count" }],
  },
  {
    symbol: "_entity_count_interval_entries",
    sourceId: "shared.entity-query.count-interval-entries",
    dependencies: [
      { symbol: "_entity_object" },
      { symbol: "_entity_input_keys" },
    ],
  },
  ...["min", "max", "bounds"].map((shape) => ({
    symbol: `_entity_count_interval_${shape}`,
    sourceId: `shared.entity-query.count-interval-${shape}`,
    dependencies: [
      { symbol: "_entity_count" },
      { symbol: "_entity_count_interval_entries" },
    ],
  })),
  {
    symbol: "_entity_name_filter",
    sourceId: "shared.entity-query.name-filter",
    dependencies: [],
  },
  {
    symbol: "_entity_name_matches",
    sourceId: "shared.entity-query.name-matches",
    dependencies: [],
  },
  {
    symbol: "_entity_name_reasons",
    sourceId: "shared.entity-query.name-reasons",
    dependencies: [{ symbol: "_entity_name_matches" }],
  },
  {
    symbol: "_entity_geometry_filter",
    sourceId: "shared.entity-query.geometry-filter",
    dependencies: [],
  },
  {
    symbol: "_entity_geometry_type_reasons",
    sourceId: "shared.entity-query.geometry-type-reasons",
    dependencies: [],
  },
  ...[
    "_cad_direction_values",
    "_entity_position_delta",
    "_entity_plane_position_distance",
    "_entity_axis_position_distance",
    "_entity_point_position_distance",
    "_entity_bbox_inside",
    "_entity_bbox_intersects",
    "_entity_level_center",
    "_entity_level_endpoint",
  ].map((symbol) => ({
    symbol,
    sourceId: `shared.entity-query.${symbol}`,
    dependencies: (symbol === "_entity_plane_position_distance"
      ? ["_cad_direction_values"]
      : symbol === "_entity_axis_position_distance"
        ? ["_cad_direction_values", "math"]
        : symbol === "_entity_point_position_distance" ||
            symbol === "_cad_direction_values"
          ? ["math"]
          : []
    ).map((dependency) => ({ symbol: dependency })),
  })),
];

export const cadEntityQueryFacetSources: readonly CadSourceReference[] =
  cadEntityQueryFacetDefinitions.map(({ symbol, sourceId }) => ({
    id: sourceId,
    filename,
    symbol,
  }));

export const cadEntityQueryFacetTypingSources: readonly CadSourceReference[] = [
  "Mapping",
  "Sequence",
  "Callable",
].map((symbol) => ({
  id: `shared.entity-context.typing.${symbol}`,
  filename: "src/cad/methods/shared/entity-context.py",
  symbol,
  importName: `collections.abc.${symbol}`,
}));

export const cadEntityQueryDefinitions: readonly CadSourceDefinition[] = [
  ...cadEntityQueryFacetDefinitions,
  ...referenceFilterDefinitions,
  ...referenceCandidateDefinitions,
  ...cadEntityStatisticsDefinitions,
  {
    symbol: "enum",
    sourceId: "shared.entity-query.enum",
    dependencies: [],
  },
  {
    symbol: "_cad_xyz",
    sourceId: "shared.entity-query.cad-xyz",
    dependencies: [],
  },
  {
    symbol: "_cad_json",
    sourceId: "shared.entity-query.cad-json",
    dependencies: [
      { symbol: "_cad_type" },
      { symbol: "_cad_xyz" },
      { symbol: "enum" },
      { symbol: "math" },
    ],
  },
  {
    symbol: "_cad_geometry",
    sourceId: "shared.entity-query.cad-geometry",
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_cad_direction" },
      { symbol: "_cad_type" },
      { symbol: "_cad_xyz" },
    ],
  },
  {
    symbol: "_cad_direction",
    sourceId: "shared.entity-query.cad-direction",
    dependencies: [
      { symbol: "math" },
      { symbol: "_cad_cast" },
      { symbol: "_cad_direction_values" },
    ],
  },
  {
    symbol: "_cad_parameter_info",
    sourceId: "shared.entity-query.cad-parameter-info",
    dependencies: [{ symbol: "_cad_parameter_snapshot" }],
  },
  {
    symbol: "_cad_parameter_numeric_snapshot",
    sourceId: "shared.entity-query.cad-parameter-numeric-snapshot",
    dependencies: [
      { symbol: "_ENTITY_PARAMETER_GROUP" },
      { symbol: "_cad_cast" },
      { symbol: "json" },
    ],
  },
  {
    symbol: "_cad_parameter_snapshot",
    sourceId: "shared.entity-query.cad-parameter-snapshot",
    dependencies: [
      { symbol: "_ENTITY_PARAMETER_GROUP" },
      { symbol: "_cad_cast" },
      { symbol: "_cad_parameter_snapshot_record" },
    ],
  },
  {
    symbol: "_cad_parameter_snapshot_record",
    sourceId: "shared.entity-query.cad-parameter-snapshot-record",
    dependencies: [{ symbol: "_cad_cast" }, { symbol: "json" }],
  },
  {
    symbol: "_ENTITY_FRAME_GROUP",
    sourceId: "shared.entity-query.ENTITY-FRAME-GROUP",
    dependencies: [],
  },
  {
    symbol: "_ENTITY_PARAMETER_GROUP",
    sourceId: "shared.entity-query.ENTITY-PARAMETER-GROUP",
    dependencies: [],
  },
  {
    symbol: "_entity_fields",
    sourceId: "shared.entity-query.entity-fields",
    dependencies: [{ symbol: "_entity_input_keys" }],
  },
  {
    symbol: "_ENTITY_TYPES",
    sourceId: "shared.entity-query.ENTITY-TYPES",
    dependencies: geometryDefinitions.map(({ symbol }) => ({ symbol })),
  },
  {
    symbol: "_ENTITY_QUERY_FIELDS",
    sourceId: "shared.entity-query.ENTITY-QUERY-FIELDS",
    dependencies: [],
  },
  {
    symbol: "_ENTITY_IDENTITY",
    sourceId: "shared.entity-query.ENTITY-IDENTITY",
    dependencies: [],
  },
  {
    symbol: "_cad_context_scope",
    sourceId: "shared.entity-query.cad-context-scope",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_cad_context_proxy",
    sourceId: "shared.entity-query.cad-context-proxy",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_cad_context_entities",
    sourceId: "shared.entity-query.cad-context-entities",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_entity_matrix",
    sourceId: "shared.entity-query.entity-matrix",
    dependencies: [{ symbol: "_cad_cast" }, { symbol: "math" }],
  },
  {
    symbol: "_entity_multiply",
    sourceId: "shared.entity-query.entity-multiply",
    dependencies: [],
  },
  {
    symbol: "_entity_inverse",
    sourceId: "shared.entity-query.entity-inverse",
    dependencies: [{ symbol: "_ENTITY_IDENTITY" }, { symbol: "_cad_cast" }],
  },
  {
    symbol: "_entity_xyz",
    sourceId: "shared.entity-query.entity-xyz",
    dependencies: [
      { symbol: "_entity_point_xyz" },
      { symbol: "_entity_vector_xyz" },
    ],
  },
  {
    symbol: "_entity_linear_row",
    sourceId: "shared.entity-query.entity-linear-row",
    dependencies: [],
  },
  ...["point", "vector"].map((kind) => ({
    symbol: `_entity_${kind}_xyz`,
    sourceId: `shared.entity-query.entity-${kind}-xyz`,
    dependencies: [{ symbol: "_entity_linear_row" }],
  })),
  {
    symbol: "_entity_occurrence_matrix",
    sourceId: "shared.entity-query.entity-occurrence-matrix",
    dependencies: [
      { symbol: "_ENTITY_IDENTITY" },
      { symbol: "_cad_items" },
      { symbol: "_cad_unique" },
      { symbol: "_entity_matrix" },
      { symbol: "_reference_query_context_root" },
    ],
  },
  {
    symbol: "_entity_owner_matrix",
    sourceId: "shared.entity-query.entity-owner-matrix",
    dependencies: [
      { symbol: "_ENTITY_IDENTITY" },
      { symbol: "_cad_cast" },
      { symbol: "_cad_items" },
      { symbol: "_cad_unique" },
      { symbol: "_entity_occurrence_matrix" },
      { symbol: "_reference_query_context_root" },
    ],
  },
  {
    symbol: "_entity_sketch_model_point",
    sourceId: "shared.entity-query.entity-sketch-model-point",
    dependencies: [{ symbol: "_cad_xyz" }, { symbol: "adsk" }],
  },
  {
    symbol: "_entity_json_object",
    sourceId: "shared.entity-query.entity-json-object",
    dependencies: [{ symbol: "_cad_cast" }, { symbol: "_entity_object" }],
  },
  {
    symbol: "_entity_vector",
    sourceId: "shared.entity-query.entity-vector",
    dependencies: [{ symbol: "math" }],
  },
  {
    symbol: "_entity_geometry",
    sourceId: "shared.entity-query.entity-geometry",
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_entity_json_object" },
      { symbol: "_entity_vector" },
      { symbol: "math" },
    ],
  },
  {
    symbol: "_entity_bounds",
    sourceId: "shared.entity-query.entity-bounds",
    dependencies: [
      { symbol: "_entity_json_object" },
      { symbol: "_entity_vector" },
    ],
  },
  {
    symbol: "_entity_quantity",
    sourceId: "shared.entity-query.entity-quantity",
    dependencies: [
      { symbol: "_entity_fields" },
      { symbol: "_entity_json_object" },
      { symbol: "math" },
    ],
  },
  {
    symbol: "_entity_frame_target",
    sourceId: "shared.entity-query.entity-frame-target",
    dependencies: [
      { symbol: "_ENTITY_FRAME_GROUP" },
      { symbol: "_ENTITY_IDENTITY" },
      { symbol: "_cad_cast" },
      { symbol: "_cad_context_scope" },
      { symbol: "_cad_owner" },
      { symbol: "_entity_fields" },
      { symbol: "_entity_json_object" },
      { symbol: "_entity_matrix" },
      { symbol: "_entity_sketch_model_point" },
      { symbol: "_reference_query_context_ref" },
      { symbol: "_reference_query_context_resolve" },
      { symbol: "json" },
    ],
  },
  {
    symbol: "_entity_frame",
    sourceId: "shared.entity-query.entity-frame",
    dependencies: [
      { symbol: "_ENTITY_IDENTITY" },
      { symbol: "_cad_cast" },
      { symbol: "_entity_frame_target" },
      { symbol: "_entity_inverse" },
      { symbol: "_entity_multiply" },
      { symbol: "_entity_owner_matrix" },
      { symbol: "_reference_query_context_ref" },
      { symbol: "_reference_query_context_root" },
    ],
  },
  {
    symbol: "_entity_interval",
    sourceId: "shared.entity-query.entity-interval",
    dependencies: [
      { symbol: "_entity_count_interval" },
      { symbol: "_entity_interval_limits" },
    ],
  },
  {
    symbol: "_entity_attribute_filters",
    sourceId: "shared.entity-query.entity-attribute-filters",
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_entity_fields" },
      { symbol: "_entity_json_object" },
    ],
  },
  {
    symbol: "_entity_attribute_owner",
    sourceId: "shared.entity-query.entity-attribute-owner",
    dependencies: [{ symbol: "_cad_cast" }, { symbol: "_cad_type" }],
  },
  {
    symbol: "_entity_attribute_reasons",
    sourceId: "shared.entity-query.entity-attribute-reasons",
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_entity_attribute_owner" },
    ],
  },
  {
    symbol: "_entity_attribute_occurrence_context",
    sourceId: "shared.entity-query.entity-attribute-occurrence-context",
    dependencies: [{ symbol: "_entity_json_object" }],
  },
  {
    symbol: "_entity_attribute_predicates",
    sourceId: "shared.entity-query.entity-attribute-predicates",
    dependencies: [],
  },
  {
    symbol: "_entity_in",
    sourceId: "shared.entity-query.entity-in",
    dependencies: [],
  },
  {
    symbol: "_entity_filters",
    sourceId: "shared.entity-query.entity-filters",
    dependencies: [
      { symbol: "_ENTITY_TYPES" },
      { symbol: "_entity_interval" },
      ...[
        "_reference_query_filter_adjacency_fields",
        "_reference_query_filter_angle_tolerance",
        "_reference_query_filter_attributes",
        "_reference_query_filter_axis",
        "_reference_query_filter_bbox",
        "_reference_query_filter_fields",
        "_reference_query_filter_geometry",
        "_reference_query_filter_level",
        "_reference_query_filter_name",
        "_reference_query_filter_nonnegative_interval",
        "_reference_query_filter_position",
        "_reference_query_filter_signed_interval",
        "_reference_query_filter_tolerance",
        "_reference_query_filter_validate_tolerances",
      ].map((symbol) => ({ symbol })),
    ],
  },
  {
    symbol: "_entity_candidates",
    sourceId: "shared.entity-query.entity-candidates",
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_cad_context_entities" },
      { symbol: "_cad_context_proxy" },
      { symbol: "_cad_context_scope" },
      { symbol: "_cad_items" },
      { symbol: "_cad_kind" },
      { symbol: "_cad_owner" },
      { symbol: "_entity_fields" },
      { symbol: "_entity_json_object" },
      { symbol: "adsk" },
    ],
  },
  {
    symbol: "_entity_describe",
    sourceId: "shared.entity-query.entity-describe",
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_cad_context_proxy" },
      { symbol: "_cad_direction" },
      { symbol: "_cad_json" },
      { symbol: "_cad_kind" },
      { symbol: "_cad_owner" },
      { symbol: "_cad_type" },
      { symbol: "_cad_xyz" },
      { symbol: "_entity_bounds" },
      { symbol: "_entity_fields" },
      { symbol: "_entity_frame" },
      { symbol: "_entity_geometry" },
      { symbol: "_entity_json_object" },
      { symbol: "_entity_vector" },
      { symbol: "_entity_xyz" },
      { symbol: "adsk" },
    ],
  },
  {
    symbol: "_entity_neighbors",
    sourceId: "shared.entity-query.entity-neighbors",
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_cad_items" },
      { symbol: "_cad_kind" },
    ],
  },
  {
    symbol: "_entity_reasons",
    sourceId: "shared.entity-query.entity-reasons",
    dependencies: [
      { symbol: "_ENTITY_TYPES" },
      { symbol: "_cad_cast" },
      { symbol: "_entity_bounds" },
      { symbol: "_entity_describe" },
      { symbol: "_entity_geometry" },
      ...[
        "_reference_query_filter_attributes_reasons",
        "_reference_query_filter_adjacency_reasons",
        "_reference_query_filter_axis_reasons",
        "_reference_query_filter_bbox_reasons",
        "_reference_query_filter_geometry_reasons",
        "_reference_query_filter_level_reasons",
        "_reference_query_filter_length_reasons",
        "_reference_query_filter_name_reasons",
        "_reference_query_filter_position_reasons",
        "_reference_query_filter_radius_reasons",
      ].map((symbol) => ({ symbol })),
    ],
  },
  {
    symbol: "_entity_stats",
    sourceId: "shared.entity-query.entity-stats",
    dependencies: [{ symbol: "_entity_statistics" }],
  },
  {
    symbol: "_entity_group_rows",
    sourceId: "shared.entity-query.group-rows",
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_cad_direction" },
      { symbol: "_entity_bounds" },
      { symbol: "_entity_geometry" },
      { symbol: "json" },
    ],
  },
  {
    symbol: "_entity_query",
    sourceId: "shared.entity-query.entity-query",
    dependencies: [
      { symbol: "_CAD_KINDS" },
      { symbol: "_ENTITY_QUERY_FIELDS" },
      { symbol: "_cad_cast" },
      { symbol: "_entity_attribute_occurrence_context" },
      { symbol: "_entity_attribute_predicates" },
      { symbol: "_entity_candidates" },
      { symbol: "_entity_describe" },
      { symbol: "_entity_fields" },
      { symbol: "_entity_filters" },
      { symbol: "_entity_frame_target" },
      { symbol: "_entity_group_rows" },
      { symbol: "_entity_in" },
      { symbol: "_entity_interval" },
      { symbol: "_entity_json_object" },
      { symbol: "_entity_reasons" },
      { symbol: "_entity_stats" },
      { symbol: "adsk" },
    ],
  },
  {
    symbol: "_entity_resolve_reference_impl",
    sourceId: "shared.entity-query.entity-resolve-reference-impl",
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_cad_unique" },
      { symbol: "_entity_input_keys" },
      { symbol: "_entity_json_object" },
      { symbol: "json" },
    ],
  },
  {
    symbol: "_entity_resolve_reference",
    sourceId: "shared.entity-query.entity-resolve-reference",
    dependencies: [
      { symbol: "_entity_resolve_reference_impl" },
      { symbol: "_entity_query" },
    ],
  },
] as const;

export const cadEntityQuerySources: readonly CadSourceReference[] = [
  ...cadEntityQueryFacetSources,
  ...referenceFilterDefinitions.map(({ symbol, sourceId: id }) => ({
    id,
    filename,
    symbol,
  })),
  ...referenceCandidateDefinitions.map(({ symbol, sourceId: id }) => ({
    id,
    filename,
    symbol,
  })),
  ...cadEntityStatisticsSources,
  {
    id: "shared.entity-query.group-rows",
    filename,
    symbol: "_entity_group_rows",
  },
  {
    id: "shared.entity-query.enum",
    filename,
    symbol: "enum",
    importName: "enum",
  },
  {
    id: "shared.entity-query.cad-xyz",
    filename,
    symbol: "_cad_xyz",
  },
  {
    id: "shared.entity-query.cad-json",
    filename,
    symbol: "_cad_json",
  },
  {
    id: "shared.entity-query.cad-geometry",
    filename,
    symbol: "_cad_geometry",
  },
  {
    id: "shared.entity-query.cad-direction",
    filename,
    symbol: "_cad_direction",
  },
  {
    id: "shared.entity-query.cad-parameter-info",
    filename,
    symbol: "_cad_parameter_info",
  },
  {
    id: "shared.entity-query.cad-parameter-numeric-snapshot",
    filename,
    symbol: "_cad_parameter_numeric_snapshot",
  },
  {
    id: "shared.entity-query.cad-parameter-snapshot",
    filename,
    symbol: "_cad_parameter_snapshot",
  },
  {
    id: "shared.entity-query.cad-parameter-snapshot-record",
    filename,
    symbol: "_cad_parameter_snapshot_record",
  },
  {
    id: "shared.entity-query.ENTITY-FRAME-GROUP",
    filename,
    symbol: "_ENTITY_FRAME_GROUP",
  },
  {
    id: "shared.entity-query.ENTITY-PARAMETER-GROUP",
    filename,
    symbol: "_ENTITY_PARAMETER_GROUP",
  },
  {
    id: "shared.entity-query.entity-fields",
    filename,
    symbol: "_entity_fields",
  },
  {
    id: "shared.entity-query.ENTITY-TYPES",
    filename,
    symbol: "_ENTITY_TYPES",
  },
  {
    id: "shared.entity-query.ENTITY-QUERY-FIELDS",
    filename,
    symbol: "_ENTITY_QUERY_FIELDS",
  },
  {
    id: "shared.entity-query.ENTITY-IDENTITY",
    filename,
    symbol: "_ENTITY_IDENTITY",
  },
  {
    id: "shared.entity-query.cad-context-scope",
    filename,
    symbol: "_cad_context_scope",
  },
  {
    id: "shared.entity-query.cad-context-proxy",
    filename,
    symbol: "_cad_context_proxy",
  },
  {
    id: "shared.entity-query.cad-context-entities",
    filename,
    symbol: "_cad_context_entities",
  },
  {
    id: "shared.entity-query.entity-matrix",
    filename,
    symbol: "_entity_matrix",
  },
  {
    id: "shared.entity-query.entity-multiply",
    filename,
    symbol: "_entity_multiply",
  },
  {
    id: "shared.entity-query.entity-inverse",
    filename,
    symbol: "_entity_inverse",
  },
  {
    id: "shared.entity-query.entity-xyz",
    filename,
    symbol: "_entity_xyz",
  },
  {
    id: "shared.entity-query.entity-linear-row",
    filename,
    symbol: "_entity_linear_row",
  },
  ...["point", "vector"].map((kind) => ({
    id: `shared.entity-query.entity-${kind}-xyz`,
    filename,
    symbol: `_entity_${kind}_xyz`,
  })),
  {
    id: "shared.entity-query.entity-occurrence-matrix",
    filename,
    symbol: "_entity_occurrence_matrix",
  },
  {
    id: "shared.entity-query.entity-owner-matrix",
    filename,
    symbol: "_entity_owner_matrix",
  },
  {
    id: "shared.entity-query.entity-sketch-model-point",
    filename,
    symbol: "_entity_sketch_model_point",
  },
  {
    id: "shared.entity-query.entity-json-object",
    filename,
    symbol: "_entity_json_object",
  },
  {
    id: "shared.entity-query.entity-vector",
    filename,
    symbol: "_entity_vector",
  },
  {
    id: "shared.entity-query.entity-geometry",
    filename,
    symbol: "_entity_geometry",
  },
  {
    id: "shared.entity-query.entity-bounds",
    filename,
    symbol: "_entity_bounds",
  },
  {
    id: "shared.entity-query.entity-quantity",
    filename,
    symbol: "_entity_quantity",
  },
  {
    id: "shared.entity-query.entity-frame-target",
    filename,
    symbol: "_entity_frame_target",
  },
  {
    id: "shared.entity-query.entity-frame",
    filename,
    symbol: "_entity_frame",
  },
  {
    id: "shared.entity-query.entity-interval",
    filename,
    symbol: "_entity_interval",
  },
  {
    id: "shared.entity-query.entity-attribute-filters",
    filename,
    symbol: "_entity_attribute_filters",
  },
  {
    id: "shared.entity-query.entity-attribute-owner",
    filename,
    symbol: "_entity_attribute_owner",
  },
  {
    id: "shared.entity-query.entity-attribute-reasons",
    filename,
    symbol: "_entity_attribute_reasons",
  },
  {
    id: "shared.entity-query.entity-attribute-occurrence-context",
    filename,
    symbol: "_entity_attribute_occurrence_context",
  },
  {
    id: "shared.entity-query.entity-attribute-predicates",
    filename,
    symbol: "_entity_attribute_predicates",
  },
  {
    id: "shared.entity-query.entity-in",
    filename,
    symbol: "_entity_in",
  },
  {
    id: "shared.entity-query.entity-filters",
    filename,
    symbol: "_entity_filters",
  },
  {
    id: "shared.entity-query.entity-candidates",
    filename,
    symbol: "_entity_candidates",
  },
  {
    id: "shared.entity-query.entity-describe",
    filename,
    symbol: "_entity_describe",
  },
  {
    id: "shared.entity-query.entity-neighbors",
    filename,
    symbol: "_entity_neighbors",
  },
  {
    id: "shared.entity-query.entity-reasons",
    filename,
    symbol: "_entity_reasons",
  },
  {
    id: "shared.entity-query.entity-stats",
    filename,
    symbol: "_entity_stats",
  },
  {
    id: "shared.entity-query.entity-query",
    filename,
    symbol: "_entity_query",
  },
  {
    id: "shared.entity-query.entity-resolve-reference-impl",
    filename,
    symbol: "_entity_resolve_reference_impl",
  },
  {
    id: "shared.entity-query.entity-resolve-reference",
    filename,
    symbol: "_entity_resolve_reference",
  },
] as const;

export const cadEntityParameterSnapshotTypingSources: readonly CadSourceReference[] =
  [
    {
      id: "shared.entity-query.type.parameter-fusion",
      filename,
      symbol: "_EntityFusionTypes",
      importName: "adsk.fusion",
      guard: "_CAD_TYPE_CHECKING",
    },
    {
      id: "shared.entity-query.type.parameter-core",
      filename,
      symbol: "_EntityCoreTypes",
      importName: "adsk.core",
      guard: "_CAD_TYPE_CHECKING",
    },
  ];

export const cadEntityQueryTypingSources: readonly CadSourceReference[] = [
  ...cadEntityParameterSnapshotTypingSources,
  ...cadEntityStatisticsTypingSources,
  {
    id: "shared.entity-query.type.Iterable",
    filename,
    symbol: "Iterable",
    importName: "typing.Iterable",
    guard: "_CAD_TYPE_CHECKING",
  },
  {
    id: "shared.entity-query.type.Literal",
    filename,
    symbol: "Literal",
    importName: "typing.Literal",
    guard: "_CAD_TYPE_CHECKING",
  },
  {
    id: "shared.entity-query.type._EntityNotRequired",
    filename,
    symbol: "_EntityNotRequired",
    importName: "typing.NotRequired",
    guard: "_CAD_TYPE_CHECKING",
  },
  {
    id: "shared.entity-query.type._EntityTypedDict",
    filename,
    symbol: "_EntityTypedDict",
    importName: "typing.TypedDict",
    guard: "_CAD_TYPE_CHECKING",
  },
  {
    id: "shared.entity-query.type._EntityProtocol",
    filename,
    symbol: "_EntityProtocol",
    importName: "typing.Protocol",
    guard: "_CAD_TYPE_CHECKING",
  },
  {
    id: "shared.entity-query.type._EntityEnumValue",
    filename,
    symbol: "_EntityEnumValue",
    guard: "_CAD_TYPE_CHECKING",
  },
  {
    id: "shared.entity-query.type._EntityAttributeValue",
    filename,
    symbol: "_EntityAttributeValue",
    guard: "_CAD_TYPE_CHECKING",
  },
  {
    id: "shared.entity-query.type._CadAttributes",
    filename,
    symbol: "_CadAttributes",
    guard: "_CAD_TYPE_CHECKING",
  },
  {
    id: "shared.entity-query.type._EntityBox",
    filename,
    symbol: "_EntityBox",
    guard: "_CAD_TYPE_CHECKING",
  },
  {
    id: "shared.entity-query.type._EntityAttributePredicate",
    filename,
    symbol: "_EntityAttributePredicate",
    guard: "_CAD_TYPE_CHECKING",
  },
  {
    id: "shared.entity-query.type._EntityLevel",
    filename,
    symbol: "_EntityLevel",
    guard: "_CAD_TYPE_CHECKING",
  },
  {
    id: "shared.entity-query.type._EntityAdjacency",
    filename,
    symbol: "_EntityAdjacency",
    guard: "_CAD_TYPE_CHECKING",
  },
  {
    id: "shared.entity-query.type._EntityNormalizedFilters",
    filename,
    symbol: "_EntityNormalizedFilters",
    guard: "_CAD_TYPE_CHECKING",
  },
] as const;

/** Statistics-only plan used when a query's entity kind is known at prepare time. */
export const cadEntityQueryStatisticsPlan = (kind: unknown) => {
  const specializedDefinitions = new Map(
    cadEntityStatisticsDefinitionsForKind(kind).map((definition) => [
      definition.symbol,
      definition,
    ])
  );
  return {
    roots: [
      cadEntityStatisticsHasMetrics(kind)
        ? "_entity_stats"
        : "_entity_statistics_missing",
    ],
    definitions: [
      ...cadEntityContextDefinitions,
      ...cadEntityQueryContextDefinitions,
      ...cadEntityQueryDefinitions.map(
        (definition) =>
          specializedDefinitions.get(definition.symbol) ?? definition
      ),
    ],
    sources: [
      ...cadEntityContextSources,
      ...cadEntityQueryContextSources,
      ...cadEntityQuerySources,
    ],
    typingSources: [
      ...cadEntityContextTypingSources,
      ...cadEntityQueryTypingSources,
    ],
  } as const;
};
