import { createCadRuntime } from "../src/cad";
import type { CadObservedRoot } from "../src/cad/observed-advance";
import { cadAliasObservationGuardLines } from "../src/cad/alias-observation-preparer";
import type { CadAliasSnapshot } from "../src/cad/routing/alias-observations";
import * as doc from "../src/cad/methods/shared/document";
import * as context from "../src/cad/methods/shared/entity-context";
import { isDeepStrictEqual } from "node:util";

/** Owned qualification consumer; uses canonical source extraction, not copied Python. */
export const prepareObservedBodyProof = (
  sourceRoot: string,
  root: CadObservedRoot,
  snapshot: CadAliasSnapshot,
  names: {
    readonly outer: string;
    readonly inner: string;
    readonly body: string;
  }
) => {
  // This qualification consumer supports one explicit concrete alias/query plan.
  // Its selected code must never ignore different accepted observation contents.
  const expected = {
    [names.outer]: { name: names.inner },
    [names.inner]: { query: { kind: "body", name: names.body } },
  };
  if (
    names.outer === names.inner ||
    Object.keys(snapshot).length !== 2 ||
    Object.entries(expected).some(([name, value]) => {
      const raw = snapshot[name];
      return (
        typeof raw !== "string" || !isDeepStrictEqual(JSON.parse(raw), value)
      );
    })
  )
    throw new Error(
      "Observed body proof differs from its concrete source plan."
    );
  const pin = doc.cadDocumentPinPlan(root.input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });
  return createCadRuntime({
    sourceRoot,
    methods: [
      {
        operation: "fixture.observed-alias",
        resultMode: "none",
        roots: [
          ...pin.roots,
          "_cad_document_cast",
          "_cad_document_design",
          "_CadDocumentContext",
          "_cad_alias_assert_current",
          "_cad_entity_candidate_bodies",
          "_cad_unique",
          "_cad_entity_assert_body_valid",
        ],
        conditions: pin.conditions,
        definitions: [
          ...doc.cadDocumentPinDefinitions,
          ...context.cadEntityContextDefinitions,
          ...context.cadEntityRootBodyContextPlan.definitions,
        ].filter(
          (entry, index, all) =>
            all.findIndex((candidate) => candidate.symbol === entry.symbol) ===
            index
        ),
        sources: [
          ...doc.cadDocumentPinSources,
          ...context.cadEntityContextSources,
          ...context.cadEntityRootBodyContextPlan.sources,
        ]
          .filter(
            (entry, index, all) =>
              all.findIndex((candidate) => candidate.id === entry.id) === index
          )
          .map((entry) =>
            entry.symbol === "_cad_unique"
              ? {
                  ...entry,
                  annotationBindings: [
                    {
                      symbol: "_CadItem",
                      replacement: "adsk.fusion.BRepBody",
                      kind: "concrete" as const,
                    },
                  ],
                }
              : entry
          ),
        typingSources: [
          ...doc.cadDocumentPinTypingSources,
          ...doc.cadDocumentTypingSources.filter(({ symbol }) =>
            ["Callable", "_CadProducts"].includes(symbol)
          ),
          ...context.cadEntityRootBodyContextPlan.typingSources.filter(
            ({ importName }) => importName !== "adsk.core"
          ),
        ],
        buildWrapper: () =>
          [
            "import json",
            "import adsk.core",
            "app = adsk.core.Application.get()",
            ...pin.selectionLines({ pin: JSON.stringify(root.input.document) }),
            'doc = _cad_document_cast("adsk.core.Document", doc)',
            "ctx = _CadDocumentContext(doc, _cad_document_design(doc))",
            "ctx.assert_identity()",
            ...cadAliasObservationGuardLines(snapshot),
            "bodies = _cad_entity_candidate_bodies(ctx.root)",
            `target = _cad_unique([body for body in bodies if body.name == ${JSON.stringify(names.body)}], "Body query")`,
            `inner = _cad_unique([body for body in bodies if body.name == ${JSON.stringify(names.inner)}] + [target], "Inner alias")`,
            `resolved = _cad_unique([body for body in bodies if body.name == ${JSON.stringify(names.outer)}] + [inner], "Outer alias")`,
            "_cad_entity_assert_body_valid(resolved)",
            "ctx.assert_identity()",
            "print(json.dumps({'name': doc.name, 'creationId': doc.creationId, 'body': resolved.name, 'token': resolved.entityToken, 'volumeCm3': resolved.volume}))",
            "",
          ].join("\n"),
      },
    ],
  }).prepare(root.input);
};
