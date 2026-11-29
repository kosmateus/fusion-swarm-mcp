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

const staticParameterSelection = (
  input: CadMethodBuildInput
):
  | { readonly includeModel: boolean; readonly names?: readonly string[] }
  | undefined => {
  const { data } = input;
  if (!isJsonObject(data)) return undefined;
  const keys = Object.keys(data);
  if (keys.some((key) => !["names", "includeModel"].includes(key)))
    return undefined;
  const includeModel = data["includeModel"];
  if (keys.includes("includeModel") && typeof includeModel !== "boolean")
    return undefined;
  const names = data["names"];
  if (
    keys.includes("names") &&
    names !== null &&
    (!Array.isArray(names) || !names.every(isString))
  )
    return undefined;
  return {
    includeModel: includeModel === true,
    ...(Array.isArray(names) ? { names } : {}),
  };
};

const wrapperRoots = (input: CadMethodBuildInput): readonly string[] => {
  const selection = staticParameterSelection(input);
  return [
    ...(selection === undefined ||
    !documentPinPlan(input).conditions.documentPinNarrowNameCID
      ? ["_cad_cast"]
      : []),
    "json",
  ];
};

export const cadMethod: CadMethodModule = {
  operation: "param.inspect",
  roots: (input) => {
    const selection = staticParameterSelection(input);
    return [
      ...(selection === undefined
        ? ["_param_inspect"]
        : selection.names === undefined
          ? ["_cad_parameter_snapshot"]
          : selection.names.length > 0
            ? ["_param_inspect_names"]
            : []),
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
      symbol: "_param_inspect_names",
      sourceId: "param.inspect.names",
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
      id: "param.inspect.names",
      filename,
      symbol: "_param_inspect_names",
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

    const selection = staticParameterSelection(input);
    const request =
      selection === undefined ? JSON.stringify({ data }) : undefined;
    const pinDocumentType =
      document.version !== undefined && document.version !== null
        ? "_CadPinVersionDocument"
        : document.fileId !== undefined && document.fileId !== null
          ? "_CadPinFileIdDocument"
          : "_CadPinDocument";
    const operation =
      selection === undefined
        ? [
            'data = _cad_cast("JsonObject", request["data"])',
            "result = _param_inspect(design, data)",
          ]
        : selection.names === undefined
          ? [
              `result: dict[str, object] = {"parameters": [\n    _cad_parameter_snapshot(design.${selection.includeModel ? "allParameters" : "userParameters"}.item(index))\n    for index in range(design.${selection.includeModel ? "allParameters" : "userParameters"}.count)\n]}`,
            ]
          : selection.names.length === 0
            ? ['result: dict[str, object] = {"parameters": []}']
            : [
                `result = _param_inspect_names([design.${selection.includeModel ? "allParameters" : "userParameters"}.item(index) for index in range(design.${selection.includeModel ? "allParameters" : "userParameters"}.count)], ${JSON.stringify(selection.names)})`,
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
