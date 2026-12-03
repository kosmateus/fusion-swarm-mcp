import type { DocumentPin, JsonValue } from "../contracts";
import {
  decodeCadAliasObservation,
  discoverCadReferenceObservations,
  type CadAliasSnapshot,
} from "./routing/alias-observations";

export type CadObservedAliasPrefix =
  | {
      readonly kind: "observe";
      readonly names: readonly string[];
      readonly snapshot: CadAliasSnapshot;
      readonly consumed: number;
    }
  | {
      readonly kind: "closed";
      readonly snapshot: CadAliasSnapshot;
      readonly queries: readonly JsonValue[];
      readonly consumed: number;
    };

/**
 * Reduce only the alias prefix of already accepted child observations.
 *
 * This does not authenticate child jobs: advanceObservedCad owns that check.
 * A method-owned continuation must decode and guard the unconsumed suffix;
 * client input is never a substitute for accepted observation results.
 */
export const reduceCadObservedAliasPrefix = (
  reference: JsonValue,
  document: DocumentPin,
  observations: readonly JsonValue[],
  expectedKind?: string
): CadObservedAliasPrefix => {
  let snapshot: CadAliasSnapshot = Object.freeze({});
  let consumed = 0;
  for (;;) {
    const discovered = discoverCadReferenceObservations(
      reference,
      snapshot,
      expectedKind
    );
    if (discovered.missing.length === 0)
      return Object.freeze({
        kind: "closed",
        snapshot,
        queries: Object.freeze([...discovered.queries]),
        consumed,
      });
    if (consumed === observations.length)
      return Object.freeze({
        kind: "observe",
        names: Object.freeze([...discovered.missing]),
        snapshot,
        consumed,
      });
    snapshot = Object.freeze({
      ...snapshot,
      ...decodeCadAliasObservation(
        observations[consumed]!,
        document,
        discovered.missing
      ),
    });
    consumed += 1;
  }
};
