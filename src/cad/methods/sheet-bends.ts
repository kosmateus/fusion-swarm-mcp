import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  sheetRecipeDefinitions,
  sheetRecipeSources,
  sheetRecipeTypingSources,
} from "./shared/sheet-recipe";

type BendCalculation = "k" | "allowance";

interface SheetBendsSegment {
  readonly index: number;
  readonly type: "flat" | "bend";
  readonly calculation?: BendCalculation;
}

interface SheetBendsPlan {
  readonly representation: "external" | "native";
  readonly segments: readonly SheetBendsSegment[];
  readonly calculators: readonly BendCalculation[];
}

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const supportedFields = [
  "thickness",
  "segments",
  "fixedFace",
  "reliefs",
  "grain",
  "process",
  "representation",
  "frame",
  "schemaVersion",
] as const;
const supportedFieldSet: ReadonlySet<string> = new Set(supportedFields);

const formatPythonList = (values: readonly string[]): string =>
  `[${values.map((value) => `'${value.replaceAll("'", "\\'")}'`).join(", ")}]`;

const readPlan = (data: JsonValue): SheetBendsPlan => {
  if (!isRecord(data)) throw new Error("Operation data must be an object");

  const missing = ["segments", "thickness"].filter(
    (key) => !Object.hasOwn(data, key)
  );
  const unsupported = Object.keys(data)
    .filter((key) => !supportedFieldSet.has(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: ${formatPythonList(missing.sort())}; unsupported inputs: ${formatPythonList(unsupported)}`
    );

  if (data["schemaVersion"] !== undefined && data["schemaVersion"] !== 1)
    throw new Error("sheet.bends requires schemaVersion 1");

  const representation =
    data["representation"] === undefined ? "external" : data["representation"];
  if (representation !== "external" && representation !== "native")
    throw new Error("representation must be external or native");
  if (representation === "native")
    return { representation, segments: [], calculators: [] };

  const rawSegments = data["segments"];
  if (!Array.isArray(rawSegments) || rawSegments.length === 0)
    throw new Error("segments must be a nonempty array");

  const segments = rawSegments.map((value, index): SheetBendsSegment => {
    if (!isRecord(value) || !Object.hasOwn(value, "type"))
      throw new Error(`segment ${index} requires a type`);
    const type = value["type"];
    if (type === "flat") return { index, type };
    if (type !== "bend") {
      throw new Error(`segment ${index} type must be flat or bend`);
    }
    return {
      index,
      type,
      calculation:
        value["K"] !== undefined && value["K"] !== null ? "k" : "allowance",
    };
  });

  if (data["reliefs"] !== undefined && !Array.isArray(data["reliefs"]))
    throw new Error("reliefs must be an array");

  return {
    representation,
    segments,
    calculators: [
      ...new Set(
        segments.flatMap((segment) =>
          segment.calculation === undefined ? [] : [segment.calculation]
        )
      ),
    ],
  };
};

const calculatorSymbol = (calculation: BendCalculation): string =>
  calculation === "k"
    ? "_sheet_recipe_bend_k"
    : "_sheet_recipe_bend_explicit_allowance";

const calculationCall = (
  calculation: BendCalculation,
  index: number
): string =>
  calculation === "k"
    ? `_sheet_recipe_bend_k(thickness, segments[${index}])`
    : `_sheet_recipe_bend_explicit_allowance(length, segments[${index}])`;

const buildWrapper = ({ data }: CadMethodBuildInput): string => {
  const plan = readPlan(data);
  if (plan.representation === "native") {
    const result = JSON.stringify({
      status: "blocked",
      success: false,
      representation: "native",
      blocked: true,
      nativeFlatPattern: {
        available: false,
        reason:
          "The public native flat-pattern API is a gated availability; it is not faked as a static solid or guessed. Use representation: external for the local recipe.",
      },
    });
    return `print(${JSON.stringify(result)})\n`;
  }

  const flatSegments = plan.segments.filter(
    (segment) => segment.type === "flat"
  );
  const bendSegments = plan.segments.filter(
    (segment) => segment.type === "bend"
  );
  const hasFlat = flatSegments.length > 0;
  const hasBend = bendSegments.length > 0;
  const encodedData = JSON.stringify(JSON.stringify(data));

  const lines = [
    "import json",
    'doc: "_CadDocument" = _cad_document_cast("_CadDocument", globals()["__swarm_document__"])',
    "design = _cad_document_design(doc)",
    "units_manager = design.unitsManager",
    `data = _sheet_recipe_cast("dict[str, object]", json.loads(${encodedData}))`,
    "def length(expression: object) -> float:",
    "    return _sheet_recipe_length(units_manager, expression)",
  ];
  if (hasBend) {
    lines.push(
      "def angle(expression: object) -> float:",
      "    return _sheet_recipe_angle(units_manager, expression)"
    );
  }
  lines.push(
    'thickness = length(data["thickness"])',
    "if thickness <= 0:",
    '    raise ValueError("thickness must be positive")',
    'segments_input = _sheet_recipe_cast("list[object]", data["segments"])'
  );

  if (!hasBend) {
    lines.push("rows: list[dict[str, object]] = []");
    const flatLengths: string[] = [];
    for (const segment of flatSegments) {
      const variable = `flat_length_${segment.index}`;
      lines.push(
        `${variable} = length(_sheet_recipe_cast("dict[str, object]", segments_input[${segment.index}])["length"])`,
        `if ${variable} <= 0:`,
        `    raise ValueError("flat segment ${segment.index} length must be positive")`
      );
      flatLengths.push(variable);
    }
    lines.push(`total_developed = ${flatLengths.join(" + ")}`);
  } else {
    lines.push("segments: list[dict[str, object]] = [");
    for (const segment of plan.segments) {
      const parser =
        segment.type === "flat"
          ? `_sheet_recipe_flat_segment(${segment.index}, _sheet_recipe_cast("dict[str, object]", segments_input[${segment.index}]), length)`
          : `_sheet_recipe_bend_segment(${segment.index}, _sheet_recipe_cast("dict[str, object]", segments_input[${segment.index}]), length, angle)`;
      lines.push(`    ${parser},`);
    }
    lines.push("]");

    if (hasFlat) {
      if (plan.calculators.length > 1) {
        lines.push("allowance_by_index: dict[int, tuple[float, float]] = {");
        for (const segment of bendSegments) {
          lines.push(
            `    ${segment.index}: ${calculationCall(segment.calculation!, segment.index)},`
          );
        }
        lines.push(
          "}",
          "def calculate_allowance(segment: dict[str, object]) -> tuple[float, float]:",
          '    return allowance_by_index[_sheet_recipe_cast(int, segment["index"])]'
        );
      } else {
        const calculation = plan.calculators[0];
        if (!calculation)
          throw new Error("sheet.bends bend calculation is missing");
        lines.push(
          "def calculate_allowance(segment: dict[str, object]) -> tuple[float, float]:",
          `    return ${calculation === "k" ? "_sheet_recipe_bend_k(thickness, segment)" : "_sheet_recipe_bend_explicit_allowance(length, segment)"}`
        );
      }
      lines.push(
        "rows, total_developed = _sheet_recipe_bend_table(segments, calculate_allowance)"
      );
    } else {
      lines.push("rows: list[dict[str, object]] = []", "total_developed = 0.0");
      if (plan.calculators.length > 1) {
        lines.push("allowance_by_index: dict[int, tuple[float, float]] = {");
        for (const segment of bendSegments) {
          lines.push(
            `    ${segment.index}: ${calculationCall(segment.calculation!, segment.index)},`
          );
        }
        lines.push("}");
      }
      lines.push("for segment in segments:");
      if (plan.calculators.length > 1) {
        lines.push(
          '    index = _sheet_recipe_cast(int, segment["index"])',
          "    neutral_radius, developed = allowance_by_index[index]"
        );
      } else {
        const calculation = plan.calculators[0];
        if (!calculation)
          throw new Error("sheet.bends bend calculation is missing");
        lines.push(
          `    neutral_radius, developed = ${calculation === "k" ? "_sheet_recipe_bend_k(thickness, segment)" : "_sheet_recipe_bend_explicit_allowance(length, segment)"}`
        );
      }
      if (plan.calculators.length <= 1)
        lines.push('    index = _sheet_recipe_cast(int, segment["index"])');
      lines.push(
        '    bend_angle = _sheet_recipe_cast(float, segment["angle"])',
        "    rows.append({",
        '        "index": index,',
        '        "type": "bend",',
        '        "radius": segment["radius"],',
        '        "angle": bend_angle,',
        '        "angleDeg": _sheet_recipe_degrees(bend_angle),',
        '        "axis": segment["axis"],',
        '        "K": segment.get("K"),',
        '        "allowance": developed,',
        '        "neutralRadius": neutral_radius,',
        '        "developedLength": developed,',
        '        "direction": "up" if bend_angle > 0 else "down",',
        "    })",
        "    total_developed += developed"
      );
    }
  }

  lines.push(
    'reliefs = _sheet_recipe_cast("list[object]", data.get("reliefs", []))',
    "result: dict[str, object] = {",
    '    "schemaVersion": 1,',
    '    "operation": "sheet.bends",',
    '    "documentIdentity": {"name": doc.name},',
    '    "units": {"length": "cm", "angle": "deg"},',
    '    "frame": {"space": "component", "component": {"kind": "component", "name": "root"}},',
    '    "associativity": "snapshot",',
    '    "warnings": [],',
    '    "method": "GM32 local external sheet-metal recipe evaluation",',
    '    "limitations": [',
    '        "Bend allowances are never guessed: every bend must declare a K-factor or an explicit allowance.",',
    '        "This is an explicit external recipe; the public native flat-pattern API is a gated availability and is reported blocked when requested, never faked as a static solid.",',
    '        "An arbitrary solid body is not unfolded as sheet metal; a folded PCB (FPC) is not sheet metal and is not unfolded here.",',
    '        "Flat-pattern export (DXF/SVG) is a documented gap and is not produced.",',
    "    ],",
    '    "provenance": {"requirement": "GM32", "source": "docs/SHEET_METAL.md"},',
    '    "affected": [],',
    '    "status": "pass",',
    '    "success": True,',
    "}",
    "result.update({",
    '    "bendTable": rows,',
    '    "bendCount": len(rows),',
    '    "thickness": thickness,',
    '    "totalDevelopedLength": total_developed,',
    '    "fixedFace": data.get("fixedFace"),',
    '    "reliefs": reliefs,',
    '    "grain": data.get("grain"),',
    '    "process": data.get("process"),',
    "})",
    "print(json.dumps(result, allow_nan=False))",
    ""
  );
  return lines.join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "sheet.bends",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ({ data }) => {
    const plan = readPlan(data);
    if (plan.representation === "native") return [];
    const hasFlat = plan.segments.some((segment) => segment.type === "flat");
    const hasBend = plan.segments.some((segment) => segment.type === "bend");
    const roots = [
      "_cad_document_design",
      "_sheet_recipe_cast",
      "_sheet_recipe_length",
    ];
    if (hasFlat && hasBend) roots.push("_sheet_recipe_flat_segment");
    if (hasBend)
      roots.push("_sheet_recipe_angle", "_sheet_recipe_bend_segment");
    for (const calculation of plan.calculators)
      roots.push(calculatorSymbol(calculation));
    if (hasFlat && hasBend) roots.push("_sheet_recipe_bend_table");
    if (
      plan.segments.every((segment) => segment.type === "bend") &&
      plan.segments.length > 0
    )
      roots.push("_sheet_recipe_degrees");
    return roots;
  },
  conditions: {},
  definitions: [...cadDocumentDefinitions, ...sheetRecipeDefinitions],
  sources: [...cadDocumentSources, ...sheetRecipeSources],
  typeCheckSources: ({ data }) =>
    readPlan(data).representation === "native"
      ? []
      : [...cadDocumentTypingSources, ...sheetRecipeTypingSources],
  buildWrapper,
};
