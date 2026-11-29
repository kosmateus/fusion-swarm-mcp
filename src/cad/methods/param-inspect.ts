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
const wrapperRoots = ["json"];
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

type ParameterSelection = {
  collection: "userParameters" | "allParameters";
  names: readonly string[] | undefined;
};

const parameterSelection = (input: CadMethodBuildInput): ParameterSelection => {
  const { data } = input;
  if (!isJsonObject(data))
    throw new Error("param.inspect data must be an object");
  const unknown = Object.keys(data)
    .filter((key) => !["names", "includeModel"].includes(key))
    .sort();
  if (unknown.length)
    throw new Error(
      `Missing inputs: []; unsupported inputs: ['${unknown.join("', '")}']`
    );
  const includeModel = data["includeModel"];
  if (includeModel !== undefined && typeof includeModel !== "boolean")
    throw new Error("includeModel must be boolean");
  const names = data["names"];
  if (names !== undefined && names !== null) {
    if (!Array.isArray(names) || !names.every(isString))
      throw new Error("names must be an array of parameter names");
    return {
      collection: includeModel === true ? "allParameters" : "userParameters",
      names,
    };
  }
  return {
    collection: includeModel === true ? "allParameters" : "userParameters",
    names: undefined,
  };
};

export const cadMethod: CadMethodModule = {
  operation: "param.inspect",
  resultMode: "none",
  roots: (input) => {
    const selection = parameterSelection(input);
    if (selection.names === undefined)
      return [
        "_cad_parameter_snapshot",
        ...wrapperRoots,
        ...documentRoots(input),
      ];
    if (selection.names.length === 0)
      return [
        ...wrapperRoots,
        ...(documentPinPlan(input).conditions.documentPinNarrowNameCID
          ? []
          : ["_cad_cast"]),
        ...documentRoots(input),
      ];
    return ["_param_inspect_names", ...wrapperRoots, ...documentRoots(input)];
  },
  conditions: (input) => documentPinPlan(input).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    ...cadEntityContextDefinitions.filter(({ symbol }) =>
      ["_cad_unique", "json"].includes(symbol)
    ),
    ...cadEntityQueryDefinitions.filter(({ symbol }) =>
      [
        "_cad_parameter_snapshot",
        "_cad_parameter_snapshot_record",
        "_ENTITY_PARAMETER_GROUP",
      ].includes(symbol)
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
  ],
  sources: [
    ...cadDocumentPinSources,
    {
      id: "param.inspect.names",
      filename,
      symbol: "_param_inspect_names",
    },
    ...cadEntityContextSources.filter(({ symbol }) =>
      ["_cad_unique", "json"].includes(symbol)
    ),
    ...cadEntityQuerySources.filter(({ symbol }) =>
      [
        "_cad_parameter_snapshot",
        "_cad_parameter_snapshot_record",
        "_ENTITY_PARAMETER_GROUP",
      ].includes(symbol)
    ),
    {
      id: "param.inspect.cast-alias",
      filename,
      symbol: "_cad_cast",
    },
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
    const { document } = input;
    const selection = parameterSelection(input);
    const names = selection.names;
    const collection = `design.${selection.collection}`;
    const pinDocumentType =
      document.version !== undefined && document.version !== null
        ? "_CadPinVersionDocument"
        : document.fileId !== undefined && document.fileId !== null
          ? "_CadPinFileIdDocument"
          : "_CadPinDocument";
    const operation =
      names === undefined
        ? [
            `result: dict[str, object] = {"parameters": [_cad_parameter_snapshot(${collection}.item(index)) for index in range(${collection}.count)]}`,
          ]
        : names.length === 0
          ? ['result: dict[str, object] = {"parameters": []}']
          : [
              `result = _param_inspect_names(${collection}, ${JSON.stringify(names)})`,
            ];
    const pinPlan = documentPinPlan(input);
    const app = pinPlan.conditions.documentPinNarrowNameCID
      ? "app"
      : `_cad_cast("_CadPinApplication[${pinDocumentType}]", app)`;
    return [
      "import adsk.core",
      "app = adsk.core.Application.get()",
      `document_pin: dict[str, object] = ${JSON.stringify(document)}`,
      ...pinPlan.selectionLines({
        app,
        pin: "document_pin",
      }),
      "design = _cad_document_design(doc)",
      ...operation,
      "print(json.dumps(result, allow_nan=False))",
      "",
    ].join("\n");
  },
};
