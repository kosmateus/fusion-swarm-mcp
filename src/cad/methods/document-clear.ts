import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/document-clear.py";
const inspectFilename = "src/cad/methods/document-clear-inspect.py";
const mutateFilename = "src/cad/methods/document-clear-mutate.py";
const documentDesignSymbols = new Set([
  "_cad_document_cast",
  "_cad_document_design",
  "_cad_document_fusion",
]);
const documentDesignDefinitions = cadDocumentDefinitions.filter(({ symbol }) =>
  documentDesignSymbols.has(symbol)
);
const documentDesignSources = cadDocumentSources.filter(({ symbol }) =>
  documentDesignSymbols.has(symbol)
);
const documentDesignTypingSources = cadDocumentTypingSources.filter(
  ({ symbol }) =>
    symbol === "Callable" ||
    symbol === "_CAD_PROTOCOL" ||
    symbol === "_CadProducts"
);

interface DocumentClearInput {
  readonly fileId: string;
  readonly confirm: true;
  readonly dryRun: boolean;
}

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const readInput = (value: JsonValue): DocumentClearInput => {
  if (!isRecord(value))
    throw new Error("document.clear inputs must be an object");
  const missing = ["fileId", "confirm"].filter(
    (key) => !Object.hasOwn(value, key)
  );
  const unsupported = Object.keys(value)
    .filter((key) => !["fileId", "confirm", "dryRun"].includes(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: [${missing.sort().join(", ")}]; unsupported inputs: [${unsupported.join(", ")}]`
    );
  const fileId = value["fileId"];
  if (
    typeof fileId !== "string" ||
    !fileId ||
    /\s/.test(fileId) ||
    fileId.startsWith("-")
  )
    throw new Error("fileId must be an exact DataFile.id");
  if (value["confirm"] !== true) throw new Error("confirm must be true");
  const dryRun = Object.hasOwn(value, "dryRun") ? value["dryRun"] : false;
  if (typeof dryRun !== "boolean") throw new Error("dryRun must be boolean");
  return { fileId, confirm: true, dryRun };
};

const roots = ({ data, document }: CadMethodBuildInput): readonly string[] => {
  const input = readInput(data);
  if (document.fileId !== input.fileId)
    throw new Error(
      "document.clear requires --doc-file-id to match data.fileId"
    );
  return [
    input.dryRun ? "_document_clear_inspect" : "_document_clear",
    "_document_clear_json",
    ...(input.dryRun ? [] : ["_document_clear_core"]),
    ...documentDesignSymbols,
  ];
};

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const input = readInput(data);
  const handler = input.dryRun ? "_document_clear_inspect" : "_document_clear";
  const arguments_ = input.dryRun
    ? `doc, design, root, ${JSON.stringify(input.fileId)}, ${JSON.stringify(document.name)}, ${JSON.stringify(document.creationId)}`
    : `app, doc, design, root, ${JSON.stringify(input.fileId)}, ${JSON.stringify(document.name)}, ${JSON.stringify(document.creationId)}`;

  return [
    ...(input.dryRun
      ? []
      : [
          'app = _cad_document_cast("_DocumentClearApplication", _document_clear_core.Application.get())',
        ]),
    'doc = _cad_document_cast("_DocumentClearObject", globals()["__swarm_document__"])',
    'design = _cad_document_cast("_DocumentClearObject", _cad_document_design(doc))',
    "root = design.rootComponent",
    `print(_document_clear_json.dumps(${handler}(${arguments_}), allow_nan=False))`,
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "document.clear",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots,
  conditions: {},
  definitions: [
    ...documentDesignDefinitions,
    {
      symbol: "_document_clear_type",
      sourceId: "document.clear.type",
      dependencies: [],
    },
    {
      symbol: "_document_clear_items",
      sourceId: "document.clear.items",
      dependencies: [
        { symbol: "_document_clear_type" },
        { symbol: "_cad_document_cast" },
      ],
    },
    {
      symbol: "_document_clear_guard",
      sourceId: "document.clear.guard",
      dependencies: [],
    },
    {
      symbol: "_document_clear_require_result",
      sourceId: "document.clear.require-result",
      dependencies: [],
    },
    {
      symbol: "_document_clear_audit",
      sourceId: "document.clear.audit",
      dependencies: [
        { symbol: "_document_clear_items" },
        { symbol: "_document_clear_type" },
        { symbol: "_DOCUMENT_CLEAR_TIMELINE_TYPES" },
        { symbol: "_DOCUMENT_CLEAR_COMPONENT_COLLECTIONS" },
        { symbol: "_cad_document_fusion" },
      ],
    },
    {
      symbol: "_document_clear_prepare",
      sourceId: "document.clear.prepare",
      dependencies: [
        { symbol: "_document_clear_guard" },
        { symbol: "_document_clear_audit" },
      ],
    },
    {
      symbol: "_document_clear_inspect",
      sourceId: "document.clear.inspect",
      dependencies: [
        { symbol: "_document_clear_prepare" },
        { symbol: "_DOCUMENT_CLEAR_RETAINED" },
      ],
    },
    {
      symbol: "_document_clear_activate",
      sourceId: "document.clear.activate",
      dependencies: [{ symbol: "_document_clear_guard" }],
    },
    {
      symbol: "_document_clear",
      sourceId: "document.clear.mutate",
      dependencies: [
        { symbol: "_document_clear_prepare" },
        { symbol: "_document_clear_activate" },
        { symbol: "_document_clear_require_result" },
        { symbol: "_document_clear_items" },
        { symbol: "_DOCUMENT_CLEAR_RETAINED" },
        { symbol: "_document_clear_json" },
      ],
    },
    {
      symbol: "_DOCUMENT_CLEAR_TIMELINE_TYPES",
      sourceId: "document.clear.timeline-types",
      dependencies: [],
    },
    {
      symbol: "_DOCUMENT_CLEAR_COMPONENT_COLLECTIONS",
      sourceId: "document.clear.component-collections",
      dependencies: [],
    },
    {
      symbol: "_DOCUMENT_CLEAR_RETAINED",
      sourceId: "document.clear.retained",
      dependencies: [],
    },
    {
      symbol: "_document_clear_json",
      sourceId: "document.clear.json",
      dependencies: [],
    },
    {
      symbol: "_document_clear_core",
      sourceId: "document.clear.core",
      dependencies: [],
    },
  ],
  sources: [
    ...documentDesignSources,
    ...[
      ["document.clear.type", "_document_clear_type"],
      ["document.clear.items", "_document_clear_items"],
      ["document.clear.guard", "_document_clear_guard"],
      ["document.clear.audit", "_document_clear_audit"],
      ["document.clear.prepare", "_document_clear_prepare"],
      ["document.clear.timeline-types", "_DOCUMENT_CLEAR_TIMELINE_TYPES"],
      [
        "document.clear.component-collections",
        "_DOCUMENT_CLEAR_COMPONENT_COLLECTIONS",
      ],
      ["document.clear.retained", "_DOCUMENT_CLEAR_RETAINED"],
    ].map(([id, symbol]) => ({
      id: id!,
      filename,
      symbol: symbol!,
    })),
    {
      id: "document.clear.inspect",
      filename: inspectFilename,
      symbol: "_document_clear_inspect",
    },
    ...[
      ["document.clear.require-result", "_document_clear_require_result"],
      ["document.clear.activate", "_document_clear_activate"],
      ["document.clear.mutate", "_document_clear"],
    ].map(([id, symbol]) => ({
      id: id!,
      filename: mutateFilename,
      symbol: symbol!,
    })),
    {
      id: "document.clear.json",
      filename,
      symbol: "_document_clear_json",
      importName: "json",
    },
    {
      id: "document.clear.core",
      filename: mutateFilename,
      symbol: "_document_clear_core",
      importName: "adsk.core",
    },
  ],
  typingSources: (input) => [
    ...documentDesignTypingSources,
    {
      id: "document.clear.type.iterable",
      filename,
      symbol: "_DOCUMENT_CLEAR_ITERABLE",
      importName: "collections.abc.Iterable",
      typeOnly: true,
    },
    {
      id: "document.clear.type.collection",
      filename,
      symbol: "_DocumentClearCollection",
      typeOnly: true,
    },
    {
      id: "document.clear.type.object",
      filename,
      symbol: "_DocumentClearObject",
      typeOnly: true,
    },
    ...(readInput(input.data).dryRun
      ? []
      : [
          {
            id: "document.clear.type.application",
            filename: mutateFilename,
            symbol: "_DocumentClearApplication",
            typeOnly: true as const,
          },
          {
            id: "document.clear.type.activatable-document",
            filename: mutateFilename,
            symbol: "_DocumentClearActivatableDocument",
            typeOnly: true as const,
          },
          {
            id: "document.clear.type.mutable-timeline",
            filename: mutateFilename,
            symbol: "_DocumentClearMutableTimeline",
            typeOnly: true as const,
          },
        ]),
  ],
  buildWrapper,
};
