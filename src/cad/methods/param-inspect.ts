import type { CadMethodBuildInput, CadMethodModule } from "../types";
import type { JsonValue } from "../../contracts";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
} from "./shared/entity-context";
import {
  cadEntityParameterSnapshotTypingSources,
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
} from "./shared/entity-query";

const filename = "src/cad/methods/param-inspect.py";
const documentPinPlan = (input: CadMethodBuildInput) =>
  cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });
const documentRoots = (input: CadMethodBuildInput): readonly string[] => [
  ...documentPinPlan(input).roots,
  "_cad_document_design",
];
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

const wrapperRoots = (input: CadMethodBuildInput): readonly string[] => {
  const names = modelParameterNames(input);
  const needsCast =
    names === undefined ||
    names.length > 0 ||
    !documentPinPlan(input).conditions.documentPinNarrowNameCID;
  return [...(needsCast ? ["_cad_cast"] : []), "json"];
};

export const cadMethod: CadMethodModule = {
  operation: "param.inspect",
  roots: (input) => {
    const names = modelParameterNames(input);
    return [
      ...(names === undefined
        ? ["_param_inspect"]
        : names.length === 0
          ? []
          : ["_param_inspect_model_names"]),
      ...wrapperRoots(input),
      ...documentRoots(input),
    ];
  },
  conditions: (input) => documentPinPlan(input).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    ...cadEntityContextDefinitions.filter(({ symbol }) =>
      ["_cad_unique", "json"].includes(symbol)
    ),
    ...cadEntityQueryDefinitions.filter(({ symbol }) =>
      ["_cad_parameter_snapshot", "_ENTITY_PARAMETER_GROUP"].includes(symbol)
    ),
    {
      symbol: "_cad_cast",
      sourceId: "param.inspect.cast-alias",
      dependencies: [{ symbol: "_cad_document_cast" }],
    },
    {
      symbol: "_param_inspect_model_names",
      sourceId: "param.inspect.model-names",
      dependencies: [
        { symbol: "_cad_parameter_snapshot" },
        { symbol: "_cad_unique" },
      ],
    },
    {
      symbol: "_param_inspect",
      sourceId: "param.inspect.handler",
      dependencies: [
        { symbol: "_cad_cast" },
        { symbol: "_cad_parameter_snapshot" },
        { symbol: "_cad_unique" },
      ],
    },
  ],
  sources: [
    ...cadDocumentPinSources,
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
    {
      id: "param.inspect.cast-alias",
      filename,
      symbol: "_cad_cast",
    },
    ...cadEntityContextSources.filter(({ symbol }) =>
      ["_cad_unique", "json"].includes(symbol)
    ),
    ...cadEntityQuerySources.filter(({ symbol }) =>
      ["_cad_parameter_snapshot", "_ENTITY_PARAMETER_GROUP"].includes(symbol)
    ),
  ],
  typingSources: [
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(({ symbol }) =>
      ["_CAD_FUSION", "Callable", "_CadProducts"].includes(symbol)
    ),
    ...cadEntityContextTypingSources.filter(({ symbol }) =>
      [
        "Mapping",
        "Sequence",
        "TypeAlias",
        "TypeVar",
        "_CadItem",
        "JsonValue",
        "JsonObject",
        "JsonRecord",
      ].includes(symbol)
    ),
    ...cadEntityParameterSnapshotTypingSources,
  ],
  buildWrapper: (input) => {
    const { data, document } = input;
    if (data === null || typeof data !== "object" || Array.isArray(data))
      throw new Error("param.inspect data must be an object");

    const names = modelParameterNames(input);
    const request = names === undefined ? JSON.stringify({ data }) : undefined;
    const pinDocumentType =
      document.version !== undefined && document.version !== null
        ? "_CadPinVersionDocument"
        : document.fileId !== undefined && document.fileId !== null
          ? "_CadPinFileIdDocument"
          : "_CadPinDocument";
    const operation =
      names === undefined
        ? [
            'data = _cad_cast("JsonObject", request["data"])',
            "result = _param_inspect(design, data)",
          ]
        : names.length === 0
          ? ['result: dict[str, object] = {"parameters": []}']
          : [
              `result = _param_inspect_model_names(design, _cad_cast("list[str]", json.loads(${JSON.stringify(
                JSON.stringify(names)
              )})))`,
            ];
    const pinPlan = documentPinPlan(input);
    const app = pinPlan.conditions.documentPinNarrowNameCID
      ? "app"
      : `_cad_cast("_CadPinApplication[${pinDocumentType}]", app)`;
    return [
      "import adsk.core",
      `pin: dict[str, object] = ${JSON.stringify(document)}`,
      ...(request === undefined
        ? []
        : [
            `request = _cad_cast("dict[str, object]", json.loads(${JSON.stringify(request)}))`,
          ]),
      "app = adsk.core.Application.get()",
      ...pinPlan.selectionLines({
        app,
        pin: "pin",
      }),
      "design = _cad_document_design(doc)",
      ...operation,
      "print(json.dumps(result, allow_nan=False))",
      "",
    ].join("\n");
  },
};
