import type { JsonValue } from "../../contracts";
import type { CadMethodModule } from "../types";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadRootHistoryHealthDefinitions,
  cadRootHistoryHealthSources,
  cadRootHistoryHealthPlan,
} from "./shared/root-history-health";

const filename = "src/cad/methods/status.py";
const documentSymbols = new Set([
  "_cad_document_cast",
  "_cad_document_fusion",
  "_cad_document_design",
]);
const historySymbols = new Set([
  "_CAD_ROOT_HISTORY_HEALTH_KINDS",
  "_cad_root_history_health_kind",
  "_cad_root_history_health_owner",
  "_cad_root_history_health_ref",
  "_cad_root_history_health_key",
  "_cad_root_history_health_state_name",
  "_cad_root_history_health_items",
  "_cad_root_history_health_measure",
]);

const assertEmptyInput = (data: JsonValue): void => {
  if (
    data === null ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    Object.keys(data).length !== 0
  )
    throw new Error("status accepts no inputs");
};

export const cadMethod: CadMethodModule = {
  operation: "status",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ({ data }) => {
    assertEmptyInput(data);
    return ["_cad_status", "_cad_document_design"];
  },
  conditions: {},
  definitions: [
    ...cadDocumentDefinitions.filter(({ symbol }) =>
      documentSymbols.has(symbol)
    ),
    ...cadRootHistoryHealthDefinitions.filter(({ symbol }) =>
      historySymbols.has(symbol)
    ),
    {
      symbol: "_cad_status",
      sourceId: "status.result",
      dependencies: [
        { symbol: "_cad_document_cast" },
        { symbol: "_cad_document_fusion" },
        { symbol: "_cad_root_history_health_measure" },
      ],
    },
  ],
  sources: [
    ...cadDocumentSources.filter(({ symbol }) => documentSymbols.has(symbol)),
    ...cadRootHistoryHealthSources.filter(({ symbol }) =>
      historySymbols.has(symbol)
    ),
    {
      id: "status.result",
      filename,
      symbol: "_cad_status",
    },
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
      "_status = _cad_status(doc, design)",
      "if design.parentDocument != doc:",
      '    raise RuntimeError("Design no longer belongs to the pinned document")',
      "print(json.dumps(_status, allow_nan=False))",
      "",
    ].join("\n");
  },
};
