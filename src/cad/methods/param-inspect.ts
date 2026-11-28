import type { CadMethodBuildInput, CadMethodModule } from "../types";
import type { JsonValue } from "../../contracts";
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
const documentRoots = ["_cad_document_target", "_cad_document_design"];
const wrapperRoots = ["_cad_cast", "json"];
const isJsonObject = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const isString = (value: JsonValue): value is string =>
  typeof value === "string";

const modelParameterNames = (
  input: CadMethodBuildInput
): readonly string[] | undefined => {
  const { data } = input;
  if (!isJsonObject(data)) return undefined;
  if (data["includeModel"] !== true) return undefined;
  if (Object.keys(data).some((key) => !["names", "includeModel"].includes(key)))
    return undefined;
  const names = data["names"];
  if (!Array.isArray(names) || !names.every(isString)) return undefined;
  return names;
};

export const cadMethod: CadMethodModule = {
  operation: "param.inspect",
  roots: (input) => {
    const names = modelParameterNames(input);
    if (names === undefined) return ["_param_inspect", ...documentRoots];
    if (names.length === 0) return [...wrapperRoots, ...documentRoots];
    return ["_param_inspect_model_names", ...documentRoots];
  },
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
      symbol: "_param_inspect_model_names",
      sourceId: "param.inspect.model-names",
      dependencies: [
        { symbol: "_cad_parameter_info" },
        { symbol: "_cad_unique" },
      ],
    },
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
      id: "param.inspect.model-names",
      filename,
      symbol: "_param_inspect_model_names",
    },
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
  buildWrapper: (input) => {
    const { data, document } = input;
    if (data === null || typeof data !== "object" || Array.isArray(data))
      throw new Error("param.inspect data must be an object");

    const names = modelParameterNames(input);
    const request = JSON.stringify(
      names === undefined ? { data, document } : { document }
    );
    const operation =
      names === undefined
        ? [
            'data = _cad_cast("JsonObject", request["data"])',
            "result = _param_inspect(design, data)",
          ]
        : names.length === 0
          ? ['result = {"parameters": []}']
          : [
              `result = _param_inspect_model_names(design, _cad_cast("list[str]", json.loads(${JSON.stringify(
                JSON.stringify(names)
              )})))`,
            ];
    return [
      "import adsk.core",
      `request = _cad_cast("dict[str, object]", json.loads(${JSON.stringify(request)}))`,
      "app = adsk.core.Application.get()",
      'doc = _cad_document_target(_cad_cast("_CadApplication", app), request["document"])',
      "design = _cad_document_design(doc)",
      ...operation,
      "print(json.dumps(result, allow_nan=False))",
      "",
    ].join("\n");
  },
};
