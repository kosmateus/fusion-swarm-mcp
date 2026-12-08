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

const lengthUnitExpressions = new Set([
  "mm",
  "cm",
  "m",
  "km",
  "in",
  "inch",
  "ft",
  "foot",
  "feet",
  "yd",
  "yard",
  "mi",
  "mile",
  "um",
  "µm",
  "μm",
  "mil",
  "thou",
]);
const angleUnitExpressions = new Set(["deg", "rad", "rev"]);

const literalUnitExpression = (
  value: JsonValue
): { readonly value: number; readonly unit: string } | undefined => {
  if (typeof value !== "string") return undefined;
  const match =
    /^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*([A-Za-zµμ][A-Za-z0-9µμ]*)\s*$/.exec(
      value
    );
  if (!match) return undefined;
  const numeric = Number(match[1]);
  if (!Number.isFinite(numeric)) return undefined;
  return { value: numeric, unit: match[2]!.toLowerCase() };
};

const isLiteralUnitExpression = (value: JsonValue) => {
  const expression = literalUnitExpression(value);
  return (
    expression !== undefined &&
    (lengthUnitExpressions.has(expression.unit) ||
      angleUnitExpressions.has(expression.unit))
  );
};

const isStaticallyNonpositiveThickness = (thickness: JsonValue) => {
  const expression = literalUnitExpression(thickness);
  return (
    expression !== undefined &&
    lengthUnitExpressions.has(expression.unit) &&
    expression.value <= 0
  );
};

const dimensionExpressions = (input: SheetFormInput) => {
  const expressions: JsonValue[] = [input.thickness];
  for (const segment of input.segments) {
    if (isBend(segment)) {
      expressions.push(segment["radius"]!, segment["angle"]!);
      const allowance = segment["allowance"];
      if (allowance !== undefined && allowance !== null)
        expressions.push(allowance);
    } else {
      expressions.push(segment["length"]!);
    }
  }
  return expressions;
};

const dimensionExpressionConstants = new Set([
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

const isParameterReference = (value: JsonValue) =>
  typeof value === "string" &&
  /^[A-Za-z_][A-Za-z_0-9]*$/.test(value) &&
  !dimensionExpressionConstants.has(value);

const usesLiteralUnitExpressions = (input: SheetFormInput) =>
  dimensionExpressions(input).every(isLiteralUnitExpression);

const usesNarrowParameterExpressions = (input: SheetFormInput) => {
  const expressions = dimensionExpressions(input);
  return (
    expressions.some(isParameterReference) &&
    expressions.every(
      (expression) =>
        isLiteralUnitExpression(expression) || isParameterReference(expression)
    )
  );
};

const missingAllowanceValidationOnly = (
  segments: readonly SheetFormSegment[]
) => {
  if (segments.length !== 1 || !isBend(segments[0]!)) return false;
  const bend = segments[0]!;
  return (
    (bend["K"] === undefined || bend["K"] === null) &&
    (bend["allowance"] === undefined || bend["allowance"] === null)
  );
};

const recipeCalculator = (segment: SheetFormSegment) =>
  segment["K"] !== undefined && segment["K"] !== null
    ? "_sheet_recipe_bend_k"
    : "_sheet_recipe_bend_explicit_allowance";

const roots = ({ data, document }: CadMethodBuildInput): readonly string[] => {
  const input = readInput(data);
  const pinPlan = documentPinPlan(document);
  const common = ["_cad_document_design", ...pinPlan.roots];
  if (input.representation === "native") return common;

  const nonpositiveThickness = isStaticallyNonpositiveThickness(
    input.thickness
  );
  if (nonpositiveThickness) return common;

  const hasBends = input.segments.some(isBend);
  const literalUnits = usesLiteralUnitExpressions(input);
  const narrowParameterExpressions = usesNarrowParameterExpressions(input);
  const missingAllowance = missingAllowanceValidationOnly(input.segments);
  const roots = [
    ...(literalUnits || narrowParameterExpressions
      ? ["_sheet_recipe_math"]
      : ["_sheet_recipe_length"]),
    ...(!nonpositiveThickness &&
    !missingAllowance &&
    input.segments.some((segment) => !isBend(segment))
      ? ["_sheet_recipe_cast"]
      : []),
    ...common,
  ];
  if (hasBends && !literalUnits && !narrowParameterExpressions)
    roots.push("_sheet_recipe_angle");
  if (missingAllowance) return roots;
  if (input.segments.some((segment) => !isBend(segment)))
    roots.push("_sheet_recipe_flat_segment");
  roots.push("_sheet_recipe_vadd", "_sheet_recipe_vscale");
  if (!hasBends) return roots;

  const calculators = [
    ...new Set(
      input.segments.filter(isBend).map((segment) => recipeCalculator(segment))
    ),
  ];
  return [
    ...roots,
    "_sheet_recipe_bend_segment",
    "_sheet_recipe_degrees",
    "_sheet_recipe_vcross",
    "_sheet_recipe_vdot",
    "_sheet_recipe_vnorm",
    "_sheet_recipe_vunit",
    "_sheet_recipe_rotate",
    ...calculators,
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
  ];

  if (input.representation === "native") {
    lines.push(
      "component = design.rootComponent",
      'frame_component = {"token": component.entityToken, "kind": "Component", "name": component.name}',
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

  const nonpositiveThickness = isStaticallyNonpositiveThickness(
    input.thickness
  );
  if (nonpositiveThickness) {
    lines.push('raise ValueError("thickness must be positive")', "");
    return lines.join("\n");
  }

  const hasBends = input.segments.some(isBend);
  const literalUnits = usesLiteralUnitExpressions(input);
  const narrowParameterExpressions = usesNarrowParameterExpressions(input);
  const lengthExpressions = [
    input.thickness,
    ...input.segments.flatMap((segment) =>
      isBend(segment)
        ? [
            segment["radius"]!,
            ...(segment["allowance"] === undefined ||
            segment["allowance"] === null
              ? []
              : [segment["allowance"]]),
          ]
        : [segment["length"]!]
    ),
  ];
  const hasParameterLength = lengthExpressions.some(isParameterReference);
  const hasParameterAngle = input.segments.some(
    (segment) => isBend(segment) && isParameterReference(segment["angle"]!)
  );
  const lengthFunction = (expression: JsonValue) =>
    narrowParameterExpressions && isParameterReference(expression)
      ? "parameter_length"
      : "length";
  const angleFunction = (expression: JsonValue) =>
    narrowParameterExpressions && isParameterReference(expression)
      ? "parameter_angle"
      : "angle";
  const missingAllowance = missingAllowanceValidationOnly(input.segments);
  lines.push(
    "component = design.rootComponent",
    'frame_component = {"token": component.entityToken, "kind": "Component", "name": component.name}',
    "units_manager = design.unitsManager"
  );
  const addDimensionReader = (
    name: string,
    units: "cm" | "rad",
    parameterReference = false
  ) => {
    lines.push(
      `def ${name}(expression: ${missingAllowance ? "str" : "object"}) -> float:`,
      ...(missingAllowance
        ? []
        : ["    expression = _sheet_recipe_cast(str, expression)"]),
      `    if not units_manager.isValidExpression(expression, "${units}"):`,
      `        raise ValueError("Invalid or incompatible expression %r for units %r" % (expression, "${units}"))`
    );
    if (parameterReference)
      lines.push(
        '    if units_manager.isValidExpression(expression, "cm/cm"):',
        '        raise ValueError("Dimensionless expression cannot implicitly acquire units: " + expression)'
      );
    lines.push(
      `    value = units_manager.evaluateExpression(expression, "${units}")`,
      "    if not _sheet_recipe_math.isfinite(value):",
      '        raise ValueError("Expression evaluated to a non-finite value: " + expression)',
      "    return value"
    );
  };
  if (literalUnits || narrowParameterExpressions) {
    addDimensionReader("length", "cm");
    if (hasParameterLength) addDimensionReader("parameter_length", "cm", true);
    if (hasBends) addDimensionReader("angle", "rad");
    if (hasParameterAngle) addDimensionReader("parameter_angle", "rad", true);
  } else {
    lines.push(
      "def length(expression: object) -> float:",
      "    return _sheet_recipe_length(units_manager, expression)"
    );
    if (hasBends)
      lines.push(
        "def angle(expression: object) -> float:",
        "    return _sheet_recipe_angle(units_manager, expression)"
      );
  }
  lines.push(
    `thickness = ${lengthFunction(input.thickness)}(${pythonValue(input.thickness)})`,
    "if thickness <= 0.0:",
    '    raise ValueError("thickness must be positive")'
  );

  if (missingAllowance) {
    const bend = input.segments[0]!;
    const bendIndex = 0;
    lines.push(
      `if ${lengthFunction(bend["radius"]!)}(${pythonValue(bend["radius"]!)}) <= 0.0:`,
      `    raise ValueError("bend segment ${bendIndex} radius must be positive")`,
      `if ${angleFunction(bend["angle"]!)}(${pythonValue(bend["angle"]!)}) == 0.0:`,
      `    raise ValueError("bend segment ${bendIndex} angle must be nonzero")`
    );
    const axis = Object.hasOwn(bend, "axis") ? bend["axis"]! : "y";
    if (axis !== "x" && axis !== "y" && axis !== "z")
      lines.push(
        `raise ValueError("bend segment ${bendIndex} axis must be x, y or z")`
      );
    if (!Array.isArray(input.reliefs))
      lines.push(
        `if not isinstance(${pythonValue(input.reliefs)}, list):`,
        '    raise ValueError("reliefs must be an array")'
      );
    lines.push(
      `raise ValueError("bend segment ${bendIndex} requires exactly one of K (K-factor) or allowance; neither may be guessed")`,
      ""
    );
    return lines.join("\n");
  }

  lines.push("segments: list[dict[str, object]] = []");
  input.segments.forEach((segment, index) => {
    const parser = isBend(segment)
      ? "_sheet_recipe_bend_segment"
      : "_sheet_recipe_flat_segment";
    const args = isBend(segment)
      ? `${index}, ${pythonValue(segment)}, ${lengthFunction(segment["radius"]!)}, ${angleFunction(segment["angle"]!)}`
      : `${index}, ${pythonValue(segment)}, ${lengthFunction(segment["length"]!)}`;
    lines.push(`segments.append(${parser}(${args}))`);
  });

  if (!Array.isArray(input.reliefs))
    lines.push(
      `if not isinstance(${pythonValue(input.reliefs)}, list):`,
      '    raise ValueError("reliefs must be an array")'
    );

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

    const calculator = recipeCalculator(segment);
    const allowanceCall =
      calculator === "_sheet_recipe_bend_k"
        ? `${calculator}(thickness, ${parsed})`
        : `${calculator}(${lengthFunction(segment["allowance"]!)}, ${parsed})`;
    const axis = segment["axis"] ?? "y";
    const axisVector =
      axis === "x"
        ? "[1.0, 0.0, 0.0]"
        : axis === "z"
          ? "[0.0, 0.0, 1.0]"
          : "[0.0, 1.0, 0.0]";
    const literalAngle = literalUnitExpression(segment["angle"]!);
    const inwardAdjustment =
      literalAngle !== undefined && angleUnitExpressions.has(literalAngle.unit)
        ? literalAngle.value < 0
          ? [`inward_${index} = _sheet_recipe_vscale(inward_${index}, -1.0)`]
          : []
        : [
            `if angle_${index} < 0:`,
            `    inward_${index} = _sheet_recipe_vscale(inward_${index}, -1.0)`,
          ];
    lines.push(
      `neutral_radius_${index}, developed_length_${index} = ${allowanceCall}`,
      `angle_${index} = _sheet_recipe_cast(float, ${parsed}["angle"])`,
      `axis_${index} = ${axisVector}`,
      `inward_${index} = _sheet_recipe_vunit(_sheet_recipe_vcross(axis_${index}, formed_tangent))`,
      ...inwardAdjustment,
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
