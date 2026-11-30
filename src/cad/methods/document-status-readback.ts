import type { CadMethodModule } from "../types";

const filename = "src/cad/methods/document-status-readback.py";

/**
 * Private minimal facet for exact saved-file readback. The coordinator binds
 * its returned snapshot to the caller's expected file and project identities.
 */
export const cadMethod: CadMethodModule = {
  operation: "document.status.readback",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ["_document_readback_status"],
  conditions: {},
  definitions: [
    {
      symbol: "_document_readback_status",
      sourceId: "document.status.readback.snapshot",
      dependencies: [],
    },
  ],
  sources: [
    {
      id: "document.status.readback.snapshot",
      filename,
      symbol: "_document_readback_status",
    },
  ],
  typeCheckSources: [
    {
      id: "document.status.readback.adsk-core",
      filename,
      symbol: "adsk",
      importName: "adsk.core",
      guard: "_DOCUMENT_STATUS_TYPE_CHECKING",
      typeOnly: true,
    },
    {
      id: "document.status.readback.document-binding",
      filename,
      symbol: "__swarm_document__",
      guard: "_DOCUMENT_STATUS_TYPE_CHECKING",
      typeOnly: true,
    },
  ],
  buildWrapper: ({ data, document }) => {
    if (
      data === null ||
      typeof data !== "object" ||
      Array.isArray(data) ||
      Object.keys(data).length !== 0
    )
      throw new Error("document.status.readback accepts no inputs");
    if (!document.fileId)
      throw new Error("document.status.readback requires an exact file pin");
    if (document.version !== undefined)
      throw new Error(
        "document.status.readback does not pin a version that may advance"
      );

    return [
      "import json",
      "print(json.dumps(_document_readback_status()))",
      "",
    ].join("\n");
  },
};
