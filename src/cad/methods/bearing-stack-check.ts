import type { DocumentPin, JsonValue } from "../../contracts";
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

const filename = "src/cad/methods/bearing-stack-check.py";

type JsonRecord = { readonly [key: string]: JsonValue };
type FixedRing = "inner" | "outer" | "undeclared" | null;

interface BearingStackPlan {
  readonly journal: string;
  readonly seat: string;
  readonly innerBore?: string;
  readonly outerOd?: string;
  readonly shaftFit: JsonValue;
  readonly housingFit: JsonValue;
  readonly shaftClearance?: string;
  readonly housingClearance?: string;
  readonly radialInternalClearance?: string;
  readonly arrangement: "fixed-floating" | "fixed-fixed" | "floating";
  readonly fixedRing: FixedRing;
  readonly retainer: JsonValue;
  readonly axialLoad: JsonValue;
}

const isRecord = (value: JsonValue | undefined): value is JsonRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const pythonList = (values: readonly string[]): string =>
  `[${values.map((value) => `'${value.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`).join(", ")}]`;

const validateFields = (
  value: JsonRecord,
  required: readonly string[],
  optional: readonly string[]
): void => {
  const allowed = new Set([...required, ...optional]);
  const missing = required.filter((key) => !Object.hasOwn(value, key));
  const unsupported = Object.keys(value)
    .filter((key) => !allowed.has(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: ${pythonList(missing)}; unsupported inputs: ${pythonList(unsupported)}`
    );
};

const lengthExpression = (value: JsonValue): string => {
  if (typeof value !== "string" || !value.trim())
    throw new Error(
      "Dimension expressions must be nonempty strings with units or parameter references"
    );
  return value;
};

const pythonLiteral = (value: JsonValue): string => {
  if (value === null) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number" || typeof value === "string")
    return JSON.stringify(value);
  if (Array.isArray(value))
    return `[${value.map((item) => pythonLiteral(item)).join(", ")}]`;
  return `{${Object.entries(value)
    .map(([key, item]) => `${JSON.stringify(key)}: ${pythonLiteral(item)}`)
    .join(", ")}}`;
};

const pythonTruthy = (value: JsonValue | undefined): boolean => {
  if (
    value === undefined ||
    value === null ||
    value === false ||
    value === 0 ||
    value === ""
  )
    return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
};

const readInput = (data: JsonValue): BearingStackPlan => {
  if (!isRecord(data)) throw new Error("Command data must be an object");
  validateFields(
    data,
    ["schemaVersion", "frame", "rings", "journal", "seat"],
    [
      "fits",
      "shaftClearance",
      "housingClearance",
      "radialInternalClearance",
      "shoulder",
      "spacer",
      "retainer",
      "arrangement",
      "axialLoad",
    ]
  );
  if (data["schemaVersion"] !== 1 || data["frame"] !== "component")
    throw new Error(
      "bearing.stack-check requires schemaVersion:1 and frame:component"
    );

  const rings = data["rings"];
  if (!isRecord(rings)) throw new Error("rings must be an object");
  validateFields(rings, ["inner", "outer"], []);
  const inner = rings["inner"];
  const outer = rings["outer"];
  if (!isRecord(inner)) throw new Error("rings.inner must be an object");
  if (!isRecord(outer)) throw new Error("rings.outer must be an object");
  validateFields(inner, [], ["bore", "od", "width"]);
  validateFields(outer, [], ["bore", "od", "width"]);

  const fitsValue = Object.hasOwn(data, "fits") ? data["fits"] : {};
  if (!isRecord(fitsValue)) throw new Error("fits must be an object");
  validateFields(fitsValue, [], ["shaft", "housing"]);

  const shaftClearance = Object.hasOwn(data, "shaftClearance")
    ? lengthExpression(data["shaftClearance"]!)
    : undefined;
  const housingClearance = Object.hasOwn(data, "housingClearance")
    ? lengthExpression(data["housingClearance"]!)
    : undefined;
  const shaftFit = fitsValue["shaft"] ?? null;
  const housingFit = fitsValue["housing"] ?? null;
  if (shaftFit === null && shaftClearance === undefined)
    throw new Error("declare fits.shaft or shaftClearance");
  if (housingFit === null && housingClearance === undefined)
    throw new Error("declare fits.housing or housingClearance");

  const arrangementValue = Object.hasOwn(data, "arrangement")
    ? data["arrangement"]
    : "fixed-floating";
  if (
    arrangementValue !== "fixed-floating" &&
    arrangementValue !== "fixed-fixed" &&
    arrangementValue !== "floating"
  )
    throw new Error(
      "arrangement must be fixed-floating, fixed-fixed or floating"
    );

  let fixedRing: FixedRing = null;
  if (arrangementValue !== "floating") {
    const shoulderValue = Object.hasOwn(data, "shoulder")
      ? data["shoulder"]
      : {};
    if (!isRecord(shoulderValue))
      throw new Error("shoulder must be an object for a fixed arrangement");
    fixedRing = pythonTruthy(shoulderValue["inner"])
      ? "inner"
      : pythonTruthy(shoulderValue["outer"])
        ? "outer"
        : "undeclared";
  }

  return {
    journal: lengthExpression(data["journal"]!),
    seat: lengthExpression(data["seat"]!),
    ...(Object.hasOwn(inner, "bore")
      ? { innerBore: lengthExpression(inner["bore"]!) }
      : {}),
    ...(Object.hasOwn(outer, "od")
      ? { outerOd: lengthExpression(outer["od"]!) }
      : {}),
    shaftFit,
    housingFit,
    ...(shaftClearance === undefined ? {} : { shaftClearance }),
    ...(housingClearance === undefined ? {} : { housingClearance }),
    ...(Object.hasOwn(data, "radialInternalClearance")
      ? {
          radialInternalClearance: lengthExpression(
            data["radialInternalClearance"]!
          ),
        }
      : {}),
    arrangement: arrangementValue,
    fixedRing,
    retainer: data["retainer"] ?? null,
    axialLoad: data["axialLoad"] ?? null,
  };
};

const documentPlan = (document: DocumentPin) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const fixedRingSource = (fixedRing: FixedRing): string[] => {
  if (fixedRing === null)
    return [
      "fixed_ring = None",
      'axial_load_chain = "undeclared (no fixed ring)"',
    ];
  const status = fixedRing === "undeclared" ? "unknown" : "pass";
  const message =
    fixedRing === "undeclared"
      ? "no fixed ring shoulder declared"
      : "axial load chain runs through the fixed ring shoulder";
  return [
    `fixed_ring = ${pythonLiteral(fixedRing)}`,
    `checks.append({"check": "fixed-ring", "status": ${pythonLiteral(status)}, "fixedRing": fixed_ring, "message": ${pythonLiteral(message)}})`,
    'axial_load_chain = "fixed ring -> shoulder -> spacer -> retainer"',
  ];
};

const fitSource = (
  label: "shaft" | "housing",
  declaredFit: JsonValue,
  clearance: string | undefined
): string[] => {
  const prefix = label === "shaft" ? "shaft" : "housing";
  const check = `${prefix}-fit`;
  if (clearance !== undefined)
    return [
      `${prefix}_clearance = _bearing_length_mm(units_manager, ${pythonLiteral(clearance)})`,
      `fit, ${prefix}_check = _bearing_fit_from_clearance(${pythonLiteral(check)}, ${prefix}_clearance)`,
      `checks.append(${prefix}_check)`,
    ];
  return [
    `checks.append({"check": ${pythonLiteral(check)}, "status": "pass", "fit": ${pythonLiteral(declaredFit)}, "note": "fit declared by class; clearance value not given"})`,
  ];
};

const fitResultSource = (
  label: "shaft" | "housing",
  declaredFit: JsonValue,
  clearance: string | undefined
): string => {
  const prefix = label === "shaft" ? "shaft" : "housing";
  const result =
    clearance !== undefined
      ? pythonTruthy(declaredFit)
        ? pythonLiteral(declaredFit)
        : '"derived: " + fit'
      : pythonTruthy(declaredFit)
        ? pythonLiteral(declaredFit)
        : "None";
  return `${prefix}_fit_result = ${result}`;
};

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const plan = readInput(data);
  const pin = JSON.stringify(document);
  if (!pin)
    throw new Error("bearing.stack-check requires an exact document pin");
  const pinPlan = documentPlan(document);
  const lines = [
    "import adsk.core",
    "import json",
    "app = adsk.core.Application.get()",
    ...pinPlan.selectionLines({ pin }),
    "design = _cad_document_design(doc)",
    "units_manager = design.unitsManager",
    "checks: list[dict[str, object]] = []",
    `journal = _bearing_length_mm(units_manager, ${pythonLiteral(plan.journal)})`,
    "if journal <= 0:",
    '    raise ValueError("journal and seat must be positive")',
    `seat = _bearing_length_mm(units_manager, ${pythonLiteral(plan.seat)})`,
    "if seat <= 0:",
    '    raise ValueError("journal and seat must be positive")',
    plan.innerBore === undefined
      ? "inner_bore = journal"
      : `inner_bore = _bearing_length_mm(units_manager, ${pythonLiteral(plan.innerBore)})`,
    plan.outerOd === undefined
      ? "outer_od = seat"
      : `outer_od = _bearing_length_mm(units_manager, ${pythonLiteral(plan.outerOd)})`,
    ...(plan.shaftClearance !== undefined || plan.housingClearance !== undefined
      ? ["fit = ''"]
      : []),
    ...fitSource("shaft", plan.shaftFit, plan.shaftClearance),
    ...fitSource("housing", plan.housingFit, plan.housingClearance),
    fitResultSource("shaft", plan.shaftFit, plan.shaftClearance),
    fitResultSource("housing", plan.housingFit, plan.housingClearance),
    ...(plan.radialInternalClearance === undefined
      ? ["radial_internal_clearance = None"]
      : [
          `radial_clearance = _bearing_length_mm(units_manager, ${pythonLiteral(plan.radialInternalClearance)})`,
          'radial_internal_clearance = {"value": radial_clearance, "units": "mm"}',
        ]),
    ...fixedRingSource(plan.fixedRing),
    `result = _bearing_stack(doc.name, doc.creationId, journal, seat, inner_bore, outer_od, shaft_fit_result, housing_fit_result, radial_internal_clearance, ${pythonLiteral(plan.arrangement)}, fixed_ring, ${pythonLiteral(plan.retainer)}, ${pythonLiteral(plan.axialLoad)}, axial_load_chain, checks)`,
    "print(json.dumps(result, allow_nan=False))",
    "",
  ];
  return lines.join("\n");
};

const pinTypingSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(
    ({ symbol }) =>
      symbol === "_CAD_FUSION" ||
      symbol === "Callable" ||
      symbol === "_CadProducts"
  ),
];

export const cadMethod: CadMethodModule = {
  operation: "bearing.stack-check",
  resultMode: "none",
  activateDocument: false,
  roots: ({ data, document }) => {
    const plan = readInput(data);
    return [
      "_bearing_stack",
      "_bearing_length_mm",
      ...(plan.shaftClearance !== undefined ||
      plan.housingClearance !== undefined
        ? ["_bearing_fit_from_clearance"]
        : []),
      "_cad_document_design",
      ...documentPlan(document).roots,
    ];
  },
  conditions: ({ document }) => documentPlan(document).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    ...sheetRecipeDefinitions,
    {
      symbol: "_bearing_stack",
      sourceId: "bearing.stack-check.stack",
      dependencies: [],
    },
    {
      symbol: "_bearing_length_mm",
      sourceId: "bearing.stack-check.length-mm",
      dependencies: [{ symbol: "_sheet_recipe_length" }],
    },
    {
      symbol: "_bearing_fit_from_clearance",
      sourceId: "bearing.stack-check.fit-clearance",
      dependencies: [],
    },
  ],
  sources: [
    ...cadDocumentPinSources,
    ...sheetRecipeSources,
    {
      id: "bearing.stack-check.stack",
      filename,
      symbol: "_bearing_stack",
    },
    {
      id: "bearing.stack-check.length-mm",
      filename,
      symbol: "_bearing_length_mm",
    },
    {
      id: "bearing.stack-check.fit-clearance",
      filename,
      symbol: "_bearing_fit_from_clearance",
    },
  ],
  typeCheckSources: [...pinTypingSources, ...sheetRecipeTypingSources],
  buildWrapper,
};
