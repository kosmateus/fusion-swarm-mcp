import type { JsonValue } from "../contracts";
import type { CadObservedBuildFence } from "./observed-build";
import type {
  CadObservedPlanner,
  CadObservedRoot,
  CadObservedStep,
} from "./observed-advance";
import {
  decodeCadAliasObservation,
  discoverCadReferenceObservations,
  type CadAliasSnapshot,
} from "./routing/alias-observations";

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
    const reference = preparation.reference(root);
    const expectedKind = preparation.expectedKind?.(root);
    let snapshot: CadAliasSnapshot = Object.freeze({});
    for (const observation of observations) {
      const required = discoverCadReferenceObservations(
        reference,
        snapshot,
        expectedKind
      );
      if (required.missing.length === 0)
        throw new Error("Unexpected additional alias observation.");
      snapshot = Object.freeze({
        ...snapshot,
        ...decodeCadAliasObservation(
          observation,
          root.input.document,
          required.missing
        ),
      });
    }
    const discovered = discoverCadReferenceObservations(
      reference,
      snapshot,
      expectedKind
    );
    return discovered.missing.length > 0
      ? {
          kind: "observe",
          prepared: preparation.observation(
            root,
            discovered.missing,
            snapshot,
            observations.length
          ),
        }
      : {
          kind: "execute",
          prepared: preparation.execution(
            root,
            snapshot,
            discovered.queries,
            observations.length
          ),
        };
  },
});
