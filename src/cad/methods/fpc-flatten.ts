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

const filename = "src/cad/methods/fpc-flatten.py";

const fpcFlattenDefinitions = [
  {
    symbol: "_fpc_flatten_literal_measure",
    sourceId: "fpc.flatten.literal_measure",
    dependencies: [{ symbol: "_sheet_recipe_math" }],
  },
  {
    symbol: "_fpc_flatten_contract",
    sourceId: "fpc.flatten.contract",
    dependencies: [],
  },
] as const;

const fpcFlattenSources = [
  {
    id: "fpc.flatten.literal_measure",
    filename,
    symbol: "_fpc_flatten_literal_measure",
  },
  {
    id: "fpc.flatten.contract",
    filename,
    symbol: "_fpc_flatten_contract",
  },
] as const;

const supportedFields = new Set([
  "schemaVersion",
  "chain",
  "outline",
  "stackup",
  "frame",
]);

type InputRecord = { readonly [key: string]: JsonValue };

const isRecord = (value: JsonValue): value is InputRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

interface LineStep {
  readonly type: "line";
  readonly length: string;
  readonly lengthMode: "literal" | "expression";
}

interface BendStep {
  readonly type: "bend";
  readonly radius: string;
  readonly radiusMode: "literal" | "expression";
  readonly angle: string;
  readonly angleMode: "literal" | "expression";
}

type FlattenStep = LineStep | BendStep;

interface FlattenPlan {
  readonly steps: readonly FlattenStep[];
}

const expression = (
  item: InputRecord,
  key: "length" | "radius" | "angle"
): string => {
  if (!Object.hasOwn(item, key)) throw new Error(`'${key}'`);
  const value = item[key];
  if (typeof value !== "string" || !value.trim())
    throw new Error("Expression string required");
  return value;
};

const measurementMode = (
  value: string,
  units: "length" | "angle"
): "literal" | "expression" => {
  const number = "[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?";
  const unit = units === "length" ? "(?:mm|cm|m|in)" : "(?:deg|rad)";
  return new RegExp(`^${number}\\s+${unit}$`).test(value.trim())
    ? "literal"
    : "expression";
};

const readInput = (value: JsonValue): FlattenPlan => {
  if (!isRecord(value)) throw new Error("Operation data must be an object");

  const missing = ["chain"].filter((key) => !Object.hasOwn(value, key));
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
  if (schemaVersion !== 1) throw new Error("flatten requires schemaVersion 1");

  const chain = value["chain"];
  if (!Array.isArray(chain) || chain.length === 0)
    throw new Error("chain must be a nonempty array of line/bend objects");

  const steps: FlattenStep[] = [];
  for (const itemValue of chain) {
    if (!isRecord(itemValue) || !Object.hasOwn(itemValue, "type"))
      throw new Error("chain items require a type");
    const type = itemValue["type"];
    if (type === "line") {
      const length = expression(itemValue, "length");
      steps.push({
        type,
        length,
        lengthMode: measurementMode(length, "length"),
      });
    } else if (type === "bend") {
      const radius = expression(itemValue, "radius");
      const axis = Object.hasOwn(itemValue, "axis") ? itemValue["axis"] : "y";
      if (axis !== "x" && axis !== "y" && axis !== "z")
        throw new Error("bend axis must be x, y or z");
      const angle = expression(itemValue, "angle");
      steps.push({
        type,
        radius,
        radiusMode: measurementMode(radius, "length"),
        angle,
        angleMode: measurementMode(angle, "angle"),
      });
    } else {
      throw new Error("chain item type must be line or bend");
    }
  }
  return { steps };
};

const documentPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const roots = ({ data, document }: CadMethodBuildInput): readonly string[] => {
  const plan = readInput(data);
  return [
    ...documentPlan(document).roots,
    "_cad_document_design",
    "_fpc_flatten_contract",
    ...(plan.steps.some(
      (step) =>
        (step.type === "line" && step.lengthMode === "literal") ||
        (step.type === "bend" &&
          (step.radiusMode === "literal" || step.angleMode === "literal"))
    )
      ? ["_fpc_flatten_literal_measure"]
      : []),
    ...(plan.steps.some(
      (step) =>
        (step.type === "line" && step.lengthMode === "expression") ||
        (step.type === "bend" && step.radiusMode === "expression")
    )
      ? ["_sheet_recipe_length"]
      : []),
    ...(plan.steps.some(
      (step) => step.type === "bend" && step.angleMode === "expression"
    )
      ? ["_sheet_recipe_angle"]
      : []),
  ];
};

const measurementCall = (
  expression: string,
  mode: "literal" | "expression",
  units: "cm" | "rad"
) =>
  mode === "literal"
    ? `_fpc_flatten_literal_measure(manager, ${JSON.stringify(expression)}, ${JSON.stringify(units)})`
    : `${units === "cm" ? "_sheet_recipe_length" : "_sheet_recipe_angle"}(manager, ${JSON.stringify(expression)})`;

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const plan = readInput(data);
  const pin = JSON.stringify(document);
  if (!pin) throw new Error("fpc.flatten requires an exact document pin");
  const selectionLines = documentPlan(document).selectionLines({
    app: "application",
  });
  const segmentLines = plan.steps.flatMap((step, index) =>
    step.type === "line"
      ? [
          `line_length_${index} = ${measurementCall(step.length, step.lengthMode, "cm")}`,
          `if line_length_${index} <= 0:`,
          '    raise ValueError("line length must be positive")',
        ]
      : [
          `bend_radius_${index} = ${measurementCall(step.radius, step.radiusMode, "cm")}`,
          `if bend_radius_${index} <= 0:`,
          '    raise ValueError("bend radius must be positive")',
          `bend_angle_${index} = ${measurementCall(step.angle, step.angleMode, "rad")}`,
          `bend_length_${index} = bend_radius_${index} * abs(bend_angle_${index})`,
        ]
  );
  const lineLengths = plan.steps.flatMap((step, index) =>
    step.type === "line" ? [`line_length_${index}`] : []
  );
  const bendLengths = plan.steps.flatMap((step, index) =>
    step.type === "bend" ? [`bend_length_${index}`] : []
  );
  const aggregateLines =
    lineLengths.length > 0
      ? [
          `line_length = ${lineLengths.join(" + ")}`,
          ...(bendLengths.length > 0
            ? [
                `bend_length = ${bendLengths.join(" + ")}`,
                "neutral_length = line_length + bend_length",
              ]
            : ["bend_length = 0.0", "neutral_length = line_length"]),
        ]
      : [
          `bend_length = ${bendLengths.join(" + ")}`,
          "neutral_length = bend_length",
        ];
  const pointLines = ["flat_centerline = [[0.0, 0.0, 0.0]]"];
  let previousPosition = "0.0";
  for (const [index, step] of plan.steps.entries()) {
    const length =
      step.type === "line" ? `line_length_${index}` : `bend_length_${index}`;
    const position = `flat_position_${index}`;
    pointLines.push(`${position} = ${previousPosition} + ${length}`);
    pointLines.push(`flat_centerline.append([${position}, 0.0, 0.0])`);
    previousPosition = position;
  }
  const lines = [
    "import adsk.core",
    "import json",
    `pin: dict[str, object] = ${pin}`,
    "application = adsk.core.Application.get()",
    ...selectionLines,
    "design = _cad_document_design(doc)",
    "manager = design.unitsManager",
    ...segmentLines,
    ...aggregateLines,
    ...pointLines,
    "_fpc_flatten_output = _fpc_flatten_contract(doc.name, flat_centerline, neutral_length, bend_length)",
    "print(json.dumps(_fpc_flatten_output, allow_nan=False))",
    "",
  ];
  return lines.join("\n");
};

const documentDesignTypingSymbols = new Set([
  "Callable",
  "_CAD_FUSION",
  "_CadProducts",
]);

const typeCheckSources = () => [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(({ symbol }) =>
    documentDesignTypingSymbols.has(symbol)
  ),
  ...sheetRecipeTypingSources,
];

export const cadMethod: CadMethodModule = {
  operation: "fpc.flatten",
  resultMode: "none",
  activateDocument: false,
  roots,
  conditions: (input) => documentPlan(input.document).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    ...sheetRecipeDefinitions,
    ...fpcFlattenDefinitions,
  ],
  sources: [
    ...cadDocumentPinSources,
    ...sheetRecipeSources,
    ...fpcFlattenSources,
  ],
  typeCheckSources,
  buildWrapper,
};
