import type { DocumentPin, JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/pose-delete.py";

const poseDeleteDefinitions = [
  {
    symbol: "_pose_delete_json",
    sourceId: "pose.delete.json",
    dependencies: [],
  },
  {
    symbol: "_POSE_DELETE_GROUP",
    sourceId: "pose.delete.group",
    dependencies: [],
  },
  {
    symbol: "_POSE_DELETE_INDEX",
    sourceId: "pose.delete.index",
    dependencies: [],
  },
  {
    symbol: "_pose_delete_read_index",
    sourceId: "pose.delete.read-index",
    dependencies: [
      { symbol: "_POSE_DELETE_GROUP" },
      { symbol: "_POSE_DELETE_INDEX" },
      { symbol: "_pose_delete_json" },
      { symbol: "_cad_document_cast" },
    ],
  },
  {
    symbol: "_pose_delete_write_index",
    sourceId: "pose.delete.write-index",
    dependencies: [
      { symbol: "_POSE_DELETE_GROUP" },
      { symbol: "_POSE_DELETE_INDEX" },
      { symbol: "_pose_delete_json" },
    ],
  },
  {
    symbol: "pose_delete",
    sourceId: "pose.delete.handler",
    dependencies: [
      { symbol: "_pose_delete_read_index" },
      { symbol: "_pose_delete_write_index" },
      { symbol: "_cad_document_cast" },
    ],
  },
] as const;

const poseDeletePinPlan = (document: DocumentPin) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const isRecord = (
  data: JsonValue
): data is { readonly [key: string]: JsonValue } =>
  data !== null && typeof data === "object" && !Array.isArray(data);

interface PoseDeleteInput {
  readonly name: string;
  readonly confirm: true;
}

const readInput = (data: JsonValue): PoseDeleteInput => {
  if (!isRecord(data)) throw new Error("Command data must be an object");
  if (data["schemaVersion"] !== 1 || data["frame"] !== "component")
    throw new Error(
      "GM18 pose operations require schemaVersion:1 and frame:component"
    );

  const required = ["schemaVersion", "frame", "name", "confirm"];
  const missing = required.filter((key) => !Object.hasOwn(data, key)).sort();
  const unsupported = Object.keys(data)
    .filter((key) => !required.includes(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: [${missing.map((key) => `'${key}'`).join(", ")}]; unsupported inputs: [${unsupported.map((key) => `'${key}'`).join(", ")}]`
    );

  const name = data["name"];
  if (typeof name !== "string" || !name.trim())
    throw new Error("name must be a nonempty string");

  const confirm = data["confirm"];
  if (typeof confirm !== "boolean") throw new Error("confirm must be boolean");
  if (confirm !== true)
    throw new Error("This operation requires confirm: true");
  return { name, confirm };
};

const poseDeleteTypingSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(
    ({ symbol }) =>
      symbol === "Callable" ||
      symbol === "_CAD_PROTOCOL" ||
      symbol === "_CadProducts"
  ),
];

export const cadMethod: CadMethodModule = {
  operation: "pose.delete",
  resultMode: "none",
  roots: (input) => [
    "pose_delete",
    "_cad_document_design",
    ...poseDeletePinPlan(input.document).roots,
  ],
  conditions: (input) => poseDeletePinPlan(input.document).conditions,
  definitions: [...cadDocumentPinDefinitions, ...poseDeleteDefinitions],
  sources: [
    ...cadDocumentPinSources,
    {
      id: "pose.delete.json",
      filename,
      symbol: "_pose_delete_json",
      importName: "json",
    },
    ...poseDeleteDefinitions
      .filter(({ symbol }) => symbol !== "_pose_delete_json")
      .map(({ symbol, sourceId }) => ({
        id: sourceId,
        filename,
        symbol,
      })),
  ],
  typingSources: poseDeleteTypingSources,
  buildWrapper: ({ data, document }: CadMethodBuildInput) => {
    const input = readInput(data);
    const pinLiteral = JSON.stringify(document);
    if (!pinLiteral)
      throw new Error("pose.delete requires an exact document pin");

    return [
      "import adsk.core",
      "import json",
      "application = adsk.core.Application.get()",
      `pin: dict[str, object] = ${pinLiteral}`,
      ...poseDeletePinPlan(document).selectionLines({ app: "application" }),
      "design = _cad_document_design(doc)",
      'root_value = _cad_document_cast("object", design.rootComponent)',
      "root = root_value",
      "if root is None or not hasattr(root, 'attributes'):",
      "    raise ValueError('Pose manifest requires root-component attributes')",
      'attributes_value = _cad_document_cast("object", getattr(root, "attributes"))',
      "if attributes_value is None:",
      "    raise ValueError('Pose manifest requires root-component attributes')",
      'attributes = _cad_document_cast("adsk.core.Attributes", attributes_value)',
      `print(json.dumps(pose_delete(attributes, ${JSON.stringify(input.name)}, ${input.confirm ? "True" : "False"}, doc.name, doc.creationId), allow_nan=False))`,
      "",
    ].join("\n");
  },
};
