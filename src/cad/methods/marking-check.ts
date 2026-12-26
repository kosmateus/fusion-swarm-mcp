import type { JsonValue } from "../../contracts";
import {
  cadDocumentTypingSources,
  cadDocumentDefinitions,
  cadDocumentSources,
} from "./shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
  cadEntityQueryContextDefinitions,
  cadEntityQueryContextSources,
} from "./shared/entity-context";
import {
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
} from "./shared/entity-query";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";

const filename = "src/cad/methods/marking-check.py";
type MarkKind = "text" | "symbol" | "arrow";
type MarkRepresentation = "annotation" | "emboss" | "engrave";
type ResolvedRepresentation = MarkRepresentation | "image";
type JsonRecord = { readonly [key: string]: JsonValue };

const operationFields = new Set([
  "schemaVersion",
  "marks",
  "levels",
  "flows",
  "zones",
  "keepouts",
  "tolerance",
  "frame",
]);
const sourceStatuses = new Set(["CONFIRMED", "ESTIMATED", "OPEN"]);
const protectedZones = new Set(["optical", "seal", "a-surface"]);

const isMarkKind = (value: JsonValue | undefined): value is MarkKind =>
  value === "text" || value === "symbol" || value === "arrow";
const isRepresentation = (
  value: JsonValue | undefined
): value is MarkRepresentation =>
  value === "annotation" || value === "emboss" || value === "engrave";
const isResolvedRepresentation = (
  value: JsonValue | undefined
): value is ResolvedRepresentation =>
  value === "annotation" ||
  value === "emboss" ||
  value === "engrave" ||
  value === "image";

interface MarkPlan {
  readonly index: number;
  readonly id: string;
  readonly kind: MarkKind;
  readonly representation: MarkRepresentation;
  readonly hasDirection: boolean;
  readonly hasDepth: boolean;
  readonly hasReference: boolean;
  readonly referenceBound?: "min" | "max";
  readonly hasLevelValue: boolean;
  readonly resolvedRepresentation?: ResolvedRepresentation;
}

interface MarkingPlan {
  readonly marks: readonly MarkPlan[];
  readonly levels: JsonRecord | null;
  readonly flows: readonly JsonRecord[];
  readonly zones: readonly JsonRecord[];
  readonly protectedZoneIndices: readonly number[];
  readonly keepouts: readonly JsonRecord[];
  readonly hasDirection: boolean;
}

const isRecord = (value: JsonValue | undefined): value is JsonRecord =>
  value !== undefined &&
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value);

const has = (record: JsonRecord, key: string): boolean =>
  Object.hasOwn(record, key);

const invalid = (message: string): never => {
  throw new Error(message);
};

const requirePoint = (value: JsonValue | undefined, what: string): void => {
  if (!Array.isArray(value) || value.length !== 3)
    return invalid(`${what} requires three length expressions`);
};

const requireRegion = (
  value: JsonValue | undefined,
  what: string
): JsonRecord => {
  if (!isRecord(value) || !has(value, "region"))
    return invalid(`${what} requires a region`);
  const region = value["region"];
  if (!isRecord(region) || !has(region, "min") || !has(region, "max"))
    return invalid(`${what} region requires min and max`);
  requirePoint(region["min"], `${what} region min`);
  requirePoint(region["max"], `${what} region max`);
  return value;
};

const planMarkingCheck = (value: JsonValue): MarkingPlan => {
  if (!isRecord(value)) return invalid("marking.check data must be an object");
  const unsupported = Object.keys(value)
    .filter((key) => !operationFields.has(key))
    .sort();
  if (unsupported.length)
    return invalid(
      `marking.check has unsupported inputs: ${unsupported.join(", ")}`
    );
  if (
    has(value, "schemaVersion") &&
    value["schemaVersion"] !== 1 &&
    value["schemaVersion"] !== true
  )
    return invalid("marking.check requires schemaVersion 1");
  if (!has(value, "marks")) return invalid("marking.check requires marks");

  const rawMarks = value["marks"];
  if (!Array.isArray(rawMarks) || rawMarks.length === 0)
    return invalid("marks must be a nonempty array");

  const rawLevels = value["levels"];
  let levels: JsonRecord | null = null;
  if (rawLevels !== undefined && rawLevels !== null) {
    if (
      !isRecord(rawLevels) ||
      !has(rawLevels, "min") ||
      !has(rawLevels, "max")
    )
      return invalid("levels must be {min, max, source?}");
    levels = rawLevels;
  }

  const readArray = (field: "flows" | "zones" | "keepouts"): JsonRecord[] => {
    const raw = value[field];
    if (raw === undefined) return [];
    if (!Array.isArray(raw)) return invalid(`${field} must be an array`);
    return raw.map((item, index) => {
      if (!isRecord(item))
        return invalid(`${field} ${index} must be an object`);
      return item;
    });
  };

  const flows = readArray("flows");
  flows.forEach((flow, index) => {
    if (!has(flow, "direction"))
      return invalid(`flow ${index} requires a direction`);
  });
  const zones = readArray("zones");
  zones.forEach((zone, index) => {
    requireRegion(zone, `zone ${index}`);
  });
  const keepouts = readArray("keepouts");
  keepouts.forEach((keepout, index) => {
    requireRegion(keepout, `keepout ${index}`);
  });

  let hasDirection = flows.length > 0;
  const marks: MarkPlan[] = rawMarks.map((raw, index) => {
    if (!isRecord(raw)) return invalid(`mark ${index} must be an object`);
    const id = raw["id"];
    if (typeof id !== "string" || !id)
      return invalid(`mark ${index} requires an id`);
    const rawKind = raw["kind"];
    if (!isMarkKind(rawKind))
      return invalid(
        `mark ${JSON.stringify(id)}: unsupported kind ${JSON.stringify(rawKind)}`
      );
    const kind = rawKind;
    const rawRepresentation = raw["representation"];
    if (!isRepresentation(rawRepresentation))
      return invalid(
        `mark ${JSON.stringify(id)}: unsupported representation ${JSON.stringify(rawRepresentation)}`
      );
    const representation = rawRepresentation;
    if (kind === "text" || kind === "symbol") {
      if (typeof raw["content"] !== "string" || !raw["content"].trim())
        return invalid(
          `mark ${JSON.stringify(id)}: text/symbol requires nonempty content`
        );
    } else if (has(raw, "content")) {
      return invalid(`mark ${JSON.stringify(id)}: arrow does not take content`);
    }

    if (!has(raw, "position"))
      return invalid(`mark ${JSON.stringify(id)} requires a position`);
    requirePoint(raw["position"], `mark ${JSON.stringify(id)} position`);
    const dimensions = raw["dimensions"];
    if (!isRecord(dimensions) || !has(dimensions, "height"))
      return invalid(`mark ${JSON.stringify(id)} requires dimensions.height`);

    const directionPresent = has(raw, "direction");
    if (kind === "arrow" && !directionPresent)
      return invalid(
        `mark ${JSON.stringify(id)}: arrow requires a flow direction`
      );
    if (directionPresent) hasDirection = true;

    const source = raw["source"];
    if (source !== undefined && source !== null) {
      if (!isRecord(source))
        return invalid(`mark ${JSON.stringify(id)}: source must be an object`);
      const sourceStatus = source["status"];
      if (
        sourceStatus !== undefined &&
        sourceStatus !== null &&
        (typeof sourceStatus !== "string" || !sourceStatuses.has(sourceStatus))
      )
        return invalid(
          `mark ${JSON.stringify(id)}: unsupported source status ${JSON.stringify(sourceStatus)}`
        );
    }

    const reference = raw["reference"];
    let referenceBound: "min" | "max" | undefined;
    if (reference !== undefined && reference !== null) {
      if (!isRecord(reference))
        return invalid(
          `mark ${JSON.stringify(id)}: reference must be {kind: 'liquid-level', bound: 'min'|'max'}`
        );
      const bound = reference["bound"];
      if (
        reference["kind"] !== "liquid-level" ||
        (bound !== "min" && bound !== "max")
      )
        return invalid(
          `mark ${JSON.stringify(id)}: reference must be {kind: 'liquid-level', bound: 'min'|'max'}`
        );
      referenceBound = bound;
    }

    const resolved = raw["resolvedRepresentation"];
    if (
      resolved !== undefined &&
      resolved !== null &&
      !isResolvedRepresentation(resolved)
    )
      return invalid(
        `mark ${JSON.stringify(id)}: unsupported resolvedRepresentation ${JSON.stringify(resolved)}`
      );

    return {
      index,
      id,
      kind,
      representation,
      hasDirection: directionPresent,
      hasDepth: has(raw, "depth"),
      hasReference: referenceBound !== undefined,
      ...(referenceBound === undefined ? {} : { referenceBound }),
      hasLevelValue: has(raw, "levelValue") && raw["levelValue"] !== null,
      ...(resolved === undefined || resolved === null
        ? {}
        : { resolvedRepresentation: resolved }),
    };
  });

  return {
    marks,
    levels,
    flows,
    zones,
    protectedZoneIndices: zones.flatMap((zone, index) =>
      protectedZones.has(String(zone["kind"])) ? [index] : []
    ),
    keepouts,
    hasDirection,
  };
};

const sourceId = (symbol: string) => `marking.check.${symbol}`;

const methodDefinitions: readonly CadSourceDefinition[] = [
  { symbol: "json", sourceId: sourceId("json"), dependencies: [] },
  {
    symbol: "_marking_check_assert_identity",
    sourceId: sourceId("assert_identity"),
    dependencies: [],
  },
  {
    symbol: "_marking_check_length",
    sourceId: sourceId("length"),
    dependencies: ["math", "re", "_CAD_UNITLESS"].map((symbol) => ({
      symbol,
    })),
  },
  {
    symbol: "_marking_check_point3",
    sourceId: sourceId("point3"),
    dependencies: [{ symbol: "_marking_check_length" }],
  },
  {
    symbol: "_marking_check_text_content",
    sourceId: sourceId("text_content"),
    dependencies: [],
  },
  {
    symbol: "_marking_check_dimensions",
    sourceId: sourceId("dimensions"),
    dependencies: [],
  },
  {
    symbol: "_marking_check_depth",
    sourceId: sourceId("depth"),
    dependencies: [],
  },
  {
    symbol: "_marking_check_region",
    sourceId: sourceId("region"),
    dependencies: [{ symbol: "_marking_check_point3" }],
  },
  {
    symbol: "_marking_check_occupancy",
    sourceId: sourceId("occupancy"),
    dependencies: [],
  },
  {
    symbol: "_marking_check_box_overlap",
    sourceId: sourceId("box_overlap"),
    dependencies: [],
  },
  {
    symbol: "_marking_check_level_compare",
    sourceId: sourceId("level_compare"),
    dependencies: [],
  },
  {
    symbol: "_marking_check_unevaluable",
    sourceId: sourceId("unevaluable"),
    dependencies: [],
  },
  {
    symbol: "_marking_check_flow_match",
    sourceId: sourceId("flow_match"),
    dependencies: [],
  },
  {
    symbol: "_marking_check_protected_zone",
    sourceId: sourceId("protected_zone"),
    dependencies: [{ symbol: "_marking_check_box_overlap" }],
  },
  {
    symbol: "_marking_check_keepout",
    sourceId: sourceId("keepout"),
    dependencies: [{ symbol: "_marking_check_box_overlap" }],
  },
  {
    symbol: "_marking_check_image_substitution",
    sourceId: sourceId("image_substitution"),
    dependencies: [],
  },
  {
    symbol: "_marking_check_mark_result",
    sourceId: sourceId("mark_result"),
    dependencies: [],
  },
  {
    symbol: "_marking_check",
    sourceId: sourceId("handler"),
    dependencies: [],
  },
];

const methodSources: readonly CadSourceReference[] = [
  {
    id: sourceId("json"),
    filename,
    symbol: "json",
    importName: "json",
  },
  {
    id: sourceId("assert_identity"),
    filename,
    symbol: "_marking_check_assert_identity",
  },
  {
    id: sourceId("length"),
    filename,
    symbol: "_marking_check_length",
  },
  {
    id: sourceId("point3"),
    filename,
    symbol: "_marking_check_point3",
  },
  {
    id: sourceId("text_content"),
    filename,
    symbol: "_marking_check_text_content",
  },
  {
    id: sourceId("dimensions"),
    filename,
    symbol: "_marking_check_dimensions",
  },
  {
    id: sourceId("depth"),
    filename,
    symbol: "_marking_check_depth",
  },
  {
    id: sourceId("region"),
    filename,
    symbol: "_marking_check_region",
  },
  {
    id: sourceId("occupancy"),
    filename,
    symbol: "_marking_check_occupancy",
  },
  {
    id: sourceId("box_overlap"),
    filename,
    symbol: "_marking_check_box_overlap",
  },
  {
    id: sourceId("level_compare"),
    filename,
    symbol: "_marking_check_level_compare",
  },
  {
    id: sourceId("unevaluable"),
    filename,
    symbol: "_marking_check_unevaluable",
  },
  {
    id: sourceId("flow_match"),
    filename,
    symbol: "_marking_check_flow_match",
  },
  {
    id: sourceId("protected_zone"),
    filename,
    symbol: "_marking_check_protected_zone",
  },
  {
    id: sourceId("keepout"),
    filename,
    symbol: "_marking_check_keepout",
  },
  {
    id: sourceId("image_substitution"),
    filename,
    symbol: "_marking_check_image_substitution",
  },
  {
    id: sourceId("mark_result"),
    filename,
    symbol: "_marking_check_mark_result",
  },
  {
    id: sourceId("handler"),
    filename,
    symbol: "_marking_check",
  },
];

const documentSymbols = new Set([
  "_cad_document_cast",
  "_cad_document_fusion",
  "_cad_document_design",
]);
const unitSymbols = new Set(["_CAD_UNITLESS", "math", "re"]);
const directionSymbols = new Set([
  "_cad_cast",
  "_cad_direction",
  "_cad_direction_values",
]);

const planSourceSelection = (input: CadMethodBuildInput) => {
  const plan = planMarkingCheck(input.data);
  const symbols = new Set([
    "json",
    "_marking_check_assert_identity",
    "_marking_check_length",
    "_marking_check_point3",
    "_marking_check_dimensions",
    "_marking_check_occupancy",
    "_marking_check_mark_result",
    "_marking_check",
    ...(plan.marks.some(({ kind }) => kind === "text" || kind === "symbol")
      ? ["_marking_check_text_content"]
      : []),
    ...(plan.marks.some(({ hasDepth }) => hasDepth)
      ? ["_marking_check_depth"]
      : []),
    ...(plan.zones.length || plan.keepouts.length
      ? ["_marking_check_region"]
      : []),
    ...(plan.marks.some(
      ({ hasReference, hasLevelValue }) =>
        hasReference && (plan.levels === null || !hasLevelValue)
    ) || plan.marks.some(({ kind }) => kind === "arrow" && !plan.flows.length)
      ? ["_marking_check_unevaluable"]
      : []),
    ...(plan.marks.some(
      ({ hasReference, hasLevelValue }) =>
        hasReference && plan.levels !== null && hasLevelValue
    )
      ? ["_marking_check_level_compare"]
      : []),
    ...(plan.marks.some(({ kind }) => kind === "arrow" && plan.flows.length)
      ? ["_marking_check_flow_match"]
      : []),
    ...(plan.protectedZoneIndices.length
      ? ["_marking_check_protected_zone"]
      : []),
    ...(plan.keepouts.length ? ["_marking_check_keepout"] : []),
    ...(plan.protectedZoneIndices.length || plan.keepouts.length
      ? ["_marking_check_box_overlap"]
      : []),
    ...(plan.marks.some(
      ({ representation, resolvedRepresentation }) =>
        (representation === "emboss" || representation === "engrave") &&
        resolvedRepresentation === "image"
    )
      ? ["_marking_check_image_substitution"]
      : []),
  ]);
  if (plan.hasDirection) {
    directionSymbols.forEach((symbol) => symbols.add(symbol));
  }

  const definitions = [
    ...cadDocumentDefinitions.filter(({ symbol }) =>
      documentSymbols.has(symbol)
    ),
    ...cadEntityQueryContextDefinitions.filter(({ symbol }) =>
      unitSymbols.has(symbol)
    ),
    ...(plan.hasDirection
      ? cadEntityContextDefinitions.filter(
          ({ symbol }) => symbol === "_cad_cast"
        )
      : []),
    ...(plan.hasDirection
      ? cadEntityQueryDefinitions.filter(({ symbol }) =>
          directionSymbols.has(symbol)
        )
      : []),
    ...methodDefinitions.filter(({ symbol }) => symbols.has(symbol)),
  ];
  const sources = [
    ...cadDocumentSources.filter(({ symbol }) => documentSymbols.has(symbol)),
    ...cadEntityQueryContextSources.filter(({ symbol }) =>
      unitSymbols.has(symbol)
    ),
    ...(plan.hasDirection
      ? cadEntityContextSources.filter(({ symbol }) => symbol === "_cad_cast")
      : []),
    ...(plan.hasDirection
      ? cadEntityQuerySources.filter(({ symbol }) =>
          directionSymbols.has(symbol)
        )
      : []),
    ...methodSources.filter(({ symbol }) => symbols.has(symbol)),
  ];
  const roots = [
    "_cad_document_design",
    "_marking_check_assert_identity",
    "_marking_check_length",
    "_marking_check_point3",
    "_marking_check_dimensions",
    "_marking_check_occupancy",
    "_marking_check_mark_result",
    "_marking_check",
    ...(symbols.has("_marking_check_text_content")
      ? ["_marking_check_text_content"]
      : []),
    ...(symbols.has("_marking_check_depth") ? ["_marking_check_depth"] : []),
    ...(symbols.has("_marking_check_region") ? ["_marking_check_region"] : []),
    ...(symbols.has("_marking_check_unevaluable")
      ? ["_marking_check_unevaluable"]
      : []),
    ...(symbols.has("_marking_check_level_compare")
      ? ["_marking_check_level_compare"]
      : []),
    ...(symbols.has("_marking_check_flow_match")
      ? ["_marking_check_flow_match"]
      : []),
    ...(symbols.has("_marking_check_protected_zone")
      ? ["_marking_check_protected_zone"]
      : []),
    ...(symbols.has("_marking_check_keepout")
      ? ["_marking_check_keepout"]
      : []),
    ...(symbols.has("_marking_check_image_substitution")
      ? ["_marking_check_image_substitution"]
      : []),
    ...(plan.hasDirection ? ["_cad_direction"] : []),
  ];
  return { plan, roots, definitions, sources };
};

const projectRuntimeData = (data: JsonValue): JsonRecord => {
  if (!isRecord(data) || !Array.isArray(data["marks"]))
    throw new Error("marking.check data was not validated");
  const projectFields = (
    record: JsonRecord,
    fields: readonly string[]
  ): JsonRecord => {
    const projected: Record<string, JsonValue> = {};
    for (const field of fields) {
      if (has(record, field)) projected[field] = record[field]!;
    }
    return projected;
  };
  const projected: Record<string, JsonValue> = {
    marks: data["marks"].map((raw) => {
      if (!isRecord(raw) || !isRecord(raw["dimensions"]))
        throw new Error("marking.check mark was not validated");
      return {
        ...projectFields(raw, [
          "id",
          "content",
          "position",
          "depth",
          "direction",
          "levelValue",
        ]),
        dimensions: projectFields(raw["dimensions"], [
          "height",
          "width",
          "stroke",
        ]),
      };
    }),
  };
  for (const field of ["tolerance", "levels"] as const) {
    if (has(data, field)) projected[field] = data[field]!;
  }
  for (const field of ["flows", "zones", "keepouts"] as const) {
    const raw = data[field];
    if (!Array.isArray(raw)) continue;
    projected[field] = raw.map((entry) => {
      if (!isRecord(entry))
        throw new Error(`marking.check ${field} entry was not validated`);
      if (field === "flows") return projectFields(entry, ["id", "direction"]);
      if (field === "zones")
        return {
          ...projectFields(entry, ["name", "kind"]),
          region: projectFields(entry["region"] as JsonRecord, ["min", "max"]),
        };
      return {
        ...projectFields(entry, ["name"]),
        region: projectFields(entry["region"] as JsonRecord, ["min", "max"]),
      };
    });
  }
  return projected;
};

const buildWrapper = (input: CadMethodBuildInput): string => {
  const { data, document } = input;
  const { plan } = planSourceSelection(input);
  const runtimeData = projectRuntimeData(data);
  const documentName = JSON.stringify(document.name);
  const documentCreationId = JSON.stringify(document.creationId);
  if (documentName === undefined || documentCreationId === undefined)
    throw new Error("marking.check document identity could not be serialized");
  const lines = [
    "import json",
    'document = _cad_document_cast("object", globals()["__swarm_document__"])',
    `_marking_check_assert_identity(document, None, ${documentName}, ${documentCreationId})`,
    "design = _cad_document_design(document)",
    `_marking_check_assert_identity(document, design, ${documentName}, ${documentCreationId})`,
    `data = _cad_document_cast("dict[str, object]", json.loads(${JSON.stringify(JSON.stringify(runtimeData))}))`,
    `tolerance = _marking_check_length(design, data.get("tolerance", "0 mm"))`,
    'if tolerance < 0: raise ValueError("tolerance must be nonnegative")',
  ];

  if (plan.levels === null) {
    lines.push("levels = None", "level_values = None");
  } else {
    lines.push(
      'levels = _cad_document_cast("dict[str, object]", data["levels"])',
      'level_values = {"min": _marking_check_length(design, levels["min"]), "max": _marking_check_length(design, levels["max"])}'
    );
  }

  lines.push("flows: list[dict[str, object]] = []");
  plan.flows.forEach((_flow, index) => {
    lines.push(
      `flow_${index} = _cad_document_cast("dict[str, object]", _cad_document_cast("list[object]", data["flows"])[${index}])`,
      `flows.append({"id": flow_${index}.get("id", ${JSON.stringify(`flow-${index}`)}), "direction": _cad_direction(flow_${index}["direction"])})`
    );
  });

  lines.push("zones: list[dict[str, object]] = []");
  plan.zones.forEach((_zone, index) => {
    lines.push(
      `zone_input_${index} = _cad_document_cast("dict[str, object]", _cad_document_cast("list[object]", data["zones"])[${index}])`,
      `zone_region_${index} = _cad_document_cast("dict[str, object]", zone_input_${index}["region"])`,
      `zone_${index} = _marking_check_region(zone_input_${index}.get("name"), zone_input_${index}.get("kind"), _marking_check_point3(design, zone_region_${index}["min"]), _marking_check_point3(design, zone_region_${index}["max"]), "zone", ${index})`,
      `zones.append(zone_${index})`
    );
  });

  lines.push("keepouts: list[dict[str, object]] = []");
  plan.keepouts.forEach((_keepout, index) => {
    lines.push(
      `keepout_input_${index} = _cad_document_cast("dict[str, object]", _cad_document_cast("list[object]", data["keepouts"])[${index}])`,
      `keepout_region_${index} = _cad_document_cast("dict[str, object]", keepout_input_${index}["region"])`,
      `keepout_${index} = _marking_check_region(keepout_input_${index}.get("name"), keepout_input_${index}.get("kind"), _marking_check_point3(design, keepout_region_${index}["min"]), _marking_check_point3(design, keepout_region_${index}["max"]), "keepout", ${index})`,
      `keepouts.append(keepout_${index})`
    );
  });

  lines.push(
    "marks: list[dict[str, object]] = []",
    "violations: list[dict[str, object]] = []",
    "unevaluable: list[dict[str, object]] = []"
  );
  plan.marks.forEach((mark) => {
    const index = mark.index;
    const raw = `mark_input_${index}`;
    const id = `mark_id_${index}`;
    const position = `position_${index}`;
    const height = `height_${index}`;
    const width = `width_${index}`;
    const stroke = `stroke_${index}`;
    const depth = `depth_${index}`;
    const direction = `direction_${index}`;
    const occupancy = `occupancy_${index}`;
    const checks = `checks_${index}`;
    lines.push(
      `${raw} = _cad_document_cast("dict[str, object]", _cad_document_cast("list[object]", data["marks"])[${index}])`,
      `${id} = _cad_document_cast("str", ${raw}["id"])`
    );
    if (mark.kind === "text" || mark.kind === "symbol")
      lines.push(`_marking_check_text_content(${id}, ${raw}["content"])`);
    lines.push(
      `${position} = _marking_check_point3(design, ${raw}["position"])`,
      `dimensions_${index} = _cad_document_cast("dict[str, object]", ${raw}["dimensions"])`,
      `${height} = _marking_check_length(design, dimensions_${index}["height"])`,
      hasRecordField(data, "marks", index, "width")
        ? `${width} = _marking_check_length(design, dimensions_${index}["width"])`
        : `${width} = ${height}`,
      hasRecordField(data, "marks", index, "stroke")
        ? `${stroke} = _marking_check_length(design, dimensions_${index}["stroke"])`
        : `${stroke} = 0.0`,
      mark.hasDepth
        ? `${depth} = _marking_check_length(design, ${raw}["depth"])`
        : `${depth} = None`,
      `_marking_check_dimensions(${id}, ${height}, ${width}, ${stroke})`
    );
    if (mark.hasDepth) lines.push(`_marking_check_depth(${id}, ${depth})`);
    lines.push(
      mark.hasDirection
        ? `${direction} = _cad_direction(${raw}["direction"])`
        : `${direction} = None`,
      `${occupancy} = _marking_check_occupancy(${position}, ${width}, ${height}, ${mark.hasDepth ? depth : stroke})`,
      `${checks}: list[dict[str, object]] = []`
    );

    if (mark.hasReference) {
      if (plan.levels === null) {
        lines.push(
          `unevaluable.extend(_marking_check_unevaluable(${id}, "computed liquid level is not provided"))`
        );
      } else if (!mark.hasLevelValue) {
        lines.push(
          `unevaluable.extend(_marking_check_unevaluable(${id}, "levelValue is not declared"))`
        );
      } else {
        lines.push(
          `actual_${index} = _marking_check_length(design, ${raw}["levelValue"])`,
          `level_checks_${index}, level_violations_${index} = _marking_check_level_compare(${id}, ${JSON.stringify(mark.referenceBound)}, actual_${index}, level_values[${JSON.stringify(mark.referenceBound)}], tolerance)`,
          `${checks}.extend(level_checks_${index})`,
          `violations.extend(level_violations_${index})`
        );
      }
    }

    if (mark.kind === "arrow") {
      if (plan.flows.length === 0) {
        lines.push(
          `unevaluable.extend(_marking_check_unevaluable(${id}, "no defined flows provided"))`
        );
      } else {
        lines.push(
          `flow_checks_${index}, flow_violations_${index} = _marking_check_flow_match(${id}, ${direction}, flows)`,
          `${checks}.extend(flow_checks_${index})`,
          `violations.extend(flow_violations_${index})`
        );
      }
    }

    for (const zoneIndex of plan.protectedZoneIndices) {
      lines.push(
        `zone_checks_${index}_${zoneIndex}, zone_violations_${index}_${zoneIndex} = _marking_check_protected_zone(${id}, ${occupancy}, zones[${zoneIndex}])`,
        `${checks}.extend(zone_checks_${index}_${zoneIndex})`,
        `violations.extend(zone_violations_${index}_${zoneIndex})`
      );
    }
    plan.keepouts.forEach((_keepout, keepoutIndex) => {
      lines.push(
        `keepout_checks_${index}_${keepoutIndex}, keepout_violations_${index}_${keepoutIndex} = _marking_check_keepout(${id}, ${occupancy}, keepouts[${keepoutIndex}])`,
        `${checks}.extend(keepout_checks_${index}_${keepoutIndex})`,
        `violations.extend(keepout_violations_${index}_${keepoutIndex})`
      );
    });
    if (
      (mark.representation === "emboss" || mark.representation === "engrave") &&
      mark.resolvedRepresentation === "image"
    ) {
      lines.push(
        `substitution_checks_${index}, substitution_violations_${index} = _marking_check_image_substitution(${id})`,
        `${checks}.extend(substitution_checks_${index})`,
        `violations.extend(substitution_violations_${index})`
      );
    }

    lines.push(
      `marks.append(_marking_check_mark_result(${id}, ${JSON.stringify(mark.kind)}, ${checks}, ${occupancy}, violations))`
    );
  });

  lines.push(
    `_marking_check_assert_identity(document, design, ${documentName}, ${documentCreationId})`,
    "print(json.dumps(_marking_check(document, marks, violations, unevaluable, levels, flows), allow_nan=False))",
    ""
  );
  return lines.join("\n");
};

const hasRecordField = (
  data: JsonValue,
  arrayField: "marks",
  index: number,
  field: string
): boolean => {
  if (!isRecord(data) || !Array.isArray(data[arrayField])) return false;
  const item = data[arrayField][index];
  if (!isRecord(item)) return false;
  const dimensions = item["dimensions"];
  return isRecord(dimensions) && has(dimensions, field);
};

const allDefinitions: readonly CadSourceDefinition[] = [
  ...cadDocumentDefinitions.filter(({ symbol }) => documentSymbols.has(symbol)),
  ...cadEntityQueryContextDefinitions.filter(({ symbol }) =>
    unitSymbols.has(symbol)
  ),
  ...cadEntityContextDefinitions.filter(({ symbol }) => symbol === "_cad_cast"),
  ...cadEntityQueryDefinitions.filter(({ symbol }) =>
    directionSymbols.has(symbol)
  ),
  ...methodDefinitions,
];
const allSources: readonly CadSourceReference[] = [
  ...cadDocumentSources.filter(({ symbol }) => documentSymbols.has(symbol)),
  ...cadEntityQueryContextSources.filter(({ symbol }) =>
    unitSymbols.has(symbol)
  ),
  ...cadEntityContextSources.filter(({ symbol }) => symbol === "_cad_cast"),
  ...cadEntityQuerySources.filter(({ symbol }) => directionSymbols.has(symbol)),
  ...methodSources,
];

export const cadMethod: CadMethodModule = {
  operation: "marking.check",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: (input) => planSourceSelection(input).roots,
  conditions: {},
  definitions: allDefinitions,
  sources: allSources,
  selectSourcePlan: (input) => {
    const selected = planSourceSelection(input);
    return { definitions: selected.definitions, sources: selected.sources };
  },
  typingSources: (input) => [
    ...cadDocumentTypingSources.filter(({ symbol }) =>
      ["Callable", "_CAD_PROTOCOL", "_CadProducts"].includes(symbol)
    ),
    ...(planMarkingCheck(input.data).hasDirection
      ? cadEntityContextTypingSources.filter(
          ({ symbol }) => symbol === "Sequence"
        )
      : []),
  ],
  buildWrapper,
};
