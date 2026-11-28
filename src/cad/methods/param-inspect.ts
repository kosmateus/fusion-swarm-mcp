import type { CadMethodModule } from "../types";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
} from "./shared/entity-context";
import {
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
} from "./shared/entity-query";

const filename = "src/cad/methods/param-inspect.py";

export const cadMethod: CadMethodModule = {
  operation: "param.inspect",
  roots: ["_param_inspect", "_cad_document_target", "_cad_document_design"],
  conditions: {},
  definitions: [
    ...cadDocumentDefinitions,
    ...cadEntityContextDefinitions.filter(({ symbol }) =>
      ["_cad_cast", "_cad_unique", "json"].includes(symbol)
    ),
    ...cadEntityQueryDefinitions.filter(({ symbol }) =>
      ["_cad_parameter_info", "_ENTITY_PARAMETER_GROUP"].includes(symbol)
    ),
    {
      symbol: "_param_inspect",
      sourceId: "param.inspect.handler",
      dependencies: [
        { symbol: "_cad_cast" },
        { symbol: "_cad_parameter_info" },
        { symbol: "_cad_unique" },
      ],
    },
  ],
  sources: [
    ...cadDocumentSources,
    {
      id: "param.inspect.handler",
      filename,
      symbol: "_param_inspect",
    },
    ...cadEntityContextSources.filter(({ symbol }) =>
      ["_cad_cast", "_cad_unique", "json"].includes(symbol)
    ),
    ...cadEntityQuerySources.filter(({ symbol }) =>
      ["_cad_parameter_info", "_ENTITY_PARAMETER_GROUP"].includes(symbol)
    ),
  ],
  typingSources: [
    ...cadDocumentTypingSources,
    ...cadEntityContextTypingSources.filter(({ symbol }) =>
      [
        "Mapping",
        "Protocol",
        "Sequence",
        "TypeAlias",
        "TypeVar",
        "_CadItem",
        "JsonValue",
        "JsonObject",
        "JsonRecord",
      ].includes(symbol)
    ),
    {
      id: "param.inspect.type.CadContext",
      filename,
      symbol: "CadContext",
      typeOnly: true,
    },
  ],
  buildWrapper: ({ data, document }) => {
    if (data === null || typeof data !== "object" || Array.isArray(data))
      throw new Error("param.inspect data must be an object");

    const input = JSON.stringify({ data, document });
    return [
      "import adsk.core",
      `request = _cad_cast("dict[str, object]", json.loads(${JSON.stringify(input)}))`,
      "app = adsk.core.Application.get()",
      'doc = _cad_document_target(_cad_cast("_CadApplication", app), request["document"])',
      "design = _cad_document_design(doc)",
      'data = _cad_cast("JsonObject", request["data"])',
      "print(json.dumps(_param_inspect(design, data), allow_nan=False))",
      "",
    ].join("\n");
  },
};
