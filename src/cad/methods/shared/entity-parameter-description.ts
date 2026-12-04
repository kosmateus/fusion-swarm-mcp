import type { CadSourceDefinition, CadSourceReference } from "../../types";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
} from "./entity-context";
import {
  cadEntityParameterSnapshotTypingSources,
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
} from "./entity-query";

const filename = "src/cad/methods/shared/entity-parameter-description.py";
const sourceId = (symbol: string) =>
  `shared.entity-parameter-description.${symbol}`;

const parameterSnapshotSymbols = new Set([
  "_cad_parameter_snapshot",
  "_cad_parameter_snapshot_record",
  "_ENTITY_PARAMETER_GROUP",
]);
const contextSupportSymbols = new Set(["_cad_cast", "json"]);

const parameterSnapshotDefinitions = cadEntityQueryDefinitions.filter(
  ({ symbol }) => parameterSnapshotSymbols.has(symbol)
);
const parameterSnapshotSources = cadEntityQuerySources.filter(({ symbol }) =>
  parameterSnapshotSymbols.has(symbol)
);
const contextSupportDefinitions = cadEntityContextDefinitions.filter(
  ({ symbol }) => contextSupportSymbols.has(symbol)
);
const contextSupportSources = cadEntityContextSources.filter(({ symbol }) =>
  contextSupportSymbols.has(symbol)
);
const parameterDescriptionDefinition: CadSourceDefinition = {
  symbol: "_cad_entity_parameter_description",
  sourceId: sourceId("_cad_entity_parameter_description"),
  dependencies: [{ symbol: "_cad_parameter_snapshot" }],
};
const parameterDescriptionSource: CadSourceReference = {
  id: sourceId("_cad_entity_parameter_description"),
  filename,
  symbol: "_cad_entity_parameter_description",
};

/**
 * Describes only the observed UserParameter/ModelParameter SDK shape.
 * The caller supplies the identity-pinned reference produced for this same
 * parameter; value classification remains in the canonical snapshot helper.
 */
export const cadEntityParameterDescriptionPlan = {
  roots: ["_cad_entity_parameter_description"],
  definitions: [
    parameterDescriptionDefinition,
    ...parameterSnapshotDefinitions,
    ...contextSupportDefinitions,
  ],
  sources: [
    parameterDescriptionSource,
    ...parameterSnapshotSources,
    ...contextSupportSources,
  ],
  typeCheckSources: [
    ...cadEntityContextTypingSources.filter(({ symbol }) =>
      ["JsonRecord", "JsonValue", "Mapping", "Sequence", "TypeAlias"].includes(
        symbol
      )
    ),
    ...cadEntityParameterSnapshotTypingSources,
  ],
} as const;
