import type {
  CadApplicationMethodBuildInput,
  CadApplicationMethodModule,
} from "../../../src/cad";

export const cadMethod: CadApplicationMethodModule = {
  operation: "fixture.application",
  target: { kind: "application" },
  roots: ["annotations", "_cad_helper"],
  conditions: {},
  definitions: [
    { symbol: "annotations", sourceId: "fixture.future", dependencies: [] },
    { symbol: "_cad_helper", sourceId: "fixture.helper", dependencies: [] },
  ],
  sources: [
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
  ],
  typingSources: [
    {
      id: "fixture.type.needed",
      filename: "tests/fixtures/cad-source.py",
      symbol: "_FixtureNeeded",
      guard: "TYPE_CHECKING",
      typeOnly: true,
    },
  ],
  buildWrapper: ({ data, target }: CadApplicationMethodBuildInput) => {
    if (target.kind !== "application")
      throw new Error("application fixture received a document target");
    const encoded = JSON.stringify(data);
    return [
      "import json",
      `data = json.loads(${JSON.stringify(encoded)})`,
      "print(_cad_helper(data))",
      "",
    ].join("\n");
  },
};
