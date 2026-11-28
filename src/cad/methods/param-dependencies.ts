import type { CadMethodModule } from "../types";

const filename = "src/cad/methods/param-dependencies.py";

export const cadMethod: CadMethodModule = {
  operation: "param.dependencies",
  roots: ["_param_dependencies"],
  conditions: {},
  definitions: [
    {
      symbol: "_param_dependencies",
      sourceId: "param.dependencies.handler",
      dependencies: [
        { symbol: "_param_dependencies_items" },
        { symbol: "_param_dependencies_unique" },
        { symbol: "cast" },
      ],
    },
    {
      symbol: "_param_dependencies_items",
      sourceId: "param.dependencies.items",
      dependencies: [{ symbol: "cast" }],
    },
    {
      symbol: "_param_dependencies_unique",
      sourceId: "param.dependencies.unique",
      dependencies: [],
    },
    {
      symbol: "cast",
      sourceId: "param.dependencies.cast",
      dependencies: [],
    },
  ],
  sources: [
    {
      id: "param.dependencies.handler",
      filename,
      symbol: "_param_dependencies",
    },
    {
      id: "param.dependencies.items",
      filename,
      symbol: "_param_dependencies_items",
    },
    {
      id: "param.dependencies.unique",
      filename,
      symbol: "_param_dependencies_unique",
    },
    {
      id: "param.dependencies.cast",
      filename,
      symbol: "cast",
      importName: "typing.cast",
    },
  ],
  buildWrapper: ({ data, document }) => {
    if (
      data === null ||
      typeof data !== "object" ||
      Array.isArray(data) ||
      Object.keys(data).some((key) => key !== "name")
    )
      throw new Error("param.dependencies accepts only optional name");

    const targetGuard = [
      "app = adsk.core.Application.get()",
      "doc = app.activeDocument",
      `if doc.name != ${JSON.stringify(document.name)} or doc.creationId != ${JSON.stringify(document.creationId)}:`,
      '    raise ValueError("Active Fusion document does not match the exact pin")',
    ];

    const encodedData = JSON.stringify(data);
    if (!encodedData) throw new Error("param.dependencies input is not JSON");

    return [
      "import adsk.core",
      "import adsk.fusion",
      "import json",
      `data = cast("dict[str, object]", json.loads(${JSON.stringify(encodedData)}))`,
      ...targetGuard,
      'design = cast("adsk.fusion.Design | None", getattr(adsk.fusion.Design, "cast")(doc.products.itemByProductType("DesignProductType")))',
      'if design is None: raise ValueError("Active document has no Fusion Design product")',
      "print(json.dumps(_param_dependencies(design, data), allow_nan=False))",
      "",
    ].join("\n");
  },
};
