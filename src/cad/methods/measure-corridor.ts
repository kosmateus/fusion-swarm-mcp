import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import type { CadSourceDefinition, CadSourceReference } from "../types";

const filename = "src/cad/methods/measure-corridor.py";

const measureCorridorDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_measure_corridor_math",
    sourceId: "measure.corridor.math",
    dependencies: [],
  },
  {
    symbol: "_measure_corridor_length",
    sourceId: "measure.corridor.length",
    dependencies: [{ symbol: "_measure_corridor_math" }],
  },
  {
    symbol: "_measure_corridor_point",
    sourceId: "measure.corridor.point",
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
  {
    symbol: "_measure_corridor_distance",
    sourceId: "measure.corridor.distance",
    dependencies: [{ symbol: "_measure_corridor_math" }],
  },
  {
    symbol: "_measure_corridor_dot",
    sourceId: "measure.corridor.dot",
    dependencies: [],
  },
  {
    symbol: "_measure_corridor_obstacle_point",
    sourceId: "measure.corridor.obstacle-point",
    dependencies: [
      { symbol: "_cad_document_cast" },
      { symbol: "_measure_corridor_point" },
    ],
  },
  {
    symbol: "_measure_corridor_polyline_distance",
    sourceId: "measure.corridor.polyline-distance",
    dependencies: [
      { symbol: "_measure_corridor_distance" },
      { symbol: "_measure_corridor_dot" },
    ],
  },
  {
    symbol: "_measure_corridor_point_at_station",
    sourceId: "measure.corridor.point-at-station",
    dependencies: [],
  },
];

const measureCorridorSources: readonly CadSourceReference[] = [
  {
    id: "measure.corridor.math",
    filename,
    symbol: "_measure_corridor_math",
    importName: "math",
  },
  ...measureCorridorDefinitions
    .filter(({ symbol }) => symbol !== "_measure_corridor_math")
    .map(({ symbol, sourceId }) => ({
      id: sourceId,
      filename,
      symbol,
    })),
];

const documentPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

type InputRecord = { readonly [key: string]: JsonValue };

interface CorridorPlan {
  readonly path: readonly JsonValue[];
  readonly radius: JsonValue;
  readonly minimumClearance?: JsonValue;
  readonly obstacles: readonly JsonValue[];
  readonly sections: readonly InputRecord[];
}

const supportedFields = new Set([
  "schemaVersion",
  "path",
  "radius",
  "obstacles",
  "minimumClearance",
  "sections",
  "frame",
  "method",
  "units",
]);

const isRecord = (value: JsonValue): value is InputRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const formatPythonList = (values: readonly string[]): string =>
  `[${values.map((value) => `'${value.replaceAll("'", "\\'")}'`).join(", ")}]`;

const readPlan = (data: JsonValue): CorridorPlan => {
  if (!isRecord(data)) throw new TypeError("Operation data must be an object");

  const missing = ["path", "radius"]
    .filter((key) => !Object.hasOwn(data, key))
    .sort();
  const unsupported = Object.keys(data)
    .filter((key) => !supportedFields.has(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: ${formatPythonList(missing)}; unsupported inputs: ${formatPythonList(unsupported)}`
    );

  const path = data["path"];
  if (!Array.isArray(path) || path.length < 2)
    throw new Error("path requires at least two waypoints");

  const obstacles = data["obstacles"] ?? [];
  if (!Array.isArray(obstacles)) throw new Error("obstacles must be an array");

  const sections = data["sections"] ?? [];
  if (
    !Array.isArray(sections) ||
    sections.some((section) => !isRecord(section))
  )
    throw new Error("sections must be an array of station objects");

  return {
    path,
    radius: data["radius"]!,
    ...(Object.hasOwn(data, "minimumClearance")
      ? { minimumClearance: data["minimumClearance"] }
      : {}),
    obstacles,
    sections: sections as readonly InputRecord[],
  };
};

const roots = ({ data, document }: CadMethodBuildInput): readonly string[] => {
  const plan = readPlan(data);
  return [
    ...documentPlan(document).roots,
    "_cad_document_design",
    "_measure_corridor_length",
    "_measure_corridor_point",
    "_measure_corridor_distance",
    ...(plan.obstacles.length
      ? [
          "_measure_corridor_obstacle_point",
          "_measure_corridor_polyline_distance",
        ]
      : []),
    ...(plan.sections.length ? ["_measure_corridor_point_at_station"] : []),
  ];
};

const serializePlan = (plan: CorridorPlan): string => {
  const payload = {
    path: plan.path,
    radius: plan.radius,
    ...(plan.minimumClearance === undefined
      ? {}
      : { minimumClearance: plan.minimumClearance }),
    ...(plan.obstacles.length ? { obstacles: plan.obstacles } : {}),
    ...(plan.sections.length ? { sections: plan.sections } : {}),
  };
  const serialized = JSON.stringify(payload);
  if (!serialized) throw new Error("measure.corridor input must be JSON data");
  return serialized;
};

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const plan = readPlan(data);
  const pin = JSON.stringify(document);
  if (!pin) throw new Error("measure.corridor requires an exact document pin");
  const selectionLines = documentPlan(document).selectionLines({
    app: "application",
    pin: "pin",
  });
  const lines = [
    "import adsk.core",
    "import json",
    `pin: dict[str, object] = ${pin}`,
    "application = adsk.core.Application.get()",
    ...selectionLines,
    "design = _cad_document_design(doc)",
    "manager = design.unitsManager",
    "def length(expression: object) -> float:",
    "    return _measure_corridor_length(manager, expression)",
    `data = _cad_document_cast("dict[str, object]", json.loads(${JSON.stringify(serializePlan(plan))}))`,
    'path_data = _cad_document_cast("list[object]", data["path"])',
    "path = [_measure_corridor_point(length, waypoint) for waypoint in path_data]",
    'radius = length(data["radius"])',
    "if radius <= 0:",
    '    raise ValueError("radius must be positive")',
    "arc_lengths = [0.0]",
    "for a, b in zip(path, path[1:]):",
    "    arc_lengths.append(arc_lengths[-1] + _measure_corridor_distance(a, b))",
    "total = arc_lengths[-1]",
  ];

  if (plan.minimumClearance !== undefined) {
    lines.push(
      'minimum = length(data["minimumClearance"])',
      "if minimum < 0:",
      '    raise ValueError("minimumClearance must be nonnegative")'
    );
  } else if (plan.obstacles.length) {
    lines.push("minimum = 0.0");
  }

  lines.push("occupancy: list[dict[str, object]] = []");
  if (plan.obstacles.length) {
    lines.push(
      "minimum_clearance: float | None = None",
      "intrusion_count = 0",
      'for obstacle in _cad_document_cast("list[object]", data["obstacles"]):',
      "    point = _measure_corridor_obstacle_point(length, obstacle)",
      "    distance = _measure_corridor_polyline_distance(path, point)",
      "    clearance = distance - radius",
      "    if minimum_clearance is None or clearance < minimum_clearance:",
      "        minimum_clearance = clearance",
      "    if clearance < minimum:",
      "        intrusion_count += 1",
      "    occupancy.append({",
      '        "obstacle": point,',
      '        "clearance": clearance,',
      '        "intrudes": clearance < minimum,',
      '        "distanceToCenterline": distance,',
      "    })"
    );
  }

  lines.push("section_rows: list[dict[str, object]] = []");
  if (plan.sections.length) {
    lines.push(
      'for section_value in _cad_document_cast("list[object]", data["sections"]):',
      '    section = _cad_document_cast("dict[str, object]", section_value)',
      '    station = _measure_corridor_length(manager, section.get("station", "0 mm"))',
      "    if not 0 <= station <= total:",
      '        raise ValueError("section station out of route range")',
      "    position = _measure_corridor_point_at_station(path, arc_lengths, station)",
      "    section_rows.append({",
      '        "station": station,',
      '        "position": position,',
      '        "radius": radius,',
      '        "clearance": section.get("clearance", "0 mm"),',
      "    })"
    );
  }

  const minimumResult =
    plan.minimumClearance !== undefined || plan.obstacles.length
      ? "minimum"
      : "0.0";
  const minClearanceResult = plan.obstacles.length
    ? "minimum_clearance"
    : "None";
  const intrusionCountResult = plan.obstacles.length ? "intrusion_count" : "0";

  lines.push(
    "result: dict[str, object] = {",
    '    "schemaVersion": 1,',
    '    "operation": "measure.corridor",',
    '    "documentIdentity": {"name": doc.name},',
    '    "units": {"length": "cm", "angle": "rad"},',
    '    "frame": {"space": "component", "component": {"kind": "component", "name": "root"}},',
    '    "associativity": "snapshot",',
    '    "warnings": [],',
    '    "method": "GM20 geometric swept-circle clearance along a polyline centerline",',
    '    "limitations": ["Geometric swept-circle clearance along a polyline centerline, not CFD, not a routing guarantee, and not a continuous-motion proof. Native obstacle bodies are not supported offline."],',
    '    "provenance": {"requirement": "GM20", "source": "docs/CONTAINMENT.md"},',
    '    "affected": [],',
    '    "status": "pass",',
    "}",
    "result.update({",
    '    "occupancy": occupancy,',
    '    "sections": section_rows,',
    '    "arcLength": total,',
    '    "radius": radius,',
    `    "minimumClearance": ${minimumResult},`,
    `    "minClearance": ${minClearanceResult},`,
    `    "intrusions": ${intrusionCountResult},`,
    '    "limits": {"length": total, "radius": radius},',
    "})",
    'result["success"] = result["status"] == "pass"',
    "print(json.dumps(result, allow_nan=False))",
    ""
  );
  return lines.join("\n");
};

const documentDesignTypingSymbols = new Set(["Callable", "_CadProducts"]);

const typeCheckSources = (): readonly CadSourceReference[] => [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(({ symbol }) =>
    documentDesignTypingSymbols.has(symbol)
  ),
  {
    id: "measure.corridor.type.callable",
    filename,
    symbol: "_measure_corridor_Callable",
    importName: "collections.abc.Callable",
    guard: "_MEASURE_CORRIDOR_TYPE_CHECKING",
  },
  {
    id: "measure.corridor.type.sequence",
    filename,
    symbol: "_measure_corridor_Sequence",
    importName: "collections.abc.Sequence",
    guard: "_MEASURE_CORRIDOR_TYPE_CHECKING",
  },
  {
    id: "measure.corridor.type.protocol",
    filename,
    symbol: "_measure_corridor_Protocol",
    importName: "typing.Protocol",
    guard: "_MEASURE_CORRIDOR_TYPE_CHECKING",
  },
  {
    id: "measure.corridor.type.units-manager",
    filename,
    symbol: "_MeasureCorridorUnitsManager",
    guard: "_MEASURE_CORRIDOR_TYPE_CHECKING",
  },
];

export const cadMethod: CadMethodModule = {
  operation: "measure.corridor",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots,
  conditions: ({ document }) => documentPlan(document).conditions,
  definitions: [...cadDocumentPinDefinitions, ...measureCorridorDefinitions],
  sources: [...cadDocumentPinSources, ...measureCorridorSources],
  typeCheckSources,
  buildWrapper,
};
