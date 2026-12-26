import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  sheetRecipeDefinitions,
  sheetRecipeSources,
  sheetRecipeTypingSources,
} from "./shared/sheet-recipe";

const filename = "src/cad/methods/service-path-check.py";

type InputRecord = { readonly [key: string]: JsonValue };
type Outline = readonly (readonly [string, string])[];
type Span = readonly [string, string];

interface PathObstacle {
  readonly name: string;
  readonly outline: Outline;
  readonly span?: Span;
}

interface PathCheckPlan {
  readonly outline: Outline;
  readonly direction: readonly [number, number];
  readonly distance: string;
  readonly minimumClearance?: string;
  readonly samples: number;
  readonly obstacles: readonly PathObstacle[];
}

const isRecord = (value: JsonValue | undefined): value is InputRecord =>
  value !== null &&
  value !== undefined &&
  typeof value === "object" &&
  !Array.isArray(value);

const formatPythonList = (values: readonly string[]): string =>
  `[${values.map((value) => `'${value}'`).join(", ")}]`;

const readLengthExpression = (value: JsonValue | undefined): string => {
  if (typeof value !== "string" || !value.trim())
    throw new Error(
      "Dimension expressions must be nonempty strings with units or parameter references"
    );
  return value;
};

const readOutline = (value: JsonValue | undefined): Outline => {
  if (!Array.isArray(value) || value.length < 3)
    throw new Error("outline requires at least three [x,y] points");
  return value.map((point) => {
    if (!Array.isArray(point) || point.length < 2)
      throw new Error("outline requires at least three [x,y] points");
    return [
      readLengthExpression(point[0]),
      readLengthExpression(point[1]),
    ] as const;
  });
};

const readPlan = (data: JsonValue): PathCheckPlan => {
  if (!isRecord(data)) throw new Error("Operation data must be an object");

  const required = ["part", "direction", "distance"];
  const optional = [
    "obstacles",
    "minimumClearance",
    "samples",
    "frame",
    "schemaVersion",
  ];
  const missing = required.filter((key) => !Object.hasOwn(data, key)).sort();
  const unsupported = Object.keys(data)
    .filter((key) => !required.includes(key) && !optional.includes(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: ${formatPythonList(missing)}; unsupported inputs: ${formatPythonList(unsupported)}`
    );

  if (Object.hasOwn(data, "schemaVersion") && data["schemaVersion"] !== 1)
    throw new Error("schemaVersion 1 is required");

  const part = data["part"];
  if (!isRecord(part) || !Object.hasOwn(part, "outline"))
    throw new Error("part requires an outline");
  const outline = readOutline(part["outline"]);

  const rawDirection = data["direction"];
  if (
    !Array.isArray(rawDirection) ||
    rawDirection.length !== 2 ||
    rawDirection.some(
      (coordinate) =>
        typeof coordinate !== "number" || !Number.isFinite(coordinate)
    )
  )
    throw new Error("direction must be two finite unitless numbers");

  const directionX = rawDirection[0];
  const directionY = rawDirection[1];
  if (typeof directionX !== "number" || typeof directionY !== "number")
    throw new Error("direction must be two finite unitless numbers");
  const magnitude = Math.hypot(directionX, directionY);
  if (magnitude === 0) throw new Error("direction cannot be zero");
  const direction = [directionX / magnitude, directionY / magnitude] as const;

  const distance = readLengthExpression(data["distance"]);
  const minimumClearance = Object.hasOwn(data, "minimumClearance")
    ? readLengthExpression(data["minimumClearance"])
    : undefined;
  const rawSamples = Object.hasOwn(data, "samples") ? data["samples"] : 20;
  if (
    typeof rawSamples !== "number" ||
    !Number.isInteger(rawSamples) ||
    rawSamples < 1
  )
    throw new Error("samples must be a positive integer");

  const rawObstacles = Object.hasOwn(data, "obstacles")
    ? data["obstacles"]
    : [];
  if (!Array.isArray(rawObstacles))
    throw new Error("obstacles must be an array");
  const obstacles = rawObstacles.map((value, index): PathObstacle => {
    if (!isRecord(value) || !Object.hasOwn(value, "outline"))
      throw new Error("obstacles require an outline");
    const rawName = value["name"];
    if (
      rawName !== undefined &&
      rawName !== null &&
      rawName !== "" &&
      typeof rawName !== "string"
    )
      throw new Error("obstacle name must be a string");
    const name = rawName || `obstacle-${index}`;
    const obstacleOutline = readOutline(value["outline"]);
    if (!Object.hasOwn(value, "span"))
      return { name, outline: obstacleOutline };
    const rawSpan = value["span"];
    if (!Array.isArray(rawSpan) || rawSpan.length !== 2)
      throw new Error("obstacle span must be [start, end]");
    return {
      name,
      outline: obstacleOutline,
      span: [
        readLengthExpression(rawSpan[0]),
        readLengthExpression(rawSpan[1]),
      ],
    };
  });

  return {
    outline,
    direction,
    distance,
    ...(minimumClearance === undefined ? {} : { minimumClearance }),
    samples: rawSamples,
    obstacles,
  };
};

const lengthCall = (expression: string): string =>
  `_sheet_recipe_length(units_manager, ${JSON.stringify(expression)})`;

const outlineLiteral = (outline: Outline): string =>
  `[${outline
    .map(([x, y]) => `[${lengthCall(x)}, ${lengthCall(y)}]`)
    .join(", ")}]`;

const buildWrapper = ({ data }: CadMethodBuildInput): string => {
  const plan = readPlan(data);
  const lines = [
    'doc: object = _cad_document_cast("object", globals()["__swarm_document__"])',
    "units_manager = _cad_document_design(doc).unitsManager",
    `direction: list[float] = [${plan.direction[0]}, ${plan.direction[1]}]`,
    `outline: list[list[float]] = ${outlineLiteral(plan.outline)}`,
    `distance: float = ${lengthCall(plan.distance)}`,
    "if distance <= 0:",
    '    raise ValueError("distance must be positive")',
    `minimum_clearance: float = ${plan.minimumClearance === undefined ? "0.0" : lengthCall(plan.minimumClearance)}`,
    "if minimum_clearance < 0:",
    '    raise ValueError("minimumClearance must be nonnegative")',
    `samples: int = ${plan.samples}`,
  ];

  if (plan.obstacles.length === 0) {
    lines.push(
      "clearance_at_stations: list[float | None] = [None] * (samples + 1)",
      "blockers: set[str] = set()",
      "min_clearance: float | None = None",
      "feasible = True"
    );
  } else {
    plan.obstacles.forEach((obstacle, index) => {
      lines.push(
        `obstacle_${index}_outline: list[list[float]] = ${outlineLiteral(obstacle.outline)}`
      );
      if (obstacle.span !== undefined) {
        lines.push(
          `obstacle_${index}_span_start: float = ${lengthCall(obstacle.span[0])}`,
          `obstacle_${index}_span_end: float = ${lengthCall(obstacle.span[1])}`
        );
      }
    });

    lines.push(
      "clearance_at_stations: list[float | None] = []",
      "blockers: set[str] = set()",
      "for sample_index in range(samples + 1):",
      "    station = distance * sample_index / samples",
      "    offset_x = direction[0] * station",
      "    offset_y = direction[1] * station",
      "    moved_outline = [[point[0] + offset_x, point[1] + offset_y] for point in outline]",
      "    best_clearance: float | None = None"
    );

    let bestClearanceMayBeNone = true;
    plan.obstacles.forEach((obstacle, index) => {
      const statements = [
        `obstacle_${index}_clearance = _service_path_check_polygon_distance(moved_outline, obstacle_${index}_outline)`,
      ];
      if (index === 0 && obstacle.span === undefined) {
        statements.push(`best_clearance = obstacle_${index}_clearance`);
        bestClearanceMayBeNone = false;
      } else {
        statements.push(
          bestClearanceMayBeNone
            ? `if best_clearance is None or obstacle_${index}_clearance < best_clearance:\n    best_clearance = obstacle_${index}_clearance`
            : `if obstacle_${index}_clearance < best_clearance:\n    best_clearance = obstacle_${index}_clearance`
        );
        if (obstacle.span === undefined) bestClearanceMayBeNone = false;
      }
      statements.push(
        `if obstacle_${index}_clearance < minimum_clearance:`,
        `    blockers.add(${JSON.stringify(obstacle.name)})`
      );
      const indent = obstacle.span === undefined ? "    " : "        ";
      const body = statements.flatMap((statement) =>
        statement.split("\n").map((line) => `${indent}${line}`)
      );
      if (obstacle.span === undefined) lines.push(...body);
      else
        lines.push(
          `    if obstacle_${index}_span_start <= station <= obstacle_${index}_span_end:`,
          ...body
        );
    });

    lines.push(
      "    clearance_at_stations.append(best_clearance)",
      "min_clearance = min((clearance for clearance in clearance_at_stations if clearance is not None), default=None)",
      "feasible = (min_clearance is None or min_clearance >= minimum_clearance) and not blockers"
    );
  }

  lines.push(
    "xs = [point[0] for point in outline] + [point[0] + direction[0] * distance for point in outline]",
    "ys = [point[1] for point in outline] + [point[1] + direction[1] * distance for point in outline]",
    "print(json.dumps({",
    '    "schemaVersion": 1,',
    '    "operation": "service.path-check",',
    '    "documentIdentity": {"name": _cad_document_cast("str", getattr(doc, "name"))},',
    '    "units": {"length": "cm", "angle": "rad"},',
    '    "frame": {"space": "component", "component": {"kind": "component", "name": "root"}},',
    '    "associativity": "snapshot",',
    '    "warnings": [],',
    '    "method": "GM27 local assembly-sequence/service/tool/fixture geometry recipe",',
    '    "limitations": [',
    '        "An exploded endpoint is not a feasible insertion path; swept access is sampled along the withdrawal and reported as bounds, never a continuous proof.",',
    '        "Flexible media (wires/hoses) are never rigidized into assembly joints; they are recorded as disconnection prerequisites only.",',
    '        "A cylindrical tool envelope is a simplification, not a full fingers/grip model.",',
    "    ],",
    '    "provenance": {"requirement": "GM27", "source": "docs/ASSEMBLY_SEQUENCE.md"},',
    '    "affected": [],',
    '    "status": "pass" if feasible else "fail",',
    '    "success": feasible,',
    '    "feasible": feasible,',
    '    "blocked": not feasible,',
    '    "minClearance": min_clearance,',
    '    "clearanceAtStations": clearance_at_stations,',
    '    "blockers": sorted(blockers),',
    '    "samples": samples,',
    '    "sweptBounds": {"min": [min(xs), min(ys)], "max": [max(xs), max(ys)]},',
    '    "withdrawalDistance": distance,',
    "}, allow_nan=False))",
    ""
  );
  return lines.join("\n");
};

const methodDefinitions = [
  {
    symbol: "json",
    sourceId: "service.path-check.json",
    dependencies: [],
  },
  {
    symbol: "_service_path_check_point_in_polygon",
    sourceId: "service.path-check.point-in-polygon",
    dependencies: [],
  },
  {
    symbol: "_service_path_check_point_segment_distance",
    sourceId: "service.path-check.point-segment-distance",
    dependencies: [{ symbol: "_sheet_recipe_math" }],
  },
  {
    symbol: "_service_path_check_point_polygon_distance",
    sourceId: "service.path-check.point-polygon-distance",
    dependencies: [
      { symbol: "_service_path_check_point_in_polygon" },
      { symbol: "_service_path_check_point_segment_distance" },
    ],
  },
  {
    symbol: "_service_path_check_polygon_distance",
    sourceId: "service.path-check.polygon-distance",
    dependencies: [{ symbol: "_service_path_check_point_polygon_distance" }],
  },
] as const;

const methodSources = [
  {
    id: "service.path-check.json",
    filename,
    symbol: "json",
    importName: "json",
  },
  ...methodDefinitions
    .filter(({ symbol }) => symbol !== "json")
    .map(({ symbol, sourceId }) => ({
      id: sourceId,
      filename,
      symbol,
    })),
];

export const cadMethod: CadMethodModule = {
  operation: "service.path-check",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ({ data }) => [
    "_cad_document_design",
    "_sheet_recipe_length",
    "json",
    ...(readPlan(data).obstacles.length
      ? ["_service_path_check_polygon_distance"]
      : []),
  ],
  conditions: {},
  definitions: [
    ...cadDocumentDefinitions,
    ...sheetRecipeDefinitions,
    ...methodDefinitions,
  ],
  sources: [...cadDocumentSources, ...sheetRecipeSources, ...methodSources],
  typeCheckSources: [...cadDocumentTypingSources, ...sheetRecipeTypingSources],
  buildWrapper,
};
