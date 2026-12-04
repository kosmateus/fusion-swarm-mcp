import { createEntityInspectObservedPlanner } from "../entity-inspect";
import type { CadMethodModule } from "../types";

/** Public operation entry; requests are compiled only by its observed planner. */
export const cadMethod: CadMethodModule = {
  operation: "entity.inspect",
  createObservedPlanner: ({ sourceRoot, build }) =>
    createEntityInspectObservedPlanner({
      sourceRoot,
      build,
      detachedTypeCheck: false,
    }),
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: [],
  conditions: {},
  definitions: [],
  sources: [],
  buildWrapper: () => {
    throw new Error(
      "entity.inspect requires its host-owned observed source planner."
    );
  },
};
