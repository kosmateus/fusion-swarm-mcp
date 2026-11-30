import type { CadMethodModule } from "../types";
import type { JsonValue } from "../../contracts";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";
import { cadRootHistoryHealthPlan } from "./shared/root-history-health";

const filename = "src/cad/methods/history-recompute.py";
const healthPassedSymbol = "_cad_root_history_health_passed";
const healthPassedSourceId = "history.recompute.health-passed";
const documentSymbols = new Set([
  "_cad_document_cast",
  "_cad_document_fusion",
  "_cad_document_design",
]);

const assertEmptyInput = (data: JsonValue): void => {
  if (
    data === null ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    Object.keys(data).length !== 0
  ) {
    throw new Error("history.recompute data must be an empty object");
  }
};

export const cadMethod: CadMethodModule = {
  operation: "history.recompute",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ({ data }) => {
    assertEmptyInput(data);
    return [
      "_history_recompute",
      "_cad_document_design",
      "_cad_root_history_health_report",
    ];
  },
  conditions: {},
  definitions: [
    ...cadDocumentDefinitions.filter(({ symbol }) =>
      documentSymbols.has(symbol)
    ),
    {
      symbol: "_history_recompute",
      sourceId: "history.recompute.handler",
      dependencies: [
        { symbol: "_cad_document_cast" },
        { symbol: "_cad_document_fusion" },
      ],
    },
    ...cadRootHistoryHealthPlan.definitions.filter(
      ({ symbol }) => symbol !== healthPassedSymbol
    ),
    {
      symbol: healthPassedSymbol,
      sourceId: healthPassedSourceId,
      dependencies: [],
    },
  ],
  sources: [
    ...cadDocumentSources.filter(({ symbol }) => documentSymbols.has(symbol)),
    {
      id: "history.recompute.handler",
      filename,
      symbol: "_history_recompute",
    },
    {
      id: healthPassedSourceId,
      filename,
      symbol: healthPassedSymbol,
    },
    ...cadRootHistoryHealthPlan.sources.filter(
      ({ symbol }) => symbol !== healthPassedSymbol
    ),
  ],
  typingSources: [
    ...cadDocumentTypingSources.filter(({ symbol }) =>
      ["_CAD_PROTOCOL", "_CadProducts"].includes(symbol)
    ),
    ...cadRootHistoryHealthPlan.typingSources,
  ],
  buildWrapper: ({ data }) => {
    assertEmptyInput(data);
    return [
      "import json",
      'doc = _cad_document_cast(object, globals()["__swarm_document__"])',
      "design = _cad_document_design(doc)",
      "if design.parentDocument != doc:",
      '    raise RuntimeError("Design no longer belongs to the pinned document")',
      "_history_recompute(design)",
      "if design.parentDocument != doc:",
      '    raise RuntimeError("Design no longer belongs to the pinned document")',
      "_report = _cad_root_history_health_report(design, True)",
      "print(json.dumps(_report, allow_nan=False))",
      "",
    ].join("\n");
  },
};
