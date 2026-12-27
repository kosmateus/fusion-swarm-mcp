import type { JsonValue } from "../../contracts";
import type {
  CadApplicationMethodBuildInput,
  CadApplicationMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";
import { cadRootHistoryHealthPlan } from "./shared/root-history-health";

const filename = "src/cad/methods/references-refresh.py";
const sourceId = (symbol: string) => `references.refresh.${symbol}`;

const referenceDependencies = {
  _ReferencesRuntimeContext: [],
  _references_activate_context: ["_references_document_identity"],
  _references_attribute_rows: ["_references_items"],
  _references_binding_checks: [
    "_references_owned_derives",
    "_references_items",
  ],
  _references_cold_editor_owned: [],
  _references_cold_verify: [
    "_references_cold_editor_owned",
    "_references_open_matches",
    "_references_require_result",
    "_references_document_identity",
    "_references_context",
    "_references_preflight",
    "_references_user_parameter_state",
    "_references_project_file",
    "_references_binding_checks",
    "_references_parameters",
  ],
  _references_cold_verify_action: [
    "_references_resolve_context",
    "_references_activate_context",
    "_references_finish_action",
    "_references_cold_verify",
  ],
  _references_collect_graph: [
    "_references_open_matches",
    "_references_public_edges",
    "_references_context",
    "_references_doc_snapshot",
    "_references_target_file",
    "_references_require_result",
    "_references_project_file",
  ],
  _references_context: ["_ReferencesRuntimeContext"],
  _references_current_edges: [
    "_references_forward_inventory",
    "_references_owned_derives",
    "_references_linked_edges",
  ],
  _references_doc_snapshot: [
    "_references_document_identity",
    "_references_feature_health",
    "_references_metadata",
    "_references_forward_inventory",
    "_references_owned_derives",
    "_references_linked_edges",
    "_references_items",
    "_references_user_parameter_state",
    "_references_parameter_value",
    "_references_own_components",
  ],
  _references_document_identity: ["_references_file_identity"],
  _references_edge_id: [],
  _references_edge_snapshot_matches: [],
  _references_edge_version: ["_references_items", "_references_project_file"],
  _references_feature_health: ["_cad_root_history_health_report"],
  _references_file_identity: [],
  _references_find_live_linked: ["_references_items", "_references_edge_id"],
  _references_finish_action: [],
  _references_forward_inventory: [
    "_references_items",
    "_references_own_components",
  ],
  _references_graph_action: ["_references_collect_graph"],
  _references_internal_unit: [],
  _references_items: [],
  _references_linked_edges: [
    "_references_forward_inventory",
    "_references_edge_version",
    "_references_edge_id",
    "_references_items",
  ],
  _references_metadata: [
    "_references_items",
    "_references_own_components",
    "_references_attribute_rows",
    "_references_native_occurrence_token",
    "_references_type",
    "_references_vec",
  ],
  _references_native_occurrence_token: [],
  _references_occurrence_states: [],
  _references_open_file: [
    "_references_open_matches",
    "_references_require_result",
    "_references_document_identity",
    "_references_project_file",
  ],
  _references_open_matches: ["_references_items"],
  _references_own_components: ["_references_items"],
  _references_owned_derives: [
    "_references_forward_inventory",
    "_references_edge_version",
    "_references_edge_id",
    "_references_items",
    "_references_parameter_value",
  ],
  _references_parameter_value: [
    "_references_internal_unit",
    "_references_items",
  ],
  _references_parameters: ["_references_items", "_references_parameter_value"],
  _references_preflight: [
    "_references_document_identity",
    "_references_feature_health",
    "_references_metadata",
    "_references_parameters",
    "_references_public_edges",
    "_references_current_edges",
  ],
  _references_preflight_action: [
    "_references_resolve_context",
    "_references_preflight",
    "_references_finish_action",
  ],
  _references_project_file: ["_references_items", "_references_walk_files"],
  _references_public_edges: [],
  _references_require_result: [],
  _references_resolve_context: [
    "_references_open_matches",
    "_references_document_identity",
    "_references_context",
    "_references_open_file",
  ],
  _references_save: [
    "_references_preflight",
    "_references_edge_snapshot_matches",
    "_references_feature_health",
    "_references_parameters",
    "_references_metadata",
    "_references_document_identity",
  ],
  _references_save_action: [
    "_references_resolve_context",
    "_references_activate_context",
    "_references_finish_action",
    "_references_save",
  ],
  _references_sdk_update_action: [
    "_references_resolve_context",
    "_references_activate_context",
    "_references_finish_action",
    "_references_update",
  ],
  _references_target_file: ["_references_project_file"],
  _references_type: [],
  _references_update: [
    "_references_preflight",
    "_references_edge_snapshot_matches",
    "_references_user_parameter_state",
    "_references_occurrence_states",
    "_references_binding_checks",
    "_references_find_live_linked",
  ],
  _references_user_parameter_state: [
    "_references_items",
    "_references_parameter_value",
  ],
  _references_vec: [],
  _references_walk_files: ["_references_items", "_references_walk_files"],
} as const satisfies Readonly<Record<string, readonly string[]>>;

type ReferencesSourceSymbol = keyof typeof referenceDependencies;

const referencesDefinitions: readonly CadSourceDefinition[] = Object.entries(
  referenceDependencies
).map(([symbol, dependencies]) => ({
  symbol,
  sourceId: sourceId(symbol),
  dependencies: dependencies.map((dependency) => ({ symbol: dependency })),
}));

const referencesSources: readonly CadSourceReference[] = Object.keys(
  referenceDependencies
).map((symbol) => ({
  id: sourceId(symbol),
  filename,
  symbol,
  ...(symbol === "_ReferencesRuntimeContext" ? { members: ["__init__"] } : {}),
}));

const referencesTypeSymbols = [
  "JsonValue",
  "JsonObject",
  "_CadItem",
  "_ReferencesResultT",
  "_CadItemCollection",
  "_ReferencesContext",
  "_ReferencesDataProject",
  "_ReferencesDataFolder",
  "_ReferencesDataFile",
  "_ReferencesDataManager",
  "_ReferencesAttribute",
  "_ReferencesAttributeOwner",
  "_ReferencesProducts",
  "_ReferencesDocumentReference",
  "_ReferencesDocument",
  "_ReferencesOwnedDocument",
  "_ReferencesCommand",
  "_ReferencesCommandDefinitions",
  "_ReferencesSelections",
  "_ReferencesUserInterface",
  "_ReferencesDocuments",
  "_ReferencesApplication",
  "_ReferencesPoint",
  "_ReferencesUnitsManager",
  "_ReferencesParameter",
  "_ReferencesSnapshots",
  "_ReferencesTimeline",
  "_ReferencesDesign",
  "_ReferencesOccurrence",
  "_ReferencesFeatureCollection",
  "_ReferencesComponent",
  "_ReferencesStyle",
  "_ReferencesBoundingBox",
  "_ReferencesBody",
  "_ReferencesFeature",
  "_ReferencesEdge",
  "_ReferencesPlanEdge",
  "_ReferencesInput",
  "_ReferencesForwardInventory",
  "_ReferencesSnapshot",
  "_ReferencesRawEdge",
  "_ReferencesBindings",
  "_ReferencesBinding",
  "_ReferencesBindingWithAlias",
] as const;

const referencesTypeImportPairs = [
  ["_Protocol", "typing.Protocol"],
  ["_CadTypeAlias", "typing.TypeAlias"],
  ["_CadTypedDict", "typing.TypedDict"],
  ["_CadTypeVar", "typing.TypeVar"],
  ["Callable", "collections.abc.Callable"],
  ["Generator", "collections.abc.Generator"],
  ["Iterable", "collections.abc.Iterable"],
  ["Mapping", "collections.abc.Mapping"],
  ["Sequence", "collections.abc.Sequence"],
] as const;

const referencesTypeImports: readonly CadSourceReference[] =
  referencesTypeImportPairs.map(([symbol, importName]) => ({
    id: sourceId(`type-import.${symbol}`),
    filename,
    symbol,
    importName,
  }));

const referencesTypeSources: readonly CadSourceReference[] = [
  ...referencesTypeImports,
  ...referencesTypeSymbols.map((symbol) => ({
    id: sourceId(`type.${symbol}`),
    filename,
    symbol,
    guard: "_CAD_TYPE_CHECKING",
    typeOnly: true,
  })),
];

const sharedDocumentSymbols = new Set([
  "_cad_document_cast",
  "_cad_document_fusion",
]);
const sharedDocumentDefinitions = cadDocumentDefinitions.filter(({ symbol }) =>
  sharedDocumentSymbols.has(symbol)
);
const sharedDocumentSources = cadDocumentSources.filter(({ symbol }) =>
  sharedDocumentSymbols.has(symbol)
);

const inputIsRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const readInput = (
  value: JsonValue
): {
  readonly action: string;
  readonly payload: { readonly [key: string]: JsonValue };
} => {
  if (!inputIsRecord(value))
    throw new Error("references.refresh private input must be an object");
  const keys = Object.keys(value).sort();
  if (keys.length !== 2 || keys[0] !== "action" || keys[1] !== "data")
    throw new Error(
      "references.refresh private input must contain only action and data"
    );
  const action = value["action"];
  const payload = value["data"];
  if (
    typeof action !== "string" ||
    ![
      "graph",
      "preflight",
      "sdkUpdate",
      "nativeUpdate",
      "save",
      "coldVerify",
    ].includes(action)
  )
    throw new Error("Unknown private references.refresh SDK action");
  if (payload === undefined || !inputIsRecord(payload))
    throw new Error("references.refresh action data must be an object");
  return { action, payload };
};

const actionRoots = {
  graph: "_references_graph_action",
  preflight: "_references_preflight_action",
  sdkUpdate: "_references_sdk_update_action",
  save: "_references_save_action",
  coldVerify: "_references_cold_verify_action",
} as const satisfies Readonly<Record<string, ReferencesSourceSymbol>>;

const candidateStatus = "candidate-unqualified" as const;

const nativeCapability = {
  port: "application-owned request-bound one-shot UI watcher",
  requiredOperations: [
    "armWatcher(requestId, operationId, exactDocumentIdentity, commandId) before UpdateAllLatestCmd.execute",
    "watcherStatus(requestId, operationId) returning a one-shot receipt bound to the same document and command",
  ],
  currentRoute: "read-only UiSnapshotPort; no watcher arm or receipt port",
  rule: "Do not execute UpdateAllLatestCmd or claim watcher evidence without this capability.",
} as const;

const buildWrapper = (input: CadApplicationMethodBuildInput): string => {
  const { action, payload } = readInput(input.data);
  if (action === "nativeUpdate") {
    return [
      "import json",
      "_result = {",
      '    "status": "blocked",',
      '    "actionSubmitted": False,',
      '    "notStarted": True,',
      '    "candidateUnqualified": True,',
      '    "reason": "requestBoundOneShotWatcherUnavailable",',
      `    "requiredCapability": ${JSON.stringify(nativeCapability)},`,
      "}",
      "print(json.dumps(_result, allow_nan=False))",
      "",
    ].join("\n");
  }

  const runtimeAction = actionRoots[action as keyof typeof actionRoots];
  if (!runtimeAction)
    throw new Error(`Unsupported references.refresh action: ${action}`);
  const payloadSource = JSON.stringify(JSON.stringify(payload));
  const imports = [
    "import adsk.core",
    "import adsk.fusion",
    "import json",
    "from typing import cast as _cad_cast",
    ...(action === "graph" ? ["import sys"] : []),
    ...(action === "save" ? ["import time"] : []),
  ];
  return [
    ...imports,
    "application = _cad_cast(",
    '    "_ReferencesApplication", adsk.core.Application.get()',
    ")",
    `_data = _cad_cast("_ReferencesInput", json.loads(${payloadSource}))`,
    `result = ${runtimeAction}(application, _data)`,
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

export const cadMethodQualification = candidateStatus;

export const cadMethod: CadApplicationMethodModule = {
  operation: "references.refresh",
  target: { kind: "application" },
  roots: (input) => {
    const { action } = readInput(input.data);
    return action === "nativeUpdate"
      ? []
      : [actionRoots[action as keyof typeof actionRoots]];
  },
  conditions: {},
  definitions: [
    ...sharedDocumentDefinitions,
    ...cadRootHistoryHealthPlan.definitions,
    ...referencesDefinitions,
  ],
  sources: [
    ...sharedDocumentSources,
    ...cadRootHistoryHealthPlan.sources,
    ...referencesSources,
  ],
  typeCheckSources: [
    ...cadDocumentTypingSources.filter(
      ({ symbol }) => symbol === "_CAD_PROTOCOL" || symbol === "_CadProducts"
    ),
    ...cadRootHistoryHealthPlan.typingSources,
    ...referencesTypeSources,
  ],
  buildWrapper,
};
