import type { JsonValue } from "../contracts";
import type { CadObservedBuildFence } from "./observed-build";
import type {
  CadObservedPlanner,
  CadObservedRoot,
  CadObservedStep,
} from "./observed-advance";
import { type CadAliasSnapshot } from "./routing/alias-observations";
import { reduceCadObservedAliasPrefix } from "./observed-alias-prefix";

export interface CadObservedAliasPreparation {
  readonly build: CadObservedBuildFence;
  /** Method-owned extraction; arbitrary metadata is not a reference root. */
  reference(root: CadObservedRoot): JsonValue;
  /** Resolver kind imposed by the method, not necessarily present in the input. */
  expectedKind?(root: CadObservedRoot): string | undefined;
  /** Must guard every previous raw value before collecting the missing names. */
  observation(
    root: CadObservedRoot,
    names: readonly string[],
    previous: CadAliasSnapshot,
    index: number
  ): CadObservedStep["prepared"];
  /** Must guard the snapshot and preserve physical matches + alias + unique. */
  execution(
    root: CadObservedRoot,
    snapshot: CadAliasSnapshot,
    queries: readonly JsonValue[],
    index: number
  ): CadObservedStep["prepared"];
}

/** Rebuild capabilities solely from immutable, identity-checked child results. */
export const createCadObservedAliasPlanner = (
  preparation: CadObservedAliasPreparation
): CadObservedPlanner => ({
  currentBuildId: () => preparation.build.currentBuildId(),
  withBuild: (expected, admit) => preparation.build.withBuild(expected, admit),
  next: (root, observations) => {
    const prefix = reduceCadObservedAliasPrefix(
      preparation.reference(root),
      root.input.document,
      observations,
      preparation.expectedKind?.(root)
    );
    // The existing alias-only adapter must not silently accept a method suffix.
    if (prefix.consumed !== observations.length)
      throw new Error("Unexpected additional alias observation.");
    return prefix.kind === "observe"
      ? {
          kind: "observe",
          prepared: preparation.observation(
            root,
            prefix.names,
            prefix.snapshot,
            prefix.consumed
          ),
        }
      : {
          kind: "execute",
          prepared: preparation.execution(
            root,
            prefix.snapshot,
            prefix.queries,
            prefix.consumed
          ),
        };
  },
});
