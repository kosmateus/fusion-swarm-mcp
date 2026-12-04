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

type SheetFormSegment = { readonly [key: string]: JsonValue };
type SheetFormInput = {
  readonly thickness: JsonValue;
  readonly segments: readonly SheetFormSegment[];
  readonly representation: "external" | "native";
  readonly reliefs: JsonValue;
};

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const pythonValue = (value: JsonValue): string => {
  if (value === null) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value))
    return `[${value.map((item) => pythonValue(item)).join(", ")}]`;
  return `{${Object.entries(value)
    .map(([key, item]) => `${JSON.stringify(key)}: ${pythonValue(item)}`)
    .join(", ")}}`;
};

const pythonStrings = (values: readonly string[]) =>
  `[${values.map((value) => `'${value.replaceAll("\\", "\\\\").replaceAll("'", "\\'")}'`).join(", ")}]`;

const readInput = (data: JsonValue): SheetFormInput => {
  if (!isRecord(data)) throw new Error("sheet.form input must be an object");

  const required = ["segments", "thickness"];
  const optional = [
    "fixedFace",
    "frame",
    "grain",
    "process",
    "reliefs",
    "representation",
    "schemaVersion",
  ];
  const missing = required.filter((key) => !Object.hasOwn(data, key));
  const supported = new Set([...required, ...optional]);
  const unsupported = Object.keys(data)
    .filter((key) => !supported.has(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: ${pythonStrings(missing)}; unsupported inputs: ${pythonStrings(unsupported)}`
    );

  if (data["schemaVersion"] !== undefined && data["schemaVersion"] !== 1)
    throw new Error("sheet.form requires schemaVersion 1");

  const representation = Object.hasOwn(data, "representation")
    ? data["representation"]
    : "external";
  if (representation !== "external" && representation !== "native")
    throw new Error("representation must be external or native");

  if (representation === "native")
    return {
      thickness: data["thickness"]!,
      segments: [],
      representation,
      reliefs: Object.hasOwn(data, "reliefs") ? data["reliefs"]! : [],
    };

  const rawSegments = data["segments"];
  if (!Array.isArray(rawSegments))
    throw new Error("segments must be a nonempty array");
  if (!rawSegments.length) throw new Error("segments must be a nonempty array");

  const segments = rawSegments.map((segment, index) => {
    if (!isRecord(segment) || typeof segment["type"] !== "string")
      throw new Error(`segment ${index} requires a type`);
    const type = segment["type"];
    if (type !== "flat" && type !== "bend")
      throw new Error(`segment ${index} type must be flat or bend`);
    if (type === "flat" && !Object.hasOwn(segment, "length"))
      throw new Error("'length'");
    if (
      type === "bend" &&
      (!Object.hasOwn(segment, "radius") || !Object.hasOwn(segment, "angle"))
    )
      throw new Error("bend segment requires radius and angle");
    return segment;
  });

  return {
    thickness: data["thickness"]!,
    segments,
    representation,
    reliefs: Object.hasOwn(data, "reliefs") ? data["reliefs"]! : [],
  };
};

const documentPinPlan = (document: DocumentPin) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const isBend = (segment: SheetFormSegment) => segment["type"] === "bend";

const isLiteralLengthExpression = (value: JsonValue) =>
  typeof value === "string" &&
  /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?\s*(?:mm|cm|km|m|um|in|ft|yd|mi|mil)$/i.test(
    value.trim()
  );

const isLiteralAngleExpression = (value: JsonValue) =>
  typeof value === "string" &&
  /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?\s*(?:deg|rad)$/i.test(
    value.trim()
  );

const usesLiteralUnitExpressions = (input: SheetFormInput) => {
  const lengthExpressions: JsonValue[] = [input.thickness];
  const angleExpressions: JsonValue[] = [];
  for (const segment of input.segments) {
    if (isBend(segment)) {
      lengthExpressions.push(segment["radius"]!);
      angleExpressions.push(segment["angle"]!);
      if (segment["allowance"] !== undefined && segment["allowance"] !== null)
        lengthExpressions.push(segment["allowance"]);
    } else {
      lengthExpressions.push(segment["length"]!);
    }
  }
  return (
    lengthExpressions.every(isLiteralLengthExpression) &&
    angleExpressions.every(isLiteralAngleExpression)
  );
};

const recipeCalculator = (segments: readonly SheetFormSegment[]) => {
  const bends = segments.filter(isBend);
  if (!bends.length) return undefined;
  const hasK = bends.some(
    (segment) => segment["K"] !== undefined && segment["K"] !== null
  );
  const hasAllowance = bends.some(
    (segment) =>
      segment["allowance"] !== undefined && segment["allowance"] !== null
  );
  if (hasK && hasAllowance) return "_sheet_recipe_bend_allowance";
  return hasK
    ? "_sheet_recipe_bend_k"
    : "_sheet_recipe_bend_explicit_allowance";
};

const missingAllowanceValidationOnly = (
  segments: readonly SheetFormSegment[]
) => {
  const bends = segments.filter(isBend);
  const bend = bends[0];
  return (
    bends.length === 1 &&
    (bend!["K"] === undefined || bend!["K"] === null) &&
    (bend!["allowance"] === undefined || bend!["allowance"] === null)
  );
};

const roots = ({ data, document }: CadMethodBuildInput): readonly string[] => {
  const input = readInput(data);
  const pinPlan = documentPinPlan(document);
  const common = ["_cad_document_design", ...pinPlan.roots];
  if (input.representation === "native") return common;

  const hasBends = input.segments.some(isBend);
  const hasFlats = input.segments.some((segment) => !isBend(segment));
  const literalUnits = usesLiteralUnitExpressions(input);
  const missingAllowance = missingAllowanceValidationOnly(input.segments);
  const roots = [
    "_sheet_recipe_cast",
    ...(literalUnits ? ["_sheet_recipe_math"] : ["_sheet_recipe_length"]),
    ...(hasFlats ? ["_sheet_recipe_flat_segment"] : []),
    ...common,
  ];
  if (!hasBends)
    return [...roots, "_sheet_recipe_vadd", "_sheet_recipe_vscale"];

  if (missingAllowance)
    return [
      ...roots,
      "_sheet_recipe_bend_segment",
      ...(literalUnits ? [] : ["_sheet_recipe_angle"]),
      recipeCalculator(input.segments)!,
    ];

  const calculator = recipeCalculator(input.segments);
  return [
    ...roots,
    "_sheet_recipe_bend_segment",
    "_sheet_recipe_degrees",
    "_sheet_recipe_vcross",
    "_sheet_recipe_vdot",
    "_sheet_recipe_vnorm",
    "_sheet_recipe_vunit",
    "_sheet_recipe_rotate",
    "_sheet_recipe_vadd",
    "_sheet_recipe_vscale",
    ...(literalUnits ? [] : ["_sheet_recipe_angle"]),
    ...(calculator ? [calculator] : []),
  ];
};

const metadataLines = () => [
  '"schemaVersion": 1,',
  '"operation": "sheet.form",',
  '"documentIdentity": None,',
  '"units": {"length": "cm", "angle": "deg"},',
  '"frame": {"space": "component", "component": frame_component},',
  '"associativity": "snapshot",',
  '"warnings": [],',
  '"method": "GM32 local external sheet-metal recipe evaluation",',
  '"limitations": ["Bend allowances are never guessed: every bend must declare a K-factor or an explicit allowance.", "This is an explicit external recipe; the public native flat-pattern API is a gated availability and is reported blocked when requested, never faked as a static solid.", "An arbitrary solid body is not unfolded as sheet metal; a folded PCB (FPC) is not sheet metal and is not unfolded here.", "Flat-pattern export (DXF/SVG) is a documented gap and is not produced."],',
  '"provenance": {"requirement": "GM32", "source": "docs/SHEET_METAL.md"},',
  '"affected": [],',
];

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const input = readInput(data);
  const pinPlan = documentPinPlan(document);
  const lines = [
    "import adsk.core",
    "import json",
    "application = adsk.core.Application.get()",
    ...pinPlan.selectionLines({
      app: "application",
      pin: pythonValue(document as unknown as JsonValue),
    }),
    "design = _cad_document_design(doc)",
    "component = design.rootComponent",
    'frame_component = {"token": component.entityToken, "kind": "Component", "name": component.name}',
  ];

  if (input.representation === "native") {
    lines.push(
      "print(json.dumps({",
      ...metadataLines().map((line) => `  ${line}`),
      '  "representation": "native",',
      '  "nativeFlatPattern": {"available": False, "reason": "The public native flat-pattern API is a gated availability; it is not faked as a static solid or guessed. Use representation: external for the local recipe."},',
      '  "blocked": True,',
      '  "status": "blocked",',
      '  "success": False',
      "}, allow_nan=False))",
      ""
    );
    return lines.join("\n");
  }

  const hasBends = input.segments.some(isBend);
  const literalUnits = usesLiteralUnitExpressions(input);
  const missingAllowance = missingAllowanceValidationOnly(input.segments);
  lines.push(
    "units_manager = design.unitsManager",
    ...(literalUnits
      ? [
          "def length(expression: object) -> float:",
          "    expression = _sheet_recipe_cast(str, expression)",
          "    expression = expression.strip()",
          '    if not units_manager.isValidExpression(expression, "cm"):',
          '        raise ValueError("Invalid or incompatible expression %r for units %r" % (expression, "cm"))',
          '    value = units_manager.evaluateExpression(expression, "cm")',
          "    if not _sheet_recipe_math.isfinite(value):",
          '        raise ValueError("Expression evaluated to a non-finite value: " + expression)',
          "    return value",
        ]
      : [
          "def length(expression: object) -> float:",
          "    return _sheet_recipe_length(units_manager, expression)",
        ]),
    `thickness = length(${pythonValue(input.thickness)})`,
    "if thickness <= 0.0:",
    '    raise ValueError("thickness must be positive")',
    "segments: list[dict[str, object]] = []"
  );
  if (hasBends && literalUnits)
    lines.push(
      "def angle(expression: object) -> float:",
      "    expression = _sheet_recipe_cast(str, expression)",
      "    expression = expression.strip()",
      '    if not units_manager.isValidExpression(expression, "rad"):',
      '        raise ValueError("Invalid or incompatible expression %r for units %r" % (expression, "rad"))',
      '    value = units_manager.evaluateExpression(expression, "rad")',
      "    if not _sheet_recipe_math.isfinite(value):",
      '        raise ValueError("Expression evaluated to a non-finite value: " + expression)',
      "    return value"
    );
  else if (hasBends)
    lines.splice(
      lines.indexOf(`thickness = length(${pythonValue(input.thickness)})`),
      0,
      "def angle(expression: object) -> float:",
      "    return _sheet_recipe_angle(units_manager, expression)"
    );

  input.segments.forEach((segment, index) => {
    const parser = isBend(segment)
      ? "_sheet_recipe_bend_segment"
      : "_sheet_recipe_flat_segment";
    const args = isBend(segment)
      ? `${index}, ${pythonValue(segment)}, length, angle`
      : `${index}, ${pythonValue(segment)}, length`;
    lines.push(`segments.append(${parser}(${args}))`);
  });

  if (!Array.isArray(input.reliefs))
    lines.push(
      `if not isinstance(${pythonValue(input.reliefs)}, list):`,
      '    raise ValueError("reliefs must be an array")'
    );

  if (missingAllowance) {
    const bendIndex = input.segments.findIndex(isBend);
    lines.push(
      `_sheet_recipe_bend_explicit_allowance(length, segments[${bendIndex}])`,
      ""
    );
    return lines.join("\n");
  }

  lines.push(
    "bend_table: list[dict[str, object]] = []",
    "total_developed_length: float = 0.0",
    "formed_position = [0.0, 0.0, 0.0]",
    "formed_tangent = [1.0, 0.0, 0.0]",
    "formed_points: list[list[float]] = [list(formed_position)]",
    "formed_mapping: list[dict[str, object]] = []",
    "flat_position = [0.0, 0.0, 0.0]",
    "flat_points: list[list[float]] = [list(flat_position)]",
    "flat_mapping: list[dict[str, object]] = []"
  );

  const calculator = recipeCalculator(input.segments);
  input.segments.forEach((segment, index) => {
    const parsed = `segments[${index}]`;
    if (!isBend(segment)) {
      lines.push(
        `segment_length_${index} = _sheet_recipe_cast(float, ${parsed}["length"])`,
        `total_developed_length += segment_length_${index}`,
        `formed_position = _sheet_recipe_vadd(formed_position, _sheet_recipe_vscale(formed_tangent, segment_length_${index}))`,
        `formed_mapping.append({"index": ${index}, "type": "flat", "position": list(formed_position), "tangent": list(formed_tangent)})`,
        "formed_points.append(list(formed_position))",
        `flat_position = _sheet_recipe_vadd(flat_position, _sheet_recipe_vscale([1.0, 0.0, 0.0], segment_length_${index}))`,
        `flat_mapping.append({"index": ${index}, "type": "flat", "position": list(flat_position), "developedLength": None})`,
        "flat_points.append(list(flat_position))"
      );
      return;
    }

    const allowanceCall =
      calculator === "_sheet_recipe_bend_k"
        ? `_sheet_recipe_bend_k(thickness, ${parsed})`
        : calculator === "_sheet_recipe_bend_explicit_allowance"
          ? `_sheet_recipe_bend_explicit_allowance(length, ${parsed})`
          : `_sheet_recipe_bend_allowance(length, thickness, ${parsed})`;
    const axis = segment["axis"] ?? "y";
    const axisVector =
      axis === "x"
        ? "[1.0, 0.0, 0.0]"
        : axis === "z"
          ? "[0.0, 0.0, 1.0]"
          : "[0.0, 1.0, 0.0]";
    lines.push(
      `neutral_radius_${index}, developed_length_${index} = ${allowanceCall}`,
      `angle_${index} = _sheet_recipe_cast(float, ${parsed}["angle"])`,
      `axis_${index} = ${axisVector}`,
      `inward_${index} = _sheet_recipe_vunit(_sheet_recipe_vcross(axis_${index}, formed_tangent))`,
      `center_${index} = _sheet_recipe_vadd(formed_position, _sheet_recipe_vscale(inward_${index}, neutral_radius_${index}))`,
      `end_radial_${index} = _sheet_recipe_rotate(_sheet_recipe_vscale(inward_${index}, -1.0), axis_${index}, angle_${index})`,
      `formed_position = _sheet_recipe_vadd(center_${index}, _sheet_recipe_vscale(end_radial_${index}, neutral_radius_${index}))`,
      `formed_tangent = _sheet_recipe_rotate(formed_tangent, axis_${index}, angle_${index})`,
      `formed_mapping.append({"index": ${index}, "type": "bend", "position": list(formed_position), "tangent": list(formed_tangent), "neutralRadius": neutral_radius_${index}, "angle": angle_${index}})`,
      "formed_points.append(list(formed_position))",
      `bend_table.append({"index": ${index}, "type": "bend", "radius": ${parsed}["radius"], "angle": angle_${index}, "angleDeg": _sheet_recipe_degrees(angle_${index}), "axis": ${parsed}["axis"], "K": ${parsed}.get("K"), "allowance": developed_length_${index}, "neutralRadius": neutral_radius_${index}, "developedLength": developed_length_${index}, "direction": "up" if angle_${index} > 0 else "down"})`,
      `total_developed_length += developed_length_${index}`,
      `flat_position = _sheet_recipe_vadd(flat_position, _sheet_recipe_vscale([1.0, 0.0, 0.0], developed_length_${index}))`,
      `flat_mapping.append({"index": ${index}, "type": "bend", "position": list(flat_position), "developedLength": developed_length_${index}})`,
      "flat_points.append(list(flat_position))"
    );
  });

  lines.push(
    "correspondence: list[dict[str, object]] = [",
    '    {"segment": formed["index"], "flatPosition": flat["position"], "formedPosition": formed["position"]}',
    "    for flat, formed in zip(flat_mapping, formed_mapping)",
    "]",
    "print(json.dumps({",
    ...metadataLines().map((line) => `  ${line}`),
    '  "representation": "external",',
    '  "thickness": thickness,',
    '  "formedCenterline": formed_points,',
    '  "formedMapping": formed_mapping,',
    '  "flatCenterline": flat_points,',
    '  "flatMapping": flat_mapping,',
    '  "bendTable": bend_table,',
    '  "totalDevelopedLength": total_developed_length,',
    '  "correspondence": correspondence,',
    '  "association": "external recipe; no native flat-pattern associativity",',
    '  "nativeFlatPattern": {"available": False, "reason": "The public native flat-pattern API is a gated availability; not faked."},',
    '  "status": "pass",',
    '  "success": True',
    "}, allow_nan=False))",
    ""
  );
  return lines.join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "sheet.form",
  resultMode: "none",
  roots,
  conditions: ({ document }) => documentPinPlan(document).conditions,
  definitions: [...cadDocumentPinDefinitions, ...sheetRecipeDefinitions],
  sources: [...cadDocumentPinSources, ...sheetRecipeSources],
  typeCheckSources: ({ data }) => {
    const input = readInput(data);
    return [
      ...cadDocumentPinTypingSources,
      ...cadDocumentTypingSources.filter(
        ({ symbol }) => symbol === "Callable" || symbol === "_CadProducts"
      ),
      ...(input.representation === "native" ? [] : sheetRecipeTypingSources),
    ];
  },
  buildWrapper,
};
