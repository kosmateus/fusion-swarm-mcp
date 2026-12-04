import type { CadSourceDefinition, CadSourceReference } from "../../types";

const filename = "src/cad/methods/shared/sheet-recipe.py";

const dependencies: Readonly<Record<string, readonly string[]>> = {
  _sheet_recipe_math: [],
  _sheet_recipe_re: [],
  _sheet_recipe_cast: [],
  _SHEET_RECIPE_UNITLESS: [],
  _SHEET_RECIPE_AXIS_NAMES: [],
  _SHEET_RECIPE_AXES: [],
  _sheet_recipe_expression: [
    "_sheet_recipe_math",
    "_sheet_recipe_re",
    "_sheet_recipe_cast",
    "_SHEET_RECIPE_UNITLESS",
  ],
  _sheet_recipe_length: ["_sheet_recipe_expression"],
  _sheet_recipe_angle: ["_sheet_recipe_expression"],
  _sheet_recipe_flat_segment: [],
  _sheet_recipe_bend_segment: [
    "_SHEET_RECIPE_AXIS_NAMES",
    "_sheet_recipe_cast",
  ],
  _sheet_recipe_bend_k: ["_sheet_recipe_cast"],
  _sheet_recipe_bend_explicit_allowance: ["_sheet_recipe_cast"],
  _sheet_recipe_bend_allowance: [
    "_sheet_recipe_bend_k",
    "_sheet_recipe_bend_explicit_allowance",
  ],
  _sheet_recipe_parse_segments: [
    "_sheet_recipe_cast",
    "_sheet_recipe_flat_segment",
    "_sheet_recipe_bend_segment",
  ],
  _sheet_recipe_degrees: ["_sheet_recipe_math"],
  _sheet_recipe_bend_table: ["_sheet_recipe_cast", "_sheet_recipe_degrees"],
  _sheet_recipe_neutral_radii: [
    "_sheet_recipe_cast",
    "_sheet_recipe_bend_allowance",
  ],
  _sheet_recipe_developed_lengths: [
    "_sheet_recipe_cast",
    "_sheet_recipe_bend_allowance",
  ],
  _sheet_recipe_vadd: [],
  _sheet_recipe_vscale: [],
  _sheet_recipe_vdot: [],
  _sheet_recipe_vcross: [],
  _sheet_recipe_vnorm: ["_sheet_recipe_math", "_sheet_recipe_vdot"],
  _sheet_recipe_vunit: ["_sheet_recipe_vnorm"],
  _sheet_recipe_rotate: [
    "_sheet_recipe_math",
    "_sheet_recipe_vunit",
    "_sheet_recipe_vdot",
    "_sheet_recipe_vadd",
    "_sheet_recipe_vscale",
    "_sheet_recipe_vcross",
  ],
  _sheet_recipe_formed_walk: [
    "_sheet_recipe_cast",
    "_SHEET_RECIPE_AXES",
    "_sheet_recipe_vadd",
    "_sheet_recipe_vscale",
    "_sheet_recipe_vunit",
    "_sheet_recipe_vcross",
    "_sheet_recipe_rotate",
  ],
  _sheet_recipe_flat_walk: [
    "_sheet_recipe_cast",
    "_sheet_recipe_vadd",
    "_sheet_recipe_vscale",
  ],
};

const sourceId = (symbol: string) => `shared.sheet-recipe.${symbol}`;

export const sheetRecipeDefinitions: readonly CadSourceDefinition[] =
  Object.entries(dependencies).map(([symbol, requires]) => ({
    symbol,
    sourceId: sourceId(symbol),
    dependencies: requires.map((dependency) => ({ symbol: dependency })),
  }));

export const sheetRecipeSources: readonly CadSourceReference[] = [
  {
    id: sourceId("_sheet_recipe_math"),
    filename,
    symbol: "_sheet_recipe_math",
    importName: "math",
  },
  {
    id: sourceId("_sheet_recipe_re"),
    filename,
    symbol: "_sheet_recipe_re",
    importName: "re",
  },
  {
    id: sourceId("_sheet_recipe_cast"),
    filename,
    symbol: "_sheet_recipe_cast",
    importName: "typing.cast",
  },
  ...Object.keys(dependencies)
    .filter(
      (symbol) =>
        ![
          "_sheet_recipe_math",
          "_sheet_recipe_re",
          "_sheet_recipe_cast",
        ].includes(symbol)
    )
    .map((symbol) => ({
      id: sourceId(symbol),
      filename,
      symbol,
    })),
];

export const sheetRecipeTypingSources: readonly CadSourceReference[] = [
  {
    id: sourceId("typing.callable"),
    filename,
    symbol: "_sheet_recipe_Callable",
    importName: "collections.abc.Callable",
    guard: "_SHEET_RECIPE_TYPE_CHECKING",
  },
  {
    id: sourceId("typing.protocol"),
    filename,
    symbol: "_sheet_recipe_Protocol",
    importName: "typing.Protocol",
    guard: "_SHEET_RECIPE_TYPE_CHECKING",
  },
  {
    id: sourceId("typing.units-manager"),
    filename,
    symbol: "_SheetRecipeUnitsManager",
    guard: "_SHEET_RECIPE_TYPE_CHECKING",
  },
];
