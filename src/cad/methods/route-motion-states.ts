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

const filename = "src/cad/methods/route-motion-states.py";

type InputRecord = { readonly [key: string]: JsonValue };

interface MotionStatesInput {
  readonly data: InputRecord;
  readonly hasPoses: boolean;
  readonly declaredState: JsonValue;
  readonly invalidState: boolean;
  readonly invalidPoseArray: boolean;
  readonly mixedPoseAndRanges: boolean;
  readonly invalidRanges: boolean;
}

const supportedFields = new Set([
  "length",
  "pan",
  "tilt",
  "poses",
  "minBendRadius",
  "state",
  "representation",
  "frame",
  "schemaVersion",
]);

const isRecord = (value: unknown): value is InputRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const readInput = (value: JsonValue): MotionStatesInput => {
  if (!isRecord(value)) throw new Error("Operation data must be an object");

  const missing = ["length"].filter((key) => !Object.hasOwn(value, key));
  const unsupported = Object.keys(value)
    .filter((key) => !supportedFields.has(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: [${missing.map((key) => `'${key}'`).join(", ")}]; unsupported inputs: [${unsupported
        .map((key) => `'${key}'`)
        .join(", ")}]`
    );

  if (Object.hasOwn(value, "schemaVersion") && value["schemaVersion"] !== 1)
    throw new Error("motion-states requires schemaVersion 1");

  const hasPoses = Object.hasOwn(value, "poses");
  const poses = value["poses"];
  const pan = value["pan"];
  const tilt = value["tilt"];
  const declaredState = Object.hasOwn(value, "state")
    ? value["state"]!
    : "numerically-solved";

  return {
    data: value,
    hasPoses,
    declaredState,
    invalidState:
      declaredState !== "set" &&
      declaredState !== "numerically-solved" &&
      declaredState !== "native-dependent",
    invalidPoseArray: hasPoses && (!Array.isArray(poses) || poses.length === 0),
    mixedPoseAndRanges:
      hasPoses && (Object.hasOwn(value, "pan") || Object.hasOwn(value, "tilt")),
    invalidRanges: !hasPoses && (!isRecord(pan) || !isRecord(tilt)),
  };
};

const documentPlan = (document: DocumentPin) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const needsRadiusSolver = (input: MotionStatesInput): boolean => {
  if (
    input.invalidState ||
    input.invalidPoseArray ||
    input.mixedPoseAndRanges ||
    input.invalidRanges
  )
    return false;
  if (!input.hasPoses) return true;
  const poses = input.data["poses"];
  return (
    Array.isArray(poses) &&
    poses.some((pose) => isRecord(pose) && !Object.hasOwn(pose, "bendRadius"))
  );
};

const embeddedData = ({
  data,
  hasPoses,
}: MotionStatesInput): Record<string, JsonValue> => {
  const result: Record<string, JsonValue> = { length: data["length"]! };
  if (Object.hasOwn(data, "minBendRadius"))
    result["minBendRadius"] = data["minBendRadius"]!;
  if (hasPoses) result["poses"] = data["poses"]!;
  else {
    result["pan"] = data["pan"]!;
    result["tilt"] = data["tilt"]!;
  }
  return result;
};

const poseExpression = (
  pose: JsonValue,
  poseName: string,
  key: "pan" | "tilt"
) => {
  const value = isRecord(pose) ? pose[key] : undefined;
  const defaultValue = typeof value === "string" ? '"0 deg"' : "0";
  const source = `${poseName}.get("${key}", ${defaultValue})`;
  return typeof value === "string"
    ? `_sheet_recipe_expression(units_manager, ${source}, "rad")`
    : `float(_sheet_recipe_cast("str | int | float | bool", ${source}))`;
};

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const input = readInput(data);
  const pin = JSON.stringify(document);
  if (!pin)
    throw new Error("route.motion-states requires an exact document pin");
  const pinPlan = documentPlan(document);
  const codeData = JSON.stringify(embeddedData(input));
  const encodedData = JSON.stringify(codeData);
  if (!encodedData)
    throw new Error("route.motion-states input must be JSON data");

  const lines = [
    "import adsk.core",
    "import json",
    `pin: dict[str, object] = ${pin}`,
    "application = adsk.core.Application.get()",
    ...pinPlan.selectionLines({ app: "application", pin: "pin" }),
    "design = _cad_document_design(doc)",
    "units_manager = design.unitsManager",
    `data = _sheet_recipe_cast("dict[str, object]", json.loads(${encodedData}))`,
    '_route_length = _sheet_recipe_expression(units_manager, data["length"], "cm")',
    "if _route_length <= 0:",
    '    raise ValueError("length must be positive")',
  ];

  if (Object.hasOwn(input.data, "minBendRadius"))
    lines.push(
      '_min_radius = _sheet_recipe_expression(units_manager, data["minBendRadius"], "cm")'
    );

  if (input.invalidState) {
    lines.push(
      'raise ValueError("state must be set, numerically-solved or native-dependent")',
      ""
    );
    return lines.join("\n");
  }
  if (input.invalidPoseArray) {
    lines.push('raise ValueError("poses must be a nonempty array")', "");
    return lines.join("\n");
  }
  if (input.mixedPoseAndRanges) {
    lines.push(
      'raise ValueError("poses is exclusive with pan/tilt ranges")',
      ""
    );
    return lines.join("\n");
  }
  if (input.invalidRanges) {
    lines.push(
      'raise ValueError("motion-states requires poses or pan/tilt range objects")',
      ""
    );
    return lines.join("\n");
  }

  lines.push("states: list[dict[str, object]] = []");
  const hasMinimumRadius = Object.hasOwn(input.data, "minBendRadius");
  const fitExpression = (radius: string) =>
    hasMinimumRadius ? `${radius} >= _min_radius` : "True";
  const declaredState = JSON.stringify(input.declaredState);
  if (!declaredState) throw new Error("state must be JSON data");

  if (input.hasPoses) {
    const poses = input.data["poses"];
    if (!Array.isArray(poses))
      throw new Error("poses must be a nonempty array");
    lines.push('_poses = _sheet_recipe_cast("list[object]", data["poses"])');
    for (const [index, pose] of poses.entries()) {
      const poseName = `_pose_${index}`;
      const panName = `_pan_${index}`;
      const tiltName = `_tilt_${index}`;
      const radiusName = `_radius_${index}`;
      lines.push(
        `${poseName} = _sheet_recipe_cast("dict[str, object]", _poses[${index}])`,
        `${panName}: float = ${poseExpression(pose, poseName, "pan")}`,
        `${tiltName}: float = ${poseExpression(pose, poseName, "tilt")}`
      );

      const hasBendRadius = isRecord(pose) && Object.hasOwn(pose, "bendRadius");
      if (hasBendRadius)
        lines.push(
          `${radiusName} = _sheet_recipe_expression(units_manager, ${poseName}.get("bendRadius"), "cm")`
        );
      else
        lines.push(
          `${radiusName} = _route_motion_states_required_radius(_route_length, ${panName}, ${tiltName})`
        );

      const state = hasBendRadius ? '"set"' : declaredState;
      lines.push(
        "states.append({",
        `    "pan": ${panName},`,
        `    "tilt": ${tiltName},`,
        '    "length": _route_length,',
        '    "lengthPreserved": True,',
        `    "requiredBendRadius": ${radiusName} if ${radiusName} != float("inf") else None,`,
        `    "fits": ${fitExpression(radiusName)},`,
        `    "state": ${state},`,
        "})"
      );
    }
  } else {
    lines.push(
      'pan_range = _sheet_recipe_cast("dict[str, object]", data["pan"])',
      'tilt_range = _sheet_recipe_cast("dict[str, object]", data["tilt"])'
    );
    lines.push(
      'pan_values: list[float] = [_sheet_recipe_expression(units_manager, pan_range.get("min", "0 deg"), "rad"), _sheet_recipe_expression(units_manager, pan_range.get("max", "0 deg"), "rad")]',
      'tilt_values: list[float] = [_sheet_recipe_expression(units_manager, tilt_range.get("min", "0 deg"), "rad"), _sheet_recipe_expression(units_manager, tilt_range.get("max", "0 deg"), "rad")]',
      "for pan in pan_values:",
      "    for tilt in tilt_values:",
      "        required_radius = _route_motion_states_required_radius(_route_length, pan, tilt)",
      "        states.append({",
      '            "pan": pan,',
      '            "tilt": tilt,',
      '            "length": _route_length,',
      '            "lengthPreserved": True,',
      '            "requiredBendRadius": required_radius if required_radius != float("inf") else None,',
      `            "fits": ${fitExpression("required_radius")},`,
      `            "state": ${declaredState},`,
      "        })"
    );
  }

  lines.push(
    "result: dict[str, object] = {",
    '    "schemaVersion": 1,',
    '    "operation": "route.motion-states",',
    '    "status": "pass",',
    '    "success": True,',
    '    "documentIdentity": {"name": doc.name},',
    '    "units": {"length": "cm", "angle": "rad"},',
    '    "frame": {"space": "component", "component": {"kind": "component", "name": "root"}},',
    '    "associativity": "snapshot",',
    '    "warnings": [],',
    '    "method": "GM25 numerically-solved 3D centerline; local circumradius bend radius and up-projected transport frames",',
    '    "limitations": ["No unstable Frenet frame; inflection points are handled by local circumradius.", "AWG does not define insulation diameter; callers declare the section/insulated envelope explicitly.", "Endpoints alone do not uniquely define a flexible route; waypoints and constraints are explicit."],',
    '    "provenance": {"requirement": "GM25", "source": "docs/ROUTING.md"},',
    '    "affected": [],',
    '    "states": states,',
    '    "length": _route_length,',
    '    "lengthPreserved": all(row["lengthPreserved"] for row in states),',
    `    "declaredState": ${declaredState},`,
    `    "minBendRadius": ${hasMinimumRadius ? "_min_radius" : "None"},`,
    '    "extremeCoverage": "cartesian product of PAN and TILT extremes, not a synchronous diagonal",',
    "}",
    "print(json.dumps(result, allow_nan=False))",
    ""
  );
  return lines.join("\n");
};

const typeCheckSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(
    ({ symbol }) => symbol === "Callable" || symbol === "_CadProducts"
  ),
  ...sheetRecipeTypingSources.filter(
    ({ symbol }) =>
      symbol === "_sheet_recipe_Protocol" ||
      symbol === "_SheetRecipeUnitsManager"
  ),
];

export const cadMethod: CadMethodModule = {
  operation: "route.motion-states",
  resultMode: "none",
  activateDocument: false,
  roots: ({ data, document }) => {
    const input = readInput(data);
    return [
      "_sheet_recipe_expression",
      ...(needsRadiusSolver(input)
        ? ["_route_motion_states_required_radius"]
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
      symbol: "_route_motion_states_required_radius",
      sourceId: "route.motion-states.required-radius",
      dependencies: [],
    },
  ],
  sources: [
    ...cadDocumentPinSources,
    ...sheetRecipeSources,
    {
      id: "route.motion-states.required-radius",
      filename,
      symbol: "_route_motion_states_required_radius",
    },
  ],
  typeCheckSources: () => typeCheckSources,
  buildWrapper,
};
