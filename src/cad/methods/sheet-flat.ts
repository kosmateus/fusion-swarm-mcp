import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  sheetRecipeDefinitions,
  sheetRecipeSources,
  sheetRecipeTypingSources,
} from "./shared/sheet-recipe";

const filename = "src/cad/methods/sheet-flat.py";

const sheetFlatDefinitions = [
  {
    symbol: "_sheet_flat_formed_walk",
    sourceId: "sheet.flat.formed_walk",
    dependencies: [
      { symbol: "_sheet_recipe_cast" },
      { symbol: "_sheet_recipe_rotate" },
      { symbol: "_sheet_recipe_vadd" },
      { symbol: "_sheet_recipe_vcross" },
      { symbol: "_sheet_recipe_vscale" },
      { symbol: "_sheet_recipe_vunit" },
    ],
  },
  {
    symbol: "_sheet_flat_positive_formed_walk",
    sourceId: "sheet.flat.positive_formed_walk",
    dependencies: [
      { symbol: "_sheet_recipe_cast" },
      { symbol: "_sheet_recipe_rotate" },
      { symbol: "_sheet_recipe_vadd" },
      { symbol: "_sheet_recipe_vcross" },
      { symbol: "_sheet_recipe_vscale" },
      { symbol: "_sheet_recipe_vunit" },
    ],
  },
  {
    symbol: "_sheet_flat_negative_formed_walk",
    sourceId: "sheet.flat.negative_formed_walk",
    dependencies: [
      { symbol: "_sheet_recipe_cast" },
      { symbol: "_sheet_recipe_rotate" },
      { symbol: "_sheet_recipe_vadd" },
      { symbol: "_sheet_recipe_vcross" },
      { symbol: "_sheet_recipe_vscale" },
      { symbol: "_sheet_recipe_vunit" },
    ],
  },
  {
    symbol: "_sheet_flat_signed_formed_walk",
    sourceId: "sheet.flat.signed_formed_walk",
    dependencies: [
      { symbol: "_sheet_recipe_cast" },
      { symbol: "_sheet_recipe_rotate" },
      { symbol: "_sheet_recipe_vadd" },
      { symbol: "_sheet_recipe_vcross" },
      { symbol: "_sheet_recipe_vscale" },
      { symbol: "_sheet_recipe_vunit" },
    ],
  },
  {
    symbol: "_sheet_flat_result",
    sourceId: "sheet.flat.result",
    dependencies: [],
  },
] as const;

const sheetFlatSources = [
  {
    id: "sheet.flat.formed_walk",
    filename,
    symbol: "_sheet_flat_formed_walk",
  },
  {
    id: "sheet.flat.positive_formed_walk",
    filename,
    symbol: "_sheet_flat_positive_formed_walk",
  },
  {
    id: "sheet.flat.negative_formed_walk",
    filename,
    symbol: "_sheet_flat_negative_formed_walk",
  },
  {
    id: "sheet.flat.signed_formed_walk",
    filename,
    symbol: "_sheet_flat_signed_formed_walk",
  },
  {
    id: "sheet.flat.result",
    filename,
    symbol: "_sheet_flat_result",
  },
] as const;

const supportedFields = new Set([
  "thickness",
  "segments",
  "fixedFace",
  "representation",
  "reliefs",
  "grain",
  "process",
  "frame",
  "schemaVersion",
]);

type InputRecord = { readonly [key: string]: JsonValue };

const isRecord = (value: JsonValue): value is InputRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

interface SegmentStep {
  readonly index: number;
  readonly type: "flat" | "bend";
  readonly value: InputRecord;
}

interface SheetFlatPlan {
  readonly data: InputRecord;
  readonly representation: "external" | "native";
  readonly steps: readonly SegmentStep[];
  readonly parseError?: string;
  readonly reliefsError: boolean;
}

const readInput = (value: JsonValue): SheetFlatPlan => {
  if (!isRecord(value)) throw new Error("Operation data must be an object");

  const missing = ["thickness", "segments"]
    .filter((key) => !Object.hasOwn(value, key))
    .sort();
  const unsupported = Object.keys(value)
    .filter((key) => !supportedFields.has(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: [${missing.map((key) => `'${key}'`).join(", ")}]; unsupported inputs: [${unsupported
        .map((key) => `'${key}'`)
        .join(", ")}]`
    );

  const schemaVersion = Object.hasOwn(value, "schemaVersion")
    ? value["schemaVersion"]
    : 1;
  if (schemaVersion !== 1 && schemaVersion !== true)
    throw new Error("sheet.flat requires schemaVersion 1");

  const representation = Object.hasOwn(value, "representation")
    ? value["representation"]
    : "external";
  if (representation !== "external" && representation !== "native")
    throw new Error("representation must be external or native");
  if (representation === "native")
    return { data: value, representation, steps: [], reliefsError: false };

  const rawSegments = value["segments"];
  if (!Array.isArray(rawSegments) || rawSegments.length === 0)
    return {
      data: value,
      representation,
      steps: [],
      parseError: "segments must be a nonempty array",
      reliefsError: false,
    };

  const steps: SegmentStep[] = [];
  let parseError: string | undefined;
  for (const [index, rawSegment] of rawSegments.entries()) {
    if (!isRecord(rawSegment) || !Object.hasOwn(rawSegment, "type")) {
      parseError = `segment ${index} requires a type`;
      break;
    }
    const type = rawSegment["type"];
    if (type !== "flat" && type !== "bend") {
      parseError = `segment ${index} type must be flat or bend`;
      break;
    }
    steps.push({ index, type, value: rawSegment });
  }

  return {
    data: value,
    representation,
    steps,
    ...(parseError === undefined ? {} : { parseError }),
    reliefsError:
      parseError === undefined &&
      Object.hasOwn(value, "reliefs") &&
      !Array.isArray(value["reliefs"]),
  };
};

const documentPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const allowanceRoot = (plan: SheetFlatPlan): string => {
  const bendSteps = plan.steps.filter(({ type }) => type === "bend");
  const usesK = bendSteps.some(({ value }) => {
    const k = value["K"];
    return k !== undefined && k !== null;
  });
  const usesExplicitAllowance = bendSteps.some(({ value }) => {
    const k = value["K"];
    return k === undefined || k === null;
  });
  if (usesK && usesExplicitAllowance) return "_sheet_recipe_bend_allowance";
  return usesK
    ? "_sheet_recipe_bend_k"
    : "_sheet_recipe_bend_explicit_allowance";
};

type BendDirection = -1 | 0 | 1;
type SignedBendDirection = Exclude<BendDirection, 0>;

interface FormedWalkSelection {
  readonly symbol: string;
  readonly mixedDirections?: readonly {
    readonly index: number;
    readonly direction: SignedBendDirection;
  }[];
}

const literalAngleDirection = (
  value: JsonValue | undefined
): BendDirection | undefined => {
  if (typeof value !== "string") return undefined;
  const match =
    /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s+(?:deg|rad)$/.exec(
      value.trim()
    );
  if (!match) return undefined;
  const angle = Number(match[1]);
  if (!Number.isFinite(angle)) return undefined;
  return angle > 0 ? 1 : angle < 0 ? -1 : 0;
};

const formedWalkSelection = (plan: SheetFlatPlan): FormedWalkSelection => {
  if (plan.parseError || plan.reliefsError)
    return { symbol: "_sheet_flat_formed_walk" };
  const bends = plan.steps.filter(({ type }) => type === "bend");
  if (bends.length === 0) return { symbol: "_sheet_flat_formed_walk" };
  const directions: { index: number; direction: SignedBendDirection }[] = [];
  for (const bend of bends) {
    const direction = literalAngleDirection(bend.value["angle"]);
    if (direction === undefined || direction === 0)
      return { symbol: "_sheet_flat_formed_walk" };
    directions.push({ index: bend.index, direction });
  }
  const hasPositive = directions.some(({ direction }) => direction > 0);
  const hasNegative = directions.some(({ direction }) => direction < 0);
  if (hasPositive && hasNegative)
    return {
      symbol: "_sheet_flat_signed_formed_walk",
      mixedDirections: directions,
    };
  return {
    symbol: hasPositive
      ? "_sheet_flat_positive_formed_walk"
      : "_sheet_flat_negative_formed_walk",
  };
};

const roots = ({ data, document }: CadMethodBuildInput): readonly string[] => {
  const plan = readInput(data);
  const targetRoots = documentPlan(document).roots;
  if (plan.representation === "native") return targetRoots;

  const result = [
    ...targetRoots,
    "_cad_document_design",
    "_sheet_recipe_length",
  ];
  for (const step of plan.steps) {
    result.push(
      step.type === "flat"
        ? "_sheet_recipe_flat_segment"
        : "_sheet_recipe_bend_segment"
    );
    if (step.type === "bend") result.push("_sheet_recipe_angle");
  }
  if (plan.parseError || plan.reliefsError) return result;

  if (plan.steps.some(({ type }) => type === "bend")) {
    result.push(
      "_sheet_recipe_bend_table",
      allowanceRoot(plan),
      "_sheet_recipe_flat_walk",
      formedWalkSelection(plan).symbol,
      "_sheet_flat_result"
    );
  } else {
    result.push("_sheet_flat_result");
  }
  return result;
};

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const plan = readInput(data);
  const formedWalk = formedWalkSelection(plan);
  const pin = JSON.stringify(document);
  if (!pin) throw new Error("sheet.flat requires an exact document pin");
  const selectionLines = documentPlan(document).selectionLines({
    app: "application",
    pin: "pin",
  });
  const lines = [
    "import adsk.core",
    ...(plan.representation === "external" ? ["import json"] : []),
    `pin: dict[str, object] = ${pin}`,
    "application = adsk.core.Application.get()",
    ...selectionLines,
  ];

  if (plan.representation === "native") {
    lines.push(
      'print("{\\"status\\":\\"blocked\\",\\"success\\":false,\\"representation\\":\\"native\\",\\"blocked\\":true,\\"nativeFlatPattern\\":{\\"available\\":false,\\"reason\\":\\"The public native flat-pattern API is a gated availability; it is not faked as a static solid or guessed. Use representation: external for the local recipe.\\"}}")',
      ""
    );
    return lines.join("\n");
  }

  const serializedData = JSON.stringify(plan.data);
  if (!serializedData) throw new Error("sheet.flat input must be JSON data");
  lines.push(
    `data = _sheet_recipe_cast("dict[str, object]", json.loads(${JSON.stringify(serializedData)}))`,
    "design = _cad_document_design(doc)",
    "manager = design.unitsManager",
    "thickness = _sheet_recipe_length(manager, data['thickness'])"
  );

  if (plan.steps.length > 0) {
    lines.push(
      "def length(expression: object) -> float:",
      "    return _sheet_recipe_length(manager, expression)"
    );
    if (plan.steps.some(({ type }) => type === "bend"))
      lines.push(
        "def angle(expression: object) -> float:",
        "    return _sheet_recipe_angle(manager, expression)"
      );
    lines.push("segments: list[dict[str, object]] = []");
    for (const step of plan.steps) {
      lines.push(
        step.type === "flat"
          ? `segments.append(_sheet_recipe_flat_segment(${step.index}, _sheet_recipe_cast("dict[str, object]", _sheet_recipe_cast("list[object]", data['segments'])[${step.index}]), length))`
          : `segments.append(_sheet_recipe_bend_segment(${step.index}, _sheet_recipe_cast("dict[str, object]", _sheet_recipe_cast("list[object]", data['segments'])[${step.index}]), length, angle))`
      );
      const direction = formedWalk.mixedDirections?.find(
        ({ index }) => index === step.index
      )?.direction;
      if (direction !== undefined)
        lines.push(`segments[${step.index}]["inwardSign"] = ${direction}.0`);
    }
  }

  if (plan.parseError) {
    lines.push(`raise ValueError(${JSON.stringify(plan.parseError)})`, "");
    return lines.join("\n");
  }
  lines.push(
    "if thickness <= 0:",
    '    raise ValueError("thickness must be positive")'
  );
  if (plan.reliefsError) {
    lines.push('raise ValueError("reliefs must be an array")', "");
    return lines.join("\n");
  }

  const bends = plan.steps.some(({ type }) => type === "bend");
  if (!bends) {
    let previousPosition = "0.0";
    const points = ["[0.0, 0.0, 0.0]"];
    const mappings: string[] = [];
    for (const step of plan.steps) {
      const position = `flat_position_${step.index}`;
      lines.push(
        `${position} = ${previousPosition} + _sheet_recipe_cast(float, segments[${step.index}]['length'])`
      );
      const point = `[${position}, 0.0, 0.0]`;
      points.push(point);
      mappings.push(
        `{"index": ${step.index}, "type": "flat", "position": ${point}, "developedLength": None}`
      );
      previousPosition = position;
    }
    lines.push(
      `flat_points: list[list[float]] = [${points.join(", ")}]`,
      `flat_mapping: list[dict[str, object]] = [${mappings.join(", ")}]`,
      "formed_points = [list(point) for point in flat_points]",
      "bend_table: list[dict[str, object]] = []",
      `_sheet_flat_output = _sheet_flat_result(thickness, flat_points, flat_mapping, formed_points, bend_table, ${previousPosition})`
    );
  } else {
    const axisVectorsByName: Readonly<
      Record<"x" | "y" | "z", readonly number[]>
    > = {
      x: [1, 0, 0],
      y: [0, 1, 0],
      z: [0, 0, 1],
    };
    const selectedAxes = new Set(
      plan.steps
        .filter(({ type }) => type === "bend")
        .map(({ value }) => value["axis"] ?? "y")
        .filter(
          (axis): axis is keyof typeof axisVectorsByName =>
            typeof axis === "string" && Object.hasOwn(axisVectorsByName, axis)
        )
    );
    const axisVectors = Object.fromEntries(
      [...selectedAxes].map((axis) => [axis, axisVectorsByName[axis]])
    );
    const calculator = allowanceRoot(plan);
    const calculateAllowance =
      calculator === "_sheet_recipe_bend_k"
        ? "return _sheet_recipe_bend_k(thickness, segment)"
        : calculator === "_sheet_recipe_bend_explicit_allowance"
          ? "return _sheet_recipe_bend_explicit_allowance(length, segment)"
          : "return _sheet_recipe_bend_allowance(length, thickness, segment)";
    lines.push(
      `axis_vectors: dict[str, list[float]] = ${JSON.stringify(axisVectors)}`,
      "def calculate_allowance(segment: dict[str, object]) -> tuple[float, float]:",
      `    ${calculateAllowance}`,
      "bend_table, total_developed = _sheet_recipe_bend_table(segments, calculate_allowance)",
      "developed = {_sheet_recipe_cast(int, row['index']): _sheet_recipe_cast(float, row['developedLength']) for row in bend_table}",
      "neutral_radii = {_sheet_recipe_cast(int, row['index']): _sheet_recipe_cast(float, row['neutralRadius']) for row in bend_table}",
      "flat_points, flat_mapping = _sheet_recipe_flat_walk(segments, developed)",
      `formed_points = ${formedWalk.symbol}(segments, neutral_radii, axis_vectors)`,
      "_sheet_flat_output = _sheet_flat_result(thickness, flat_points, flat_mapping, formed_points, bend_table, total_developed)"
    );
  }

  lines.push("print(json.dumps(_sheet_flat_output, allow_nan=False))", "");
  return lines.join("\n");
};

const documentDesignTypingSymbols = new Set([
  "Callable",
  "_CAD_FUSION",
  "_CadProducts",
]);

const typeCheckSources = ({ data }: CadMethodBuildInput) => {
  const plan = readInput(data);
  return [
    ...cadDocumentPinTypingSources,
    ...(plan.representation === "external"
      ? [
          ...cadDocumentTypingSources.filter(({ symbol }) =>
            documentDesignTypingSymbols.has(symbol)
          ),
          ...sheetRecipeTypingSources,
        ]
      : []),
  ];
};

export const cadMethod: CadMethodModule = {
  operation: "sheet.flat",
  resultMode: "none",
  activateDocument: false,
  roots,
  conditions: (input) => documentPlan(input.document).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    ...sheetRecipeDefinitions,
    ...sheetFlatDefinitions,
  ],
  sources: [
    ...cadDocumentPinSources,
    ...sheetRecipeSources,
    ...sheetFlatSources,
  ],
  typeCheckSources,
  buildWrapper,
};
