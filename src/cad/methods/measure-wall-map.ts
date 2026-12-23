import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/measure-wall-map.py";

type InputRecord = { readonly [key: string]: JsonValue };

type WallMapMeasurement =
  | { readonly kind: "opposite"; readonly opposite: readonly JsonValue[] }
  | { readonly kind: "thickness"; readonly thickness: JsonValue }
  | { readonly kind: "bad-opposite-point" }
  | { readonly kind: "missing" };

interface WallMapSample {
  readonly index: number;
  readonly name: JsonValue | undefined;
  readonly point: readonly JsonValue[];
  readonly continuity: "solid" | "void";
  readonly measurement: WallMapMeasurement;
}

interface WallMapPlan {
  readonly method: "declared" | "native";
  readonly samples: readonly WallMapSample[];
  readonly minThickness: JsonValue;
  readonly hasMinThickness: boolean;
  readonly maxThickness: JsonValue | null;
  readonly hasMaxThickness: boolean;
  readonly terminalError?: string;
}

const isRecord = (value: JsonValue): value is InputRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const pythonString = (value: string): string => JSON.stringify(value);

const pythonReprString = (value: string): string => {
  const quote = value.includes("'") && !value.includes('"') ? '"' : "'";
  const escaped = Array.from(value, (character) => {
    const codePoint = character.codePointAt(0)!;
    if (character === "\\") return "\\\\";
    if (character === quote) return `\\${quote}`;
    if (character === "\n") return "\\n";
    if (character === "\r") return "\\r";
    if (character === "\t") return "\\t";
    if (codePoint <= 0x1f || (codePoint >= 0x7f && codePoint <= 0x9f))
      return `\\x${codePoint.toString(16).padStart(2, "0")}`;
    if (codePoint >= 0xd800 && codePoint <= 0xdfff)
      return `\\u${codePoint.toString(16).padStart(4, "0")}`;
    return character;
  }).join("");
  return `${quote}${escaped}${quote}`;
};

const pythonLiteral = (value: JsonValue | undefined): string => {
  if (value === undefined || value === null) return "None";
  if (typeof value === "string") return pythonString(value);
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number") return String(value);
  if (Array.isArray(value))
    return `[${value.map((item) => pythonLiteral(item)).join(", ")}]`;
  return `{${Object.entries(value)
    .map(
      ([key, item]) =>
        `${pythonString(key)}: ${pythonLiteral(item as JsonValue)}`
    )
    .join(", ")}}`;
};

const pythonStringList = (values: readonly string[]): string =>
  `[${values.map((value) => pythonReprString(value)).join(", ")}]`;

const readPlan = (data: JsonValue): WallMapPlan => {
  if (!isRecord(data)) throw new Error("Operation data must be an object");

  const fields = new Set([
    "schemaVersion",
    "samples",
    "minThickness",
    "maxThickness",
    "method",
    "frame",
  ]);
  const missing = Object.hasOwn(data, "samples") ? [] : ["samples"];
  const unsupported = Object.keys(data)
    .filter((key) => !fields.has(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: ${pythonStringList(missing)}; unsupported inputs: ${pythonStringList(unsupported)}`
    );

  const schemaVersion = Object.hasOwn(data, "schemaVersion")
    ? data["schemaVersion"]
    : 1;
  if (schemaVersion !== 1 && schemaVersion !== true)
    throw new Error("measure.wall-map requires schemaVersion 1");

  const samples = data["samples"];
  if (!Array.isArray(samples) || samples.length === 0)
    throw new Error("samples must be a nonempty array");

  const method = Object.hasOwn(data, "method") ? data["method"] : "declared";
  if (method === "native")
    return {
      method,
      samples: [],
      minThickness: "0 mm",
      hasMinThickness: false,
      maxThickness: null,
      hasMaxThickness: false,
    };
  if (method !== "declared")
    throw new Error("method must be declared or native");

  const plannedSamples: WallMapSample[] = [];
  let terminalError: string | undefined;
  for (const [index, rawSample] of samples.entries()) {
    if (!isRecord(rawSample) || !Object.hasOwn(rawSample, "point")) {
      terminalError = `wall sample ${index} requires a point`;
      break;
    }

    const continuity = Object.hasOwn(rawSample, "continuity")
      ? rawSample["continuity"]
      : "solid";
    if (continuity !== "solid" && continuity !== "void") {
      terminalError = `wall sample ${index} continuity must be solid or void`;
      break;
    }

    const point = rawSample["point"];
    if (!Array.isArray(point) || point.length !== 3) {
      terminalError = "Point requires three length expressions";
      break;
    }

    let measurement: WallMapMeasurement;
    if (Object.hasOwn(rawSample, "opposite")) {
      const opposite = rawSample["opposite"];
      measurement =
        Array.isArray(opposite) && opposite.length === 3
          ? { kind: "opposite", opposite }
          : { kind: "bad-opposite-point" };
    } else if (Object.hasOwn(rawSample, "thickness")) {
      measurement = {
        kind: "thickness",
        thickness: rawSample["thickness"]!,
      };
    } else {
      measurement = { kind: "missing" };
    }

    plannedSamples.push({
      index,
      name: rawSample["name"],
      point,
      continuity,
      measurement,
    });
    if (
      measurement.kind === "bad-opposite-point" ||
      measurement.kind === "missing"
    ) {
      terminalError =
        measurement.kind === "missing"
          ? `wall sample ${index} requires opposite or thickness`
          : "Point requires three length expressions";
      break;
    }
  }

  const hasMaxThickness =
    Object.hasOwn(data, "maxThickness") && data["maxThickness"] !== null;
  return {
    method,
    samples: plannedSamples,
    minThickness: Object.hasOwn(data, "minThickness")
      ? data["minThickness"]!
      : "0 mm",
    hasMinThickness: Object.hasOwn(data, "minThickness"),
    maxThickness: hasMaxThickness ? data["maxThickness"]! : null,
    hasMaxThickness,
    ...(terminalError === undefined ? {} : { terminalError }),
  };
};

const pointExpression = (values: readonly JsonValue[]): string =>
  `[${values
    .map((value) => `_wall_map_length(design, ${pythonLiteral(value)})`)
    .join(", ")}]`;

const resultEnvelope = (): string[] => [
  '    "schemaVersion": 1,',
  '    "operation": "measure.wall-map",',
  '    "documentIdentity": {"name": _cad_document_cast(str, getattr(doc, "name"))},',
  '    "units": {"length": "cm", "angle": "deg"},',
  '    "frame": {"space": "component", "component": {"kind": "component", "name": "root"}},',
  '    "associativity": "snapshot",',
  '    "warnings": [],',
  '    "method": "GM31 local analytic manufacturing evaluation",',
  '    "limitations": [',
  '        "Draft/undercut/wall-thickness are computed from declared face and wall samples; native B-Rep ray sampling is a separate gated path.",',
  '        "A positive draft alone never proves demoldability; parting lines, slides and mold flow are not solved.",',
  '        "Wall thickness behind a void is reported as void-backed, not as material thickness.",',
  '        "No mold-flow, thermal or CAE result is claimed.",',
  '        "Declared face refs are snapshots; native refs must be revalidated after any topology change.",',
  "    ],",
  '    "provenance": {"requirement": "GM31", "source": "docs/DFM.md"},',
  '    "affected": [],',
];

const nativeWrapper = (): string =>
  [
    "import json",
    'doc = _cad_document_cast(object, globals()["__swarm_document__"])',
    "result = {",
    ...resultEnvelope(),
    '    "requestedMethod": "native",',
    '    "blocked": True,',
    '    "nativeSampling": {',
    '        "available": False,',
    '        "reason": "Native B-Rep face/wall sampling is a gated availability; it is not faked. Use the analytic declared-sample method.",',
    "    },",
    '    "status": "blocked",',
    '    "success": False,',
    "}",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");

const declaredWrapper = (plan: WallMapPlan): string => {
  const body: string[] = [
    `min_thickness = _wall_map_length(design, ${pythonLiteral(plan.minThickness)})`,
    `max_thickness = ${
      plan.hasMaxThickness
        ? `_wall_map_length(design, ${pythonLiteral(plan.maxThickness)})`
        : "None"
    }`,
    ...(plan.hasMaxThickness
      ? [
          "if min_thickness < 0 or max_thickness < min_thickness:",
          '    raise ValueError("thickness limits are invalid")',
        ]
      : [
          "if min_thickness < 0:",
          '    raise ValueError("thickness limits are invalid")',
        ]),
  ];

  for (const sample of plan.samples) {
    body.push(`point_${sample.index} = ${pointExpression(sample.point)}`);

    if (sample.measurement.kind === "bad-opposite-point") {
      body.push('raise ValueError("Point requires three length expressions")');
      break;
    }
    if (sample.measurement.kind === "missing") {
      body.push(
        `raise ValueError("wall sample ${sample.index} requires opposite or thickness")`
      );
      break;
    }

    const opposite =
      sample.measurement.kind === "opposite"
        ? `opposite_${sample.index}`
        : "None";
    if (sample.measurement.kind === "opposite") {
      body.push(
        `opposite_${sample.index} = ${pointExpression(sample.measurement.opposite)}`,
        `thickness_${sample.index} = _wall_map_distance(point_${sample.index}, opposite_${sample.index})`
      );
    } else {
      body.push(
        `thickness_${sample.index} = _wall_map_length(design, ${pythonLiteral(sample.measurement.thickness)})`,
        `if thickness_${sample.index} < 0:`,
        `    raise ValueError("wall sample ${sample.index} thickness must be nonnegative")`
      );
    }

    const voidBacked = sample.continuity === "void";
    const thinWall =
      !voidBacked && plan.hasMinThickness
        ? `min_thickness > 0 and thickness_${sample.index} < min_thickness`
        : "False";
    const thickWall =
      !voidBacked && plan.hasMaxThickness
        ? `thickness_${sample.index} > max_thickness`
        : "False";
    body.push(
      `row_${sample.index} = {`,
      `    "name": ${pythonLiteral(sample.name)},`,
      `    "point": point_${sample.index},`,
      `    "opposite": ${opposite},`,
      `    "thickness": thickness_${sample.index},`,
      `    "continuity": ${pythonLiteral(sample.continuity)},`,
      `    "voidBacked": ${voidBacked ? "True" : "False"},`,
      `    "thinWall": ${thinWall},`,
      `    "thickWall": ${thickWall},`,
      "}"
    );
  }

  if (plan.terminalError !== undefined) {
    body.push(`raise ValueError(${pythonLiteral(plan.terminalError)})`);
    return [
      "import json",
      'doc = _cad_document_cast(object, globals()["__swarm_document__"])',
      "design = _cad_document_design(doc)",
      "def _measure_wall_map():",
      ...body.map((line) => `    ${line}`),
      "",
      "_measure_wall_map()",
      "",
    ].join("\n");
  }

  const rows = plan.samples.map(({ index }) => `row_${index}`);
  const solid = plan.samples
    .filter(({ continuity }) => continuity === "solid")
    .map(({ index }) => `thickness_${index}`);
  const voided = plan.samples
    .filter(({ continuity }) => continuity === "void")
    .map(({ index }) => `row_${index}`);
  const unhandled = plan.samples
    .filter(
      ({ continuity, name }) =>
        continuity === "void" && name !== undefined && pythonTruthy(name)
    )
    .map(({ name }) => pythonLiteral(name));
  const needsThinViolations =
    plan.hasMinThickness &&
    plan.samples.some(({ continuity }) => continuity === "solid");
  const needsThickViolations =
    plan.hasMaxThickness &&
    plan.samples.some(({ continuity }) => continuity === "solid");

  body.push(`rows = [${rows.join(", ")}]`);
  body.push(
    needsThinViolations
      ? 'thin = [row for row in rows if row["thinWall"]]'
      : "thin = []",
    needsThickViolations
      ? 'thick = [row for row in rows if row["thickWall"]]'
      : "thick = []",
    `voided = [${voided.join(", ")}]`,
    `uniform = ${
      solid.length === 0
        ? "False"
        : solid.length === 1
          ? "True"
          : `max([${solid.join(", ")}]) - min([${solid.join(", ")}]) < 1e-9`
    }`,
    `violations = ${
      needsThinViolations || needsThickViolations
        ? '( [dict(row, kind="thin") for row in thin] if thin else [] ) + ( [dict(row, kind="thick") for row in thick] if thick else [] )'
        : "[]"
    }`,
    "return {",
    ...resultEnvelope(),
    '    "wallMap": rows,',
    '    "minThickness": min_thickness,',
    '    "maxThickness": max_thickness,',
    '    "thinWallViolations": thin,',
    '    "thickWallViolations": thick,',
    '    "violations": violations,',
    '    "voidBackedSamples": voided,',
    '    "materialContinuityChecked": True,',
    '    "uniform": uniform,',
    `    "unhandledAreas": [${unhandled.join(", ")}],`,
    `    "accuracy": {"method": "declared", "samples": ${plan.samples.length}},`,
    '    "status": "pass",',
    '    "success": True,',
    "}"
  );

  return [
    "import json",
    'doc = _cad_document_cast(object, globals()["__swarm_document__"])',
    "design = _cad_document_design(doc)",
    "def _measure_wall_map():",
    ...body.map((line) => `    ${line}`),
    "print(json.dumps(_measure_wall_map(), allow_nan=False))",
    "",
  ].join("\n");
};

const pythonTruthy = (value: JsonValue): boolean => {
  if (value === null || value === false || value === 0 || value === "")
    return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === "object") return Object.keys(value).length > 0;
  return true;
};

const sourceDefinitions = [
  {
    symbol: "_wall_map_math",
    sourceId: "measure.wall-map.math",
    dependencies: [],
  },
  {
    symbol: "_wall_map_re",
    sourceId: "measure.wall-map.re",
    dependencies: [],
  },
  {
    symbol: "_wall_map_distance",
    sourceId: "measure.wall-map.distance",
    dependencies: [{ symbol: "_wall_map_math" }],
  },
  {
    symbol: "_wall_map_length",
    sourceId: "measure.wall-map.length",
    dependencies: [
      { symbol: "_cad_document_cast" },
      { symbol: "_cad_document_fusion" },
      { symbol: "_wall_map_math" },
      { symbol: "_wall_map_re" },
    ],
  },
] as const;

const sourceReferences = [
  {
    id: "measure.wall-map.math",
    filename,
    symbol: "_wall_map_math",
    importName: "math",
  },
  {
    id: "measure.wall-map.re",
    filename,
    symbol: "_wall_map_re",
    importName: "re",
  },
  {
    id: "measure.wall-map.distance",
    filename,
    symbol: "_wall_map_distance",
  },
  {
    id: "measure.wall-map.length",
    filename,
    symbol: "_wall_map_length",
  },
] as const;

const documentTypingSources = cadDocumentTypingSources.filter(
  ({ symbol }) =>
    symbol === "_CAD_PROTOCOL" ||
    symbol === "Callable" ||
    symbol === "_CadProducts"
);

const roots = (input: CadMethodBuildInput): readonly string[] => {
  const plan = readPlan(input.data);
  if (plan.method === "native") return ["_cad_document_cast"];
  return [
    "_cad_document_design",
    "_wall_map_length",
    ...(plan.samples.some(({ measurement }) => measurement.kind === "opposite")
      ? ["_wall_map_distance"]
      : []),
  ];
};

const buildWrapper = ({ data }: CadMethodBuildInput): string => {
  const plan = readPlan(data);
  if (plan.method === "native") return nativeWrapper();
  return declaredWrapper(plan);
};

export const cadMethod: CadMethodModule = {
  operation: "measure.wall-map",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots,
  conditions: {},
  definitions: [...cadDocumentDefinitions, ...sourceDefinitions],
  sources: [...cadDocumentSources, ...sourceReferences],
  typingSources: ({ data }) =>
    readPlan(data).method === "native" ? [] : documentTypingSources,
  buildWrapper,
};
