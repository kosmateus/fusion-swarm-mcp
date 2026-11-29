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
    const serializedData = JSON.stringify(data);
    const pinLiteral = JSON.stringify(document);
    const pinPlan = documentPinPlan(document);
    const sourceDocumentLine = pinPlan.conditions.documentPinNarrowNameCID
      ? 'source_document = cast("adsk.core.Document", doc)'
      : "source_document = doc";
    return [
      "import adsk.core",
      "import json",
      `data = cast("object", json.loads(${JSON.stringify(serializedData)}))`,
      `document_pin = cast("dict[str, object]", ${pinLiteral})`,
      "app = adsk.core.Application.get()",
      ...pinPlan.selectionLines({
        app: "app",
        pin: "document_pin",
      }),
      sourceDocumentLine,
      "print(json.dumps(checkpoint_open(app, source_document, data), allow_nan=False))",
      "",
    ].join("\n");
  },
};
