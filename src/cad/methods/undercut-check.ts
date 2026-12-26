import type { CadMethodModule } from "../types";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  sheetRecipeDefinitions,
  sheetRecipeSources,
  sheetRecipeTypingSources,
} from "./shared/sheet-recipe";

const filename = "src/cad/methods/undercut-check.py";

const undercutDefinitions = [
  {
    symbol: "_undercut_direction",
    sourceId: "undercut.check.direction",
    dependencies: ["_sheet_recipe_cast", "_sheet_recipe_math"].map(
      (symbol) => ({ symbol })
    ),
  },
  {
    symbol: "_undercut_point",
    sourceId: "undercut.check.point",
    dependencies: [
      { symbol: "_sheet_recipe_length" },
      { symbol: "_cad_document_cast" },
    ],
  },
  {
    symbol: "_undercut_face",
    sourceId: "undercut.check.face",
    dependencies: [
      { symbol: "_undercut_point" },
      { symbol: "_undercut_direction" },
    ],
  },
  {
    symbol: "_undercut_pull",
    sourceId: "undercut.check.pull",
    dependencies: [{ symbol: "_undercut_direction" }],
  },
  {
    symbol: "_undercut_result",
    sourceId: "undercut.check.result",
    dependencies: [],
  },
  {
    symbol: "_undercut_check",
    sourceId: "undercut.check.handler",
    dependencies: [
      { symbol: "_sheet_recipe_angle" },
      { symbol: "_sheet_recipe_cast" },
      { symbol: "_sheet_recipe_math" },
      { symbol: "_undercut_face" },
      { symbol: "_undercut_pull" },
      { symbol: "_undercut_result" },
    ],
  },
] as const;

const undercutSources = undercutDefinitions.map(({ sourceId, symbol }) => ({
  id: sourceId,
  filename,
  symbol,
}));

const documentDesignTypes = cadDocumentTypingSources.filter(({ symbol }) =>
  ["Callable", "_CAD_FUSION", "_CAD_PROTOCOL", "_CadProducts"].includes(symbol)
);

export const cadMethod: CadMethodModule = {
  operation: "undercut.check",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ["_cad_document_design", "_undercut_check"],
  conditions: {},
  definitions: [
    ...cadDocumentDefinitions,
    ...sheetRecipeDefinitions,
    ...undercutDefinitions,
  ],
  sources: [...cadDocumentSources, ...sheetRecipeSources, ...undercutSources],
  typeCheckSources: [...documentDesignTypes, ...sheetRecipeTypingSources],
  buildWrapper: ({ data }) => {
    const encodedData = JSON.stringify(data);
    if (encodedData === undefined)
      throw new Error("undercut.check input must be JSON data");
    return [
      "import adsk.core",
      "import json",
      'doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
      "design = _cad_document_design(doc)",
      `_undercut_data = _sheet_recipe_cast("object", json.loads(${JSON.stringify(encodedData)}))`,
      "print(json.dumps(_undercut_check(doc, design, design.unitsManager, _undercut_data), allow_nan=False))",
      "",
    ].join("\n");
  },
};
