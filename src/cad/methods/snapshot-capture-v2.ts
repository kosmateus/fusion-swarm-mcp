import type { JsonValue } from "../../contracts";
import {
  cadObservedBasicReferenceSourcePlan,
  type CadBasicReferenceContextProjector,
} from "../basic-reference-plan";
import { createCadRuntime } from "../compiler";
import {
  cadAliasObservationGuardLines,
  createCadAliasObservationPreparer,
} from "../alias-observation-preparer";
import {
  cadObservedChildRequestId,
  type CadObservedRoot,
} from "../observed-advance";
import type { CadObservedBuildFence } from "../observed-build";
import { reduceCadObservedAliasBatchPrefix } from "../observed-alias-prefix";
import type { CadAliasSnapshot } from "../routing/alias-observations";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import {
  cadEntityContextTypingSources,
  cadEntityContextMethodProjection,
  cadEntityRootBodyContextTypingSources,
} from "./shared/entity-context";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinSources,
} from "./shared/document";
import { cadObservedReferenceQueryComposition } from "./shared/reference-query-composer";

const filename = "src/cad/methods/snapshot-capture-v2.py";
const sourceId = (symbol: string) => `snapshot.capture_v2.${symbol}`;

const snapshotDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_snapshot_capture_document",
    sourceId: sourceId("document"),
    dependencies: [],
  },
  {
    symbol: "_snapshot_capture_occurrence",
    sourceId: sourceId("occurrence"),
    dependencies: [],
  },
  {
    symbol: "_snapshot_capture_pair_root",
    sourceId: sourceId("pair-root"),
    dependencies: [
      { symbol: "_cad_document_cast" },
      { symbol: "_snapshot_capture_entity" },
    ],
  },
  {
    symbol: "_snapshot_capture_pair_instance",
    sourceId: sourceId("pair-instance"),
    dependencies: [
      { symbol: "_cad_document_cast" },
      { symbol: "_snapshot_capture_occurrence" },
      { symbol: "_snapshot_capture_entity" },
    ],
  },
  {
    symbol: "_snapshot_capture_xyz",
    sourceId: sourceId("xyz"),
    dependencies: [],
  },
  {
    symbol: "_snapshot_capture_attributes",
    sourceId: sourceId("attributes"),
    dependencies: [],
  },
  {
    symbol: "_snapshot_capture_entity",
    sourceId: sourceId("entity"),
    dependencies: [
      { symbol: "_snapshot_capture_document" },
      { symbol: "_snapshot_capture_xyz" },
      { symbol: "_snapshot_capture_attributes" },
    ],
  },
  {
    symbol: "_snapshot_capture_v2",
    sourceId: sourceId("handler"),
    dependencies: [{ symbol: "_snapshot_capture_document" }],
  },
  {
    symbol: "_snapshot_capture_v2_empty",
    sourceId: sourceId("empty-handler"),
    dependencies: [{ symbol: "_snapshot_capture_document" }],
  },
  {
    symbol: "_snapshot_capture_normalize_reference",
    sourceId: sourceId("normalize-reference"),
    dependencies: [],
  },
];

const snapshotSources: readonly CadSourceReference[] = snapshotDefinitions.map(
  ({ symbol, sourceId: id }) => ({
    id,
    filename,
    symbol,
  })
);

const snapshotDocumentTypingSources: readonly CadSourceReference[] = [
  {
    id: sourceId("typing.document-type-checking"),
    filename: "src/cad/methods/shared/document.py",
    symbol: "_CAD_TYPE_CHECKING",
    importName: "typing.TYPE_CHECKING",
    typeOnly: true,
  },
  {
    id: sourceId("typing.document-protocol"),
    filename: "src/cad/methods/shared/document.py",
    symbol: "_CAD_PROTOCOL",
    importName: "typing.Protocol",
    typeOnly: true,
  },
  {
    id: sourceId("typing.document-products"),
    filename: "src/cad/methods/shared/document.py",
    symbol: "_CadProducts",
    guard: "_CAD_TYPE_CHECKING",
    typeOnly: true,
  },
];

const uniqueDefinitions = (
  definitions: readonly CadSourceDefinition[]
): readonly CadSourceDefinition[] => {
  const selected = new Map<string, CadSourceDefinition>();
  for (const definition of definitions) {
    const previous = selected.get(definition.symbol);
    if (previous && JSON.stringify(previous) !== JSON.stringify(definition))
      throw new Error(
        `Conflicting snapshot source definition: ${definition.symbol}`
      );
    selected.set(definition.symbol, definition);
  }
  return [...selected.values()];
};

const uniqueSources = (
  sources: readonly CadSourceReference[]
): readonly CadSourceReference[] => {
  const selected = new Map<string, CadSourceReference>();
  for (const source of sources) {
    const previous = selected.get(source.id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(source))
      throw new Error(`Conflicting snapshot source: ${source.id}`);
    selected.set(source.id, source);
  }
  return [...selected.values()];
};

const record = (value: unknown): value is Record<string, JsonValue> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const exactKeys = (
  value: Readonly<Record<string, JsonValue>>,
  expected: readonly string[]
): boolean => {
  const actual = Object.keys(value).sort();
  return (
    actual.length === expected.length &&
    actual.every((key, index) => key === [...expected].sort()[index])
  );
};

const nonemptyText = (value: JsonValue | undefined): value is string =>
  typeof value === "string" && value.trim().length > 0;

const referenceInput = (value: JsonValue, label: string): void => {
  if (typeof value === "string") {
    if (!value.trim())
      throw new Error(`${label} must be a nonempty reference.`);
    return;
  }
  if (!record(value) || !Object.keys(value).length)
    throw new Error(`${label} must be a name or reference object.`);
  const allowed = new Set([
    "token",
    "kind",
    "name",
    "component",
    "occurrence",
    "path",
  ]);
  if (
    Object.keys(value).some((key) => !allowed.has(key)) ||
    (!Object.hasOwn(value, "token") && !Object.hasOwn(value, "name")) ||
    (Object.hasOwn(value, "kind") && value["kind"] !== "body") ||
    (Object.hasOwn(value, "token") && !nonemptyText(value["token"])) ||
    (Object.hasOwn(value, "name") && !nonemptyText(value["name"]))
  )
    throw new Error(`${label} is outside the body-reference contract.`);
  for (const key of ["component", "occurrence"] as const) {
    if (Object.hasOwn(value, key))
      referenceInput(value[key]!, `${label}.${key}`);
  }
  if (Object.hasOwn(value, "path")) {
    const path = value["path"];
    if (
      !Array.isArray(path) ||
      path.length === 0 ||
      path.length > 64 ||
      path.some((part) => !nonemptyText(part))
    )
      throw new Error(`${label}.path must be a nonempty segment array.`);
  }
};

interface SnapshotBinding {
  readonly role: string;
  readonly sourceId: string;
  readonly ref: JsonValue;
  readonly instance: readonly string[];
}

interface SnapshotData {
  readonly scope: Readonly<Record<string, JsonValue>>;
  readonly bindings: readonly SnapshotBinding[];
}

const snapshotData = (input: CadMethodBuildInput): SnapshotData => {
  const { data, document } = input;
  if (
    !record(data) ||
    !exactKeys(data, ["scope", "bindings"]) ||
    !record(data["scope"]) ||
    !exactKeys(data["scope"], ["kind", "document"]) ||
    data["scope"]["kind"] !== "explicit-bindings" ||
    !record(data["scope"]["document"]) ||
    !exactKeys(data["scope"]["document"], ["creationId", "fileId", "version"])
  )
    throw new Error(
      "snapshot.capture_v2 requires its pinned scope and bindings."
    );

  const scopedDocument = data["scope"]["document"];
  if (
    !nonemptyText(scopedDocument["creationId"]) ||
    !nonemptyText(scopedDocument["fileId"]) ||
    typeof scopedDocument["version"] !== "number" ||
    !Number.isSafeInteger(scopedDocument["version"]) ||
    scopedDocument["version"] < 0 ||
    scopedDocument["creationId"] !== document.creationId ||
    scopedDocument["fileId"] !== document.fileId ||
    scopedDocument["version"] !== document.version
  )
    throw new Error(
      "snapshot.capture_v2 scope must match the pinned document identity."
    );

  const bindings = data["bindings"];
  if (!Array.isArray(bindings) || bindings.length > 256)
    throw new Error(
      "snapshot.capture_v2 bindings must contain at most 256 items."
    );
  for (const [index, value] of bindings.entries()) {
    const label = `bindings[${index}]`;
    if (
      !record(value) ||
      !exactKeys(value, ["role", "sourceId", "ref", "instance"]) ||
      !nonemptyText(value["role"]) ||
      !nonemptyText(value["sourceId"])
    )
      throw new Error(`${label} has unsupported fields or empty identity.`);
    referenceInput(value["ref"]!, `${label}.ref`);
    const instance = value["instance"];
    if (
      !Array.isArray(instance) ||
      instance.length > 64 ||
      instance.some((part) => !nonemptyText(part))
    )
      throw new Error(
        `${label}.instance must be a root-qualified segment array.`
      );
  }
  return {
    scope: data["scope"],
    bindings: bindings as readonly unknown[] as readonly SnapshotBinding[],
  };
};

const hasArrayPath = (value: JsonValue): boolean => {
  if (Array.isArray(value)) return value.some(hasArrayPath);
  if (!record(value)) return false;
  return (
    (Array.isArray(value["path"]) && value["path"].length > 0) ||
    Object.values(value).some(hasArrayPath)
  );
};

const hasObservedAliasPath = (aliases: CadAliasSnapshot): boolean =>
  Object.values(aliases).some((value) => {
    if (value === null) return false;
    try {
      return hasArrayPath(JSON.parse(value) as JsonValue);
    } catch {
      return false;
    }
  });

const dataReferences = (input: CadMethodBuildInput): JsonValue[] =>
  snapshotData(input).bindings.map(({ ref }) => ref);

const aliasReferences = (references: readonly JsonValue[]) =>
  references.map((reference) => ({
    reference,
    expectedKind: "body",
  }));

const projectContext: CadBasicReferenceContextProjector = (
  members,
  constructorBindings = {}
) =>
  cadEntityContextMethodProjection(members, {
    ...constructorBindings,
    basic_reference_serializer: null,
  });

interface SnapshotSourcePlan {
  readonly roots: readonly string[];
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typeCheckSources: readonly CadSourceReference[];
  readonly wrapper: string;
}

const executionPlan = (
  input: CadMethodBuildInput,
  aliases: CadAliasSnapshot,
  queries: readonly JsonValue[]
): SnapshotSourcePlan => {
  const parsed = snapshotData(input);
  const encodedInput = JSON.stringify(JSON.stringify(input.data));
  const narrowContextTypingSymbols = new Set([
    "Callable",
    "JsonObject",
    "JsonRecord",
    "JsonValue",
    "Mapping",
    "Sequence",
    "TypeAlias",
  ]);
  if (!parsed.bindings.length)
    return {
      roots: [
        "_cad_document_cast",
        "_cad_document_design",
        "_snapshot_capture_v2_empty",
      ],
      definitions: uniqueDefinitions([
        ...cadDocumentPinDefinitions,
        ...snapshotDefinitions,
      ]),
      sources: uniqueSources([...cadDocumentPinSources, ...snapshotSources]),
      typeCheckSources: uniqueSources([
        ...snapshotDocumentTypingSources,
        ...cadEntityRootBodyContextTypingSources,
        ...cadEntityContextTypingSources.filter(({ symbol }) =>
          narrowContextTypingSymbols.has(symbol)
        ),
      ]),
      wrapper: [
        "import json as _snapshot_json",
        'doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
        "design = _cad_document_design(doc)",
        `data = _cad_document_cast("JsonObject", _snapshot_json.loads(${encodedInput}))`,
        "result = _snapshot_capture_v2_empty(doc, design, data)",
        "print(_snapshot_json.dumps(result, allow_nan=False))",
        "",
      ].join("\n"),
    };

  const references = dataReferences(input);
  const queryComposition =
    queries.length > 0
      ? cadObservedReferenceQueryComposition(
          aliasReferences(references),
          aliases
        )
      : undefined;
  const basic = cadObservedBasicReferenceSourcePlan(
    references,
    aliases,
    projectContext,
    "body",
    false,
    { useRootCandidateSources: true }
  );
  const instanceRoots = parsed.bindings.some(
    ({ instance }) => instance.length > 0
  )
    ? ["_snapshot_capture_pair_instance", "_snapshot_capture_occurrence"]
    : [];
  const rootRoots = parsed.bindings.some(
    ({ instance }) => instance.length === 0
  )
    ? ["_snapshot_capture_pair_root"]
    : [];
  const normalizePaths =
    hasArrayPath(input.data) ||
    queries.some(hasArrayPath) ||
    hasObservedAliasPath(aliases);
  const queryContext = queryComposition !== undefined;
  const methodDefinitions = [
    ...cadDocumentPinDefinitions,
    ...snapshotDefinitions,
    ...basic.definitions,
    ...(queryComposition?.definitions.filter(
      ({ symbol }) => symbol !== "CadContext"
    ) ?? []),
  ];
  const methodSources = [
    ...cadDocumentPinSources,
    ...snapshotSources,
    ...basic.sources,
    ...(queryComposition?.sources.filter(
      ({ symbol }) => symbol !== "CadContext"
    ) ?? []),
  ];
  const typeCheckSources = uniqueSources([
    ...snapshotDocumentTypingSources,
    ...basic.typeCheckSources,
    ...(queryComposition?.typingSources.filter(
      ({ id }) => !id.endsWith(".type-check.CadContext")
    ) ?? []),
  ]);
  const roots = [
    "_cad_document_cast",
    "_cad_document_design",
    "_snapshot_capture_v2",
    "_snapshot_capture_document",
    ...rootRoots,
    ...instanceRoots,
    ...basic.roots,
    ...(queryComposition?.roots ?? []),
    ...(normalizePaths ? ["_snapshot_capture_normalize_reference"] : []),
    ...(Object.values(aliases).some((value) => value === null)
      ? ["_cad_alias_assert_absent"]
      : []),
    ...(Object.values(aliases).some((value) => value !== null)
      ? ["_cad_alias_assert_current"]
      : []),
  ];
  const wrapper = [
    "import json as _snapshot_json",
    'doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
    "design = _cad_document_design(doc)",
    `data = _cad_cast("JsonObject", _snapshot_json.loads(${encodedInput}))`,
    ...(queryComposition ? [queryComposition.resolverSource] : []),
    basic.resolverSource,
    ...(queryContext
      ? [
          "class _SnapshotCaptureContext(CadContext):",
          "    def resolve(self, ref: object, kind: str | None = None):",
          "        if isinstance(ref, dict):",
          '            reference = _cad_cast("JsonObject", ref)',
          ...(normalizePaths
            ? [
                "            if isinstance(reference.get('path'), list):",
                '                reference = _cad_cast("JsonObject", _snapshot_capture_normalize_reference(reference))',
              ]
            : []),
          "            if 'query' in reference:",
          "                return _reference_query_resolve_composed(self, reference, kind)",
          "            return super().resolve(reference, kind)",
          '        return super().resolve(_cad_cast("str | JsonObject", ref), kind)',
          `ctx = _SnapshotCaptureContext(doc, design, _cad_basic_reference_resolver${basic.aliasSnapshotExpression === undefined ? "" : `, ${basic.aliasSnapshotExpression}`})`,
          "ctx.assert_identity()",
        ]
      : normalizePaths
        ? [
            "class _SnapshotCaptureContext(CadContext):",
            "    def resolve(self, ref: object, kind: str | None = None):",
            "        if isinstance(ref, dict):",
            '            reference = _cad_cast("JsonObject", ref)',
            "            if isinstance(reference.get('path'), list):",
            '                reference = _cad_cast("JsonObject", _snapshot_capture_normalize_reference(reference))',
            "            return super().resolve(reference, kind)",
            '        return super().resolve(_cad_cast("str | JsonObject", ref), kind)',
            `ctx = _SnapshotCaptureContext(doc, design, _cad_basic_reference_resolver${basic.aliasSnapshotExpression === undefined ? "" : `, ${basic.aliasSnapshotExpression}`})`,
            "ctx.assert_identity()",
          ]
        : [
            `ctx = CadContext(doc, design, _cad_basic_reference_resolver${basic.aliasSnapshotExpression === undefined ? "" : `, ${basic.aliasSnapshotExpression}`})`,
            "ctx.assert_identity()",
          ]),
    ...cadAliasObservationGuardLines(aliases),
    `binding_resolvers = [${parsed.bindings
      .map(({ instance }) =>
        instance.length
          ? "_snapshot_capture_pair_instance"
          : "_snapshot_capture_pair_root"
      )
      .join(", ")}]`,
    "result = _snapshot_capture_v2(ctx, data, binding_resolvers)",
    "print(_snapshot_json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
  return {
    roots,
    definitions: uniqueDefinitions(methodDefinitions),
    sources: uniqueSources(methodSources),
    typeCheckSources,
    wrapper,
  };
};

const prepareExecution = (
  sourceRoot: string,
  root: CadObservedRoot,
  aliases: CadAliasSnapshot,
  queries: readonly JsonValue[],
  index: number
) => {
  const input: CadMethodBuildInput = {
    data: root.input.data,
    document: root.input.document,
  };
  const plan = executionPlan(input, aliases, queries);
  const method: CadMethodModule = {
    operation: "snapshot.capture_v2",
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: plan.roots,
    conditions: {},
    definitions: plan.definitions,
    sources: plan.sources,
    typeCheckSources: plan.typeCheckSources,
    buildWrapper: () => plan.wrapper,
  };
  const prepared = createCadRuntime({
    sourceRoot,
    methods: [method],
    detachTypeCheckSources: true,
  }).prepare({
    operation: method.operation,
    data: input.data,
    document: input.document,
    requestId: cadObservedChildRequestId(root, index),
    ...(root.input.timeoutMs === undefined
      ? {}
      : { timeoutMs: root.input.timeoutMs }),
  });
  if (prepared.typeCheckPrelude === undefined)
    throw new Error(
      "snapshot.capture_v2 requires host-owned Python type admission."
    );
  return {
    request: prepared.request,
    sourceHash: prepared.sourceHash,
    typeCheckPrelude: prepared.typeCheckPrelude,
  };
};

const observationPreparer = createCadAliasObservationPreparer;

export const cadMethod: CadMethodModule = {
  operation: "snapshot.capture_v2",
  createObservedPlanner: ({
    sourceRoot,
    build,
  }: {
    readonly sourceRoot: string;
    readonly build: CadObservedBuildFence;
  }) => {
    const prepareObservation = observationPreparer({ sourceRoot });
    return {
      currentBuildId: () => build.currentBuildId(),
      withBuild: (expected, admit) => build.withBuild(expected, admit),
      next: (root, observations) => {
        if (root.input.operation !== "snapshot.capture_v2")
          throw new Error("Observed input is not snapshot.capture_v2.");
        const input: CadMethodBuildInput = {
          data: root.input.data,
          document: root.input.document,
        };
        const parsed = snapshotData(input);
        const prefix = reduceCadObservedAliasBatchPrefix(
          aliasReferences(parsed.bindings.map(({ ref }) => ref)),
          root.input.document,
          observations
        );
        if (prefix.kind === "observe")
          return {
            kind: "observe" as const,
            prepared: prepareObservation(
              root,
              prefix.names,
              prefix.snapshot,
              prefix.consumed
            ),
          };
        if (prefix.consumed !== observations.length)
          throw new Error(
            "snapshot.capture_v2 received an unexpected observation suffix."
          );
        return {
          kind: "execute" as const,
          prepared: prepareExecution(
            sourceRoot,
            root,
            prefix.snapshot,
            prefix.queries,
            prefix.consumed
          ),
        };
      },
    };
  },
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: () => {
    throw new Error(
      "snapshot.capture_v2 requires its host-owned observed source planner."
    );
  },
  conditions: {},
  definitions: [...cadDocumentPinDefinitions, ...snapshotDefinitions],
  sources: [...cadDocumentPinSources, ...snapshotSources],
  typingSources: [],
  buildWrapper: () => {
    throw new Error(
      "snapshot.capture_v2 requires its host-owned observed source planner."
    );
  },
};
