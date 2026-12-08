import type { JsonValue } from "../../contracts";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";

const filename = "src/cad/methods/measure-ray-intersections.py";

interface ComponentReference {
  readonly root: boolean;
  readonly token?: string;
  readonly name?: string;
}

interface RayPlan {
  readonly bodyToken: string;
  readonly bodyName?: string;
  readonly component: ComponentReference;
  readonly origin: readonly string[];
  readonly direction: readonly number[];
  readonly tolerance: string;
  readonly maxDistance?: string;
  readonly maxHits: number;
}

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const assertKeys = (
  value: { readonly [key: string]: JsonValue },
  allowed: readonly string[],
  label: string
): void => {
  const unsupported = Object.keys(value)
    .filter((key) => !allowed.includes(key))
    .sort();
  if (unsupported.length)
    throw new Error(
      `${label} has unsupported fields: ${unsupported.join(", ")}`
    );
};

const record = (value: JsonValue, label: string) => {
  if (!isRecord(value)) throw new Error(`${label} must be an object`);
  return value;
};

const nonemptyString = (
  value: JsonValue | undefined,
  label: string
): string => {
  if (typeof value !== "string" || !value.trim())
    throw new Error(`${label} must be a nonempty string`);
  return value;
};

const exactToken = (value: JsonValue | undefined, label: string): string => {
  const token = nonemptyString(value, label);
  if (token.length > 256 || token.startsWith("-") || /\s/.test(token))
    throw new Error(`${label} must be an exact identity token`);
  return token;
};

const parseComponentReference = (
  value: JsonValue,
  label: string
): ComponentReference => {
  const reference = record(value, label);
  assertKeys(reference, ["kind", "token", "name"], label);
  if (reference["kind"] !== "component")
    throw new Error(`${label}.kind must be component`);
  if (reference["token"] !== undefined) {
    const token = exactToken(reference["token"], `${label}.token`);
    const name =
      reference["name"] === undefined
        ? undefined
        : nonemptyString(reference["name"], `${label}.name`);
    if (name === "root")
      throw new Error(`${label} cannot combine root and token`);
    return { root: false, token, ...(name === undefined ? {} : { name }) };
  }
  if (reference["name"] !== "root")
    throw new Error(
      `${label} requires an exact component token or the root reference`
    );
  return { root: true, name: "root" };
};

const sameComponent = (
  left: ComponentReference,
  right: ComponentReference
): boolean =>
  left.root === right.root &&
  (left.root || left.token === right.token) &&
  (left.name === undefined ||
    right.name === undefined ||
    left.name === right.name);

const parseLength3 = (value: JsonValue, label: string): readonly string[] => {
  if (!Array.isArray(value) || value.length !== 3)
    throw new Error(`${label} must contain three length expressions`);
  const [x, y, z] = value;
  return [
    nonemptyString(x, `${label}[0]`),
    nonemptyString(y, `${label}[1]`),
    nonemptyString(z, `${label}[2]`),
  ];
};

const parseDirection = (value: JsonValue): readonly number[] => {
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    value.some(
      (coordinate) =>
        typeof coordinate !== "number" || !Number.isFinite(coordinate)
    )
  )
    throw new Error("direction must contain three finite numbers");
  const [x, y, z] = value as readonly number[];
  const scale = Math.max(Math.abs(x!), Math.abs(y!), Math.abs(z!));
  if (scale === 0) throw new Error("direction must be nonzero");
  const scaled = [x! / scale, y! / scale, z! / scale];
  const norm = Math.hypot(...scaled);
  return scaled.map((coordinate) => coordinate / norm);
};

const readPlan = (data: JsonValue): RayPlan => {
  const input = record(data, "measure.ray-intersections");
  assertKeys(
    input,
    [
      "schemaVersion",
      "body",
      "frame",
      "origin",
      "direction",
      "tolerance",
      "maxDistance",
      "maxHits",
    ],
    "measure.ray-intersections"
  );
  if (input["schemaVersion"] !== 1)
    throw new Error("measure.ray-intersections requires schemaVersion 1");

  const body = record(input["body"]!, "body");
  assertKeys(body, ["kind", "token", "name", "component"], "body");
  if (body["kind"] !== "body") throw new Error("body.kind must be body");
  const bodyToken = exactToken(body["token"], "body.token");
  const bodyName =
    body["name"] === undefined
      ? undefined
      : nonemptyString(body["name"], "body.name");
  const bodyComponent = parseComponentReference(
    body["component"]!,
    "body.component"
  );

  const frame = record(input["frame"]!, "frame");
  assertKeys(frame, ["space", "component"], "frame");
  if (frame["space"] !== "component")
    throw new Error("frame.space must be component");
  const component = parseComponentReference(
    frame["component"]!,
    "frame.component"
  );
  if (!sameComponent(bodyComponent, component))
    throw new Error("body.component must identify frame.component");

  const tolerance = nonemptyString(input["tolerance"], "tolerance");
  const maxDistance =
    input["maxDistance"] === undefined
      ? undefined
      : nonemptyString(input["maxDistance"], "maxDistance");
  const maxHits = input["maxHits"] === undefined ? 256 : input["maxHits"];
  if (
    typeof maxHits !== "number" ||
    !Number.isInteger(maxHits) ||
    maxHits < 1 ||
    maxHits > 10000
  )
    throw new Error("maxHits must be an integer from 1 through 10000");

  return {
    bodyToken,
    ...(bodyName === undefined ? {} : { bodyName }),
    component,
    origin: parseLength3(input["origin"]!, "origin"),
    direction: parseDirection(input["direction"]!),
    tolerance,
    ...(maxDistance === undefined ? {} : { maxDistance }),
    maxHits,
  };
};

const sourceDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_ray_math",
    sourceId: "measure.ray-intersections.import.math",
    dependencies: [],
  },
  {
    symbol: "_ray_core",
    sourceId: "measure.ray-intersections.import.core",
    dependencies: [],
  },
  {
    symbol: "_ray_fusion",
    sourceId: "measure.ray-intersections.import.fusion",
    dependencies: [],
  },
  {
    symbol: "_ray_cast",
    sourceId: "measure.ray-intersections.import.cast",
    dependencies: [],
  },
  {
    symbol: "_measure_ray_design",
    sourceId: "measure.ray-intersections.design",
    dependencies: [{ symbol: "_ray_cast" }, { symbol: "_ray_fusion" }],
  },
  {
    symbol: "_measure_ray_root_component",
    sourceId: "measure.ray-intersections.root-component",
    dependencies: [{ symbol: "_ray_fusion" }],
  },
  {
    symbol: "_measure_ray_token_component",
    sourceId: "measure.ray-intersections.token-component",
    dependencies: [{ symbol: "_ray_cast" }, { symbol: "_ray_fusion" }],
  },
  {
    symbol: "_measure_ray_body",
    sourceId: "measure.ray-intersections.body",
    dependencies: [{ symbol: "_ray_cast" }, { symbol: "_ray_fusion" }],
  },
  {
    symbol: "_measure_ray_length_cm",
    sourceId: "measure.ray-intersections.length-cm",
    dependencies: [{ symbol: "_ray_math" }],
  },
  {
    symbol: "_measure_ray_point",
    sourceId: "measure.ray-intersections.point",
    dependencies: [
      { symbol: "_ray_core" },
      { symbol: "_measure_ray_length_cm" },
    ],
  },
  {
    symbol: "_measure_ray_component_ref",
    sourceId: "measure.ray-intersections.component-ref",
    dependencies: [{ symbol: "_ray_fusion" }],
  },
  {
    symbol: "_measure_ray_body_ref",
    sourceId: "measure.ray-intersections.body-ref",
    dependencies: [
      { symbol: "_ray_fusion" },
      { symbol: "_measure_ray_component_ref" },
    ],
  },
  {
    symbol: "_measure_ray_face_ref",
    sourceId: "measure.ray-intersections.face-ref",
    dependencies: [
      { symbol: "_ray_fusion" },
      { symbol: "_measure_ray_component_ref" },
    ],
  },
  {
    symbol: "_measure_ray_query_faces",
    sourceId: "measure.ray-intersections.query-faces",
    dependencies: [
      { symbol: "_ray_cast" },
      { symbol: "_ray_core" },
      { symbol: "_ray_fusion" },
    ],
  },
  {
    symbol: "_measure_ray_hits_for_body",
    sourceId: "measure.ray-intersections.hits-for-body",
    dependencies: [
      { symbol: "_ray_cast" },
      { symbol: "_ray_core" },
      { symbol: "_ray_fusion" },
      { symbol: "_ray_math" },
      { symbol: "_measure_ray_face_ref" },
      { symbol: "_measure_ray_query_faces" },
    ],
  },
  {
    symbol: "_measure_ray_group_hits",
    sourceId: "measure.ray-intersections.group-hits",
    dependencies: [],
  },
  {
    symbol: "_measure_ray_collect",
    sourceId: "measure.ray-intersections.collect",
    dependencies: [
      { symbol: "_measure_ray_body_ref" },
      { symbol: "_measure_ray_group_hits" },
    ],
  },
];

const sourceReferences: readonly CadSourceReference[] = [
  {
    id: "measure.ray-intersections.import.math",
    filename,
    symbol: "_ray_math",
    importName: "math",
  },
  {
    id: "measure.ray-intersections.import.core",
    filename,
    symbol: "_ray_core",
    importName: "adsk.core",
  },
  {
    id: "measure.ray-intersections.import.fusion",
    filename,
    symbol: "_ray_fusion",
    importName: "adsk.fusion",
  },
  {
    id: "measure.ray-intersections.import.cast",
    filename,
    symbol: "_ray_cast",
    importName: "typing.cast",
  },
  ...[
    ["_measure_ray_design", "measure.ray-intersections.design"],
    ["_measure_ray_root_component", "measure.ray-intersections.root-component"],
    [
      "_measure_ray_token_component",
      "measure.ray-intersections.token-component",
    ],
    ["_measure_ray_body", "measure.ray-intersections.body"],
    ["_measure_ray_length_cm", "measure.ray-intersections.length-cm"],
    ["_measure_ray_point", "measure.ray-intersections.point"],
    ["_measure_ray_component_ref", "measure.ray-intersections.component-ref"],
    ["_measure_ray_body_ref", "measure.ray-intersections.body-ref"],
    ["_measure_ray_face_ref", "measure.ray-intersections.face-ref"],
    ["_measure_ray_query_faces", "measure.ray-intersections.query-faces"],
    ["_measure_ray_hits_for_body", "measure.ray-intersections.hits-for-body"],
    ["_measure_ray_group_hits", "measure.ray-intersections.group-hits"],
    ["_measure_ray_collect", "measure.ray-intersections.collect"],
  ].map(([symbol, id]) => ({
    id: id!,
    filename,
    symbol: symbol!,
  })),
];

const rootsFor = (plan: RayPlan): readonly string[] => [
  "_measure_ray_design",
  plan.component.root
    ? "_measure_ray_root_component"
    : "_measure_ray_token_component",
  "_measure_ray_body",
  "_measure_ray_length_cm",
  "_measure_ray_point",
  "_measure_ray_hits_for_body",
  "_measure_ray_collect",
];

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const plan = readPlan(data);
  if (
    !document.fileId ||
    document.fileId.length > 256 ||
    /\s/.test(document.fileId) ||
    document.fileId.startsWith("-") ||
    document.version === undefined ||
    !Number.isInteger(document.version) ||
    document.version < 1
  )
    throw new Error(
      "measure.ray-intersections requires an exact saved document revision"
    );
  if (
    !document.creationId ||
    document.creationId.length > 256 ||
    !document.creationId.trim() ||
    /\s/.test(document.creationId) ||
    document.creationId.startsWith("-")
  )
    throw new Error(
      "measure.ray-intersections requires a pinned document identity"
    );

  const componentExpression = plan.component.root
    ? "_measure_ray_root_component(design)"
    : `_measure_ray_token_component(design, ${JSON.stringify(plan.component.token)}${plan.component.name === undefined ? "" : `, ${JSON.stringify(plan.component.name)}`})`;
  const bodyExpression = `_measure_ray_body(design, ${JSON.stringify(plan.bodyToken)}, component${plan.bodyName === undefined ? "" : `, ${JSON.stringify(plan.bodyName)}`})`;
  const hitCall = `_measure_ray_hits_for_body(component, design.rootComponent, body, origin, direction, tolerance_cm${plan.maxDistance === undefined ? "" : ", max_distance_cm"})`;
  const componentIdentityCheck = plan.component.root
    ? "component != design.rootComponent"
    : `component.entityToken != ${JSON.stringify(plan.component.token)}`;

  return [
    "import json",
    'doc = _ray_cast("_ray_core.Document", globals()["__swarm_document__"])',
    `if not doc.isValid or doc.creationId != ${JSON.stringify(document.creationId)}:`,
    '    raise ValueError("Pinned document identity changed")',
    "design = _measure_ray_design(doc)",
    "if doc.isModified:",
    '    raise ValueError("Pinned document revision has unsaved changes")',
    "marker_position = design.timeline.markerPosition",
    `component = ${componentExpression}`,
    `body = ${bodyExpression}`,
    `origin = _measure_ray_point(design, ${JSON.stringify(plan.origin)})`,
    `direction = _ray_core.Vector3D.create(${plan.direction.map((coordinate) => JSON.stringify(coordinate)).join(", ")})`,
    `tolerance_cm = _measure_ray_length_cm(design.unitsManager, ${JSON.stringify(plan.tolerance)})`,
    "if tolerance_cm <= 0:",
    '    raise ValueError("tolerance must be positive")',
    ...(plan.maxDistance === undefined
      ? []
      : [
          `max_distance_cm = _measure_ray_length_cm(design.unitsManager, ${JSON.stringify(plan.maxDistance)})`,
          "if max_distance_cm <= 0:",
          '    raise ValueError("maxDistance must be positive")',
        ]),
    `raw_hits = ${hitCall}`,
    `result = _measure_ray_collect(component, design.rootComponent, body, raw_hits, tolerance_cm, ${plan.maxHits})`,
    "if (",
    "    not doc.isValid",
    `    or doc.creationId != ${JSON.stringify(document.creationId)}`,
    "    or design.parentDocument != doc",
    "    or doc.isModified",
    "    or design.timeline.markerPosition != marker_position",
    `    or ${componentIdentityCheck}`,
    "    or not component.isValid",
    "    or not body.isValid",
    `    or body.entityToken != ${JSON.stringify(plan.bodyToken)}`,
    "    or body.parentComponent != component",
    "):",
    '    raise RuntimeError("Pinned ray-intersection source changed during read")',
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

/** Fusion returns each intersected face once, at its first ray intersection. */
export const cadMethod: CadMethodModule = {
  operation: "measure.ray-intersections",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ({ data }) => rootsFor(readPlan(data)),
  conditions: {},
  definitions: sourceDefinitions,
  sources: sourceReferences,
  selectSourcePlan: ({ data }) => {
    const plan = readPlan(data);
    const nullArguments = new Map<string, readonly string[]>();
    if (plan.bodyName === undefined)
      nullArguments.set("_measure_ray_body", ["name"]);
    if (!plan.component.root && plan.component.name === undefined)
      nullArguments.set("_measure_ray_token_component", ["name"]);
    if (plan.maxDistance === undefined)
      nullArguments.set("_measure_ray_hits_for_body", ["max_distance_cm"]);
    return {
      definitions: sourceDefinitions,
      sources: sourceReferences.map((reference) => {
        const argumentsToSpecialize = nullArguments.get(reference.symbol);
        return argumentsToSpecialize === undefined
          ? reference
          : { ...reference, nullArguments: argumentsToSpecialize };
      }),
    };
  },
  buildWrapper,
};
