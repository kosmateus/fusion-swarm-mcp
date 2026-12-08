import type { CadFileHelperRegistry } from "./types";

const filename = "src/cad/methods/file-helpers.py";

const definitions: CadFileHelperRegistry["definitions"] = [
  {
    symbol: "_cad_file_cast",
    sourceId: "cad.file.cast",
    dependencies: [],
  },
  {
    symbol: "_cad_file_document",
    sourceId: "cad.file.document",
    dependencies: [{ symbol: "_cad_file_cast" }],
  },
  {
    symbol: "_cad_file_json",
    sourceId: "cad.file.json",
    dependencies: [],
  },
  {
    symbol: "_cad_file_fusion",
    sourceId: "cad.file.fusion",
    dependencies: [],
  },
  {
    symbol: "_cad_file_emit",
    sourceId: "cad.file.emit",
    dependencies: [{ symbol: "_cad_file_json" }],
  },
  {
    symbol: "_cad_file_design",
    sourceId: "cad.file.design",
    dependencies: [
      { symbol: "_cad_file_fusion" },
      { symbol: "_cad_file_document" },
    ],
  },
  {
    symbol: "_cad_file_root",
    sourceId: "cad.file.root",
    dependencies: [{ symbol: "_cad_file_design" }],
  },
];

const sources: CadFileHelperRegistry["sources"] = [
  {
    id: "cad.file.cast",
    filename,
    symbol: "_cad_file_cast",
    importName: "typing.cast",
  },
  {
    id: "cad.file.document",
    filename,
    symbol: "_cad_file_document",
  },
  {
    id: "cad.file.json",
    filename,
    symbol: "_cad_file_json",
    importName: "json",
  },
  {
    id: "cad.file.fusion",
    filename,
    symbol: "_cad_file_fusion",
    importName: "adsk.fusion",
  },
  {
    id: "cad.file.emit",
    filename,
    symbol: "_cad_file_emit",
  },
  {
    id: "cad.file.design",
    filename,
    symbol: "_cad_file_design",
  },
  {
    id: "cad.file.root",
    filename,
    symbol: "_cad_file_root",
  },
];

export const cadFileHelperRegistry: CadFileHelperRegistry = {
  facadeName: "FMCAD",
  importedModuleName: "fmcad",
  runtimeFacadeName: "_swarm_cad_file_facade",
  helpers: [
    {
      name: "doc",
      kind: "value",
      expression: "_cad_file_document()",
      typeAnnotation: "_cad_file_core.Document",
      roots: ["_cad_file_document"],
    },
    {
      name: "design",
      kind: "property",
      expression: "_cad_file_design(_cad_file_document())",
      typeAnnotation: "_cad_file_type_fusion.Design",
      roots: ["_cad_file_design"],
    },
    {
      name: "root",
      kind: "property",
      expression: "_cad_file_root(_cad_file_document())",
      typeAnnotation: "_cad_file_type_fusion.Component",
      roots: ["_cad_file_root"],
    },
    {
      name: "emit",
      kind: "callable",
      expression: "_cad_file_emit",
      typeAnnotation: "Callable[[object], None]",
      roots: ["_cad_file_emit"],
    },
    {
      name: "call",
      kind: "dispatch",
    },
  ],
  definitions,
  sources,
  typingSources: [
    {
      id: "cad.file.type.adsk-core",
      filename,
      symbol: "_cad_file_core",
      importName: "adsk.core",
    },
    {
      id: "cad.file.type.adsk-fusion",
      filename,
      symbol: "_cad_file_type_fusion",
      importName: "adsk.fusion",
    },
    {
      id: "cad.file.type.callable",
      filename,
      symbol: "Callable",
      importName: "collections.abc.Callable",
    },
  ],
};
