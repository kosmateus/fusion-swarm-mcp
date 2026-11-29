import type { DocumentPin } from "../../contracts";
import type { CadMethodModule } from "../types";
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

const filename = "src/cad/methods/checkpoint-open.py";

const documentPinPlan = (document: DocumentPin) =>
  cadDocumentPinPlan(document, {
    knownPinDictionary: true,
    narrowNameCID: true,
  });

export const cadMethod: CadMethodModule = {
  operation: "checkpoint.open",
  resultMode: "none",
  roots: ({ document }) => [
    ...documentPinPlan(document).roots,
    "checkpoint_open",
  ],
  conditions: ({ document }) => documentPinPlan(document).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    ...cadReadOnlyFileDefinitions,
    {
      symbol: "checkpoint_open",
      sourceId: "checkpoint.open.handler",
      dependencies: [
        { symbol: "cast" },
        { symbol: "_cad_readonly_input_path" },
        { symbol: "_cad_readonly_input_file" },
        { symbol: "_cad_readonly_input_suffix_check" },
      ],
    },
    {
      symbol: "cast",
      sourceId: "checkpoint.open.cast",
      dependencies: [],
    },
  ],
  sources: [
    ...cadDocumentPinSources,
    ...cadReadOnlyFileSources,
    {
      id: "checkpoint.open.handler",
      filename,
      symbol: "checkpoint_open",
    },
    {
      id: "checkpoint.open.cast",
      filename,
      symbol: "cast",
      importName: "typing.cast",
    },
  ],
  typingSources: [
    ...cadDocumentPinTypingSources,
    ...cadReadOnlyFileTypingSources,
  ],
  buildWrapper: ({ data, document }) => {
    if (data === null || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("checkpoint.open data must be an object");
    }
    const entries = Object.entries(data);
    const keys = entries.map(([key]) => key);
    const missing = keys.includes("path") ? [] : ["path"];
    const unsupported = keys.filter((key) => key !== "path").sort();
    if (missing.length > 0 || unsupported.length > 0) {
      throw new Error(
        `Missing inputs: ${JSON.stringify(missing)}; unsupported inputs: ${JSON.stringify(unsupported)}`
      );
    }
    const path = entries.find(([key]) => key === "path")?.[1];
    if (typeof path !== "string") {
      throw new Error("path must be a nonempty absolute Fusion-machine path");
    }

    const pinLiteral = JSON.stringify(document);
    const pinPlan = documentPinPlan(document);
    const sourceDocumentLine = pinPlan.conditions.documentPinNarrowNameCID
      ? 'source_document = cast("adsk.core.Document", doc)'
      : "source_document = doc";
    return [
      "import adsk.core",
      "import json",
      `path = ${JSON.stringify(path)}`,
      `document_pin = cast("dict[str, object]", ${pinLiteral})`,
      "app = adsk.core.Application.get()",
      ...pinPlan.selectionLines({
        app: "app",
        pin: "document_pin",
      }),
      sourceDocumentLine,
      "print(json.dumps(checkpoint_open(app, source_document, path), allow_nan=False))",
      "",
    ].join("\n");
  },
};
