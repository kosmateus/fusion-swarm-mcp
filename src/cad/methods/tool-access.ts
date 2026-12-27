import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/tool-access.py";
const typeCheckingGuard = "_TOOL_ACCESS_TYPE_CHECKING";

type ToolAccessRecord = { readonly [key: string]: JsonValue };
type ObstacleKind = "point" | "box";

interface ToolAccessInput {
  readonly data: ToolAccessRecord;
  readonly obstacles: readonly {
    readonly value: ToolAccessRecord;
    readonly kind: ObstacleKind;
  }[];
  readonly samples: number;
}

const isRecord = (value: JsonValue): value is ToolAccessRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const readInput = (value: JsonValue): ToolAccessInput => {
  if (!isRecord(value))
    throw new Error("tool.access requires tool, target, and entry objects");
  const required = ["tool", "target", "entry"];
  const optional = [
    "obstacles",
    "minimumClearance",
    "samples",
    "frame",
    "schemaVersion",
  ];
  const missing = required.filter((key) => !Object.hasOwn(value, key)).sort();
  const unsupported = Object.keys(value)
    .filter((key) => !required.includes(key) && !optional.includes(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: [${missing.map((key) => `'${key}'`).join(", ")}]; unsupported inputs: [${unsupported.map((key) => `'${key}'`).join(", ")}]`
    );
  if (
    Object.hasOwn(value, "schemaVersion") &&
    (typeof value["schemaVersion"] !== "number" || value["schemaVersion"] !== 1)
  )
    throw new Error("schemaVersion 1 is required");

  const readLength = (input: JsonValue | undefined): string => {
    if (typeof input !== "string" || !input.trim())
      throw new Error(
        "Dimension expressions must be nonempty strings with units or parameter references"
      );
    return input;
  };
  const readPoint = (input: JsonValue | undefined): string[] => {
    if (!Array.isArray(input) || input.length !== 3)
      throw new Error("Point requires three length expressions");
    return input.map(readLength);
  };
  const readDirection = (input: JsonValue | undefined): number[] => {
    if (!Array.isArray(input) || input.length !== 3)
      throw new Error("Direction must be three finite unitless numbers");
    const components: number[] = [];
    for (const component of input) {
      if (typeof component !== "number" || !Number.isFinite(component))
        throw new Error("Direction must be three finite unitless numbers");
      components.push(component);
    }
    const norm = Math.hypot(...components);
    if (norm === 0 || !Number.isFinite(norm))
      throw new Error("Direction cannot be zero");
    const normalized = components.map((component) => component / norm);
    const secondNorm = Math.sqrt(
      normalized.reduce((sum, component) => sum + component * component, 0)
    );
    return normalized.map((component) => component / secondNorm);
  };

  const tool = value["tool"];
  if (
    tool === undefined ||
    !isRecord(tool) ||
    !Object.hasOwn(tool, "diameter") ||
    !Object.hasOwn(tool, "length")
  )
    throw new Error("tool requires diameter and length");
  const target = value["target"];
  if (
    target === undefined ||
    !isRecord(target) ||
    !Object.hasOwn(target, "origin") ||
    !Object.hasOwn(target, "axis")
  )
    throw new Error("target requires origin and axis");
  const entry = value["entry"];
  if (
    entry === undefined ||
    !isRecord(entry) ||
    !Object.hasOwn(entry, "origin") ||
    !Object.hasOwn(entry, "direction")
  )
    throw new Error("entry requires origin and direction");

  const data: ToolAccessRecord = {
    tool: {
      diameter: readLength(tool["diameter"]),
      length: readLength(tool["length"]),
    },
    target: {
      origin: readPoint(target["origin"]),
      axis: readDirection(target["axis"]),
      engagementDepth: Object.hasOwn(target, "engagementDepth")
        ? readLength(target["engagementDepth"])
        : "0 mm",
    },
    entry: {
      origin: readPoint(entry["origin"]),
      direction: readDirection(entry["direction"]),
    },
    minimumClearance: Object.hasOwn(value, "minimumClearance")
      ? readLength(value["minimumClearance"])
      : "0 mm",
  };

  const samplesValue = Object.hasOwn(value, "samples") ? value["samples"] : 20;
  if (
    typeof samplesValue !== "number" ||
    !Number.isInteger(samplesValue) ||
    samplesValue < 1
  )
    throw new Error("samples must be a positive integer");

  const rawObstacles = Object.hasOwn(value, "obstacles")
    ? value["obstacles"]
    : [];
  if (!Array.isArray(rawObstacles))
    throw new Error("obstacles must be an array");
  const obstacles = rawObstacles.map((obstacle) => {
    if (!isRecord(obstacle)) throw new Error("obstacles must be objects");
    const name = Object.hasOwn(obstacle, "name")
      ? { name: obstacle["name"]! }
      : {};
    if (Object.hasOwn(obstacle, "point")) {
      return {
        value: {
          ...name,
          point: readPoint(obstacle["point"]),
          radius: Object.hasOwn(obstacle, "radius")
            ? readLength(obstacle["radius"])
            : "0 mm",
        },
        kind: "point" as const,
      };
    }
    if (!Object.hasOwn(obstacle, "box"))
      throw new Error("obstacles accept point/radius or box");
    const box = obstacle["box"];
    if (
      box === undefined ||
      !isRecord(box) ||
      !Object.hasOwn(box, "min") ||
      !Object.hasOwn(box, "max")
    )
      throw new Error("box obstacle requires min and max");
    return {
      value: {
        ...name,
        box: {
          min: readPoint(box["min"]),
          max: readPoint(box["max"]),
        },
      },
      kind: "box" as const,
    };
  });

  return { data, obstacles, samples: samplesValue };
};

const documentPinPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const roots = ({ data, document }: CadMethodBuildInput): readonly string[] => {
  const input = readInput(data);
  return [
    "_tool_access_geometry",
    input.obstacles.length
      ? "_tool_access_result_obstacles"
      : "_tool_access_result_no_obstacles",
    ...documentPinPlan(document).roots,
    "_cad_document_design",
  ];
};

const conditions = ({ data, document }: CadMethodBuildInput) => {
  const input = readInput(data);
  return {
    ...documentPinPlan(document).conditions,
    toolAccessPointObstacles: input.obstacles.some(
      ({ kind }) => kind === "point"
    ),
    toolAccessBoxObstacles: input.obstacles.some(({ kind }) => kind === "box"),
  };
};

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const input = readInput(data);
  const pinLiteral = JSON.stringify(document);
  if (!pinLiteral)
    throw new Error("tool.access requires an exact document pin");
  const pinPlan = documentPinPlan(document);
  const narrowNameCID = pinPlan.conditions.documentPinNarrowNameCID;
  const documentType =
    document.version !== undefined && document.version !== null
      ? "_CadPinVersionDocument"
      : document.fileId !== undefined && document.fileId !== null
        ? "_CadPinFileIdDocument"
        : "_CadPinDocument";
  const selectionLines = pinPlan.selectionLines({
    app: narrowNameCID
      ? "app"
      : `_cad_document_cast("_CadPinApplication[${documentType}]", app)`,
    pin: narrowNameCID ? pinLiteral : "pin",
  });
  const inputLiteral = JSON.stringify(JSON.stringify(input.data));
  const obstacles = input.obstacles
    .map(
      ({ value, kind }) =>
        `(json.loads(${JSON.stringify(JSON.stringify(value))}), _tool_access_${kind}_obstacle_distance)`
    )
    .join(", ");
  const resultCall =
    input.obstacles.length === 0
      ? "_tool_access_result_no_obstacles(doc, geometry)"
      : `_tool_access_result_obstacles(doc, design.unitsManager, geometry, data, [${obstacles}], minimum, ${input.samples})`;

  return [
    "import adsk.core",
    "import json",
    "app = adsk.core.Application.get()",
    ...(narrowNameCID ? [] : [`pin: dict[str, object] = ${pinLiteral}`]),
    ...selectionLines,
    "design = _cad_document_design(doc)",
    `data = _tool_access_cast("dict[str, object]", json.loads(${inputLiteral}))`,
    "geometry = _tool_access_geometry(design.unitsManager, data)",
    'minimum = _tool_access_length(design.unitsManager, _tool_access_cast("str", data["minimumClearance"]))',
    "if minimum < 0:",
    '    raise ValueError("minimumClearance must be nonnegative")',
    `result = ${resultCall}`,
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

const definitions = [
  ...cadDocumentPinDefinitions,
  {
    symbol: "_tool_access_math",
    sourceId: "tool.access.math",
    dependencies: [],
  },
  {
    symbol: "_tool_access_re",
    sourceId: "tool.access.re",
    dependencies: [],
  },
  {
    symbol: "_tool_access_cast",
    sourceId: "tool.access.cast",
    dependencies: [],
  },
  {
    symbol: "_tool_access_length",
    sourceId: "tool.access.length",
    dependencies: [
      { symbol: "_tool_access_math" },
      { symbol: "_tool_access_re" },
      { symbol: "_tool_access_cast" },
    ],
  },
  {
    symbol: "_tool_access_point",
    sourceId: "tool.access.point",
    dependencies: [
      { symbol: "_tool_access_cast" },
      { symbol: "_tool_access_length" },
    ],
  },
  {
    symbol: "_tool_access_geometry",
    sourceId: "tool.access.geometry",
    dependencies: [
      { symbol: "_tool_access_cast" },
      { symbol: "_tool_access_length" },
      { symbol: "_tool_access_point" },
      { symbol: "_tool_access_math" },
    ],
  },
  {
    symbol: "_tool_access_point_obstacle_distance",
    sourceId: "tool.access.point-obstacle-distance",
    dependencies: [
      { symbol: "_tool_access_cast" },
      { symbol: "_tool_access_math" },
      { symbol: "_tool_access_point" },
      { symbol: "_tool_access_length" },
    ],
  },
  {
    symbol: "_tool_access_box_obstacle_distance",
    sourceId: "tool.access.box-obstacle-distance",
    dependencies: [
      { symbol: "_tool_access_cast" },
      { symbol: "_tool_access_math" },
      { symbol: "_tool_access_point" },
    ],
  },
  {
    symbol: "_tool_access_contract",
    sourceId: "tool.access.contract",
    dependencies: [],
  },
  {
    symbol: "_tool_access_result_no_obstacles",
    sourceId: "tool.access.result-no-obstacles",
    dependencies: [{ symbol: "_tool_access_contract" }],
  },
  {
    symbol: "_tool_access_result_obstacles",
    sourceId: "tool.access.result-obstacles",
    dependencies: [
      { symbol: "_tool_access_contract" },
      { symbol: "_tool_access_cast" },
      { symbol: "_tool_access_point" },
      {
        symbol: "_tool_access_point_obstacle_distance",
        when: "toolAccessPointObstacles",
      },
      {
        symbol: "_tool_access_box_obstacle_distance",
        when: "toolAccessBoxObstacles",
      },
    ],
  },
];

export const cadMethod: CadMethodModule = {
  operation: "tool.access",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots,
  conditions,
  definitions,
  sources: [
    ...cadDocumentPinSources,
    {
      id: "tool.access.math",
      filename,
      symbol: "_tool_access_math",
      importName: "math",
    },
    {
      id: "tool.access.re",
      filename,
      symbol: "_tool_access_re",
      importName: "re",
    },
    {
      id: "tool.access.cast",
      filename,
      symbol: "_tool_access_cast",
      importName: "typing.cast",
    },
    ...definitions
      .filter(
        ({ symbol }) =>
          symbol.startsWith("_tool_access_") &&
          symbol !== "_tool_access_math" &&
          symbol !== "_tool_access_re" &&
          symbol !== "_tool_access_cast"
      )
      .map(({ symbol, sourceId }) => ({
        id: sourceId,
        filename,
        symbol,
      })),
  ],
  typingSources: [
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(({ symbol }) =>
      ["Callable", "_CadProducts"].includes(symbol)
    ),
    {
      id: "tool.access.type.callable",
      filename,
      symbol: "_ToolAccessCallable",
      importName: "collections.abc.Callable",
      guard: typeCheckingGuard,
    },
    {
      id: "tool.access.type.protocol",
      filename,
      symbol: "_ToolAccessProtocol",
      importName: "typing.Protocol",
      guard: typeCheckingGuard,
    },
    {
      id: "tool.access.type.units-manager",
      filename,
      symbol: "_ToolAccessUnitsManager",
      guard: typeCheckingGuard,
    },
    {
      id: "tool.access.type.geometry",
      filename,
      symbol: "_ToolAccessGeometry",
      guard: typeCheckingGuard,
    },
    {
      id: "tool.access.type.distance",
      filename,
      symbol: "_ToolAccessDistance",
      guard: typeCheckingGuard,
    },
  ],
  buildWrapper,
};
