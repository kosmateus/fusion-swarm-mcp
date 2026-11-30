import type { JsonValue } from "../../contracts";
import type { CadMethodModule } from "../types";

const filename = "src/cad/methods/animation-inspect.py";
const capabilityFilename = "src/cad/methods/animation-capabilities.py";

const isJsonObject = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const storyboardReference = (
  data: JsonValue
): { readonly document: string; readonly index: number } => {
  if (
    !isJsonObject(data) ||
    Object.keys(data).length !== 1 ||
    !Object.hasOwn(data, "storyboard")
  )
    throw new Error("animation.inspect accepts only storyboard");

  const storyboard = data["storyboard"];
  if (
    storyboard === undefined ||
    !isJsonObject(storyboard) ||
    Object.keys(storyboard).length !== 2 ||
    !Object.hasOwn(storyboard, "document") ||
    !Object.hasOwn(storyboard, "index")
  )
    throw new Error(
      "animation.inspect storyboard must contain only document and index"
    );

  const referenceDocument = storyboard["document"];
  const index = storyboard["index"];
  if (
    typeof referenceDocument !== "string" ||
    typeof index !== "number" ||
    !Number.isInteger(index) ||
    index < 0
  )
    throw new Error(
      "animation.inspect requires a document creationId and nonnegative integer index"
    );
  return { document: referenceDocument, index };
};

export const cadMethod: CadMethodModule = {
  operation: "animation.inspect",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ["_animation_inspect"],
  conditions: {},
  definitions: [
    {
      symbol: "_animation_inspect",
      sourceId: "animation.inspect.handler",
      dependencies: [{ symbol: "_ANIMATION_LIMITATIONS" }],
    },
    {
      symbol: "_ANIMATION_LIMITATIONS",
      sourceId: "animation.capabilities.limitations",
      dependencies: [],
    },
  ],
  sources: [
    {
      id: "animation.inspect.handler",
      filename,
      symbol: "_animation_inspect",
    },
    {
      id: "animation.capabilities.limitations",
      filename: capabilityFilename,
      symbol: "_ANIMATION_LIMITATIONS",
    },
  ],
  typingSources: [
    {
      id: "animation.inspect.type.adsk-core",
      filename,
      symbol: "adsk",
      importName: "adsk.core",
      guard: "_ANIMATION_INSPECT_TYPE_CHECKING",
      typeOnly: true,
    },
    {
      id: "animation.inspect.type.adsk-fusion",
      filename,
      symbol: "adsk",
      importName: "adsk.fusion",
      guard: "_ANIMATION_INSPECT_TYPE_CHECKING",
      typeOnly: true,
    },
  ],
  buildWrapper: ({ data, document }) => {
    const storyboard = storyboardReference(data);
    if (storyboard.document !== document.creationId)
      throw new Error(
        "animation.inspect storyboard document must match the target document"
      );

    return [
      "from typing import cast",
      "import adsk.core",
      "import adsk.fusion",
      "import json",
      'doc = cast("adsk.core.Document", globals()["__swarm_document__"])',
      `print(json.dumps(_animation_inspect(doc, ${storyboard.index}), allow_nan=False))`,
      "",
    ].join("\n");
  },
};
