import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import { cadMethod as cameraRestoreMethod } from "./camera-restore";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";

const cameraSetSource = "src/cad/methods/camera-set.py";
const cameraSetDesignTypingSymbols = new Set(["Callable", "_CadProducts"]);
const cameraSetRestoreDefinitions = cameraRestoreMethod.definitions
  .filter(({ symbol }) => !symbol.startsWith("_cad_document_"))
  .map((definition) =>
    definition.symbol === "cast"
      ? {
          ...definition,
          sourceId: "camera.set.cast",
          dependencies: [{ symbol: "_cad_document_cast" }],
        }
      : definition
  );
const cameraSetRestoreSources = cameraRestoreMethod.sources.filter(
  ({ symbol }) => !symbol.startsWith("_cad_document_") && symbol !== "cast"
);
const cameraSetTypingSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(({ symbol }) =>
    cameraSetDesignTypingSymbols.has(symbol)
  ),
];
const allowedFields = [
  "orientation",
  "eye",
  "target",
  "up",
  "projection",
  "extents",
  "perspectiveAngle",
  "fit",
] as const;
const orientations = {
  front: "Front",
  back: "Back",
  top: "Top",
  bottom: "Bottom",
  left: "Left",
  right: "Right",
  "iso-top-left": "IsoTopLeft",
  "iso-top-right": "IsoTopRight",
  "iso-bottom-left": "IsoBottomLeft",
  "iso-bottom-right": "IsoBottomRight",
} as const;

type CameraSetData = { readonly [key: string]: JsonValue };

const isRecord = (value: JsonValue): value is CameraSetData =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const dataPlan = (value: JsonValue) => {
  const data = isRecord(value) ? value : null;
  const has = (key: string) => data !== null && Object.hasOwn(data, key);
  const projection = data?.["projection"];
  const orthographic = projection === "orthographic";
  const dynamicProjection = projection === undefined;
  const hasExtents = has("extents");
  const hasAngle = has("perspectiveAngle");
  const structurallyValid =
    data !== null &&
    Object.keys(data).length > 0 &&
    Object.keys(data).every((key) =>
      (allowedFields as readonly string[]).includes(key)
    ) &&
    (projection === undefined ||
      projection === "orthographic" ||
      projection === "perspective") &&
    (!has("orientation") ||
      (typeof data?.["orientation"] === "string" &&
        Object.hasOwn(orientations, data["orientation"]))) &&
    !(has("orientation") && (has("eye") || has("up"))) &&
    (!has("fit") || typeof data?.["fit"] === "boolean");
  const canApply = structurallyValid;
  const usesPoint = has("eye") || has("target");
  const usesLength = usesPoint || hasExtents;
  const usesAngle = hasAngle;
  return {
    data,
    has,
    orthographic,
    canApply,
    usesPoint,
    usesLength,
    usesAngle,
    usesUnits: usesLength || usesAngle,
    hasOrientation: has("orientation"),
    dynamicProjection,
  };
};

const cameraSetDefinitions = [
  {
    symbol: "_camera_set_expression",
    sourceId: "camera.set.expression",
    dependencies: [{ symbol: "_restore_math" }, { symbol: "_camera_set_re" }],
  },
  {
    symbol: "_camera_set_length",
    sourceId: "camera.set.length",
    dependencies: [{ symbol: "_camera_set_expression" }],
  },
  {
    symbol: "_camera_set_angle",
    sourceId: "camera.set.angle",
    dependencies: [{ symbol: "_camera_set_expression" }],
  },
  {
    symbol: "_camera_set_point",
    sourceId: "camera.set.point",
    dependencies: [{ symbol: "_camera_set_length" }, { symbol: "adsk" }],
  },
  {
    symbol: "_camera_set_pose",
    sourceId: "camera.set.pose",
    dependencies: [{ symbol: "adsk" }],
  },
  {
    symbol: "_camera_set_apply_orthographic",
    sourceId: "camera.set.apply-orthographic",
    dependencies: [
      { symbol: "_camera_set_pose" },
      { symbol: "_restore_require_result" },
    ],
  },
  {
    symbol: "_camera_set_apply_perspective",
    sourceId: "camera.set.apply-perspective",
    dependencies: [{ symbol: "_camera_set_pose" }],
  },
  {
    symbol: "_camera_set_finish_fit",
    sourceId: "camera.set.finish-fit",
    dependencies: [],
  },
  {
    symbol: "_camera_set_finish_orientation",
    sourceId: "camera.set.finish-orientation",
    dependencies: [],
  },
  {
    symbol: "_camera_set_commit",
    sourceId: "camera.set.commit",
    dependencies: [
      { symbol: "_restore_camera_apply", when: "cameraSetCanApply" },
      { symbol: "_restore_camera_validate", when: "cameraSetCanApply" },
      {
        symbol: "_camera_set_apply_orthographic",
        when: "cameraSetOrthographic",
      },
      {
        symbol: "_camera_set_apply_perspective",
        when: "cameraSetPerspective",
      },
      {
        symbol: "_camera_set_apply_orthographic",
        when: "cameraSetDynamicProjection",
      },
      {
        symbol: "_camera_set_apply_perspective",
        when: "cameraSetDynamicProjection",
      },
      {
        symbol: "_camera_set_finish_orientation",
        when: "cameraSetOrientation",
      },
      { symbol: "_camera_set_finish_fit", when: "cameraSetFitOnly" },
      { symbol: "_restore_camera_viewport", when: "cameraSetCanApply" },
      { symbol: "_restore_camera_state", when: "cameraSetCanApply" },
      { symbol: "_cad_document_design", when: "cameraSetUsesUnits" },
      { symbol: "_camera_set_point", when: "cameraSetUsesPoint" },
      { symbol: "_camera_set_length", when: "cameraSetUsesLength" },
      { symbol: "_camera_set_angle", when: "cameraSetUsesAngle" },
    ],
  },
  {
    symbol: "_camera_set_commit_without_finish",
    sourceId: "camera.set.commit-without-finish",
    dependencies: [
      { symbol: "_restore_camera_apply", when: "cameraSetCanApply" },
      { symbol: "_restore_camera_validate", when: "cameraSetCanApply" },
      {
        symbol: "_camera_set_apply_orthographic",
        when: "cameraSetOrthographic",
      },
      {
        symbol: "_camera_set_apply_perspective",
        when: "cameraSetPerspective",
      },
      {
        symbol: "_camera_set_apply_orthographic",
        when: "cameraSetDynamicProjection",
      },
      {
        symbol: "_camera_set_apply_perspective",
        when: "cameraSetDynamicProjection",
      },
      { symbol: "_restore_camera_viewport", when: "cameraSetCanApply" },
      { symbol: "_restore_camera_state", when: "cameraSetCanApply" },
      { symbol: "_cad_document_design", when: "cameraSetUsesUnits" },
      { symbol: "_camera_set_point", when: "cameraSetUsesPoint" },
      { symbol: "_camera_set_length", when: "cameraSetUsesLength" },
      { symbol: "_camera_set_angle", when: "cameraSetUsesAngle" },
    ],
  },
  {
    symbol: "_camera_set_re",
    sourceId: "camera.set.re",
    dependencies: [],
  },
] as const;

const cameraSetSources = [
  {
    id: "camera.set.cast",
    filename: cameraSetSource,
    symbol: "cast",
  },
  {
    id: "camera.set.expression",
    filename: cameraSetSource,
    symbol: "_camera_set_expression",
  },
  {
    id: "camera.set.length",
    filename: cameraSetSource,
    symbol: "_camera_set_length",
  },
  {
    id: "camera.set.angle",
    filename: cameraSetSource,
    symbol: "_camera_set_angle",
  },
  {
    id: "camera.set.point",
    filename: cameraSetSource,
    symbol: "_camera_set_point",
  },
  {
    id: "camera.set.pose",
    filename: cameraSetSource,
    symbol: "_camera_set_pose",
  },
  {
    id: "camera.set.apply-orthographic",
    filename: cameraSetSource,
    symbol: "_camera_set_apply_orthographic",
  },
  {
    id: "camera.set.apply-perspective",
    filename: cameraSetSource,
    symbol: "_camera_set_apply_perspective",
  },
  {
    id: "camera.set.finish-fit",
    filename: cameraSetSource,
    symbol: "_camera_set_finish_fit",
  },
  {
    id: "camera.set.finish-orientation",
    filename: cameraSetSource,
    symbol: "_camera_set_finish_orientation",
  },
  {
    id: "camera.set.commit",
    filename: cameraSetSource,
    symbol: "_camera_set_commit",
  },
  {
    id: "camera.set.commit-without-finish",
    filename: cameraSetSource,
    symbol: "_camera_set_commit_without_finish",
  },
  {
    id: "camera.set.re",
    filename: cameraSetSource,
    symbol: "_camera_set_re",
    importName: "re",
  },
] as const;

const raisePython = (message: string) =>
  `raise ValueError(${JSON.stringify(message)})`;

const cameraSetPinPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(document, {
    knownPinDictionary: true,
    narrowNameCID: true,
  });

const buildCameraSetWrapper = (
  data: CameraSetData,
  document: CadMethodBuildInput["document"],
  plan: ReturnType<typeof dataPlan>
): string => {
  const input = JSON.stringify({ data });
  const pinLiteral = JSON.stringify(document);
  const hasOptionalPinIdentity =
    document.fileId !== undefined || document.version !== undefined;
  const pinExpression = hasOptionalPinIdentity
    ? "cad_document_pin"
    : pinLiteral;
  const pinPlan = cameraSetPinPlan(document);
  const narrowNameCID = pinPlan.conditions.documentPinNarrowNameCID;
  const lines = [
    "import json",
    `request = _cad_document_cast("dict[str, object]", json.loads(${JSON.stringify(input)}))`,
    ...(hasOptionalPinIdentity
      ? [`cad_document_pin: dict[str, object] = ${pinLiteral}`]
      : []),
    "app = adsk.core.Application.get()",
    ...pinPlan.selectionLines({
      app: "app",
      pin: pinExpression,
      document: narrowNameCID ? "pinned_doc" : "doc",
    }),
    ...(narrowNameCID
      ? ['doc = _cad_document_cast("adsk.core.Document", pinned_doc)']
      : []),
    "viewport = _restore_camera_viewport(app, doc)",
    "before = _restore_camera_state(doc, viewport.camera)",
    'data = _cad_document_cast("dict[str, object]", request["data"])',
    "state = dict(before)",
  ];
  if (plan.usesUnits) lines.push("design = _cad_document_design(doc)");
  if (plan.usesPoint) {
    if (plan.has("eye"))
      lines.push('state["eye"] = _camera_set_point(design, data["eye"])');
    if (plan.has("target"))
      lines.push('state["target"] = _camera_set_point(design, data["target"])');
  }
  if (plan.has("up")) lines.push('state["up"] = data["up"]');
  if (plan.has("projection")) {
    const projection = data["projection"];
    lines.push(
      `state["cameraType"] = ${JSON.stringify(projection === "orthographic" ? "OrthographicCameraType" : "PerspectiveCameraType")}`
    );
  }
  if (plan.has("extents"))
    lines.push(
      'state["extents"] = [_camera_set_length(design, value) for value in _cad_document_cast("list[object]", data["extents"])]'
    );
  if (plan.has("perspectiveAngle"))
    lines.push(
      'state["perspectiveAngle"] = _camera_set_angle(design, data["perspectiveAngle"])'
    );

  if (plan.dynamicProjection) {
    if (plan.has("perspectiveAngle"))
      lines.push(
        'if state["cameraType"] == "OrthographicCameraType":',
        `    ${raisePython("perspectiveAngle requires perspective projection")}`
      );
    if (plan.has("extents"))
      lines.push(
        'if state["cameraType"] != "OrthographicCameraType":',
        `    ${raisePython("extents requires orthographic projection")}`
      );
  } else if (plan.orthographic) {
    if (!plan.has("extents"))
      lines.push(
        'if "extents" not in state:',
        `    ${raisePython("Switching to orthographic requires extents")}`
      );
  } else if (!plan.has("perspectiveAngle")) {
    lines.push(
      'if "perspectiveAngle" not in state:',
      `    ${raisePython("Switching to perspective requires perspectiveAngle")}`
    );
  }
  lines.push("prepared = _restore_camera_validate(doc, state)");

  const usesFinish = plan.hasOrientation || plan.has("fit");
  const commitName = usesFinish
    ? "_camera_set_commit"
    : "_camera_set_commit_without_finish";
  const finishName = plan.hasOrientation
    ? "_camera_set_finish_orientation"
    : "_camera_set_finish_fit";
  const targetName = plan.orthographic
    ? "_camera_set_apply_orthographic"
    : "_camera_set_apply_perspective";
  const view = plan.hasOrientation
    ? `adsk.core.ViewOrientations.${orientations[data["orientation"] as keyof typeof orientations]}ViewOrientation`
    : "None";
  const fit = plan.has("fit") && data["fit"] === true ? "True" : "False";
  if (plan.dynamicProjection) {
    lines.push(
      'if state["cameraType"] == "OrthographicCameraType":',
      `    ${commitName}(viewport, doc, before, prepared, _camera_set_apply_orthographic${usesFinish ? `, ${finishName}, ${view}, ${fit}` : ""})`,
      "else:",
      `    ${commitName}(viewport, doc, before, prepared, _camera_set_apply_perspective${usesFinish ? `, ${finishName}, ${view}, ${fit}` : ""})`
    );
  } else {
    lines.push(
      `${commitName}(viewport, doc, before, prepared, ${targetName}${usesFinish ? `, ${finishName}, ${view}, ${fit}` : ""})`
    );
  }
  lines.push(
    'print(json.dumps({"restoreState": before, "state": _restore_camera_state(doc, viewport.camera), "limitations": ["Restoring to a different viewport aspect ratio can change framing."]}, allow_nan=False))',
    ""
  );
  return lines.join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "camera.set",
  resultMode: "none",
  roots: ({ data, document }) => {
    const plan = dataPlan(data);
    return [
      plan.hasOrientation || plan.has("fit")
        ? "_camera_set_commit"
        : "_camera_set_commit_without_finish",
      "_cad_document_cast",
      "adsk",
      ...cameraSetPinPlan(document).roots,
    ];
  },
  conditions: ({ data, document }) => {
    const pinPlan = cameraSetPinPlan(document);
    const plan = dataPlan(data);
    return {
      ...pinPlan.conditions,
      cameraSetCanApply: plan.canApply,
      cameraSetOrthographic:
        plan.canApply && !plan.dynamicProjection && plan.orthographic,
      cameraSetPerspective:
        plan.canApply && !plan.dynamicProjection && !plan.orthographic,
      cameraSetDynamicProjection: plan.canApply && plan.dynamicProjection,
      cameraSetOrientation: plan.canApply && plan.hasOrientation,
      cameraSetFitOnly:
        plan.canApply && !plan.hasOrientation && plan.has("fit"),
      cameraSetUsesUnits: plan.usesUnits,
      cameraSetUsesPoint: plan.usesPoint,
      cameraSetUsesLength: plan.usesLength,
      cameraSetUsesAngle: plan.usesAngle,
    };
  },
  definitions: [
    ...cameraSetRestoreDefinitions,
    ...cameraSetDefinitions,
    ...cadDocumentPinDefinitions,
  ],
  sources: [
    ...cameraSetRestoreSources,
    ...cameraSetSources,
    ...cadDocumentPinSources,
  ],
  typingSources: cameraSetTypingSources,
  buildWrapper: ({ data, document }) => {
    const plan = dataPlan(data);
    if (plan.data === null)
      throw new Error("Camera restore inputs must be an object");
    const keys = Object.keys(plan.data);
    const unsupported = keys.filter(
      (key) => !(allowedFields as readonly string[]).includes(key)
    );
    if (unsupported.length)
      throw new Error(
        `Missing inputs: []; unsupported inputs: [${unsupported.map((key) => `'${key.replaceAll("'", "\\'")}'`).join(", ")}]`
      );
    if (!keys.length)
      throw new Error("camera.set requires at least one camera setting");
    if (
      plan.has("projection") &&
      plan.data["projection"] !== "orthographic" &&
      plan.data["projection"] !== "perspective"
    )
      throw new Error("projection must be orthographic or perspective");
    if (
      plan.has("orientation") &&
      (typeof plan.data["orientation"] !== "string" ||
        !Object.hasOwn(orientations, plan.data["orientation"]))
    )
      throw new Error(
        "Unsupported orientation: " + String(plan.data["orientation"])
      );
    if (plan.hasOrientation && (plan.has("eye") || plan.has("up")))
      throw new Error(
        "orientation cannot be combined with eye or up (a named orientation fixes the direction and up); use target, extents, fit, projection and perspectiveAngle for framing"
      );
    if (plan.has("fit") && typeof plan.data["fit"] !== "boolean")
      throw new Error("fit must be boolean");
    if (
      plan.has("projection") &&
      plan.data["projection"] === "orthographic" &&
      plan.has("perspectiveAngle")
    )
      throw new Error("perspectiveAngle requires perspective projection");
    if (
      plan.has("projection") &&
      plan.data["projection"] === "perspective" &&
      plan.has("extents")
    )
      throw new Error("extents requires orthographic projection");
    if (
      !plan.has("projection") &&
      plan.has("extents") &&
      plan.has("perspectiveAngle")
    )
      throw new Error("Camera extents and perspectiveAngle are incompatible");
    return buildCameraSetWrapper(plan.data, document, plan);
  },
};
