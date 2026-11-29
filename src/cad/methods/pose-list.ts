import type { CadMethodBuildInput, CadMethodModule } from "../types";
import type { DocumentPin, JsonValue } from "../../contracts";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/pose-list.py";
const pinPlan = (document: DocumentPin) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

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

const poseListPinPlan = (input: CadMethodBuildInput) => pinPlan(input.document);

export const cadMethod: CadMethodModule = {
  operation: "pose.list",
  resultMode: "none",
  roots: (input) => [
    ...poseListPinPlan(input).roots,
    "_cad_document_design",
    "pose_list",
  ],
  conditions: (input) => poseListPinPlan(input).conditions,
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
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(({ symbol }) =>
      ["Callable", "_CadProducts"].includes(symbol)
    ),
  ],
  buildWrapper: ({ data, document }) => {
    validatePoseListInput(data);
    const pin = JSON.stringify(document);
    const plan = pinPlan(document);
    const narrowNameCID = plan.conditions.documentPinNarrowNameCID;
    const documentType =
      document.version !== undefined && document.version !== null
        ? "_CadPinVersionDocument"
        : document.fileId !== undefined && document.fileId !== null
          ? "_CadPinFileIdDocument"
          : "_CadPinDocument";
    const selection = plan.selectionLines({
      app: narrowNameCID
        ? "app"
        : `_cad_document_cast("_CadPinApplication[${documentType}]", app)`,
      pin: narrowNameCID ? pin : "pin",
    });
    return [
      "import adsk.core",
      ...(narrowNameCID ? [] : [`pin: dict[str, object] = ${pin}`]),
      "app = adsk.core.Application.get()",
      ...selection,
      "design = _cad_document_design(doc)",
      "print(json.dumps(pose_list(design.rootComponent, doc.name, doc.creationId), allow_nan=False))",
      "",
    ].join("\n");
  },
};
