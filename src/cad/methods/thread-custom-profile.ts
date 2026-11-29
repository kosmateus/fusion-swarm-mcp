import type { DocumentPin, JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/thread-custom-profile.py";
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
  readonly hasMinorDiameter: boolean;
  readonly hasPitchDiameter: boolean;
  readonly hasStarts: boolean;
  readonly hasFlankAngle: boolean;
  readonly hasLength: boolean;
  readonly hasRunout: boolean;
  readonly hasClearance: boolean;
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

  const expressionFields = [
    "majorDiameter",
    "pitch",
    "minorDiameter",
    "pitchDiameter",
    "flankAngle",
    "length",
    "runout",
    "clearance",
  ] as const;
  for (const field of expressionFields) {
    if (!(field in value)) continue;
    if (typeof value[field] !== "string" || !value[field].trim())
      throw new Error(`${field} requires a nonempty expression`);
  }
  if (typeof value["majorDiameter"] !== "string")
    throw new Error("majorDiameter requires a length expression");
  if (typeof value["pitch"] !== "string")
    throw new Error("pitch requires a length expression");

  const hasMinorDiameter = "minorDiameter" in value;
  const hasPitchDiameter = "pitchDiameter" in value;
  if (hasMinorDiameter && hasPitchDiameter)
    throw new Error("supply minorDiameter or pitchDiameter, not both");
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
    hasMinorDiameter,
    hasPitchDiameter,
    hasStarts: "starts" in value,
    hasFlankAngle: "flankAngle" in value,
    hasLength: "length" in value,
    hasRunout: "runout" in value,
    hasClearance: "clearance" in value,
  };
};

const profilePinPlan = (document: DocumentPin) =>
  cadDocumentPinPlan(document, { knownPinDictionary: true });

const profileTypingSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(
    ({ id }) =>
      id === "shared.document.type.design" ||
      id === "shared.document.type.callable" ||
      id === "shared.document.type._CadProducts"
  ),
];

const pythonString = (value: string) => JSON.stringify(value);

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const plan = profileOptions(data);
  const pinPlan = profilePinPlan(document);
  const requestFields = [
    "majorDiameter",
    "pitch",
    ...(plan.hasMinorDiameter ? ["minorDiameter"] : []),
    ...(plan.hasPitchDiameter ? ["pitchDiameter"] : []),
    ...(plan.hasStarts ? ["starts"] : []),
    ...(plan.hasFlankAngle ? ["flankAngle"] : []),
    ...(plan.hasLength ? ["length"] : []),
    ...(plan.hasRunout ? ["runout"] : []),
    ...(plan.hasClearance ? ["clearance"] : []),
  ];
  const requestData: ProfileInput = {};
  for (const field of requestFields) {
    const value = plan.data[field];
    if (value !== undefined) requestData[field] = value;
  }
  const request = JSON.stringify(requestData);
  const lines = [
    "import json",
    `request = _cad_document_cast("dict[str, object]", json.loads(${pythonString(request)}))`,
    "app = adsk.core.Application.get()",
    `pin: dict[str, object] = ${JSON.stringify(document)}`,
    ...pinPlan.selectionLines({ app: "app", pin: "pin" }),
    "design = _cad_document_design(doc)",
    'major = _thread_expression(design, request["majorDiameter"], "cm") * 10.0',
    'pitch = _thread_expression(design, request["pitch"], "cm") * 10.0',
    "if major <= 0 or pitch <= 0:",
    '    raise ValueError("custom profile majorDiameter and pitch must be positive")',
  ];

  if (plan.hasMinorDiameter) {
    lines.push(
      'minor = _thread_expression(design, request["minorDiameter"], "cm") * 10.0',
      "pitch_diameter = (major + minor) / 2.0"
    );
  } else if (plan.hasPitchDiameter) {
    lines.push(
      'pitch_diameter = _thread_expression(design, request["pitchDiameter"], "cm") * 10.0',
      "minor = 2.0 * pitch_diameter - major"
    );
  } else {
    lines.push(
      "minor = major - 1.226869 * pitch",
      "pitch_diameter = major - 0.649519 * pitch"
    );
  }
  lines.push(
    "if minor <= 0 or minor >= major or not minor < pitch_diameter < major:",
    '    raise ValueError("custom profile diameters must satisfy minor < pitchDiameter < major")'
  );

  if (plan.hasStarts) {
    lines.push(
      'starts = _thread_starts(request["starts"])',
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
    lines.push(
      'flank_angle = _thread_expression(design, request["flankAngle"], "rad")'
    );
  } else {
    lines.push("flank_angle = 1.0471975511965976");
  }
  if (plan.hasLength) {
    lines.push(
      'length = {"value": _thread_expression(design, request["length"], "cm") * 10.0, "units": "mm"}'
    );
  } else {
    lines.push("length = None");
  }
  if (plan.hasRunout) {
    lines.push(
      'runout = _thread_expression(design, request["runout"], "cm") * 10.0'
    );
  } else {
    lines.push("runout = 0.0");
  }
  if (plan.hasClearance) {
    lines.push(
      'clearance = _thread_expression(design, request["clearance"], "cm") * 10.0'
    );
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
  roots: ({ data, document }) => {
    const plan = profileOptions(data);
    return [
      "_thread_expression",
      ...(plan.hasStarts ? ["_thread_starts"] : []),
      "_cad_document_design",
      ...profilePinPlan(document).roots,
      "adsk",
    ];
  },
  conditions: ({ document }) => profilePinPlan(document).conditions,
  definitions: [
    {
      symbol: "_thread_expression",
      sourceId: "thread.profile.expression",
      dependencies: ["_thread_math", "_thread_re"].map((symbol) => ({
        symbol,
      })),
    },
    {
      symbol: "_thread_starts",
      sourceId: "thread.profile.starts",
      dependencies: [{ symbol: "_thread_math" }],
    },
    {
      symbol: "_thread_math",
      sourceId: "thread.profile.math",
      dependencies: [],
    },
    { symbol: "_thread_re", sourceId: "thread.profile.re", dependencies: [] },
    { symbol: "adsk", sourceId: "thread.profile.adsk", dependencies: [] },
    ...cadDocumentPinDefinitions,
  ],
  sources: [
    {
      id: "thread.profile.expression",
      filename,
      symbol: "_thread_expression",
    },
    {
      id: "thread.profile.starts",
      filename,
      symbol: "_thread_starts",
    },
    {
      id: "thread.profile.math",
      filename,
      symbol: "_thread_math",
      importName: "math",
    },
    {
      id: "thread.profile.re",
      filename,
      symbol: "_thread_re",
      importName: "re",
    },
    {
      id: "thread.profile.adsk",
      filename,
      symbol: "adsk",
      importName: "adsk.core",
    },
    ...cadDocumentPinSources,
  ],
  typingSources: profileTypingSources,
  buildWrapper,
};
