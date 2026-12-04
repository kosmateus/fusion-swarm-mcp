import type { DocumentPin, JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import { cadEntityContextTypingSources } from "./shared/entity-context";
import type { CadSourceDefinition, CadSourceReference } from "../types";

const filename = "src/cad/methods/snap-evaluate.py";

type JsonRecord = { readonly [key: string]: JsonValue };
interface SnapEvaluateInput {
  readonly length: JsonValue;
  readonly width: JsonValue;
  readonly thickness: JsonValue;
  readonly engagementDepth: JsonValue;
  readonly deflection?: JsonValue;
  readonly modulus: number;
  readonly yieldStrength?: number;
  readonly support: "cantilever" | "fixed-fixed";
}

const isRecord = (value: JsonValue): value is JsonRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const pythonStringList = (values: readonly string[]): string =>
  `[${values.map((value) => `'${value}'`).join(", ")}]`;

const isMillimetreLiteral = (value: JsonValue): value is string =>
  typeof value === "string" &&
  /^\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?\s*mm\s*$/.test(value);

const modelFields = (
  value: JsonRecord,
  required: readonly string[],
  optional: readonly string[]
): void => {
  const keys = Object.keys(value);
  const missing = required.filter((key) => !Object.hasOwn(value, key)).sort();
  const unknown = keys
    .filter((key) => !required.includes(key) && !optional.includes(key))
    .sort();
  if (missing.length || unknown.length)
    throw new Error(
      `Missing inputs: ${pythonStringList(missing)}; unsupported inputs: ${pythonStringList(unknown)}`
    );
};

const pressureValue = (value: JsonValue): number => {
  if (typeof value === "number") return value;
  if (typeof value !== "string")
    throw new Error(
      "material modulus/yield require a unit-bearing pressure quantity"
    );
  const expression = value.trim();
  if (!expression)
    throw new Error(
      "material modulus/yield require a unit-bearing pressure quantity"
    );
  const match =
    /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*([A-Za-z0-9/_^]+)$/.exec(
      expression
    );
  if (!match) throw new Error("cannot parse pressure quantity: " + expression);
  const number = match[1]!;
  const unit = match[2]!;
  const factors: Readonly<Record<string, number>> = {
    Pa: 1e-6,
    kPa: 1e-3,
    MPa: 1,
    GPa: 1e3,
    "N/mm^2": 1,
    "N/mm2": 1,
    "N/m^2": 1e-6,
    psi: 0.006894757293168,
    ksi: 6.894757293168,
  };
  const factor = factors[unit];
  if (factor === undefined)
    throw new Error("unsupported pressure unit: " + unit);
  const pressure = Number(number) * factor;
  if (!Number.isFinite(pressure))
    throw new Error("pressure quantity must be finite");
  return pressure;
};

const readInput = (data: JsonValue): SnapEvaluateInput => {
  if (!isRecord(data)) throw new Error("Command data must be an object");
  modelFields(
    data,
    ["schemaVersion", "frame", "geometry", "material", "support"],
    []
  );
  if (
    (data["schemaVersion"] !== 1 && data["schemaVersion"] !== true) ||
    data["frame"] !== "component"
  )
    throw new Error(
      "snap.evaluate requires schemaVersion:1 and frame:component"
    );

  const geometryValue = data["geometry"]!;
  const materialValue = data["material"]!;
  const supportValue = data["support"]!;
  if (
    !isRecord(geometryValue) ||
    !isRecord(materialValue) ||
    !isRecord(supportValue)
  )
    throw new Error("geometry, material and support must be objects");
  const geometry = geometryValue;
  const material = materialValue;
  const support = supportValue;

  modelFields(
    geometry,
    ["length", "width", "thickness", "engagementDepth"],
    ["angle", "deflection"]
  );
  modelFields(material, ["name", "modulus"], ["yieldStrength"]);
  modelFields(support, ["condition"], []);

  const condition = support["condition"];
  if (condition !== "cantilever" && condition !== "fixed-fixed")
    throw new Error("support.condition must be cantilever or fixed-fixed");

  return {
    length: geometry["length"]!,
    width: geometry["width"]!,
    thickness: geometry["thickness"]!,
    engagementDepth: geometry["engagementDepth"]!,
    ...(Object.hasOwn(geometry, "deflection")
      ? { deflection: geometry["deflection"]! }
      : {}),
    modulus: pressureValue(material["modulus"]!),
    ...(Object.hasOwn(material, "yieldStrength")
      ? { yieldStrength: pressureValue(material["yieldStrength"]!) }
      : {}),
    support: condition,
  };
};

const snapDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_SnapEvaluateContext",
    sourceId: "snap.evaluate.context",
    dependencies: [],
  },
  {
    symbol: "_snap_evaluate_length_literal",
    sourceId: "snap.evaluate.length-literal",
    dependencies: [{ symbol: "math" }],
  },
  {
    symbol: "_snap_evaluate_length_expression",
    sourceId: "snap.evaluate.length-expression",
    dependencies: [{ symbol: "math" }, { symbol: "re" }],
  },
  {
    symbol: "adsk",
    sourceId: "snap.evaluate.adsk.core",
    dependencies: [],
  },
  {
    symbol: "json",
    sourceId: "snap.evaluate.json",
    dependencies: [],
  },
  {
    symbol: "math",
    sourceId: "snap.evaluate.math",
    dependencies: [],
  },
  {
    symbol: "re",
    sourceId: "snap.evaluate.re",
    dependencies: [],
  },
  {
    symbol: "_snap_evaluate_metrics",
    sourceId: "snap.evaluate.metrics",
    dependencies: [],
  },
  {
    symbol: "_snap_evaluate_without_yield",
    sourceId: "snap.evaluate.without-yield",
    dependencies: [],
  },
  {
    symbol: "_snap_evaluate_with_yield",
    sourceId: "snap.evaluate.with-yield",
    dependencies: [],
  },
];

const snapSources: readonly CadSourceReference[] = [
  {
    id: "snap.evaluate.context",
    filename,
    symbol: "_SnapEvaluateContext",
    members: ["__init__", "assert_identity", "ref"],
  },
  {
    id: "snap.evaluate.length-literal",
    filename,
    symbol: "_snap_evaluate_length_literal",
  },
  {
    id: "snap.evaluate.length-expression",
    filename,
    symbol: "_snap_evaluate_length_expression",
  },
  {
    id: "snap.evaluate.adsk.core",
    filename,
    symbol: "adsk",
    importName: "adsk.core",
  },
  {
    id: "snap.evaluate.json",
    filename,
    symbol: "json",
    importName: "json",
  },
  { id: "snap.evaluate.math", filename, symbol: "math", importName: "math" },
  { id: "snap.evaluate.re", filename, symbol: "re", importName: "re" },
  {
    id: "snap.evaluate.metrics",
    filename,
    symbol: "_snap_evaluate_metrics",
  },
  {
    id: "snap.evaluate.without-yield",
    filename,
    symbol: "_snap_evaluate_without_yield",
  },
  {
    id: "snap.evaluate.with-yield",
    filename,
    symbol: "_snap_evaluate_with_yield",
  },
];

const documentPinPlan = (document: DocumentPin) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const pythonJsonValue = (
  value: JsonValue,
  type: "object" | "str" | "int | float"
): string =>
  `_cad_document_cast(${JSON.stringify(type)}, json.loads(${JSON.stringify(JSON.stringify(value))}))`;

const pythonPressureValue = (value: number): string =>
  `float(${pythonJsonValue(value, "int | float")})`;

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const input = readInput(data);
  const pin = JSON.stringify(document);
  if (!pin) throw new Error("snap.evaluate requires an exact document pin");
  const pinPlan = documentPinPlan(document);
  const lengthCall = (value: JsonValue): string => {
    const literal = isMillimetreLiteral(value);
    const helper = literal
      ? "_snap_evaluate_length_literal"
      : "_snap_evaluate_length_expression";
    return `${helper}(ctx, ${pythonJsonValue(value, literal ? "str" : "object")})`;
  };
  const beamModel =
    input.support === "cantilever"
      ? {
          stiffnessFactor: 3.0,
          strainFactor: 1.5,
          description:
            "linear-elastic small-deflection cantilever with a tip point load: deflection = P L^3 / (3 E I), I = w t^3 / 12",
        }
      : {
          stiffnessFactor: 192.0,
          strainFactor: 12.0,
          description:
            "linear-elastic small-deflection fixed-fixed beam (both ends clamped, centered transverse point load): deflection = P L^3 / (192 E I), I = w t^3 / 12",
        };
  const resultCall =
    input.yieldStrength === undefined
      ? `_snap_evaluate_without_yield(metrics, ${JSON.stringify(input.support)}, strain)`
      : `_snap_evaluate_with_yield(metrics, ${JSON.stringify(input.support)}, strain, stress, yield_strength)`;
  const metricOutputs =
    input.yieldStrength === undefined
      ? "metrics, strain, _"
      : "metrics, strain, stress";

  return [
    `pin: dict[str, object] = ${pin}`,
    "application = adsk.core.Application.get()",
    ...pinPlan.selectionLines({ app: "application" }),
    'doc = _cad_document_cast("adsk.core.Document", doc)',
    "design = _cad_document_design(doc)",
    "ctx = _SnapEvaluateContext(doc, design)",
    "ctx.assert_identity()",
    "component = ctx.ref(ctx.root)",
    `length = ${lengthCall(input.length)} * 10.0`,
    `width = ${lengthCall(input.width)} * 10.0`,
    `thickness = ${lengthCall(input.thickness)} * 10.0`,
    `engagement = ${lengthCall(input.engagementDepth)} * 10.0`,
    ...(input.deflection === undefined
      ? ["deflection = engagement"]
      : [`deflection = ${lengthCall(input.deflection)} * 10.0`]),
    "if length <= 0 or width <= 0 or thickness <= 0 or deflection < 0:",
    '    raise ValueError("snap dimensions must be positive and deflection nonnegative")',
    `modulus = ${pythonPressureValue(input.modulus)}`,
    ...(input.yieldStrength === undefined
      ? []
      : [`yield_strength = ${pythonPressureValue(input.yieldStrength)}`]),
    `${metricOutputs} = _snap_evaluate_metrics(length, width, thickness, deflection, modulus, ${beamModel.stiffnessFactor}, ${beamModel.strainFactor}, ${JSON.stringify(beamModel.description)})`,
    `result_values, status = ${resultCall}`,
    "result = {",
    '    "schemaVersion": 1,',
    '    "operation": "snap.evaluate",',
    '    "status": status,',
    '    "success": status == "pass",',
    '    "documentIdentity": {"creationId": doc.creationId, "name": doc.name},',
    '    "units": {"length": "mm", "angle": "rad", "force": "N", "torque": "N*m", "pressure": "MPa"},',
    '    "frame": {"space": "component", "component": component},',
    '    "associativity": "snapshot",',
    '    "warnings": [],',
    '    "method": "GM16 fastener/mount/bearing/shaft/retention/snap evaluation",',
    '    "limitations": ["No universal clearance, torque or fit is derived from diameter alone; use declared material/process/vendor data.", "Analytical evaluations; geometry does not certify strength, fatigue or assembly feasibility.", "Linear elastic beam estimate; explicit model scope, no fatigue-life claim.", "Material modulus/yield are declared, never defaulted."],',
    '    "provenance": {"requirement": "GM16", "source": "docs/FASTENERS.md"},',
    '    "affected": [],',
    "    **result_values,",
    "}",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "snap.evaluate",
  resultMode: "none",
  roots: (input) => {
    const values = readInput(input.data);
    const expressions = [
      values.length,
      values.width,
      values.thickness,
      values.engagementDepth,
      ...(values.deflection === undefined ? [] : [values.deflection]),
    ];
    return [
      "_SnapEvaluateContext",
      ...(expressions.some(isMillimetreLiteral)
        ? ["_snap_evaluate_length_literal"]
        : []),
      ...(expressions.some((value) => !isMillimetreLiteral(value))
        ? ["_snap_evaluate_length_expression"]
        : []),
      "_snap_evaluate_metrics",
      ...(values.yieldStrength === undefined
        ? ["_snap_evaluate_without_yield"]
        : ["_snap_evaluate_with_yield"]),
      "adsk",
      "json",
      "_cad_document_design",
      ...documentPinPlan(input.document).roots,
    ];
  },
  conditions: (input) => documentPinPlan(input.document).conditions,
  definitions: [...cadDocumentPinDefinitions, ...snapDefinitions],
  sources: [...cadDocumentPinSources, ...snapSources],
  typeCheckSources: () => [
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(({ symbol }) =>
      ["Callable", "_CadProducts"].includes(symbol)
    ),
    ...cadEntityContextTypingSources.filter(({ symbol }) =>
      [
        "JsonValue",
        "JsonObject",
        "JsonRecord",
        "Sequence",
        "Mapping",
        "TypeAlias",
      ].includes(symbol)
    ),
  ],
  buildWrapper,
};
