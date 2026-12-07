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

export interface CadObservedAliasReference {
  readonly reference: JsonValue;
  readonly expectedKind?: string;
}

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
): CadObservedAliasPrefix =>
  reduceCadObservedAliasBatchPrefix(
    [{ reference, ...(expectedKind === undefined ? {} : { expectedKind }) }],
    document,
    observations
  );

/**
 * Independent reference slots, not a JSON array treated as one reference.
 * Reuse canonical discovery for every slot and retain every query occurrence.
 */
export const reduceCadObservedAliasBatchPrefix = (
  references: readonly CadObservedAliasReference[],
  document: DocumentPin,
  observations: readonly JsonValue[]
): CadObservedAliasPrefix => {
  let snapshot: CadAliasSnapshot = Object.freeze({});
  let consumed = 0;
  for (;;) {
    const missing = new Set<string>();
    const queries: JsonValue[] = [];
    for (const slot of references) {
      if (!Object.hasOwn(slot, "reference"))
        throw new Error("Alias batch requires explicit reference slots.");
      const { reference, expectedKind } = slot;
      const discovered = discoverCadReferenceObservations(
        reference,
        snapshot,
        expectedKind
      );
      for (const name of discovered.missing) missing.add(name);
      queries.push(...discovered.queries);
    }
    if (missing.size === 0)
      return Object.freeze({
        kind: "closed",
        snapshot,
        queries: Object.freeze(queries),
        consumed,
      });
    if (consumed === observations.length)
      return Object.freeze({
        kind: "observe",
        names: Object.freeze([...missing]),
        snapshot,
        consumed,
      });
    snapshot = Object.freeze({
      ...snapshot,
      ...decodeCadAliasObservation(observations[consumed]!, document, [
        ...missing,
      ]),
    });
    consumed += 1;
  }
};
