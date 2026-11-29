import type { CadMethodModule } from "../types";

const filename = "src/cad/methods/simulation-capabilities.py";

export const cadMethod: CadMethodModule = {
  operation: "simulation.capabilities",
  resultMode: "none",
  roots: ["_simulation_capabilities"],
  conditions: {},
  definitions: [
    {
      symbol: "_simulation_capabilities",
      sourceId: "simulation.handler",
      dependencies: [{ symbol: "importlib" }],
    },
    {
      symbol: "importlib",
      sourceId: "simulation.importlib",
      dependencies: [],
    },
  ],
  sources: [
    {
      id: "simulation.handler",
      filename,
      symbol: "_simulation_capabilities",
    },
    {
      id: "simulation.importlib",
      filename,
      symbol: "importlib",
      importName: "importlib",
    },
  ],
  buildWrapper: ({ data }) => {
    if (
      data === null ||
      typeof data !== "object" ||
      Array.isArray(data) ||
      Object.keys(data).length !== 0
    ) {
      throw new Error("simulation.capabilities data must be an empty object");
    }
    return [
      "import json",
      "print(json.dumps(_simulation_capabilities(None, {}), allow_nan=False))",
      "",
    ].join("\n");
  },
};
