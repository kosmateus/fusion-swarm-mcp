import type { CadSourceDefinition, CadSourceReference } from "../../types";

const filename = "src/cad/methods/shared/root-history-health.py";
const sourceId = (symbol: string) => `shared.root-history-health.${symbol}`;

const dependencies: Readonly<Record<string, readonly string[]>> = {
  _cad_root_history_health_cast: [],
  _cad_root_history_health_fusion: [],
  Callable: [],
  _CAD_ROOT_HISTORY_HEALTH_KINDS: [],
  _cad_root_history_health_kind: [
    "_cad_root_history_health_cast",
    "_CAD_ROOT_HISTORY_HEALTH_KINDS",
  ],
  _cad_root_history_health_owner: [
    "_cad_root_history_health_cast",
    "_cad_root_history_health_kind",
  ],
  _cad_root_history_health_ref: [
    "_cad_root_history_health_cast",
    "_cad_root_history_health_kind",
    "_cad_root_history_health_owner",
    "_cad_root_history_health_ref",
  ],
  _cad_root_history_health_key: [
    "_cad_root_history_health_cast",
    "_cad_root_history_health_kind",
    "_cad_root_history_health_ref",
  ],
  _cad_root_history_health_state_name: ["_cad_root_history_health_cast"],
  _cad_root_history_health_items: ["_cad_root_history_health_cast", "Callable"],
  _cad_root_history_health_measure: [
    "_cad_root_history_health_cast",
    "_cad_root_history_health_items",
    "_cad_root_history_health_key",
    "_cad_root_history_health_owner",
    "_cad_root_history_health_ref",
    "_cad_root_history_health_state_name",
  ],
  _cad_root_history_health_passed: [],
  _cad_root_history_health_report: [
    "_cad_root_history_health_cast",
    "_cad_root_history_health_fusion",
    "_cad_root_history_health_items",
    "_cad_root_history_health_measure",
    "_cad_root_history_health_passed",
    "_cad_root_history_health_ref",
  ],
};

export const cadRootHistoryHealthDefinitions: readonly CadSourceDefinition[] =
  Object.entries(dependencies).map(([symbol, requires]) => ({
    symbol,
    sourceId: sourceId(symbol),
    dependencies: requires.map((dependency) => ({ symbol: dependency })),
  }));

export const cadRootHistoryHealthSources: readonly CadSourceReference[] = [
  ...Object.keys(dependencies).map((symbol) => ({
    id: sourceId(symbol),
    filename,
    symbol,
  })),
  {
    id: sourceId("import.cast"),
    filename,
    symbol: "_cad_root_history_health_cast",
    importName: "typing.cast",
  },
  {
    id: sourceId("import.fusion"),
    filename,
    symbol: "_cad_root_history_health_fusion",
    importName: "adsk.fusion",
  },
  {
    id: sourceId("import.callable"),
    filename,
    symbol: "Callable",
    importName: "collections.abc.Callable",
  },
];

/** Minimal recursive root report shared by read-only and recompute adapters. */
export const cadRootHistoryHealthPlan = {
  roots: ["_cad_root_history_health_report"],
  definitions: cadRootHistoryHealthDefinitions,
  sources: cadRootHistoryHealthSources,
  typingSources: [],
} as const;
