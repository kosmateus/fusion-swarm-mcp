import type { CadMethodModule } from "../types";
import type { DocumentPin, JsonValue } from "../../contracts";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
} from "./shared/document";
import {
  cadReadOnlyFileDefinitions,
  cadReadOnlyFileSources,
  cadReadOnlyFileTypingSources,
} from "./shared/file-readonly";
import { cadFileStatDefinitions, cadFileStatSources } from "./shared/file-stat";

const filename = "src/cad/methods/checkpoint-inspect.py";
const knownDocumentPinPlan = (document: DocumentPin) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const hasPath = (
  data: JsonValue
): data is { readonly [key: string]: JsonValue } =>
  data !== null &&
  typeof data === "object" &&
  !Array.isArray(data) &&
  Object.hasOwn(data, "path");

const checkpointPath = (data: JsonValue): string => {
  if (!hasPath(data) || Object.keys(data).some((key) => key !== "path"))
    throw new Error("checkpoint.inspect accepts only path");
  const value = data["path"];
  if (typeof value !== "string")
    throw new Error("checkpoint.inspect path must be a string");
  return value;
};

export const cadMethod: CadMethodModule = {
  operation: "checkpoint.inspect",
  resultMode: "none",
  roots: ({ document }) => [
    "checkpoint_inspect",
    "_cad_readonly_input_path",
    "_cad_readonly_input_suffix_check",
    "_cad_readonly_input_stat",
    "_cad_file_metadata_size",
    ...knownDocumentPinPlan(document).roots,
  ],
  conditions: ({ document }) => knownDocumentPinPlan(document).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    ...cadReadOnlyFileDefinitions,
    ...cadFileStatDefinitions,
    {
      symbol: "checkpoint_inspect",
      sourceId: "checkpoint.inspect.handler",
      dependencies: [
        { symbol: "_cad_readonly_input_path" },
        { symbol: "_cad_readonly_input_suffix_check" },
        { symbol: "_cad_readonly_input_stat" },
        { symbol: "_cad_file_metadata_size" },
      ],
    },
  ],
  sources: [
    ...cadDocumentPinSources,
    ...cadReadOnlyFileSources,
    ...cadFileStatSources,
    {
      id: "checkpoint.inspect.handler",
      filename,
      symbol: "checkpoint_inspect",
    },
  ],
  typingSources: [
    ...cadDocumentPinTypingSources,
    ...cadReadOnlyFileTypingSources,
  ],
  buildWrapper: ({ data, document }) => {
    const path = checkpointPath(data);
    const pinPlan = knownDocumentPinPlan(document);
    const narrowNameCID = pinPlan.conditions.documentPinNarrowNameCID === true;
    const hasVersion =
      document.version !== undefined && document.version !== null;
    const hasFileId = document.fileId !== undefined && document.fileId !== null;
    const pinDocumentType = hasVersion
      ? "_CadPinVersionDocument"
      : hasFileId
        ? "_CadPinFileIdDocument"
        : "_CadPinDocument";
    return [
      "import adsk.core",
      "import json",
      ...(!narrowNameCID ? ["from typing import cast"] : []),
      narrowNameCID
        ? "app = adsk.core.Application.get()"
        : `app = cast("_CadPinApplication[${pinDocumentType}]", adsk.core.Application.get())`,
      `pin: dict[str, object] = ${JSON.stringify(document)}`,
      ...pinPlan.selectionLines(),
      `print(json.dumps(checkpoint_inspect(${JSON.stringify(path)}), allow_nan=False))`,
      "",
    ].join("\n");
  },
};
