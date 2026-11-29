import type { CadMethodBuildInput, CadMethodModule } from "../types";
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

const filename = "src/cad/methods/view-compare.py";

const definitions = [
  {
    symbol: "view_compare",
    sourceId: "view.compare.handler",
    dependencies: [
      { symbol: "_cad_readonly_input_path" },
      { symbol: "_cad_readonly_input_suffix_check" },
      { symbol: "_cad_readonly_input_file" },
      { symbol: "_cad_file_metadata" },
      { symbol: "_cad_document_cast" },
    ],
  },
  ...cadReadOnlyFileDefinitions,
  ...cadDocumentPinDefinitions,
] as const;

const sources = [
  {
    id: "view.compare.handler",
    filename,
    symbol: "view_compare",
  },
  ...cadReadOnlyFileSources,
  ...cadDocumentPinSources,
] as const;

const pinPlan = (input: CadMethodBuildInput) =>
  cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

export const cadMethod: CadMethodModule = {
  operation: "view.compare",
  resultMode: "none",
  roots: (input) => ["view_compare", ...pinPlan(input).roots],
  conditions: (input) => pinPlan(input).conditions,
  definitions,
  sources,
  typingSources: [
    ...cadReadOnlyFileTypingSources,
    ...cadDocumentPinTypingSources,
  ],
  buildWrapper: ({ data, document }) => {
    const encodedData = JSON.stringify(JSON.stringify(data));
    const encodedPin = JSON.stringify(document);
    const documentPlan = pinPlan({ data, document });
    if (!encodedData || !encodedPin)
      throw new Error(
        "view.compare requires JSON-compatible inputs and a document pin"
      );
    const isNameCID = documentPlan.conditions.documentPinNarrowNameCID;
    const selectionLines = documentPlan.selectionLines({
      pin: isNameCID ? encodedPin : "pin",
    });

    return [
      "import adsk.core",
      "import json",
      "app = adsk.core.Application.get()",
      ...(!isNameCID ? [`pin: dict[str, object] = ${encodedPin}`] : []),
      ...selectionLines,
      `data = _cad_document_cast("dict[str, object]", json.loads(${encodedData}))`,
      "print(json.dumps(view_compare(data), allow_nan=False))",
      "",
    ].join("\n");
  },
};
