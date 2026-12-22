import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentDefinitions,
  cadDocumentPinTypingSources,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/sensor-alignment-check.py";

type JsonRecord = { readonly [key: string]: JsonValue };
type PointExpressions = readonly [string, string, string];
type Axis = readonly [number, number, number];

interface SensorSpec {
  readonly origin: PointExpressions;
  readonly axis: Axis;
}

interface ForbiddenBox {
  readonly name: JsonValue;
  readonly min: PointExpressions;
  readonly max: PointExpressions;
}

interface AlignmentInput {
  readonly sensor: SensorSpec;
  readonly reference: SensorSpec;
  readonly angle: string;
  readonly offset: string;
  readonly gapMin?: string;
  readonly gapMax?: string;
  readonly forbiddenZones: readonly ForbiddenBox[];
}

const isRecord = (value: JsonValue | undefined): value is JsonRecord =>
  value !== undefined &&
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value);

const readExpression = (
  value: JsonValue | undefined,
  field: string
): string => {
  if (typeof value !== "string" || !value.trim())
    throw new Error(`${field} must be a nonempty dimensional expression`);
  return value;
};

const readPoint = (
  value: JsonValue | undefined,
  field: string
): PointExpressions => {
  if (!Array.isArray(value) || value.length !== 3)
    throw new Error(`${field} requires three length expressions`);
  return [
    readExpression(value[0], `${field}[0]`),
    readExpression(value[1], `${field}[1]`),
    readExpression(value[2], `${field}[2]`),
  ];
};

const readAxis = (value: JsonValue | undefined, field: string): Axis => {
  if (!Array.isArray(value) || value.length !== 3)
    throw new Error(`${field} must be three finite unitless numbers`);
  const component = (item: JsonValue | undefined): number => {
    if (typeof item !== "number" || !Number.isFinite(item))
      throw new Error(`${field} must be three finite unitless numbers`);
    return item;
  };
  const axis: Axis = [
    component(value[0]),
    component(value[1]),
    component(value[2]),
  ];
  const norm = Math.hypot(...axis);
  if (!Number.isFinite(norm) || norm === 0)
    throw new Error(`${field} cannot be zero or have non-finite magnitude`);
  return axis;
};

const readSensor = (
  value: JsonValue | undefined,
  field: string
): SensorSpec => {
  if (
    !isRecord(value) ||
    !Object.hasOwn(value, "origin") ||
    !Object.hasOwn(value, "axis")
  )
    throw new Error(`${field} requires origin and axis`);
  return {
    origin: readPoint(value["origin"], `${field}.origin`),
    axis: readAxis(value["axis"], `${field}.axis`),
  };
};

const pythonString = (value: string): string =>
  JSON.stringify(value)
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");

const pythonLiteral = (value: JsonValue): string => {
  if (value === null) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number") {
    if (!Number.isFinite(value))
      throw new Error("Python payload values must be finite JSON numbers");
    return String(value);
  }
  if (typeof value === "string") return pythonString(value);
  if (Array.isArray(value))
    return `[${value.map((item) => pythonLiteral(item)).join(", ")}]`;
  if (isRecord(value))
    return `{${Object.keys(value)
      .map((key) => {
        const item = value[key];
        if (item === undefined)
          throw new Error("Python payload values must be valid JSON");
        return `${pythonString(key)}: ${pythonLiteral(item)}`;
      })
      .join(", ")}}`;
  throw new Error("Unsupported JSON value in Python payload");
};

const readInput = (value: JsonValue): AlignmentInput => {
  if (!isRecord(value))
    throw new Error("sensor.alignment-check requires a JSON object");

  const allowed = new Set([
    "sensor",
    "reference",
    "limits",
    "forbiddenZones",
    "frame",
    "schemaVersion",
  ]);
  const unsupported = Object.keys(value)
    .filter((key) => !allowed.has(key))
    .sort();
  const missing = ["sensor", "reference", "limits"].filter(
    (key) => !Object.hasOwn(value, key)
  );
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: [${missing.join(", ")}]; unsupported inputs: [${unsupported.join(", ")}]`
    );

  if (
    Object.hasOwn(value, "schemaVersion") &&
    (typeof value["schemaVersion"] !== "number" ||
      !Number.isInteger(value["schemaVersion"]) ||
      value["schemaVersion"] !== 1)
  )
    throw new Error("schemaVersion 1 is required");

  const sensor = readSensor(value["sensor"], "sensor");
  const reference = readSensor(value["reference"], "reference");
  const limits = value["limits"];
  if (
    !isRecord(limits) ||
    !Object.hasOwn(limits, "angle") ||
    !Object.hasOwn(limits, "offset")
  )
    throw new Error("limits require angle and offset");

  const gap = isRecord(limits["gap"]) ? limits["gap"] : undefined;
  const gapMin =
    gap !== undefined && Object.hasOwn(gap, "min")
      ? readExpression(gap["min"], "limits.gap.min")
      : undefined;
  const gapMax =
    gap !== undefined && Object.hasOwn(gap, "max")
      ? readExpression(gap["max"], "limits.gap.max")
      : undefined;

  const zonesValue = value["forbiddenZones"];
  if (zonesValue !== undefined && !Array.isArray(zonesValue))
    throw new Error("forbiddenZones must be an array");
  const forbiddenZones = (zonesValue ?? []).map((zone, index) => {
    const field = `forbiddenZones[${index}]`;
    if (
      !isRecord(zone) ||
      zone["type"] !== "box" ||
      !Object.hasOwn(zone, "min") ||
      !Object.hasOwn(zone, "max")
    )
      throw new Error(`${field} must be a box with min and max`);
    return {
      name: Object.hasOwn(zone, "name") ? (zone["name"] ?? null) : "unnamed",
      min: readPoint(zone["min"], `${field}.min`),
      max: readPoint(zone["max"], `${field}.max`),
    };
  });

  return {
    sensor,
    reference,
    angle: readExpression(limits["angle"], "limits.angle"),
    offset: readExpression(limits["offset"], "limits.offset"),
    ...(gapMin === undefined ? {} : { gapMin }),
    ...(gapMax === undefined ? {} : { gapMax }),
    forbiddenZones,
  };
};

const roots = ({ data }: CadMethodBuildInput): readonly string[] => {
  const input = readInput(data);
  return [
    "_cad_document_design",
    "_sensor_alignment_expression",
    "_sensor_alignment_point",
    "_sensor_alignment_unit",
    "_sensor_alignment_axis_metrics",
    ...(input.forbiddenZones.length
      ? ["_sensor_alignment_line_box_intersects"]
      : []),
  ];
};

const buildWrapper = ({ data }: CadMethodBuildInput): string => {
  const input = readInput(data);
  const zoneLines = input.forbiddenZones.flatMap((zone, index) => [
    `zone_min_${index} = _sensor_alignment_point(design, ${pythonLiteral(zone.min)})`,
    `zone_max_${index} = _sensor_alignment_point(design, ${pythonLiteral(zone.max)})`,
    `if _sensor_alignment_line_box_intersects(sensor_origin, sensor_axis, zone_min_${index}, zone_max_${index}):`,
    "    violations.append('sensor axis intersects a forbidden-material zone')",
    `    zone_intersections.append(${pythonLiteral(zone.name)})`,
  ]);
  const gapMinLines =
    input.gapMin === undefined
      ? ["gap_min = None"]
      : [
          `gap_min = _sensor_alignment_expression(design, ${pythonLiteral(input.gapMin)}, "cm")`,
          "if axial_gap < gap_min:",
          "    violations.append('axial gap below minimum')",
        ];
  const gapMaxLines =
    input.gapMax === undefined
      ? ["gap_max = None"]
      : [
          `gap_max = _sensor_alignment_expression(design, ${pythonLiteral(input.gapMax)}, "cm")`,
          "if axial_gap > gap_max:",
          "    violations.append('axial gap above maximum')",
        ];

  return [
    "import json",
    "if TYPE_CHECKING:",
    '    def _read_document() -> "_CadPinDocument": ...',
    "else:",
    '    def _read_document() -> "_CadPinDocument":',
    '        return globals()["__swarm_document__"]',
    "doc = _read_document()",
    "try:",
    "    doc.allDocumentReferences.count",
    "except AttributeError:",
    "    pass",
    "except RuntimeError as error:",
    '    if "non-top-level document" in str(error):',
    '        raise ValueError("Document %s: expected one match, found 0" % doc.name)',
    '    if "Failed to get temporary file" not in str(error):',
    "        raise",
    "design = _cad_document_design(doc)",
    `sensor_origin = _sensor_alignment_point(design, ${pythonLiteral(input.sensor.origin)})`,
    `sensor_axis = _sensor_alignment_unit(${pythonLiteral(input.sensor.axis)})`,
    `reference_origin = _sensor_alignment_point(design, ${pythonLiteral(input.reference.origin)})`,
    `reference_axis = _sensor_alignment_unit(${pythonLiteral(input.reference.axis)})`,
    `angle_limit = _sensor_alignment_expression(design, ${pythonLiteral(input.angle)}, "rad")`,
    `offset_limit = _sensor_alignment_expression(design, ${pythonLiteral(input.offset)}, "cm")`,
    "angle, lateral_offset, axial_gap = _sensor_alignment_axis_metrics(",
    "    sensor_origin, sensor_axis, reference_origin, reference_axis",
    ")",
    "violations: list[str] = []",
    "if angle > angle_limit:",
    "    violations.append('angle deviation exceeds limit')",
    "if lateral_offset > offset_limit:",
    "    violations.append('lateral offset exceeds limit')",
    ...gapMinLines,
    ...gapMaxLines,
    "zone_intersections: list[object] = []",
    ...zoneLines,
    "aligned = not violations",
    "status = 'pass' if aligned else 'fail'",
    "result = {",
    "    'schemaVersion': 1,",
    "    'operation': 'sensor.alignment-check',",
    "    'documentIdentity': {'name': doc.name},",
    "    'units': {'length': 'cm', 'angle': 'rad'},",
    "    'frame': {'space': 'component', 'component': {'kind': 'component', 'name': 'root'}},",
    "    'associativity': 'snapshot',",
    "    'warnings': [],",
    "    'method': 'GM28 local geometric-optics recipe',",
    "    'limitations': ['Alignment is a geometric axis comparison; no magnetic-field, RF or electrical property is computed or claimed.'],",
    "    'provenance': {'requirement': 'GM28', 'source': 'docs/OPTICS.md'},",
    "    'affected': [],",
    "    'status': status,",
    "    'success': aligned,",
    "    'aligned': aligned,",
    "    'angleDeviation': angle,",
    "    'angleDeviationDegrees': _sensor_alignment_math.degrees(angle),",
    "    'lateralOffset': lateral_offset,",
    "    'axialGap': axial_gap,",
    "    'limits': {'angle': angle_limit, 'offset': offset_limit, 'gap': {'min': gap_min, 'max': gap_max}},",
    "    'violations': violations,",
    "    'forbiddenZoneIntersections': zone_intersections,",
    "}",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

const methodDefinitions = [
  {
    symbol: "_sensor_alignment_math",
    sourceId: "sensor.alignment-check.math",
    dependencies: [],
  },
  {
    symbol: "_sensor_alignment_re",
    sourceId: "sensor.alignment-check.re",
    dependencies: [],
  },
  {
    symbol: "_sensor_alignment_expression",
    sourceId: "sensor.alignment-check.expression",
    dependencies: [
      { symbol: "_sensor_alignment_math" },
      { symbol: "_sensor_alignment_re" },
    ],
  },
  {
    symbol: "_sensor_alignment_point",
    sourceId: "sensor.alignment-check.point",
    dependencies: [{ symbol: "_sensor_alignment_expression" }],
  },
  {
    symbol: "_sensor_alignment_unit",
    sourceId: "sensor.alignment-check.unit",
    dependencies: [
      { symbol: "_cad_document_cast" },
      { symbol: "_sensor_alignment_math" },
    ],
  },
  {
    symbol: "_sensor_alignment_axis_metrics",
    sourceId: "sensor.alignment-check.axis-metrics",
    dependencies: [{ symbol: "_sensor_alignment_math" }],
  },
  {
    symbol: "_sensor_alignment_line_box_intersects",
    sourceId: "sensor.alignment-check.line-box-intersects",
    dependencies: [{ symbol: "_sensor_alignment_math" }],
  },
] as const;

const methodSources = [
  {
    id: "sensor.alignment-check.math",
    filename,
    symbol: "_sensor_alignment_math",
    importName: "math",
  },
  {
    id: "sensor.alignment-check.re",
    filename,
    symbol: "_sensor_alignment_re",
    importName: "re",
  },
  ...methodDefinitions
    .filter(({ symbol }) => !symbol.startsWith("_sensor_alignment_math"))
    .filter(({ symbol }) => !symbol.startsWith("_sensor_alignment_re"))
    .map(({ symbol, sourceId }) => ({
      id: sourceId,
      filename,
      symbol,
    })),
] as const;

export const cadMethod: CadMethodModule = {
  operation: "sensor.alignment-check",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots,
  conditions: {},
  definitions: [...cadDocumentDefinitions, ...methodDefinitions],
  sources: [...cadDocumentSources, ...methodSources],
  typingSources: [
    ...cadDocumentPinTypingSources.filter(({ symbol }) =>
      [
        "_CAD_PROTOCOL",
        "_CadPinDocument",
        "_CadPinDocumentReferences",
      ].includes(symbol)
    ),
    ...cadDocumentTypingSources.filter(({ symbol }) =>
      ["Callable", "_CadProducts"].includes(symbol)
    ),
  ],
  buildWrapper,
};
