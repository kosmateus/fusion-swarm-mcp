import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import { cadDocumentTypingSources } from "./shared/document";

const filename = "src/cad/methods/thread-custom-profile.py";
const sharedDocumentFilename = "src/cad/methods/shared/document.py";
const allowedFields = [
  "schemaVersion",
  "frame",
  "majorDiameter",
  "minorDiameter",
  "pitchDiameter",
  "pitch",
  "starts",
  "hand",
  "flankAngle",
  "rootShape",
  "length",
  "runout",
  "clearance",
] as const;
type ProfileInput = Record<string, JsonValue>;
type ProfileOptions = {
  readonly data: ProfileInput;
  readonly staticExpressions: Partial<Record<ProfileExpressionField, number>>;
  readonly dynamicExpressions: readonly ProfileExpressionField[];
  readonly checkDiameterOrderAtRuntime: boolean;
  readonly hasMinorDiameter: boolean;
  readonly hasPitchDiameter: boolean;
  readonly hasStarts: boolean;
  readonly hasFlankAngle: boolean;
  readonly hasLength: boolean;
  readonly hasRunout: boolean;
  readonly hasClearance: boolean;
};
type ProfileExpressionField =
  | "majorDiameter"
  | "minorDiameter"
  | "pitchDiameter"
  | "pitch"
  | "flankAngle"
  | "length"
  | "runout"
  | "clearance";
type ExpressionDimension = "length" | "angle";

const expressionFields: readonly [
  ProfileExpressionField,
  ExpressionDimension,
][] = [
  ["majorDiameter", "length"],
  ["pitch", "length"],
  ["minorDiameter", "length"],
  ["pitchDiameter", "length"],
  ["flankAngle", "angle"],
  ["length", "length"],
  ["runout", "length"],
  ["clearance", "length"],
];
const expressionConstants = new Set([
  "pi",
  "PI",
  "e",
  "sin",
  "cos",
  "tan",
  "asin",
  "acos",
  "atan",
  "atan2",
  "sqrt",
  "abs",
  "min",
  "max",
  "floor",
  "ceil",
  "round",
  "exp",
  "log",
  "ln",
]);

const staticExpressionValue = (
  expression: string,
  dimension: ExpressionDimension
): number | undefined => {
  const match =
    /^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(mm|cm|rad|deg)$/.exec(
      expression.trim()
    );
  if (!match) return undefined;

  const value = Number(match[1]);
  const unit = match[2]!.toLowerCase();
  let result: number | undefined;
  if (dimension === "length" && unit === "mm") result = value;
  else if (dimension === "length" && unit === "cm") result = value * 10.0;
  else if (dimension === "angle" && unit === "rad") result = value;
  else if (dimension === "angle" && unit === "deg")
    result = (value * Math.PI) / 180.0;
  if (result === undefined) return undefined;
  if (!Number.isFinite(result))
    throw new Error(
      `Expression evaluated to a non-finite value: ${expression.trim()}`
    );
  return result;
};

const pythonNumber = (value: number) => {
  const literal = JSON.stringify(value);
  return /[.eE]/.test(literal) ? literal : `${literal}.0`;
};

const isRecord = (value: JsonValue): value is ProfileInput =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const profileOptions = (value: JsonValue): ProfileOptions => {
  if (!isRecord(value))
    throw new Error("thread.custom-profile input must be an object");

  const unsupported = Object.keys(value).filter(
    (key) => !(allowedFields as readonly string[]).includes(key)
  );
  if (unsupported.length)
    throw new Error(
      `Missing inputs: []; unsupported inputs: [${unsupported.map((key) => `'${key.replaceAll("'", "\\'")}'`).join(", ")}]`
    );
  if (value["schemaVersion"] !== 1 || value["frame"] !== "component")
    throw new Error(
      "thread.custom-profile requires schemaVersion:1 and frame:component"
    );

  const staticExpressions: Partial<Record<ProfileExpressionField, number>> = {};
  const dynamicExpressions: ProfileExpressionField[] = [];
  for (const [field, dimension] of expressionFields) {
    if (!(field in value)) continue;
    const expression = value[field];
    if (typeof expression !== "string" || !expression.trim())
      throw new Error(`${field} requires a nonempty expression`);
    const trimmed = expression.trim();
    const staticValue = staticExpressionValue(trimmed, dimension);
    if (staticValue !== undefined) {
      staticExpressions[field] = staticValue;
      continue;
    }
    const words = trimmed.match(/[A-Za-z_][A-Za-z_0-9]*/g) ?? [];
    if (!words.some((word) => !expressionConstants.has(word)))
      throw new Error(
        `Explicit units or a parameter reference are required: ${trimmed}`
      );
    dynamicExpressions.push(field);
  }
  if (typeof value["majorDiameter"] !== "string")
    throw new Error("majorDiameter requires a length expression");
  if (typeof value["pitch"] !== "string")
    throw new Error("pitch requires a length expression");

  const hasMinorDiameter = "minorDiameter" in value;
  const hasPitchDiameter = "pitchDiameter" in value;
  if (hasMinorDiameter && hasPitchDiameter)
    throw new Error("supply minorDiameter or pitchDiameter, not both");
  const major = staticExpressions["majorDiameter"];
  const pitch = staticExpressions["pitch"];
  if (major !== undefined && major <= 0)
    throw new Error("custom profile majorDiameter and pitch must be positive");
  if (pitch !== undefined && pitch <= 0)
    throw new Error("custom profile majorDiameter and pitch must be positive");
  const minor = hasMinorDiameter
    ? staticExpressions["minorDiameter"]
    : hasPitchDiameter
      ? major !== undefined && staticExpressions["pitchDiameter"] !== undefined
        ? 2.0 * staticExpressions["pitchDiameter"] - major
        : undefined
      : major !== undefined && pitch !== undefined
        ? major - 1.226869 * pitch
        : undefined;
  const pitchDiameter = hasMinorDiameter
    ? major !== undefined && minor !== undefined
      ? (major + minor) / 2.0
      : undefined
    : hasPitchDiameter
      ? staticExpressions["pitchDiameter"]
      : major !== undefined && pitch !== undefined
        ? major - 0.649519 * pitch
        : undefined;
  const checkDiameterOrderAtRuntime =
    major === undefined || minor === undefined || pitchDiameter === undefined;
  if (
    major !== undefined &&
    minor !== undefined &&
    pitchDiameter !== undefined &&
    (minor <= 0 ||
      minor >= major ||
      !(minor < pitchDiameter && pitchDiameter < major))
  )
    throw new Error(
      "custom profile diameters must satisfy minor < pitchDiameter < major"
    );
  if (
    "starts" in value &&
    (typeof value["starts"] !== "number" ||
      !Number.isFinite(value["starts"]) ||
      !Number.isInteger(value["starts"]) ||
      value["starts"] < 1)
  )
    throw new Error("starts must be a positive integer");
  if ("hand" in value && value["hand"] !== "right" && value["hand"] !== "left")
    throw new Error("hand must be right or left");
  if (
    "rootShape" in value &&
    value["rootShape"] !== "flat" &&
    value["rootShape"] !== "rounded"
  )
    throw new Error("rootShape must be flat or rounded");

  return {
    data: value,
    staticExpressions,
    dynamicExpressions,
    checkDiameterOrderAtRuntime,
    hasMinorDiameter,
    hasPitchDiameter,
    hasStarts: "starts" in value,
    hasFlankAngle: "flankAngle" in value,
    hasLength: "length" in value,
    hasRunout: "runout" in value,
    hasClearance: "clearance" in value,
  };
};

const profileTypingSources = cadDocumentTypingSources.filter(({ id }) =>
  [
    "shared.document.type.callable",
    "shared.document.type.protocol",
    "shared.document.type._CadProducts",
  ].includes(id)
);
const documentDesignDefinitions = [
  {
    symbol: "_cad_document_cast",
    sourceId: "shared.document.cast",
    dependencies: [],
  },
  {
    symbol: "_cad_document_fusion",
    sourceId: "shared.document.fusion",
    dependencies: [],
  },
  {
    symbol: "_cad_document_design",
    sourceId: "shared.document.design",
    dependencies: [
      { symbol: "_cad_document_cast" },
      { symbol: "_cad_document_fusion" },
    ],
  },
];
const documentDesignSources = [
  {
    id: "shared.document.cast",
    filename: sharedDocumentFilename,
    symbol: "_cad_document_cast",
    importName: "typing.cast",
  },
  {
    id: "shared.document.fusion",
    filename: sharedDocumentFilename,
    symbol: "_cad_document_fusion",
    importName: "adsk.fusion",
  },
  {
    id: "shared.document.design",
    filename: sharedDocumentFilename,
    symbol: "_cad_document_design",
  },
];

const pythonString = (value: string) => JSON.stringify(value);

const buildWrapper = ({ data }: CadMethodBuildInput): string => {
  const plan = profileOptions(data);
  const requestData: ProfileInput = {};
  for (const field of plan.dynamicExpressions) {
    const value = plan.data[field];
    if (typeof value === "string") requestData[field] = value.trim();
  }
  const expressionValue = (
    field: ProfileExpressionField,
    units: string,
    scale: string
  ) => {
    const value = plan.staticExpressions[field];
    if (value !== undefined) return pythonNumber(value);
    const evaluated = `_thread_expression(design, request[${pythonString(field)}], ${pythonString(units)})`;
    return scale === "1.0" ? evaluated : `${evaluated} * ${scale}`;
  };
  const lines = [
    "import json",
    'doc = _cad_document_cast(adsk.core.Document, globals()["__swarm_document__"])',
    "try:",
    "    doc.allDocumentReferences.count",
    "except AttributeError:",
    "    pass",
    "except RuntimeError as error:",
    '    if "non-top-level document" in str(error):',
    '        raise ValueError("thread.custom-profile requires a top-level document") from error',
    '    if "Failed to get temporary file" not in str(error):',
    "        raise",
    plan.dynamicExpressions.length
      ? "design = _cad_document_design(doc)"
      : "_cad_document_design(doc)",
    ...(plan.dynamicExpressions.length
      ? [
          `request = _cad_document_cast("dict[str, str]", json.loads(${pythonString(JSON.stringify(requestData))}))`,
        ]
      : []),
    `major = ${expressionValue("majorDiameter", "cm", "10.0")}`,
    `pitch = ${expressionValue("pitch", "cm", "10.0")}`,
  ];
  const nonpositiveChecks = [
    ...(plan.staticExpressions["majorDiameter"] === undefined
      ? ["major <= 0"]
      : []),
    ...(plan.staticExpressions["pitch"] === undefined ? ["pitch <= 0"] : []),
  ];
  if (nonpositiveChecks.length)
    lines.push(
      `if ${nonpositiveChecks.join(" or ")}:`,
      '    raise ValueError("custom profile majorDiameter and pitch must be positive")'
    );

  if (plan.hasMinorDiameter) {
    lines.push(
      `minor = ${expressionValue("minorDiameter", "cm", "10.0")}`,
      "pitch_diameter = (major + minor) / 2.0"
    );
  } else if (plan.hasPitchDiameter) {
    lines.push(
      `pitch_diameter = ${expressionValue("pitchDiameter", "cm", "10.0")}`,
      "minor = 2.0 * pitch_diameter - major"
    );
  } else {
    lines.push(
      "minor = major - 1.226869 * pitch",
      "pitch_diameter = major - 0.649519 * pitch"
    );
  }
  if (plan.checkDiameterOrderAtRuntime)
    lines.push(
      "if minor <= 0 or minor >= major or not minor < pitch_diameter < major:",
      '    raise ValueError("custom profile diameters must satisfy minor < pitchDiameter < major")'
    );

  if (plan.hasStarts) {
    const starts = plan.data["starts"];
    if (typeof starts !== "number")
      throw new Error("starts must be a positive integer");
    lines.push(
      `starts = ${pythonNumber(starts)}`,
      "lead = starts * pitch",
      'lead_quantity = {"value": lead, "units": "mm"}',
      'turns_quantity = {"value": 1.0 / lead, "units": "1/mm"}'
    );
  } else {
    lines.push(
      "starts = None",
      "lead_quantity = None",
      "turns_quantity = None"
    );
  }
  lines.push(
    `hand = ${pythonString(typeof plan.data["hand"] === "string" ? plan.data["hand"] : "right")}`,
    `root_shape = ${pythonString(typeof plan.data["rootShape"] === "string" ? plan.data["rootShape"] : "flat")}`
  );
  if (plan.hasFlankAngle) {
    lines.push(`flank_angle = ${expressionValue("flankAngle", "rad", "1.0")}`);
  } else {
    lines.push("flank_angle = 1.0471975511965976");
  }
  if (plan.hasLength) {
    lines.push(
      `length = {"value": ${expressionValue("length", "cm", "10.0")}, "units": "mm"}`
    );
  } else {
    lines.push("length = None");
  }
  if (plan.hasRunout) {
    lines.push(`runout = ${expressionValue("runout", "cm", "10.0")}`);
  } else {
    lines.push("runout = 0.0");
  }
  if (plan.hasClearance) {
    lines.push(`clearance = ${expressionValue("clearance", "cm", "10.0")}`);
  } else {
    lines.push("clearance = 0.0");
  }

  lines.push(
    "profile = {",
    '    "majorDiameter": {"value": major, "units": "mm"},',
    '    "minorDiameter": {"value": minor, "units": "mm"},',
    '    "pitchDiameter": {"value": pitch_diameter, "units": "mm"},',
    '    "pitch": {"value": pitch, "units": "mm"},',
    '    "starts": starts,',
    '    "lead": lead_quantity,',
    '    "hand": hand,',
    '    "depth": {"value": (major - minor) / 2.0, "units": "mm"},',
    '    "turnsPerLength": turns_quantity,',
    '    "flankAngle": {"value": flank_angle, "units": "rad"},',
    '    "rootShape": root_shape,',
    '    "length": length,',
    '    "runout": {"value": runout, "units": "mm"},',
    '    "clearance": {"value": clearance, "units": "mm"},',
    "}",
    "result = {",
    '    "schemaVersion": 1,',
    '    "operation": "thread.custom-profile",',
    `    "status": ${pythonString(plan.hasStarts ? "pass" : "unknown")},`,
    `    "success": ${plan.hasStarts ? "True" : "False"},`,
    '    "documentIdentity": {"creationId": doc.creationId, "name": doc.name},',
    '    "units": {"length": "cm", "angle": "rad"},',
    '    "frame": {"space": "component", "component": {"kind": "component", "name": "root"}},',
    '    "associativity": "recipeRegeneration",',
    '    "warnings": [],',
    '    "method": "GM13 thread catalog, custom profile, pair check and recipe extension",',
    '    "limitations": [',
    '        "Cosmetic/modeled/recipe are distinct; non-tabular threads are never texturized.",',
    '        "Custom profile is a BRep recipe, not a native tabular thread.",',
    '        "An absent starts is an unresolved ambiguity; lead remains OPEN.",',
    "    ],",
    '    "provenance": {"requirement": "GM13", "source": "docs/THREADS.md"},',
    '    "affected": [],',
    '    "profile": profile,',
    '    "representation": "recipe",',
    '    "leadDefinition": "lead = starts * pitch; turns-per-length is a separate quantity (1/lead)",',
    "}",
    "print(json.dumps(result, allow_nan=False))",
    ""
  );
  return lines.join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "thread.custom-profile",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ({ data }) => {
    const plan = profileOptions(data);
    return [
      ...(plan.dynamicExpressions.length ? ["_thread_expression"] : []),
      "_cad_document_design",
      "adsk",
    ];
  },
  conditions: {},
  definitions: [
    {
      symbol: "_thread_expression",
      sourceId: "thread.profile.expression",
      dependencies: [{ symbol: "_thread_math" }],
    },
    {
      symbol: "_thread_math",
      sourceId: "thread.profile.math",
      dependencies: [],
    },
    { symbol: "adsk", sourceId: "thread.profile.adsk", dependencies: [] },
    ...documentDesignDefinitions,
  ],
  sources: [
    {
      id: "thread.profile.expression",
      filename,
      symbol: "_thread_expression",
    },
    {
      id: "thread.profile.math",
      filename,
      symbol: "_thread_math",
      importName: "math",
    },
    {
      id: "thread.profile.adsk",
      filename,
      symbol: "adsk",
      importName: "adsk.core",
    },
    ...documentDesignSources,
  ],
  typingSources: profileTypingSources,
  buildWrapper,
};
