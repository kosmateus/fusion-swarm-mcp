import type { CadMethodModule } from "../types";
import {
  cadReadOnlyFileDefinitions,
  cadReadOnlyFileSources,
  cadReadOnlyFileTypingSources,
} from "./shared/file-readonly";

const filename = "src/cad/methods/checkpoint-list.py";

export const cadMethod: CadMethodModule = {
  operation: "checkpoint.list",
  resultMode: "none",
  roots: ["checkpoint_list"],
  conditions: {},
  definitions: [
    ...cadReadOnlyFileDefinitions,
    {
      symbol: "checkpoint_list",
      sourceId: "checkpoint.list.handler",
      dependencies: [
        { symbol: "Path" },
        { symbol: "cast" },
        { symbol: "_cad_file_metadata_size" },
      ],
    },
    {
      symbol: "cast",
      sourceId: "checkpoint.list.cast",
      dependencies: [],
    },
  ],
  sources: [
    ...cadReadOnlyFileSources,
    {
      id: "checkpoint.list.handler",
      filename,
      symbol: "checkpoint_list",
    },
    {
      id: "checkpoint.list.cast",
      filename,
      symbol: "cast",
      importName: "typing.cast",
    },
  ],
  typingSources: cadReadOnlyFileTypingSources,
  buildWrapper: ({ data }) => {
    const serializedData = JSON.stringify(data);
    return [
      "import json",
      `data = cast("object", json.loads(${JSON.stringify(serializedData)}))`,
      "print(json.dumps(checkpoint_list(data), allow_nan=False))",
      "",
    ].join("\n");
  },
};
