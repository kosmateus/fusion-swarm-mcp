import type { CadMethodModule } from "../types";
import type { JsonValue } from "../../contracts";

const filename = "src/cad/methods/param-dependencies.py";

const hasName = (
  data: JsonValue
): data is { readonly [key: string]: JsonValue } =>
  data !== null &&
  typeof data === "object" &&
  !Array.isArray(data) &&
  Object.hasOwn(data, "name");

export const cadMethod: CadMethodModule = {
  operation: "param.dependencies",
  resultMode: "none",
  roots: ["cast"],
  conditions: ({ data }) => {
    const named = hasName(data);
    return { all: !named, named };
  },
  definitions: [
    {
      symbol: "cast",
      sourceId: "param.dependencies.cast",
      dependencies: [
        { symbol: "_param_dependencies", when: "all" },
        { symbol: "_param_dependencies_named", when: "named" },
      ],
    },
    {
      symbol: "_param_dependencies_items",
      sourceId: "param.dependencies.items",
      dependencies: [{ symbol: "cast" }],
    },
    {
      symbol: "_param_dependencies_parameter",
      sourceId: "param.dependencies.parameter",
      dependencies: [
        { symbol: "_param_dependencies_items" },
        { symbol: "cast" },
      ],
    },
    {
      symbol: "_param_dependencies_response",
      sourceId: "param.dependencies.response",
      dependencies: [{ symbol: "_param_dependencies_parameter" }],
    },
    {
      symbol: "_param_dependencies",
      sourceId: "param.dependencies.all",
      dependencies: [
        { symbol: "_param_dependencies_items" },
        { symbol: "_param_dependencies_response" },
        { symbol: "cast" },
      ],
    },
    {
      symbol: "_param_dependencies_unique",
      sourceId: "param.dependencies.unique",
      dependencies: [],
    },
    {
      symbol: "_param_dependencies_named",
      sourceId: "param.dependencies.named",
      dependencies: [
        { symbol: "_param_dependencies_unique" },
        { symbol: "_param_dependencies_response" },
        { symbol: "cast" },
      ],
    },
  ],
  sources: [
    {
      id: "param.dependencies.cast",
      filename,
      symbol: "cast",
      importName: "typing.cast",
    },
    {
      id: "param.dependencies.items",
      filename,
      symbol: "_param_dependencies_items",
    },
    {
      id: "param.dependencies.parameter",
      filename,
      symbol: "_param_dependencies_parameter",
    },
    {
      id: "param.dependencies.response",
      filename,
      symbol: "_param_dependencies_response",
    },
    {
      id: "param.dependencies.all",
      filename,
      symbol: "_param_dependencies",
    },
    {
      id: "param.dependencies.unique",
      filename,
      symbol: "_param_dependencies_unique",
    },
    {
      id: "param.dependencies.named",
      filename,
      symbol: "_param_dependencies_named",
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

    let operation = "_param_dependencies(design)";
    if (hasName(data)) {
      const name = data["name"];
      if (typeof name !== "string")
        throw new Error("param.dependencies name must be a string");
      operation = `_param_dependencies_named(design, ${JSON.stringify(name)})`;
    }

    const targetGuard = [
      "app = adsk.core.Application.get()",
      "doc = app.activeDocument",
      `if doc.name != ${JSON.stringify(document.name)} or doc.creationId != ${JSON.stringify(document.creationId)}:`,
      '    raise ValueError("Active Fusion document does not match the exact pin")',
    ];

    const wrapper = [
      "import adsk.core",
      "import adsk.fusion",
      "import json",
      ...targetGuard,
      'design = cast("adsk.fusion.Design | None", getattr(adsk.fusion.Design, "cast")(doc.products.itemByProductType("DesignProductType")))',
      'if design is None: raise ValueError("Active document has no Fusion Design product")',
      `print(json.dumps(${operation}, allow_nan=False))`,
      "",
    ].join("\n");
    return wrapper;
  },
};
