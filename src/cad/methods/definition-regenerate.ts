import type { CadMethodBuildInput, CadMethodModule } from "../types";
import type { JsonValue } from "../../contracts";
import {
  cadDocumentDefinitions,
  cadDocumentHostBindingTypeCheckSources,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
  cadEntityRootBodyContextDefinitions,
  cadEntityRootBodyContextSources,
  cadEntityRootBodyContextTypingSources,
} from "./shared/entity-context";

const filename = "src/cad/methods/definition-regenerate.py";
const sourceId = (symbol: string) => `definition.regenerate.${symbol}`;

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const hasChanges = (data: JsonValue): boolean =>
  isRecord(data) &&
  isRecord(data["parameters"] ?? {}) &&
  Object.keys(data["parameters"] ?? {}).length > 0;

const appliesChanges = (data: JsonValue): boolean =>
  isRecord(data) && data["dryRun"] === false;

const definitionSymbols = new Set([
  "_cad_document_cast",
  "_cad_document_fusion",
  "_cad_document_design",
]);
const definitionDocumentDefinitions = cadDocumentDefinitions.filter(
  ({ symbol }) => definitionSymbols.has(symbol)
);
const definitionDocumentSources = cadDocumentSources.filter(({ symbol }) =>
  definitionSymbols.has(symbol)
);

const sharedEntitySymbols = new Set(["_cad_cast", "_cad_items"]);
const sharedEntityDefinitions = cadEntityContextDefinitions.filter(
  ({ symbol }) => sharedEntitySymbols.has(symbol)
);
const sharedEntitySources = cadEntityContextSources.filter(({ symbol }) =>
  sharedEntitySymbols.has(symbol)
);
const documentContextDefinitions = cadEntityRootBodyContextDefinitions.filter(
  ({ symbol }) => symbol === "_CadDocumentContext"
);
const documentContextSources = cadEntityRootBodyContextSources.filter(
  ({ symbol }) => symbol === "_CadDocumentContext"
);
const methodDependencies: Readonly<Record<string, readonly string[]>> = {
  _DEFINITION_GROUP: [],
  _DEFINITION_OWNER: [],
  _definition_id: ["re"],
  _definition_ready: ["_cad_document_fusion", "_cad_items"],
  _definition_store: ["_cad_cast", "json", "_DEFINITION_GROUP"],
  _definition_load: [
    "_definition_id",
    "_cad_cast",
    "json",
    "_DEFINITION_GROUP",
  ],
  _definition_xyz: [],
  _definition_kind: [],
  _definition_ref: ["_cad_cast", "_definition_kind"],
  _definition_resolve_timeline_ref: [
    "_cad_items",
    "_definition_ref",
    "_definition_kind",
  ],
  _definition_state: ["_cad_items", "_definition_xyz"],
  _definition_snapshot: ["_cad_items", "_definition_ref", "_definition_state"],
  _definition_user_parameters: ["_cad_items"],
  _definition_compare: ["_definition_ref", "_definition_state"],
  _definition_regenerate_preflight: [
    "_definition_ready",
    "_definition_load",
    "_definition_compare",
    "_definition_user_parameters",
    "_definition_resolve_timeline_ref",
    "_DEFINITION_OWNER",
    "_cad_cast",
    "re",
  ],
  _definition_regeneration_bindings: ["_cad_cast"],
  _definition_feature_parameter: [
    "_cad_items",
    "_definition_resolve_timeline_ref",
  ],
  _definition_expression_require_units: ["re"],
  _definition_expression: ["_definition_expression_require_units", "math"],
  _definition_regenerate_plan: [
    "_definition_regeneration_bindings",
    "_definition_feature_parameter",
    "_definition_expression",
    "_cad_cast",
  ],
  _definition_regenerate_apply: [
    "_definition_store",
    "_definition_feature_parameter",
    "_definition_ready",
    "_definition_expression",
    "_definition_snapshot",
    "_cad_cast",
    "math",
  ],
};

const methodDefinitions = Object.entries(methodDependencies).map(
  ([symbol, dependencies]) => ({
    symbol,
    sourceId: sourceId(symbol),
    dependencies: dependencies.map((dependency) => ({ symbol: dependency })),
  })
);

const methodSources = Object.keys(methodDependencies).map((symbol) => ({
  id: sourceId(symbol),
  filename,
  symbol,
}));

const dependencyDefinitions = ["json", "math", "re"].map((symbol) => ({
  symbol,
  sourceId: sourceId(symbol),
  dependencies: [],
}));

const dependencySources = ["json", "math", "re"].map((symbol) => ({
  id: sourceId(symbol),
  filename,
  symbol,
  importName: symbol,
}));

const definitionTypeSources = [
  "_DefinitionAttributes",
  "_DefinitionOwnedEntity",
  "_DefinitionSketchCurve",
].map((symbol) => ({
  id: `${sourceId("type")}.${symbol}`,
  filename: "src/cad/methods/definition-regenerate.py",
  symbol,
  guard: "TYPE_CHECKING",
  typeOnly: true,
}));

const serializeData = (data: JsonValue): string => {
  const serialized = JSON.stringify(data);
  if (serialized === undefined)
    throw new Error("definition.regenerate data must be JSON serializable");
  return serialized;
};

export const cadMethod: CadMethodModule = {
  operation: "definition.regenerate",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ({ data }) => [
    "_cad_document_design",
    "_CadDocumentContext",
    "_definition_regenerate_preflight",
    ...(hasChanges(data) ? ["_definition_regenerate_plan"] : []),
    ...(hasChanges(data) && appliesChanges(data)
      ? ["_definition_regenerate_apply"]
      : []),
  ],
  conditions: {},
  definitions: [
    ...definitionDocumentDefinitions,
    ...documentContextDefinitions,
    ...sharedEntityDefinitions,
    ...methodDefinitions,
    ...dependencyDefinitions,
  ],
  sources: [
    ...definitionDocumentSources,
    ...documentContextSources,
    ...sharedEntitySources,
    ...methodSources,
    ...dependencySources,
  ],
  typeCheckSources: [
    ...cadDocumentTypingSources,
    ...cadDocumentHostBindingTypeCheckSources,
    ...cadEntityRootBodyContextTypingSources,
    ...cadEntityContextTypingSources,
    ...definitionTypeSources,
  ],
  buildWrapper: ({ data, document }: CadMethodBuildInput) => {
    if (typeof document.fileId !== "string" || !document.fileId.trim())
      throw new Error(
        "definition.regenerate requires a document pinned with --doc-file-id"
      );
    const fileId = JSON.stringify(document.fileId);
    const plan = hasChanges(data)
      ? ["plan = _definition_regenerate_plan(ctx, record, changes)"]
      : ["plan = []"];
    const apply =
      hasChanges(data) && appliesChanges(data)
        ? [
            "affected = _definition_regenerate_apply(ctx, record, changes, plan, file_id)",
            "result.update(applied=True, revision=record['revision'], affected=affected)",
          ]
        : [];
    return [
      'doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
      "design = _cad_document_design(doc)",
      "ctx = _CadDocumentContext(doc, design)",
      `file_id = ${fileId}`,
      `data = _cad_cast("JsonValue", json.loads(${JSON.stringify(serializeData(data))}))`,
      "record, changes = _definition_regenerate_preflight(ctx, data, file_id)",
      ...plan,
      "result = {",
      "    'status': 'pass',",
      "    'id': record['id'],",
      "    'revision': record['revision'],",
      "    'plan': plan,",
      "    'applied': False,",
      "    'documentIdentity': {'fileId': file_id},",
      "    'associativity': 'recipeRegeneration',",
      "    'units': 'per-binding unit',",
      "    'frame': 'native owning component',",
      "    'affected': [],",
      "    'warnings': [],",
      "    'atomic': False,",
      "    'provenance': {'sourceHash': record['sourceHash'], 'formatVersion': 1},",
      "    'method': 'in-place native model parameter expressions',",
      "    'limitations': [",
      "        'Conservative whole-history fence; not a complete downstream dependency graph.',",
      "        'Snapshot checks names, parameter expressions, curve control data and history membership; not every SDK feature property.',",
      "        'No automatic save, rollback, source migration or structural rebuild.',",
      "    ],",
      "}",
      ...apply,
      "print(json.dumps(result, allow_nan=False))",
      "",
    ].join("\n");
  },
};
