import type { DocumentPin, JsonValue } from "../contracts";
import { cadAliasObservationGuardLines } from "./alias-observation-preparer";
import { createCadRuntime } from "./compiler";
import {
  cadObservedChildRequestId,
  type CadObservedPlanner,
  type CadObservedRoot,
} from "./observed-advance";
import type { CadObservedBuildFence } from "./observed-build";
import type { CadAliasSnapshot } from "./routing/alias-observations";
import { reduceCadObservedAliasPrefix } from "./observed-alias-prefix";
import { cadMethod as documentBinding } from "./methods/document-status-readback";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./methods/shared/document";
import {
  cadEntityAliasAbsenceAssertionPlan,
  cadEntityAliasAssertionPlan,
  cadEntityAliasSnapshotPlan,
  cadEntityBodyCandidatesPlan,
  cadEntityBodySnapshotPlan,
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
  cadEntityRootBodyContextPlan,
  cadEntityRootBodySnapshotPlan,
} from "./methods/shared/entity-context";
import {
  cadEntityComponentBoxDescriptionPlan,
  cadEntityComponentEnumerationPlan,
  cadEntityParameterEnumerationPlan,
} from "./methods/shared/entity-description-profiles";
import { cadEntityParameterDescriptionPlan } from "./methods/shared/entity-parameter-description";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
  PreparedCadOperation,
} from "./types";

const operation = "entity.inspect";
const filename = "src/cad/methods/entity-inspect.py";

const componentOptionalMembers = [
  "isVisible",
  "isSolid",
  "isSuppressed",
  "errorOrWarningMessage",
  "healthState",
  "geometry",
  "area",
  "volume",
  "length",
] as const;

const reservedReferenceNames = new Set([
  "root",
  "XY",
  "XZ",
  "YZ",
  "X",
  "Y",
  "Z",
  "origin",
]);

export interface CadEntityInspectComponentShape {
  readonly objectType: "adsk::fusion::Component";
  readonly isValid: true;
  readonly boundingBoxObjectType: "adsk::core::BoundingBox3D";
  readonly absentOptionalMembers: readonly string[];
}

interface EntityInspectProfile {
  readonly kind: "body" | "component" | "parameter";
  readonly reference: JsonValue;
}

type EntityInspectStage =
  | {
      readonly kind: "alias";
      readonly names: readonly string[];
      readonly previous: CadAliasSnapshot;
    }
  | {
      readonly kind: "component-shape";
    }
  | {
      readonly kind: "execute-component";
      readonly componentShape: CadEntityInspectComponentShape;
    }
  | {
      readonly kind: "execute-body";
      readonly aliases: CadAliasSnapshot;
      readonly bodyNames: readonly string[];
    }
  | {
      readonly kind: "execute-scoped-body";
      readonly bodyName: string;
      readonly componentName: string;
    }
  | {
      readonly kind: "execute-parameter";
      readonly name: string;
      readonly aliases: CadAliasSnapshot;
    };

interface EntityInspectStagePlan {
  readonly roots: readonly string[];
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typeCheckSources: readonly CadSourceReference[];
  readonly wrapper: string;
}

const isRecord = (
  value: unknown
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const exactlyKeys = (
  value: { readonly [key: string]: JsonValue },
  keys: readonly string[]
): boolean =>
  Object.keys(value).sort().join(",") === [...keys].sort().join(",");

const entityInspectProfile = (data: JsonValue): EntityInspectProfile => {
  if (!isRecord(data) || !exactlyKeys(data, ["ref"]) || !isRecord(data["ref"]))
    throw new Error(
      "entity.inspect input is outside the qualified ref-only profiles"
    );
  const reference = data["ref"];
  const kind = reference["kind"];
  if (kind === "component") {
    if (
      !exactlyKeys(reference, ["kind", "name"]) ||
      reference["name"] !== "root"
    )
      throw new Error(
        "entity.inspect only qualifies the root component profile."
      );
    return { kind, reference };
  }
  if (kind === "parameter") {
    if (
      !exactlyKeys(reference, ["kind", "name"]) ||
      typeof reference["name"] !== "string" ||
      !reference["name"]
    )
      throw new Error(
        "entity.inspect only qualifies a named parameter reference."
      );
    return { kind, reference };
  }
  if (kind !== "body")
    throw new Error("entity.inspect requires a qualified body reference.");
  const allowedBodyReferenceKeys = [
    "kind",
    "name",
    "token",
    "path",
    "component",
    "occurrence",
  ];
  const hasToken =
    typeof reference["token"] === "string" && Boolean(reference["token"]);
  const hasNamedReference =
    typeof reference["name"] === "string" &&
    Boolean(reference["name"]) &&
    !reservedReferenceNames.has(reference["name"]);
  if (
    Object.keys(reference).some(
      (key) => !allowedBodyReferenceKeys.includes(key)
    ) ||
    (!hasToken && !hasNamedReference)
  )
    throw new Error(
      "entity.inspect body reference is outside the qualified basic-reference profile."
    );
  return { kind, reference };
};

const objectResult = (value: JsonValue): Record<string, unknown> => {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new Error("Invalid entity.inspect component shape observation.");
  return value as Record<string, unknown>;
};

const decodeComponentShape = (
  result: JsonValue,
  document: DocumentPin
): CadEntityInspectComponentShape => {
  const envelope = objectResult(result);
  if (
    Object.keys(envelope).sort().join(",") !== "returnValue,stderr,stdout" ||
    typeof envelope["stdout"] !== "string" ||
    envelope["stderr"] !== "" ||
    envelope["returnValue"] !== null
  )
    throw new Error("Invalid entity.inspect component observation result.");
  const decoded: unknown = JSON.parse(envelope["stdout"]);
  if (decoded === null || typeof decoded !== "object" || Array.isArray(decoded))
    throw new Error("Invalid entity.inspect component shape observation.");
  const value = decoded as Record<string, unknown>;
  if (
    Object.keys(value).sort().join(",") !== "document,shape,version" ||
    value["version"] !== 1
  )
    throw new Error("Invalid entity.inspect component shape schema.");
  const observedDocument = value["document"];
  const shape = value["shape"];
  if (
    observedDocument === null ||
    typeof observedDocument !== "object" ||
    Array.isArray(observedDocument) ||
    shape === null ||
    typeof shape !== "object" ||
    Array.isArray(shape)
  )
    throw new Error("Invalid entity.inspect component shape observation.");
  const identity = observedDocument as Record<string, unknown>;
  const observedShape = shape as Record<string, unknown>;
  if (
    Object.keys(identity).sort().join(",") !== "creationId,name" ||
    identity["name"] !== document.name ||
    identity["creationId"] !== document.creationId ||
    Object.keys(observedShape).sort().join(",") !==
      "absentOptionalMembers,boundingBoxObjectType,isValid,objectType" ||
    observedShape["objectType"] !== "adsk::fusion::Component" ||
    observedShape["isValid"] !== true ||
    observedShape["boundingBoxObjectType"] !== "adsk::core::BoundingBox3D" ||
    !Array.isArray(observedShape["absentOptionalMembers"]) ||
    observedShape["absentOptionalMembers"].length !==
      componentOptionalMembers.length ||
    observedShape["absentOptionalMembers"].some(
      (member, index) => member !== componentOptionalMembers[index]
    )
  )
    throw new Error(
      "entity.inspect component SDK shape differs from its guarded profile."
    );
  return Object.freeze({
    objectType: "adsk::fusion::Component",
    isValid: true,
    boundingBoxObjectType: "adsk::core::BoundingBox3D",
    absentOptionalMembers: Object.freeze([...componentOptionalMembers]),
  });
};

const decodeBodyAliasChain = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  requireComplete: boolean
): readonly string[] | undefined => {
  const names: string[] = [];
  const visited = new Set<string>();
  let current = reference;
  let complete = false;
  for (;;) {
    if (
      !isRecord(current) ||
      !exactlyKeys(current, ["kind", "name"]) ||
      current["kind"] !== "body" ||
      typeof current["name"] !== "string" ||
      !current["name"]
    )
      return undefined;
    const name = current["name"];
    if (reservedReferenceNames.has(name)) return undefined;
    if (visited.has(name))
      throw new Error("entity.inspect body alias contains a cycle.");
    visited.add(name);
    names.push(name);
    if (!Object.hasOwn(snapshot, name)) break;
    const raw = snapshot[name];
    if (raw === null) {
      complete = true;
      break;
    }
    if (typeof raw !== "string")
      throw new Error("entity.inspect body alias observation is invalid.");
    current = JSON.parse(raw) as JsonValue;
  }
  const observedNames = names.filter((name) => Object.hasOwn(snapshot, name));
  const snapshotNames = Object.keys(snapshot);
  if (
    snapshotNames.length !== observedNames.length ||
    snapshotNames.some((name) => !observedNames.includes(name)) ||
    (requireComplete && !complete)
  )
    throw new Error(
      "entity.inspect body aliases differ from the qualified named-body chain."
    );
  return Object.freeze(names);
};

const decodeScopedBodyReference = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot
):
  | {
      readonly bodyName: string;
      readonly componentName: string;
    }
  | undefined => {
  if (
    !isRecord(reference) ||
    !exactlyKeys(reference, ["kind", "name", "component"]) ||
    reference["kind"] !== "body" ||
    typeof reference["name"] !== "string" ||
    !reference["name"] ||
    reservedReferenceNames.has(reference["name"]) ||
    !isRecord(reference["component"]) ||
    !exactlyKeys(reference["component"], ["kind", "name"]) ||
    reference["component"]["kind"] !== "component" ||
    typeof reference["component"]["name"] !== "string" ||
    !reference["component"]["name"] ||
    reservedReferenceNames.has(reference["component"]["name"])
  )
    return undefined;
  const bodyName = reference["name"];
  const componentName = reference["component"]["name"];
  const names = [...new Set([bodyName, componentName])].sort();
  if (
    Object.keys(snapshot).sort().join(",") !== names.join(",") ||
    names.some((name) => snapshot[name] === undefined)
  )
    throw new Error(
      "entity.inspect scoped body aliases differ from the qualified reference."
    );
  if (names.some((name) => snapshot[name] !== null))
    throw new Error(
      "entity.inspect scoped body profile requires observed physical references."
    );
  return { bodyName, componentName };
};

const decodeParameterName = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot
): string | undefined => {
  if (
    !isRecord(reference) ||
    !exactlyKeys(reference, ["kind", "name"]) ||
    reference["kind"] !== "parameter" ||
    typeof reference["name"] !== "string" ||
    !reference["name"]
  )
    return undefined;
  const name = reference["name"];
  if (
    Object.keys(snapshot).sort().join(",") !== name ||
    snapshot[name] !== null
  )
    throw new Error(
      "entity.inspect parameter profile requires an observed absent alias."
    );
  return name;
};

const uniqueDefinitions = (
  ...groups: readonly (readonly CadSourceDefinition[])[]
): readonly CadSourceDefinition[] => {
  const bySymbol = new Map<string, CadSourceDefinition>();
  for (const definition of groups.flat()) {
    const previous = bySymbol.get(definition.symbol);
    if (
      previous !== undefined &&
      JSON.stringify(previous) !== JSON.stringify(definition)
    )
      throw new Error(
        `Conflicting entity.inspect source definition: ${definition.symbol}`
      );
    bySymbol.set(definition.symbol, definition);
  }
  return [...bySymbol.values()];
};

const uniqueSources = (
  ...groups: readonly (readonly CadSourceReference[])[]
): readonly CadSourceReference[] => {
  const byId = new Map<string, CadSourceReference>();
  for (const source of groups.flat()) {
    const previous = byId.get(source.id);
    if (
      previous !== undefined &&
      JSON.stringify(previous) !== JSON.stringify(source)
    )
      throw new Error(
        `Conflicting entity.inspect source reference: ${source.id}`
      );
    byId.set(source.id, source);
  }
  return [...byId.values()];
};

const entityInspectDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_entity_inspect_component_shape",
    sourceId: "entity.inspect.component-shape",
    dependencies: [],
  },
  {
    symbol: "_entity_inspect_component",
    sourceId: "entity.inspect.component",
    dependencies: [{ symbol: "_cad_entity_component_box_snapshot" }],
  },
  {
    symbol: "_entity_inspect_body",
    sourceId: "entity.inspect.body",
    dependencies: [{ symbol: "_cad_entity_native_body_snapshot" }],
  },
  {
    symbol: "_entity_inspect_body_reference",
    sourceId: "entity.inspect.body-reference",
    dependencies: [],
  },
];

const entityInspectSources: readonly CadSourceReference[] =
  entityInspectDefinitions.map(({ symbol, sourceId }) => ({
    id: sourceId,
    filename,
    symbol,
  }));

const documentTypeCheckSources = documentBinding.typeCheckSources;
if (!Array.isArray(documentTypeCheckSources))
  throw new Error("documentBinding must expose static type-check sources.");

const aliasDefinitionRoots = (
  previous: CadAliasSnapshot
): readonly string[] => [
  ...cadEntityAliasSnapshotPlan.roots,
  ...Object.values(previous).map((value) =>
    value === null
      ? cadEntityAliasAbsenceAssertionPlan.roots[0]!
      : cadEntityAliasAssertionPlan.roots[0]!
  ),
];

const aliasObservationWrapper = (
  input: CadMethodBuildInput,
  names: readonly string[],
  previous: CadAliasSnapshot
): string => {
  const expectedDocument = JSON.stringify({
    name: input.document.name,
    creationId: input.document.creationId,
  });
  const guards = Object.entries(previous).map(([name, value]) =>
    value === null
      ? `_cad_alias_assert_absent(root, ${JSON.stringify(name)})`
      : `_cad_alias_assert_current(root, ${JSON.stringify(name)}, ${JSON.stringify(value)})`
  );
  const aliases = names
    .map(
      (name) =>
        `${JSON.stringify(name)}: _cad_alias_snapshot(root, ${JSON.stringify(name)})`
    )
    .join(", ");
  return [
    "def _entity_inspect_observe_aliases() -> None:",
    "    doc = __swarm_document__",
    `    expected_document = ${expectedDocument}`,
    "    if doc.name != expected_document['name'] or doc.creationId != expected_document['creationId']:",
    "        raise RuntimeError('Pinned document identity changed during alias observation')",
    "    design = _cad_document_design(doc)",
    "    root = design.rootComponent",
    ...guards.map((guard) => `    ${guard}`),
    `    aliases = {${aliases}}`,
    "    if doc.name != expected_document['name'] or doc.creationId != expected_document['creationId']:",
    "        raise RuntimeError('Pinned document identity changed during alias observation')",
    "    result = {'version': 1, 'document': {'name': doc.name, 'creationId': doc.creationId}, 'aliases': aliases}",
    "    print(json.dumps(result, allow_nan=False))",
    "_entity_inspect_observe_aliases()",
    "",
  ].join("\n");
};

const documentContextDefinitions =
  cadEntityRootBodyContextPlan.definitions.filter(
    ({ symbol }) => symbol === "_CadDocumentContext"
  );
const documentContextSources = cadEntityRootBodyContextPlan.sources.filter(
  ({ symbol }) => symbol === "_CadDocumentContext"
);
const bodyUniqueDefinition = cadEntityContextDefinitions.find(
  ({ symbol }) => symbol === "_cad_unique"
)!;
const bodyUniqueSource = cadEntityContextSources.find(
  ({ symbol }) => symbol === "_cad_unique"
)!;
const jsonDefinition = cadEntityContextDefinitions.find(
  ({ symbol }) => symbol === "json"
)!;
const jsonSource = cadEntityContextSources.find(
  ({ symbol }) => symbol === "json"
)!;
const typedBodyUniqueSource: CadSourceReference = {
  ...bodyUniqueSource,
  annotationBindings: [
    {
      symbol: "_CadItem",
      replacement: "adsk.fusion.BRepBody",
      kind: "concrete",
    },
  ],
};
const typedParameterUniqueSource: CadSourceReference = {
  ...bodyUniqueSource,
  annotationBindings: [
    {
      symbol: "_CadItem",
      replacement: "adsk.fusion.Parameter",
      kind: "concrete",
    },
  ],
};

const aliasExecutionPlan = (snapshot: CadAliasSnapshot) => {
  const plans = Object.values(snapshot).map((value) =>
    value === null
      ? cadEntityAliasAbsenceAssertionPlan
      : cadEntityAliasAssertionPlan
  );
  return {
    roots: [...new Set(plans.flatMap(({ roots }) => roots))],
    definitions: uniqueDefinitions(
      ...plans.map(({ definitions }) => definitions)
    ),
    sources: uniqueSources(...plans.map(({ sources }) => sources)),
  };
};

const componentWrapper = (
  stage: Extract<
    EntityInspectStage,
    { readonly kind: "component-shape" | "execute-component" }
  >
): string => {
  const call =
    stage.kind === "component-shape"
      ? `_entity_inspect_component_shape(ctx, doc, design.rootComponent, {'kind': 'component', 'name': 'root'})`
      : `_entity_inspect_component(ctx, design.rootComponent, {'kind': 'component', 'name': 'root'})`;
  const validityGuard =
    stage.kind === "execute-component"
      ? [
          `    if result.get('isValid') is not ${stage.componentShape.isValid ? "True" : "False"}:`,
          "        raise RuntimeError('Root component validity changed after shape observation')",
        ]
      : [];
  return [
    "def _entity_inspect_entrypoint() -> None:",
    "    doc = __swarm_document__",
    "    design = _cad_document_design(doc)",
    "    ctx = _CadDocumentContext(doc, design)",
    `    result = ${call}`,
    ...validityGuard,
    "    print(json.dumps(result, allow_nan=False))",
    "_entity_inspect_entrypoint()",
    "",
  ].join("\n");
};

const bodyWrapper = (
  bodyNames: readonly string[],
  aliases: CadAliasSnapshot
): string => {
  const leaf = bodyNames.at(-1)!;
  const resolution = [
    "    bodies = _cad_entity_candidate_bodies(ctx.root)",
    `    body = _cad_unique([candidate for candidate in bodies if candidate.name == ${JSON.stringify(leaf)}], ${JSON.stringify(`Reference ${leaf}`)})`,
    ...bodyNames
      .slice(0, -1)
      .reverse()
      .map(
        (name) =>
          `    body = _cad_unique([candidate for candidate in bodies if candidate.name == ${JSON.stringify(name)}] + [body], ${JSON.stringify(`Reference ${name}`)})`
      ),
  ];
  return [
    "def _entity_inspect_entrypoint() -> None:",
    "    doc = __swarm_document__",
    "    design = _cad_document_design(doc)",
    "    ctx = _CadRootBodyContext(doc, design)",
    "    ctx.assert_identity()",
    ...cadAliasObservationGuardLines(aliases, "ctx.root").map(
      (line) => `    ${line}`
    ),
    ...resolution,
    "    result = _entity_inspect_body(ctx, body)",
    "    print(json.dumps(result, allow_nan=False))",
    "_entity_inspect_entrypoint()",
    "",
  ].join("\n");
};

const scopedBodyWrapper = (
  bodyName: string,
  componentName: string,
  aliases: CadAliasSnapshot
): string => {
  const bodyReference = JSON.stringify(bodyName);
  const componentReference = JSON.stringify(componentName);
  return [
    "def _entity_inspect_entrypoint() -> None:",
    "    doc = __swarm_document__",
    "    design = _cad_document_design(doc)",
    "    ctx = _CadDocumentContext(doc, design)",
    "    ctx.assert_identity()",
    ...cadAliasObservationGuardLines(aliases, "ctx.root").map(
      (line) => `    ${line}`
    ),
    "    components = _cad_entities_component(design)",
    `    component = _cad_unique([candidate for candidate in components if candidate.name == ${componentReference}], ${JSON.stringify(`Reference ${componentName}`)})`,
    "    bodies = _cad_entity_candidate_bodies(component)",
    `    body = _cad_unique([candidate for candidate in bodies if candidate.name == ${bodyReference}], ${JSON.stringify(`Reference ${bodyName}`)})`,
    "    reference = _entity_inspect_body_reference(ctx.root, body, component)",
    "    result = _cad_entity_native_body_snapshot(body, reference)",
    "    ctx.assert_identity()",
    "    print(json.dumps(result, allow_nan=False))",
    "_entity_inspect_entrypoint()",
    "",
  ].join("\n");
};

const parameterWrapper = (name: string, aliases: CadAliasSnapshot): string => {
  const parameterName = JSON.stringify(name);
  return [
    "def _entity_inspect_entrypoint() -> None:",
    "    doc = __swarm_document__",
    "    design = _cad_document_design(doc)",
    "    ctx = _CadDocumentContext(doc, design)",
    "    ctx.assert_identity()",
    ...cadAliasObservationGuardLines(aliases, "ctx.root").map(
      (line) => `    ${line}`
    ),
    "    parameters = _cad_entities_parameter(design)",
    `    parameter = _cad_unique([candidate for candidate in parameters if candidate.name == ${parameterName}], ${JSON.stringify(`Reference ${name}`)})`,
    "    reference = {'token': parameter.entityToken, 'kind': 'parameter', 'name': parameter.name}",
    "    result = _cad_entity_parameter_description(parameter, reference)",
    "    ctx.assert_identity()",
    "    print(json.dumps(result, allow_nan=False))",
    "_entity_inspect_entrypoint()",
    "",
  ].join("\n");
};

const moduleForStage = (stage: EntityInspectStage): CadMethodModule => {
  const buildInput = (input: CadMethodBuildInput): EntityInspectStagePlan => {
    if (stage.kind === "alias") {
      const definitions = uniqueDefinitions(
        cadDocumentDefinitions,
        cadEntityContextDefinitions
      );
      const sources = uniqueSources(
        cadDocumentSources,
        cadEntityContextSources
      );
      return {
        roots: [
          ...aliasDefinitionRoots(stage.previous),
          "_cad_document_design",
          "json",
        ],
        definitions,
        sources,
        typeCheckSources: uniqueSources(
          documentTypeCheckSources,
          cadDocumentTypingSources,
          cadEntityAliasSnapshotPlan.typingSources
        ),
        wrapper: aliasObservationWrapper(input, stage.names, stage.previous),
      };
    }

    if (
      stage.kind === "component-shape" ||
      stage.kind === "execute-component"
    ) {
      const fragment =
        stage.kind === "execute-component"
          ? cadEntityComponentBoxDescriptionPlan
          : undefined;
      const definitions = uniqueDefinitions(
        cadDocumentDefinitions,
        documentContextDefinitions,
        entityInspectDefinitions,
        [jsonDefinition],
        fragment?.definitions ?? []
      );
      const sources = uniqueSources(
        cadDocumentSources,
        documentContextSources,
        entityInspectSources,
        [jsonSource],
        fragment?.sources ?? []
      );
      const fragmentTypeCheckSources =
        fragment?.typeCheckSources ??
        cadEntityRootBodyContextPlan.typingSources;
      return {
        roots: [
          "_CadDocumentContext",
          "_cad_document_design",
          "json",
          ...(fragment?.roots ?? []),
          stage.kind === "component-shape"
            ? "_entity_inspect_component_shape"
            : "_entity_inspect_component",
        ],
        definitions,
        sources,
        typeCheckSources: uniqueSources(
          documentTypeCheckSources,
          cadDocumentTypingSources,
          fragmentTypeCheckSources
        ),
        wrapper: componentWrapper(stage),
      };
    }

    if (stage.kind === "execute-scoped-body") {
      const aliasPlan = aliasExecutionPlan({
        [stage.bodyName]: null,
        [stage.componentName]: null,
      });
      return {
        roots: [
          "_CadDocumentContext",
          "_cad_document_design",
          "json",
          ...cadEntityComponentEnumerationPlan.roots,
          ...cadEntityBodyCandidatesPlan.roots,
          ...cadEntityBodySnapshotPlan.roots,
          "_cad_unique",
          "_entity_inspect_body_reference",
          ...aliasPlan.roots,
        ],
        definitions: uniqueDefinitions(
          cadDocumentDefinitions,
          documentContextDefinitions,
          entityInspectDefinitions,
          cadEntityComponentEnumerationPlan.definitions,
          cadEntityBodyCandidatesPlan.definitions,
          cadEntityBodySnapshotPlan.definitions,
          aliasPlan.definitions,
          [jsonDefinition],
          [bodyUniqueDefinition]
        ),
        sources: uniqueSources(
          cadDocumentSources,
          documentContextSources,
          entityInspectSources,
          cadEntityComponentEnumerationPlan.sources,
          cadEntityBodyCandidatesPlan.sources,
          cadEntityBodySnapshotPlan.sources,
          aliasPlan.sources,
          [jsonSource],
          [bodyUniqueSource]
        ),
        typeCheckSources: uniqueSources(
          documentTypeCheckSources,
          cadDocumentTypingSources,
          cadEntityContextTypingSources,
          cadEntityRootBodyContextPlan.typingSources,
          cadEntityComponentEnumerationPlan.typeCheckSources,
          cadEntityBodyCandidatesPlan.typingSources,
          cadEntityBodySnapshotPlan.typingSources
        ),
        wrapper: scopedBodyWrapper(stage.bodyName, stage.componentName, {
          [stage.bodyName]: null,
          [stage.componentName]: null,
        }),
      };
    }

    if (stage.kind === "execute-parameter") {
      const aliasPlan = aliasExecutionPlan(stage.aliases);
      return {
        roots: [
          "_CadDocumentContext",
          "_cad_document_design",
          "json",
          ...cadEntityParameterEnumerationPlan.roots,
          ...cadEntityParameterDescriptionPlan.roots,
          "_cad_unique",
          ...aliasPlan.roots,
        ],
        definitions: uniqueDefinitions(
          cadDocumentDefinitions,
          documentContextDefinitions,
          cadEntityParameterEnumerationPlan.definitions,
          cadEntityParameterDescriptionPlan.definitions,
          aliasPlan.definitions,
          [jsonDefinition],
          [bodyUniqueDefinition]
        ),
        sources: uniqueSources(
          cadDocumentSources,
          documentContextSources,
          cadEntityParameterEnumerationPlan.sources,
          cadEntityParameterDescriptionPlan.sources,
          aliasPlan.sources,
          [jsonSource],
          [typedParameterUniqueSource]
        ),
        typeCheckSources: uniqueSources(
          documentTypeCheckSources,
          cadDocumentTypingSources,
          cadEntityContextTypingSources,
          cadEntityParameterEnumerationPlan.typeCheckSources,
          cadEntityParameterDescriptionPlan.typeCheckSources
        ),
        wrapper: parameterWrapper(stage.name, stage.aliases),
      };
    }

    const aliasPlan = aliasExecutionPlan(stage.aliases);
    const definitions = uniqueDefinitions(
      cadDocumentDefinitions,
      cadEntityRootBodySnapshotPlan.definitions,
      entityInspectDefinitions,
      aliasPlan.definitions,
      [jsonDefinition],
      [bodyUniqueDefinition]
    );
    const sources = uniqueSources(
      cadDocumentSources,
      cadEntityRootBodySnapshotPlan.sources,
      entityInspectSources,
      aliasPlan.sources,
      [jsonSource],
      [typedBodyUniqueSource]
    );
    return {
      roots: [
        "_CadRootBodyContext",
        "_cad_document_design",
        "json",
        "_cad_entity_candidate_bodies",
        "_cad_unique",
        "_entity_inspect_body",
        "_cad_entity_native_body_snapshot",
        ...aliasPlan.roots,
      ],
      definitions,
      sources,
      typeCheckSources: uniqueSources(
        documentTypeCheckSources,
        cadDocumentTypingSources,
        cadEntityRootBodySnapshotPlan.typingSources
      ),
      wrapper: bodyWrapper(stage.bodyNames, stage.aliases),
    };
  };
  return {
    operation,
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: (input) => buildInput(input).roots,
    conditions: {},
    definitions: [],
    sources: [],
    selectSourcePlan: (input) => {
      const plan = buildInput(input);
      return { definitions: plan.definitions, sources: plan.sources };
    },
    typeCheckSources: (input) => buildInput(input).typeCheckSources,
    buildWrapper: (input) => buildInput(input).wrapper,
  };
};

export interface CadEntityInspectObservedPlanner extends CadObservedPlanner {
  typeCheckPreludeFor(
    prepared: Pick<PreparedCadOperation, "request" | "sourceHash">
  ): string;
}

export interface CadEntityInspectObservedPlannerOptions {
  readonly sourceRoot: string;
  readonly build: CadObservedBuildFence;
  readonly detachedTypeCheck?: boolean;
}

/**
 * Method-owned staged preparation for exact root-component and body profiles.
 * Frame/schemaVersion, query refs, and other kinds fail closed until their
 * exact per-input source profiles exist.
 */
export const createEntityInspectObservedPlanner = ({
  sourceRoot,
  build,
  detachedTypeCheck = true,
}: CadEntityInspectObservedPlannerOptions): CadEntityInspectObservedPlanner => {
  const typeCheckPreludes = new Map<string, string>();
  const preparedKey = (
    prepared: Pick<PreparedCadOperation, "request" | "sourceHash">
  ) => JSON.stringify([prepared.request.requestId, prepared.sourceHash]);
  const compile = (
    root: CadObservedRoot,
    index: number,
    method: CadMethodModule
  ): Pick<PreparedCadOperation, "request" | "sourceHash"> => {
    const runtime = createCadRuntime({
      sourceRoot,
      methods: [method],
      detachTypeCheckSources: detachedTypeCheck,
    });
    const prepared = runtime.prepare({
      operation,
      data: root.input.data,
      document: root.input.document,
      requestId: cadObservedChildRequestId(root, index),
    });
    if (detachedTypeCheck && prepared.typeCheckPrelude === undefined)
      throw new Error(
        "entity.inspect requires host-owned Python type admission."
      );
    if (prepared.typeCheckPrelude !== undefined)
      typeCheckPreludes.set(preparedKey(prepared), prepared.typeCheckPrelude);
    return { request: prepared.request, sourceHash: prepared.sourceHash };
  };
  return {
    currentBuildId: () => build.currentBuildId(),
    withBuild: (expected, admit) => build.withBuild(expected, admit),
    typeCheckPreludeFor: (prepared) => {
      const prelude = typeCheckPreludes.get(preparedKey(prepared));
      if (prelude === undefined)
        throw new Error(
          "No host type-check context is bound to this prepared child."
        );
      return prelude;
    },
    next: (root, observations) => {
      if (root.input.operation !== operation)
        throw new Error(
          "Observed input is not the catalog entity.inspect operation."
        );
      if (!root.input.document.creationId?.trim())
        throw new Error(
          "entity.inspect requires a creationId-pinned document."
        );
      const profile = entityInspectProfile(root.input.data);
      const prefix = reduceCadObservedAliasPrefix(
        profile.reference,
        root.input.document,
        observations,
        profile.kind
      );
      if (prefix.kind === "closed" && prefix.queries.length > 0)
        throw new Error(
          "entity.inspect alias contains an unqualified query reference."
        );
      const bodyReference = profile.reference;
      const bodyName = isRecord(bodyReference)
        ? bodyReference["name"]
        : undefined;
      const rootScopedBody =
        isRecord(bodyReference) &&
        exactlyKeys(bodyReference, ["kind", "name", "component"]) &&
        isRecord(bodyReference["component"]) &&
        exactlyKeys(bodyReference["component"], ["kind", "name"]) &&
        bodyReference["component"]["kind"] === "component" &&
        bodyReference["component"]["name"] === "root";
      const bodyAliasReference =
        profile.kind === "body" &&
        isRecord(bodyReference) &&
        typeof bodyName === "string" &&
        (exactlyKeys(bodyReference, ["kind", "name"]) || rootScopedBody)
          ? { kind: "body", name: bodyName }
          : undefined;
      const bodyChain =
        bodyAliasReference === undefined
          ? undefined
          : decodeBodyAliasChain(
              bodyAliasReference,
              prefix.snapshot,
              prefix.kind === "closed"
            );
      if (prefix.kind === "observe")
        return {
          kind: "observe",
          prepared: compile(
            root,
            observations.length,
            moduleForStage({
              kind: "alias",
              names: prefix.names,
              previous: prefix.snapshot,
            })
          ),
        };
      if (profile.kind === "component") {
        const suffix = observations.slice(prefix.consumed);
        if (suffix.length === 0)
          return {
            kind: "observe",
            prepared: compile(
              root,
              prefix.consumed,
              moduleForStage({
                kind: "component-shape",
              })
            ),
          };
        if (suffix.length !== 1)
          throw new Error(
            "entity.inspect received an unexpected observed suffix."
          );
        const componentShape = decodeComponentShape(
          suffix[0]!,
          root.input.document
        );
        return {
          kind: "execute",
          prepared: compile(
            root,
            observations.length,
            moduleForStage({
              kind: "execute-component",
              componentShape,
            })
          ),
        };
      }
      if (profile.kind === "parameter") {
        if (observations.length !== prefix.consumed)
          throw new Error(
            "entity.inspect parameter profile received an unexpected observation."
          );
        const name = decodeParameterName(profile.reference, prefix.snapshot);
        if (name === undefined)
          throw new Error(
            "entity.inspect parameter reference is outside the qualified name profile."
          );
        return {
          kind: "execute",
          prepared: compile(
            root,
            prefix.consumed,
            moduleForStage({
              kind: "execute-parameter",
              name,
              aliases: prefix.snapshot,
            })
          ),
        };
      }
      if (observations.length !== prefix.consumed)
        throw new Error(
          "entity.inspect body profile received an unexpected observation."
        );
      if (bodyChain === undefined) {
        const scoped = decodeScopedBodyReference(
          profile.reference,
          prefix.snapshot
        );
        if (scoped === undefined)
          throw new Error(
            "entity.inspect body reference is outside the qualified physical-scope profile."
          );
        return {
          kind: "execute",
          prepared: compile(
            root,
            prefix.consumed,
            moduleForStage({
              kind: "execute-scoped-body",
              bodyName: scoped.bodyName,
              componentName: scoped.componentName,
            })
          ),
        };
      }
      return {
        kind: "execute",
        prepared: compile(
          root,
          prefix.consumed,
          moduleForStage({
            kind: "execute-body",
            aliases: prefix.snapshot,
            bodyNames: bodyChain,
          })
        ),
      };
    },
  };
};
