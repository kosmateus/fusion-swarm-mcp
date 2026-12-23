import type {
  CadSourceDefinition,
  CadSourceReference,
  CadMethodBuildInput,
  CadMethodModule,
} from "../types";
import type { JsonValue } from "../../contracts";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/measure-draft.py";

type MeasureDraftMethod = "analytic" | "native";

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const methodFor = (data: JsonValue): MeasureDraftMethod => {
  if (!isRecord(data)) throw new Error("Operation data must be an object");
  const method = data["method"];
  if (method === undefined || method === "analytic") return "analytic";
  if (method === "native") return "native";
  throw new Error("method must be analytic or native");
};

const sourceId = (symbol: string) => `measure.draft.${symbol}`;

const dependencies: Readonly<Record<string, readonly string[]>> = {
  _measure_draft_math: [],
  _measure_draft_re: [],
  _measure_draft_cast: [],
  _measure_draft_fields: [],
  _measure_draft_validate: ["_measure_draft_fields"],
  _measure_draft_contract: [],
  _measure_draft_expression: ["_measure_draft_math", "_measure_draft_re"],
  _measure_draft_angle: ["_measure_draft_expression"],
  _measure_draft_point: ["_measure_draft_expression"],
  _measure_draft_direction: ["_measure_draft_math"],
  _measure_draft_face: ["_measure_draft_direction", "_measure_draft_point"],
  _measure_draft_pull: ["_measure_draft_direction"],
  _measure_draft_dot: [],
  _measure_draft_degrees: ["_measure_draft_math"],
  _measure_draft: [
    "_measure_draft_cast",
    "_measure_draft_validate",
    "_measure_draft_contract",
    "_measure_draft_angle",
    "_measure_draft_face",
    "_measure_draft_pull",
    "_measure_draft_dot",
    "_measure_draft_degrees",
  ],
  _measure_draft_native: [
    "_measure_draft_cast",
    "_measure_draft_validate",
    "_measure_draft_contract",
  ],
};

const measureDraftDefinitions: readonly CadSourceDefinition[] = Object.entries(
  dependencies
).map(([symbol, requires]) => ({
  symbol,
  sourceId: sourceId(symbol),
  dependencies: requires.map((dependency) => ({ symbol: dependency })),
}));

const measureDraftSources: readonly CadSourceReference[] = [
  {
    id: sourceId("_measure_draft_math"),
    filename,
    symbol: "_measure_draft_math",
    importName: "math",
  },
  {
    id: sourceId("_measure_draft_re"),
    filename,
    symbol: "_measure_draft_re",
    importName: "re",
  },
  {
    id: sourceId("_measure_draft_cast"),
    filename,
    symbol: "_measure_draft_cast",
    importName: "typing.cast",
  },
  ...Object.keys(dependencies)
    .filter(
      (symbol) =>
        ![
          "_measure_draft_math",
          "_measure_draft_re",
          "_measure_draft_cast",
        ].includes(symbol)
    )
    .map((symbol) => ({
      id: sourceId(symbol),
      filename,
      symbol,
    })),
];

const methodDefinitions: readonly CadSourceDefinition[] = [
  ...cadDocumentPinDefinitions,
  ...measureDraftDefinitions,
];

const methodSources: readonly CadSourceReference[] = [
  ...cadDocumentPinSources,
  ...measureDraftSources,
];

const documentPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

export const cadMethod: CadMethodModule = {
  operation: "measure.draft",
  resultMode: "none",
  roots: ({ data, document }) => {
    const method = methodFor(data);
    return [
      method === "native" ? "_measure_draft_native" : "_measure_draft",
      ...documentPlan(document).roots,
      ...(method === "native" ? [] : ["_cad_document_design"]),
    ];
  },
  conditions: ({ document }) => documentPlan(document).conditions,
  definitions: methodDefinitions,
  sources: methodSources,
  typeCheckSources: [
    ...cadDocumentTypingSources,
    {
      id: sourceId("_measure_draft_protocol"),
      filename,
      symbol: "_MEASURE_DRAFT_PROTOCOL",
      importName: "typing.Protocol",
      guard: "_MEASURE_DRAFT_TYPE_CHECKING",
      typeOnly: true,
    },
    {
      id: sourceId("_MeasureDraftUnitsManager"),
      filename,
      symbol: "_MeasureDraftUnitsManager",
      guard: "_MEASURE_DRAFT_TYPE_CHECKING",
      typeOnly: true,
    },
  ],
  buildWrapper: ({ data, document }) => {
    const method = methodFor(data);
    const pin = JSON.stringify(document);
    if (!pin) throw new Error("measure.draft requires an exact document pin");
    const plan = documentPlan(document);
    const selectionLines = plan.selectionLines({
      pin: "pin",
    });
    const dataLiteral = JSON.stringify(JSON.stringify(data));
    if (!dataLiteral)
      throw new Error("measure.draft requires JSON-compatible input data");
    const lines = [
      "import adsk.core",
      "import json",
      "app = adsk.core.Application.get()",
      `pin: dict[str, object] = ${pin}`,
      ...selectionLines,
      ...(method === "native"
        ? [
            `data: dict[str, object] = _measure_draft_cast("dict[str, object]", json.loads(${dataLiteral}))`,
            "print(json.dumps(_measure_draft_native(doc.name, data), allow_nan=False))",
          ]
        : [
            "design = _cad_document_design(doc)",
            `data: dict[str, object] = _measure_draft_cast("dict[str, object]", json.loads(${dataLiteral}))`,
            "print(json.dumps(_measure_draft(doc.name, design.unitsManager, data), allow_nan=False))",
          ]),
      "",
    ];
    return lines.join("\n");
  },
};
