import type { JsonValue } from "../../contracts";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import {
  cadDocumentHostBindingTypeCheckSources,
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadJointMotionDefinitions,
  cadJointMotionSources,
} from "./shared/joint-motion";

const filename = "src/cad/methods/joint-planar.py";
const typingFilename = "src/cad/methods/joint-planar.types.py";
const sourceId = (symbol: string) => `joint.planar.${symbol}`;

const dependencies: Readonly<Record<string, readonly string[]>> = {
  json: [],
  math: [],
  _joint_planar_reference: [],
  _joint_planar_resolve: ["_joint_planar_reference"],
  _joint_planar_assert_current: ["_joint_planar_reference"],
  _joint_planar_owner_component: ["_cad_document_cast"],
  _joint_planar_owner_body: ["_cad_document_cast"],
  _joint_planar_reference_scope: [],
  _joint_planar_occurrence: ["_cad_joint_motion_type_name"],
  _joint_planar_point: [
    "_cad_joint_motion_type_name",
    "_joint_planar_reference_scope",
  ],
  _joint_planar_point_construction: [
    "_joint_planar_point",
    "_joint_planar_owner_component",
  ],
  _joint_planar_point_vertex: [
    "_joint_planar_point",
    "_joint_planar_owner_body",
  ],
  _joint_planar_unit_vector: ["math"],
  _joint_planar_direction_infinite: [
    "_cad_joint_motion_type_name",
    "_joint_planar_unit_vector",
  ],
  _joint_planar_direction_segment: [
    "_cad_joint_motion_type_name",
    "_joint_planar_unit_vector",
  ],
  _joint_planar_axis: [
    "_cad_joint_motion_type_name",
    "_joint_planar_reference_scope",
  ],
  _joint_planar_axis_construction: [
    "_joint_planar_axis",
    "_joint_planar_direction_infinite",
    "_joint_planar_owner_component",
  ],
  _joint_planar_axis_edge: [
    "_joint_planar_axis",
    "_joint_planar_direction_segment",
    "_joint_planar_owner_body",
  ],
  _joint_planar_history: [],
  _joint_planar_pose: ["_joint_planar_unit_vector", "math"],
  _joint_planar_duplicate_name: [],
  _joint_planar_readback: [
    "_cad_joint_motion_type_name",
    "_joint_planar_unit_vector",
    "_joint_planar_pose",
  ],
  _joint_planar_create: [
    "_cad_document_design",
    "_cad_document_cast",
    "_cad_document_fusion",
    "json",
    "_joint_planar_reference",
    "_joint_planar_resolve",
    "_joint_planar_assert_current",
    "_joint_planar_occurrence",
    "_joint_planar_history",
    "_joint_planar_pose",
    "_joint_planar_duplicate_name",
    "_joint_planar_readback",
  ],
};

const jointMotionSymbols = new Set([
  "_cad_joint_motion_cast",
  "_cad_joint_motion_type_name",
]);
const documentDesignTypingSymbols = new Set([
  "Callable",
  "_CAD_PROTOCOL",
  "_CadProducts",
]);
const pointResolverByKind = {
  point: "_joint_planar_point_construction",
  vertex: "_joint_planar_point_vertex",
} as const;
const axisResolverByKind = {
  axis: "_joint_planar_axis_construction",
  edge: "_joint_planar_axis_edge",
} as const;

const typingSymbols = [
  "Protocol",
  "_JointPlanarEntity",
  "_JointPlanarComponentEntity",
  "_JointPlanarAxisEntity",
] as const;
const pointOwnerTypingSymbols = {
  point: ["_JointPlanarComponentEntity"],
  vertex: ["_JointPlanarBodyEntity"],
} as const;
const axisOwnerTypingSymbols = {
  axis: ["_JointPlanarComponentEntity"],
  edge: ["_JointPlanarBodyEntity"],
} as const;

const requiredFields = [
  "name",
  "occurrenceOne",
  "occurrenceTwo",
  "point",
  "normalAxis",
  "primarySlideAxis",
] as const;

interface JointPlanarReference {
  readonly token: string;
  readonly kind: string;
}

interface JointPlanarInput {
  readonly name: string;
  readonly occurrenceOne: JointPlanarReference;
  readonly occurrenceTwo: JointPlanarReference;
  readonly point: JointPlanarReference & { readonly kind: "point" | "vertex" };
  readonly normalAxis: JointPlanarReference & {
    readonly kind: "axis" | "edge";
  };
  readonly primarySlideAxis: JointPlanarReference & {
    readonly kind: "axis" | "edge";
  };
}

const isRecord = (
  value: JsonValue | undefined
): value is { readonly [key: string]: JsonValue } =>
  value !== undefined &&
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value);

const readReference = <Kind extends string>(
  value: JsonValue | undefined,
  field: string,
  allowedKinds: readonly Kind[]
): JointPlanarReference & { readonly kind: Kind } => {
  if (!isRecord(value))
    throw new Error(`${field} must be an exact token reference object`);
  const unsupported = Object.keys(value).filter(
    (key) => key !== "token" && key !== "kind"
  );
  const token = value["token"];
  const kind = value["kind"];
  if (unsupported.length)
    throw new Error(`${field} has unsupported reference fields`);
  if (typeof token !== "string" || !token.trim())
    throw new Error(`${field}.token must be a nonempty string`);
  if (typeof kind !== "string" || !allowedKinds.includes(kind as Kind))
    throw new Error(`${field}.kind is not supported`);
  return {
    token,
    kind: kind as Kind,
  };
};

const readInput = (data: JsonValue): JointPlanarInput => {
  if (!isRecord(data)) throw new Error("Operation data must be an object");
  const missing = requiredFields.filter((field) => !Object.hasOwn(data, field));
  const unsupported = Object.keys(data).filter(
    (field) => !(requiredFields as readonly string[]).includes(field)
  );
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: ${JSON.stringify(missing)}; unsupported inputs: ${JSON.stringify(unsupported)}`
    );
  const name = data["name"];
  if (typeof name !== "string" || !name.trim() || name.includes("\0"))
    throw new Error("name must be a nonempty string");
  return {
    name,
    occurrenceOne: readReference(data["occurrenceOne"], "occurrenceOne", [
      "occurrence",
    ]),
    occurrenceTwo: readReference(data["occurrenceTwo"], "occurrenceTwo", [
      "occurrence",
    ]),
    point: readReference(data["point"], "point", ["point", "vertex"] as const),
    normalAxis: readReference(data["normalAxis"], "normalAxis", [
      "axis",
      "edge",
    ] as const),
    primarySlideAxis: readReference(
      data["primarySlideAxis"],
      "primarySlideAxis",
      ["axis", "edge"] as const
    ),
  };
};

const roots = ({ data }: CadMethodBuildInput): readonly string[] => {
  const input = readInput(data);
  return [
    "_joint_planar_create",
    pointResolverByKind[input.point.kind],
    axisResolverByKind[input.normalAxis.kind],
    axisResolverByKind[input.primarySlideAxis.kind],
  ];
};

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const input = readInput(data);
  const encodedInput = JSON.stringify(JSON.stringify(input));
  const pointResolver = pointResolverByKind[input.point.kind];
  const normalResolver = axisResolverByKind[input.normalAxis.kind];
  const primaryResolver = axisResolverByKind[input.primarySlideAxis.kind];
  return [
    'doc: "_cad_document_fusion.core.Document" = _cad_document_cast("_cad_document_fusion.core.Document", globals()["__swarm_document__"])',
    'design: "_cad_document_fusion.Design" = _cad_document_design(doc)',
    `data: dict[str, object] = _cad_document_cast("dict[str, object]", json.loads(${encodedInput}))`,
    `result = _joint_planar_create(doc, design, data, ${JSON.stringify(document.name)}, ${JSON.stringify(document.creationId)}, ${JSON.stringify(input.point.kind)}, ${JSON.stringify(input.normalAxis.kind)}, ${JSON.stringify(input.primarySlideAxis.kind)}, ${pointResolver}, ${normalResolver}, ${primaryResolver})`,
    "print(json.dumps(result, allow_nan=False, sort_keys=True))",
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "joint.planar",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots,
  conditions: {},
  definitions: [
    ...cadDocumentDefinitions,
    ...cadJointMotionDefinitions.filter(({ symbol }) =>
      jointMotionSymbols.has(symbol)
    ),
    ...Object.entries(dependencies).map(
      ([symbol, requires]): CadSourceDefinition => ({
        symbol,
        sourceId: sourceId(symbol),
        dependencies: requires.map((symbol) => ({ symbol })),
      })
    ),
  ],
  sources: [
    ...cadDocumentSources,
    ...cadJointMotionSources.filter(({ symbol }) =>
      jointMotionSymbols.has(symbol)
    ),
    ...Object.keys(dependencies).map((symbol): CadSourceReference => ({
      id: sourceId(symbol),
      filename,
      symbol,
      ...(symbol === "json" ? { importName: "json" } : {}),
      ...(symbol === "math" ? { importName: "math" } : {}),
    })),
  ],
  typeCheckSources: ({ data }) => {
    const input = readInput(data);
    const selectedSymbols = new Set([
      ...typingSymbols,
      ...pointOwnerTypingSymbols[input.point.kind],
      ...axisOwnerTypingSymbols[input.normalAxis.kind],
      ...axisOwnerTypingSymbols[input.primarySlideAxis.kind],
    ]);
    return [
      ...cadDocumentHostBindingTypeCheckSources,
      ...cadDocumentTypingSources.filter(({ symbol }) =>
        documentDesignTypingSymbols.has(symbol)
      ),
      ...[...selectedSymbols].map((symbol): CadSourceReference => ({
        id: `${sourceId("typing")}.${symbol}`,
        filename: typingFilename,
        symbol,
        ...(symbol === "Protocol" ? { importName: "typing.Protocol" } : {}),
      })),
    ];
  },
  buildWrapper,
};
