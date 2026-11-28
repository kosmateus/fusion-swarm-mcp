import type { CadMethodModule } from "../../../src/cad";

export const cadMethod: CadMethodModule = {
  operation: "fixture.read",
  roots: ["_cad_root"],
  conditions: {},
  definitions: [
    {
      symbol: "_cad_root",
      sourceId: "fixture.root",
      dependencies: [
        { symbol: "annotations" },
        { symbol: "_cad_helper" },
        { symbol: "_FixtureContext" },
      ],
    },
    {
      symbol: "annotations",
      sourceId: "fixture.future",
      dependencies: [],
    },
    {
      symbol: "_cad_helper",
      sourceId: "fixture.helper",
      dependencies: [],
    },
    {
      symbol: "_FixtureContext",
      sourceId: "fixture.context",
      dependencies: [],
    },
  ],
  sources: [
    {
      id: "fixture.root",
      filename: "tests/fixtures/cad-source.py",
      symbol: "_cad_root",
    },
    {
      id: "fixture.future",
      filename: "tests/fixtures/cad-source.py",
      symbol: "annotations",
      importName: "__future__.annotations",
    },
    {
      id: "fixture.helper",
      filename: "tests/fixtures/cad-source.py",
      symbol: "_cad_helper",
    },
    {
      id: "fixture.context",
      filename: "tests/fixtures/cad-source.py",
      symbol: "_FixtureContext",
      members: ["read"],
    },
  ],
  typingSources: [
    {
      id: "fixture.type.needed",
      filename: "tests/fixtures/cad-source.py",
      symbol: "_FixtureNeeded",
      guard: "TYPE_CHECKING",
      typeOnly: true,
    },
    {
      id: "fixture.type.nested",
      filename: "tests/fixtures/cad-source.py",
      symbol: "_FixtureNested",
      guard: "TYPE_CHECKING",
      typeOnly: true,
    },
    {
      id: "fixture.type.unused",
      filename: "tests/fixtures/cad-source.py",
      symbol: "_FixtureUnused",
      guard: "TYPE_CHECKING",
      typeOnly: true,
    },
  ],
  buildWrapper: ({ data, document }) => {
    const encoded = JSON.stringify({ data, document });
    return [
      "import json",
      `def run():`,
      `    request = json.loads(${JSON.stringify(encoded)})`,
      "    print(_cad_root(request['data'], request['document']))",
      "run()",
      "",
    ].join("\n");
  },
};
