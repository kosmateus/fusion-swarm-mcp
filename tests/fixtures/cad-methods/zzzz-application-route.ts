import type {
  CadApplicationMethodBuildInput,
  CadApplicationMethodModule,
} from "../../../src/cad";

export const cadMethod: CadApplicationMethodModule = {
  operation: "fixture.application.route",
  target: { kind: "application" },
  roots: [],
  conditions: {},
  definitions: [],
  sources: [],
  buildWrapper: ({ data, target }: CadApplicationMethodBuildInput) => {
    if (target.kind !== "application")
      throw new Error("application route fixture received a document target");
    return `print(${JSON.stringify(JSON.stringify(data))})\n`;
  },
};
