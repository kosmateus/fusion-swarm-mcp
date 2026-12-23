import { createCadRuntime } from "../compiler";
import {
  cadEntityListObservedScopeReferences,
  cadEntityListProfileMethodForSnapshot,
  cadEntityListScopeSourcePlan,
} from "../entity-list-plan";
import { createCadAliasObservationPreparer } from "../alias-observation-preparer";
import { cadObservedChildRequestId } from "../observed-advance";
import type { CadMethodModule } from "../types";
import { reduceCadObservedAliasBatchPrefix } from "../observed-alias-prefix";

const profileMethod = cadEntityListProfileMethodForSnapshot({});

export const cadMethod: CadMethodModule = {
  ...profileMethod,
  createObservedPlanner: ({ sourceRoot, build }) => {
    const observation = createCadAliasObservationPreparer({ sourceRoot });
    return {
      currentBuildId: () => build.currentBuildId(),
      withBuild: (expected, admit) => build.withBuild(expected, admit),
      next: (root, observations) => {
        const methodInput = {
          data: root.input.data,
          document: root.input.document,
        };
        const prefix = reduceCadObservedAliasBatchPrefix(
          cadEntityListObservedScopeReferences(methodInput),
          root.input.document,
          observations
        );
        if (prefix.consumed !== observations.length)
          throw new Error("Unexpected additional entity.list observation.");

        if (prefix.kind === "observe")
          return {
            kind: "observe",
            prepared: observation(
              root,
              prefix.names,
              prefix.snapshot,
              prefix.consumed
            ),
          };

        cadEntityListScopeSourcePlan(
          methodInput,
          prefix.snapshot,
          prefix.queries
        );
        const method = cadEntityListProfileMethodForSnapshot(prefix.snapshot);
        const runtime = createCadRuntime({
          sourceRoot,
          methods: [method],
          detachTypeCheckSources: true,
        });
        return {
          kind: "execute",
          prepared: runtime.prepare({
            operation: root.input.operation,
            data: root.input.data,
            document: root.input.document,
            requestId: cadObservedChildRequestId(root, prefix.consumed),
            ...(root.input.timeoutMs === undefined
              ? {}
              : { timeoutMs: root.input.timeoutMs }),
          }),
        };
      },
    };
  },
};
