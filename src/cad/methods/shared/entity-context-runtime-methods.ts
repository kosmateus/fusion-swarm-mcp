import type { CadSourceDefinition, CadSourceReference } from "../../types";

const filename = "src/cad/methods/shared/entity-context.py";
const sourceId = (symbol: string) =>
  `shared.entity-context.runtime-method.${symbol}`;

const methodDependencies: Readonly<
  Record<
    string,
    { readonly members: readonly string[]; readonly sources: readonly string[] }
  >
> = {
  _expression: {
    members: [],
    sources: ["_cad_cast", "re", "_CAD_UNITLESS", "math"],
  },
  length: { members: ["_expression"], sources: [] },
  point: { members: ["length"], sources: ["_cad_cast", "adsk"] },
};

const methodSourceReferences: Readonly<Record<string, CadSourceReference>> = {
  _CAD_UNITLESS: {
    id: sourceId("_CAD_UNITLESS"),
    filename,
    symbol: "_CAD_UNITLESS",
  },
  math: {
    id: sourceId("math"),
    filename,
    symbol: "math",
    importName: "math",
  },
  re: {
    id: sourceId("re"),
    filename,
    symbol: "re",
    importName: "re",
  },
  adsk: {
    id: sourceId("adsk.core"),
    filename,
    symbol: "adsk",
    importName: "adsk.core",
  },
};

const sharedContextSymbols = new Set(["_cad_cast"]);

export const isCadEntityContextRuntimeMethod = (member: string): boolean =>
  Object.hasOwn(methodDependencies, member);

/** Project only canonical query-context methods and their source dependencies. */
export const cadEntityContextRuntimeMethodProjection = (
  requestedMembers: readonly string[]
): {
  readonly members: readonly string[];
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
} => {
  const members = new Set<string>();
  const sourceSymbols = new Set<string>();
  const visit = (member: string): void => {
    if (!Object.hasOwn(methodDependencies, member))
      throw new Error(`Unknown CadContext method: ${member}`);
    if (members.has(member)) return;
    members.add(member);
    const dependency = methodDependencies[member]!;
    dependency.members.forEach(visit);
    dependency.sources.forEach((symbol) => sourceSymbols.add(symbol));
  };
  requestedMembers.forEach(visit);

  if (!members.size) return { members: [], definitions: [], sources: [] };

  const selectedMembers = [...members];
  const selectedSourceSymbols = [...sourceSymbols];
  const classSourceId = sourceId("_CadQueryContext");
  return {
    members: selectedMembers,
    definitions: [
      {
        symbol: "_CadQueryContext",
        sourceId: classSourceId,
        dependencies: [
          { symbol: "CadContext" },
          ...selectedSourceSymbols.map((symbol) => ({ symbol })),
        ],
      },
      ...selectedSourceSymbols
        .filter((symbol) => !sharedContextSymbols.has(symbol))
        .map((symbol): CadSourceDefinition => ({
          symbol,
          sourceId: methodSourceReferences[symbol]!.id,
          dependencies: [],
        })),
    ],
    sources: [
      ...selectedSourceSymbols
        .filter((symbol) => !sharedContextSymbols.has(symbol))
        .map((symbol) => methodSourceReferences[symbol]!),
      {
        id: classSourceId,
        filename,
        symbol: "_CadQueryContext",
        members: selectedMembers,
      },
    ],
  };
};
