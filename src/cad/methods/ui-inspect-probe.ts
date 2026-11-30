import type { CadMethodModule } from "../types";

const filename = "src/cad/methods/ui-inspect-probe.py";

/** Private exact-document probe used only by the ui.inspect coordinator. */
export const cadMethod: CadMethodModule = {
  operation: "ui.inspect.sdk-probe",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ["_ui_inspect_sdk_probe"],
  conditions: {},
  definitions: [
    {
      symbol: "_ui_inspect_sdk_probe",
      sourceId: "ui.inspect.sdk-probe",
      dependencies: [],
    },
  ],
  sources: [
    {
      id: "ui.inspect.sdk-probe",
      filename,
      symbol: "_ui_inspect_sdk_probe",
    },
  ],
  typeCheckSources: [
    {
      id: "ui.inspect.sdk-probe.adsk-core",
      filename,
      symbol: "adsk",
      importName: "adsk.core",
      guard: "_UI_INSPECT_TYPE_CHECKING",
      typeOnly: true,
    },
    {
      id: "ui.inspect.sdk-probe.document-binding",
      filename,
      symbol: "__swarm_document__",
      guard: "_UI_INSPECT_TYPE_CHECKING",
      typeOnly: true,
    },
  ],
  buildWrapper: ({ data }) => {
    if (
      data === null ||
      typeof data !== "object" ||
      Array.isArray(data) ||
      Object.keys(data).length !== 0
    )
      throw new Error("ui.inspect SDK probe accepts no inputs");
    return [
      "import adsk.core",
      "import json",
      "print(json.dumps(_ui_inspect_sdk_probe()))",
      "",
    ].join("\n");
  },
};
