import type { CadMethodModule } from "../types";
import type { JsonValue } from "../../contracts";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/pose-list.py";

const validatePoseListInput = (data: JsonValue): void => {
  if (data === null || typeof data !== "object" || Array.isArray(data))
    throw new Error("Operation data must be an object");
  if (
    Reflect.get(data, "schemaVersion") !== 1 ||
    Reflect.get(data, "frame") !== "component"
  )
    throw new Error(
      "GM18 pose operations require schemaVersion:1 and frame:component"
    );
  const unknown = Object.keys(data).filter(
    (key) => key !== "schemaVersion" && key !== "frame"
  );
  if (unknown.length)
    throw new Error(
      `pose.list does not support inputs: ${unknown.sort().join(", ")}`
    );
};

export const cadMethod: CadMethodModule = {
  operation: "pose.list",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ["_cad_document_design", "pose_list"],
  conditions: {},
  definitions: [
    ...cadDocumentPinDefinitions,
    {
      symbol: "pose_list",
      sourceId: "pose.list.handler",
      dependencies: [{ symbol: "json" }, { symbol: "_pose_list_cast" }],
    },
    {
      symbol: "_pose_list_cast",
      sourceId: "pose.list.cast",
      dependencies: [],
    },
    {
      symbol: "json",
      sourceId: "pose.list.json",
      dependencies: [],
    },
  ],
  sources: [
    ...cadDocumentPinSources,
    {
      id: "pose.list.handler",
      filename,
      symbol: "pose_list",
    },
    {
      id: "pose.list.cast",
      filename,
      symbol: "_pose_list_cast",
      importName: "typing.cast",
    },
    {
      id: "pose.list.json",
      filename,
      symbol: "json",
      importName: "json",
    },
  ],
  typingSources: [
    ...cadDocumentTypingSources.filter(({ symbol }) =>
      ["_CAD_PROTOCOL", "Callable", "_CadProducts"].includes(symbol)
    ),
  ],
  buildWrapper: ({ data }) => {
    validatePoseListInput(data);
    return [
      "import adsk.core",
      'doc = _pose_list_cast("adsk.core.Document", globals()["__swarm_document__"])',
      "design = _cad_document_design(doc)",
      "print(json.dumps(pose_list(design.rootComponent, doc.name, doc.creationId), allow_nan=False))",
      "",
    ].join("\n");
  },
};
