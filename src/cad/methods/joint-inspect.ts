import { createCadObservedJointInspectPlanner } from "../joint-inspect";
import type { CadMethodModule } from "../types";

export const cadMethod: CadMethodModule = {
  operation: "joint.inspect",
  createObservedPlanner: createCadObservedJointInspectPlanner,
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: [],
  conditions: {},
  definitions: [],
  sources: [],
  buildWrapper: () => {
    throw new Error(
      "joint.inspect requires the observed public CAD admission path."
    );
  },
};
