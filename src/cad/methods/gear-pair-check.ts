import type { JsonValue } from "../../contracts";
import type {
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/gear-pair-check.py";

interface GearPairDescriptor {
  readonly module: string;
  readonly teeth: number;
  readonly pressureAngle: string;
  readonly addendumCoefficient: number;
  readonly dedendumCoefficient: number;
  readonly profileShift: number;
  readonly backlashAllocation?: string;
  readonly toothThicknessReduction?: string;
}

interface GearPairInput {
  readonly gear1: GearPairDescriptor;
  readonly gear2: GearPairDescriptor;
  readonly external: boolean;
  readonly centerDistance?: string;
  readonly phase: number;
}

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const allowedTopLevel = new Set([
  "gear1",
  "gear2",
  "external",
  "centerDistance",
  "phase",
  "schemaVersion",
]);
const allowedGearFields = new Set([
  "module",
  "teeth",
  "pressureAngle",
  "system",
  "addendumCoefficient",
  "dedendumCoefficient",
  "profileShift",
  "backlashAllocation",
  "toothThicknessReduction",
]);

const requiredExpression = (
  record: { readonly [key: string]: JsonValue },
  key: string,
  path: string
): string => {
  const value = record[key];
  if (typeof value !== "string" || !value.trim())
    throw new Error(`${path}.${key} requires a nonempty expression`);
  return value;
};

const optionalExpression = (
  record: { readonly [key: string]: JsonValue },
  key: string,
  path: string
): string | undefined => {
  if (!Object.hasOwn(record, key)) return undefined;
  return requiredExpression(record, key, path);
};

const finiteNumber = (
  record: { readonly [key: string]: JsonValue },
  key: string,
  fallback: number,
  path: string
): number => {
  if (!Object.hasOwn(record, key)) return fallback;
  const value = record[key];
  if (typeof value !== "number" || !Number.isFinite(value))
    throw new Error(`${path}.${key} must be a finite number`);
  return value;
};

const readGear = (
  value: JsonValue,
  name: "gear1" | "gear2"
): GearPairDescriptor => {
  if (!isRecord(value)) throw new Error(`${name} must be a gear descriptor`);
  const missing = ["module", "teeth"].filter(
    (key) => !Object.hasOwn(value, key)
  );
  const unsupported = Object.keys(value)
    .filter((key) => !allowedGearFields.has(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `${name}: missing inputs: [${missing.join(", ")}]; unsupported inputs: [${unsupported.join(", ")}]`
    );

  const teeth = value["teeth"];
  if (typeof teeth !== "number" || !Number.isSafeInteger(teeth) || teeth < 1)
    throw new Error(`${name}.teeth must be a positive integer`);

  const system = Object.hasOwn(value, "system") ? value["system"] : "metric";
  if (system !== "metric" && system !== "short")
    throw new Error(`${name}.system must be metric or short`);

  const defaultCoefficients = system === "metric" ? [1.0, 1.25] : [0.8, 1.0];
  const addendumCoefficient = finiteNumber(
    value,
    "addendumCoefficient",
    defaultCoefficients[0]!,
    name
  );
  const dedendumCoefficient = finiteNumber(
    value,
    "dedendumCoefficient",
    defaultCoefficients[1]!,
    name
  );
  if (addendumCoefficient <= 0 || dedendumCoefficient <= 0)
    throw new Error(`${name} addendum/dedendum coefficients must be positive`);

  const profileShift = finiteNumber(value, "profileShift", 0, name);
  const backlashAllocation = optionalExpression(
    value,
    "backlashAllocation",
    name
  );
  const toothThicknessReduction = optionalExpression(
    value,
    "toothThicknessReduction",
    name
  );
  return {
    module: requiredExpression(value, "module", name),
    teeth,
    pressureAngle: optionalExpression(value, "pressureAngle", name) ?? "20 deg",
    addendumCoefficient,
    dedendumCoefficient,
    profileShift,
    ...(backlashAllocation === undefined ? {} : { backlashAllocation }),
    ...(toothThicknessReduction === undefined
      ? {}
      : { toothThicknessReduction }),
  };
};

const readInput = (data: JsonValue): GearPairInput => {
  if (!isRecord(data))
    throw new Error("gear.pair-check input must be an object");
  const missing = ["gear1", "gear2"].filter((key) => !Object.hasOwn(data, key));
  const unsupported = Object.keys(data)
    .filter((key) => !allowedTopLevel.has(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: [${missing.join(", ")}]; unsupported inputs: [${unsupported.join(", ")}]`
    );

  if (Object.hasOwn(data, "schemaVersion") && data["schemaVersion"] !== 1)
    throw new Error("pair-check requires schemaVersion 1");

  const external = Object.hasOwn(data, "external") ? data["external"] : true;
  if (typeof external !== "boolean")
    throw new Error("external must be boolean");

  const phase = finiteNumber(data, "phase", 0, "gear.pair-check");
  const centerDistance = optionalExpression(
    data,
    "centerDistance",
    "gear.pair-check"
  );
  return {
    gear1: readGear(data["gear1"]!, "gear1"),
    gear2: readGear(data["gear2"]!, "gear2"),
    external,
    ...(centerDistance === undefined ? {} : { centerDistance }),
    phase,
  };
};

const pythonString = (value: string): string => JSON.stringify(value);

const pythonNumber = (value: number): string => {
  const literal = String(value);
  return /[.eE]/.test(literal) ? literal : `${literal}.0`;
};

const pythonBoolean = (value: boolean): string => (value ? "True" : "False");

const pairDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_gear_pair_math",
    sourceId: "gear.pair-check.math",
    dependencies: [],
  },
  {
    symbol: "_gear_pair_re",
    sourceId: "gear.pair-check.re",
    dependencies: [],
  },
  {
    symbol: "_gear_pair_expression",
    sourceId: "gear.pair-check.expression",
    dependencies: [
      { symbol: "_gear_pair_math" },
      { symbol: "_gear_pair_re" },
      { symbol: "_cad_document_cast" },
    ],
  },
  {
    symbol: "_gear_pair_diameters",
    sourceId: "gear.pair-check.diameters",
    dependencies: [
      { symbol: "_gear_pair_expression" },
      { symbol: "_gear_pair_math" },
    ],
  },
  {
    symbol: "_gear_pair_undercut",
    sourceId: "gear.pair-check.undercut",
    dependencies: [{ symbol: "_gear_pair_math" }],
  },
  {
    symbol: "gear_pair_check",
    sourceId: "gear.pair-check.result",
    dependencies: [{ symbol: "_gear_pair_math" }],
  },
  {
    symbol: "_gear_pair_assert_identity",
    sourceId: "gear.pair-check.identity",
    dependencies: [{ symbol: "_cad_document_cast" }],
  },
];

const pairSources: readonly CadSourceReference[] = [
  {
    id: "gear.pair-check.math",
    filename,
    symbol: "_gear_pair_math",
    importName: "math",
  },
  {
    id: "gear.pair-check.re",
    filename,
    symbol: "_gear_pair_re",
    importName: "re",
  },
  {
    id: "gear.pair-check.expression",
    filename,
    symbol: "_gear_pair_expression",
  },
  {
    id: "gear.pair-check.diameters",
    filename,
    symbol: "_gear_pair_diameters",
  },
  {
    id: "gear.pair-check.undercut",
    filename,
    symbol: "_gear_pair_undercut",
  },
  {
    id: "gear.pair-check.result",
    filename,
    symbol: "gear_pair_check",
  },
  {
    id: "gear.pair-check.identity",
    filename,
    symbol: "_gear_pair_assert_identity",
  },
];

const documentTypingSources = cadDocumentTypingSources.filter(({ symbol }) =>
  ["Callable", "_CAD_PROTOCOL", "_CadProducts"].includes(symbol)
);

const dimensionsCall = (gear: GearPairDescriptor): string =>
  `_gear_pair_diameters(design, ${pythonString(gear.module)}, ${gear.teeth}, ${pythonString(gear.pressureAngle)}, ${pythonNumber(gear.addendumCoefficient)}, ${pythonNumber(gear.dedendumCoefficient)}, ${pythonNumber(gear.profileShift)})`;

const backlashSource = (input: GearPairInput): string => {
  const terms = [
    input.gear1.backlashAllocation,
    input.gear2.backlashAllocation,
    input.gear1.toothThicknessReduction,
    input.gear2.toothThicknessReduction,
  ];
  if (terms.every((term) => term === undefined)) return "backlash = 0.0";
  const values = terms.map((term) =>
    term === undefined
      ? "0.0"
      : `_gear_pair_expression(design, ${pythonString(term)}, "cm")`
  );
  return [
    `backlash = (${values[0]} + ${values[1]})`,
    `backlash += (${values[2]} + ${values[3]})`,
  ].join("\n");
};

const buildWrapper = (data: JsonValue): string => {
  const input = readInput(data);
  const gear1ModuleMismatch =
    input.gear1.module === input.gear2.module
      ? []
      : [
          "if abs(gear1['module'] - gear2['module']) > 1e-12:",
          "    raise ValueError('Pair gears must share one module; found %g and %g' % (gear1['module'], gear2['module']))",
        ];
  const nominalCenter = input.external
    ? `(gear1["teeth"] + gear2["teeth"]) / 2.0`
    : `(gear1["teeth"] - gear2["teeth"]) / 2.0`;
  const center = input.centerDistance
    ? `_gear_pair_expression(design, ${pythonString(input.centerDistance)}, "cm")`
    : "nominal_center";
  const workingCosine = input.external
    ? `(gear1["base"] + gear2["base"]) / (2.0 * center)`
    : `(gear1["base"] - gear2["base"]) / (2.0 * center)`;
  const ratio = input.external
    ? `${input.gear2.teeth} / ${input.gear1.teeth}`
    : `-${input.gear2.teeth} / ${input.gear1.teeth}`;

  return [
    "import json",
    'document = _cad_document_cast("object", globals()["__swarm_document__"])',
    "design = _cad_document_design(document)",
    'document_creation_id = _cad_document_cast("str", getattr(document, "creationId"))',
    "_gear_pair_assert_identity(document, design, document_creation_id)",
    `gear1 = ${dimensionsCall(input.gear1)}`,
    `gear2 = ${dimensionsCall(input.gear2)}`,
    ...gear1ModuleMismatch,
    `nominal_center = gear1["module"] * ${nominalCenter}`,
    `center = ${center}`,
    "if center <= 0:",
    "    raise ValueError('centerDistance must be positive')",
    `working_cosine = ${workingCosine}`,
    backlashSource(input),
    "undercut1 = _gear_pair_undercut(gear1)",
    "undercut2 = _gear_pair_undercut(gear2)",
    `result = gear_pair_check(gear1, gear2, center, nominal_center, working_cosine, ${pythonBoolean(input.external)}, ${pythonNumber(input.phase)}, backlash, ${ratio}, ${input.external ? "1" : "-1"}, undercut1, undercut2)`,
    "_gear_pair_assert_identity(document, design, document_creation_id)",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "gear.pair-check",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: [
    "_cad_document_design",
    "gear_pair_check",
    "_gear_pair_diameters",
    "_gear_pair_undercut",
    "_gear_pair_assert_identity",
  ],
  conditions: {},
  definitions: [...cadDocumentPinDefinitions, ...pairDefinitions],
  sources: [...cadDocumentPinSources, ...pairSources],
  typingSources: documentTypingSources,
  buildWrapper: ({ data }) => buildWrapper(data),
};
