import type { CadObservedRoot } from "./observed-advance";
import { cadObservedChildRequestId } from "./observed-advance";
import type { CadAliasSnapshot } from "./routing/alias-observations";
import { createCadRuntime } from "./compiler";
import type { PreparedCadOperation } from "./types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./methods/shared/document";
import {
  cadEntityAliasDefinitions,
  cadEntityAliasSources,
  cadEntityAliasTypingSources,
  cadEntityRootBodyContextPlan,
} from "./methods/shared/entity-context";

/** The same canonical assertions must precede reads in each subsequent turn. */
export const cadAliasObservationGuardLines = (
  previous: CadAliasSnapshot,
  rootExpression = "ctx.root"
): readonly string[] =>
  Object.keys(previous)
    .sort()
    .map((name) => {
      const value = previous[name];
      if (!name || (value !== null && typeof value !== "string"))
        throw new Error(
          "Alias guards require exact raw strings or explicit absence."
        );
      return value === null
        ? `_cad_alias_assert_absent(${rootExpression}, ${JSON.stringify(name)})`
        : `_cad_alias_assert_current(${rootExpression}, ${JSON.stringify(name)}, ${JSON.stringify(value)})`;
    });

/**
 * Internal host preparation, not a new public CAD operation. It emits only raw
 * attribute reads; neither alias JSON nor a query resolver runs in this turn.
 */
export const createCadAliasObservationPreparer =
  (options: { readonly sourceRoot: string }) =>
  (
    root: CadObservedRoot,
    requestedNames: readonly string[],
    previous: CadAliasSnapshot,
    index: number
  ): PreparedCadOperation => {
    const names = [...requestedNames].sort();
    if (
      names.length === 0 ||
      new Set(names).size !== names.length ||
      names.some(
        (name) =>
          typeof name !== "string" || !name || Object.hasOwn(previous, name)
      ) ||
      Object.values(previous).some(
        (value) => value !== null && typeof value !== "string"
      )
    )
      throw new Error(
        "Alias observation requires distinct new names and raw snapshots."
      );
    const pin = cadDocumentPinPlan(root.input.document, {
      narrowNameCID: true,
      knownPinDictionary: true,
    });
    const pinLiteral = JSON.stringify(root.input.document);
    const optionalPin =
      pin.conditions.documentPinFileId || pin.conditions.documentPinVersion;
    const previousValues = Object.values(previous);
    const aliasRoots = [
      "_cad_alias_snapshot",
      ...(previousValues.some((value) => value !== null)
        ? ["_cad_alias_assert_current"]
        : []),
      ...(previousValues.includes(null) ? ["_cad_alias_assert_absent"] : []),
    ];
    const identityDefinitions = cadEntityRootBodyContextPlan.definitions.filter(
      ({ symbol }) => symbol === "_CadDocumentContext"
    );
    const identitySources = cadEntityRootBodyContextPlan.sources.filter(
      ({ symbol }) => symbol === "_CadDocumentContext"
    );
    const wrapper = [
      "import json",
      "import adsk.core",
      ...(optionalPin ? [`pin: dict[str, object] = ${pinLiteral}`] : []),
      "app = adsk.core.Application.get()",
      ...pin.selectionLines({ pin: optionalPin ? "pin" : pinLiteral }),
      "design = _cad_document_design(doc)",
      `ctx = _CadDocumentContext(${pin.conditions.documentPinNarrowNameCID ? '_cad_document_cast("adsk.core.Document", doc)' : "doc"}, design)`,
      "ctx.assert_identity()",
      ...cadAliasObservationGuardLines(previous),
      `aliases = {${names
        .map(
          (name) =>
            `${JSON.stringify(name)}: _cad_alias_snapshot(ctx.root, ${JSON.stringify(name)})`
        )
        .join(", ")}}`,
      "ctx.assert_identity()",
      "print(json.dumps({'version': 1, 'document': {'name': doc.name, 'creationId': doc.creationId}, 'aliases': aliases}, allow_nan=False))",
      "",
    ].join("\n");
    const runtime = createCadRuntime({
      sourceRoot: options.sourceRoot,
      methods: [
        {
          operation: "cad.alias.observe",
          resultMode: "none",
          roots: [
            ...pin.roots,
            "_cad_document_design",
            "_cad_document_cast",
            "_CadDocumentContext",
            ...aliasRoots,
          ],
          conditions: pin.conditions,
          definitions: [
            ...cadDocumentPinDefinitions,
            ...cadEntityAliasDefinitions,
            ...identityDefinitions,
          ],
          sources: [
            ...cadDocumentPinSources,
            ...cadEntityAliasSources,
            ...identitySources,
          ],
          typingSources: [
            ...cadDocumentPinTypingSources,
            ...cadDocumentTypingSources.filter(({ symbol }) =>
              ["_CAD_FUSION", "Callable", "_CadProducts"].includes(symbol)
            ),
            ...cadEntityAliasTypingSources,
          ],
          buildWrapper: () => wrapper,
        },
      ],
    });
    return runtime.prepare({
      operation: "cad.alias.observe",
      data: {},
      document: root.input.document,
      requestId: cadObservedChildRequestId(root, index),
      ...(root.input.timeoutMs === undefined
        ? {}
        : { timeoutMs: root.input.timeoutMs }),
    });
  };
