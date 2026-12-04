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
  cadEntityArcGeometryDescriptionPlan,
  cadEntityCircleGeometryDescriptionPlan,
  cadEntityComponentBoxDescriptionPlan,
  cadEntityComponentEnumerationPlan,
  cadEntityNativeEdgeDescriptionPlan,
  cadEntityEllipticalArcGeometryDescriptionPlan,
  cadEntityEllipseGeometryDescriptionPlan,
  cadEntityLineGeometryDescriptionPlan,
  cadEntityNurbsCurveGeometryDescriptionPlan,
  cadEntityOccurrenceEnumerationPlan,
  cadEntityParameterEnumerationPlan,
} from "./methods/shared/entity-description-profiles";
import { cadEntityOccurrenceDescriptionPlan } from "./methods/shared/entity-occurrence-description";
import { cadEntityParameterDescriptionPlan } from "./methods/shared/entity-parameter-description";
import { cadEntityEdgeEnumerationPlan } from "./methods/shared/entity-kind-enumeration";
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

interface CadEntityInspectEdgeShape {
  readonly token: string;
  readonly edgeObjectType: "adsk::fusion::BRepEdge";
  readonly geometryObjectType: string;
}

interface EntityInspectProfile {
  readonly kind: "body" | "component" | "parameter" | "edge" | "occurrence";
  readonly reference: JsonValue;
}

type EdgeGeometryPlan =
  | typeof cadEntityArcGeometryDescriptionPlan
  | typeof cadEntityLineGeometryDescriptionPlan
  | typeof cadEntityCircleGeometryDescriptionPlan
  | typeof cadEntityEllipseGeometryDescriptionPlan
  | typeof cadEntityEllipticalArcGeometryDescriptionPlan
  | typeof cadEntityNurbsCurveGeometryDescriptionPlan;

const edgeGeometryProfiles: readonly (readonly [string, EdgeGeometryPlan])[] = [
  ["adsk::core::Arc3D", cadEntityArcGeometryDescriptionPlan],
  ["adsk::core::Line3D", cadEntityLineGeometryDescriptionPlan],
  ["adsk::core::Circle3D", cadEntityCircleGeometryDescriptionPlan],
  ["adsk::core::Ellipse3D", cadEntityEllipseGeometryDescriptionPlan],
  [
    "adsk::core::EllipticalArc3D",
    cadEntityEllipticalArcGeometryDescriptionPlan,
  ],
  ["adsk::core::NurbsCurve3D", cadEntityNurbsCurveGeometryDescriptionPlan],
];

const edgeGeometryPlan = (objectType: string): EdgeGeometryPlan => {
  const profile = edgeGeometryProfiles.find(
    ([candidate]) => candidate === objectType
  );
  if (profile === undefined)
    throw new Error(
      `entity.inspect edge geometry is outside the qualified profiles: ${objectType}`
    );
  return profile[1];
};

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
      readonly kind: "execute-named-component";
      readonly name: string;
      readonly aliases: CadAliasSnapshot;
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
    }
  | {
      readonly kind: "execute-occurrence";
      readonly name: string;
      readonly aliases: CadAliasSnapshot;
    }
  | {
      readonly kind: "edge-shape";
      readonly token: string;
    }
  | {
      readonly kind: "execute-edge";
      readonly token: string;
      readonly shape: CadEntityInspectEdgeShape;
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
      typeof reference["name"] !== "string" ||
      !reference["name"]
    )
      throw new Error("entity.inspect requires a named component reference.");
    if (
      reference["name"] !== "root" &&
      reservedReferenceNames.has(reference["name"])
    )
      throw new Error(
        "entity.inspect component reference is outside the qualified name profile."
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
  if (kind === "edge") {
    if (
      !exactlyKeys(reference, ["kind", "token"]) ||
      typeof reference["token"] !== "string" ||
      !reference["token"]
    )
      throw new Error(
        "entity.inspect only qualifies an edge reference with a token."
      );
    return { kind, reference };
  }
  if (kind === "occurrence") {
    if (
      !exactlyKeys(reference, ["kind", "name"]) ||
      typeof reference["name"] !== "string" ||
      !reference["name"]
    )
      throw new Error(
        "entity.inspect only qualifies a named occurrence reference."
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

const decodeComponentName = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot
): string | undefined => {
  if (
    !isRecord(reference) ||
    !exactlyKeys(reference, ["kind", "name"]) ||
    reference["kind"] !== "component" ||
    typeof reference["name"] !== "string" ||
    !reference["name"] ||
    reference["name"] === "root" ||
    reservedReferenceNames.has(reference["name"])
  )
    return undefined;
  const name = reference["name"];
  if (
    Object.keys(snapshot).sort().join(",") !== name ||
    snapshot[name] !== null
  )
    throw new Error(
      "entity.inspect component profile requires an observed absent alias."
    );
  return name;
};

const decodeOccurrenceName = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot
): string | undefined => {
  if (
    !isRecord(reference) ||
    !exactlyKeys(reference, ["kind", "name"]) ||
    reference["kind"] !== "occurrence" ||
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
      "entity.inspect occurrence profile requires an observed absent alias."
    );
  return name;
};

const decodeEdgeToken = (reference: JsonValue): string | undefined => {
  if (
    !isRecord(reference) ||
    !exactlyKeys(reference, ["kind", "token"]) ||
    reference["kind"] !== "edge" ||
    typeof reference["token"] !== "string" ||
    !reference["token"]
  )
    return undefined;
  return reference["token"];
};

const decodeEdgeShape = (
  result: JsonValue,
  document: DocumentPin
): CadEntityInspectEdgeShape => {
  const envelope = objectResult(result);
  if (
    Object.keys(envelope).sort().join(",") !== "returnValue,stderr,stdout" ||
    typeof envelope["stdout"] !== "string" ||
    envelope["stderr"] !== "" ||
    envelope["returnValue"] !== null
  )
    throw new Error("Invalid entity.inspect edge observation result.");
  const decoded: unknown = JSON.parse(envelope["stdout"]);
  if (
    !isRecord(decoded) ||
    !exactlyKeys(decoded, ["document", "shape", "version"])
  )
    throw new Error("Invalid entity.inspect edge observation.");
  const observedDocument = decoded["document"];
  const shape = decoded["shape"];
  if (
    decoded["version"] !== 1 ||
    !isRecord(observedDocument) ||
    !exactlyKeys(observedDocument, ["creationId", "name"]) ||
    observedDocument["name"] !== document.name ||
    observedDocument["creationId"] !== document.creationId ||
    !isRecord(shape) ||
    !exactlyKeys(shape, ["edgeObjectType", "geometryObjectType", "token"]) ||
    shape["edgeObjectType"] !== "adsk::fusion::BRepEdge" ||
    typeof shape["geometryObjectType"] !== "string" ||
    typeof shape["token"] !== "string" ||
    !shape["token"]
  )
    throw new Error("Invalid entity.inspect edge shape observation.");
  edgeGeometryPlan(shape["geometryObjectType"]);
  return {
    token: shape["token"],
    edgeObjectType: "adsk::fusion::BRepEdge",
    geometryObjectType: shape["geometryObjectType"],
  };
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
const typedEdgeUniqueSource: CadSourceReference = {
  ...bodyUniqueSource,
  annotationBindings: [
    {
      symbol: "_CadItem",
      replacement: "adsk.fusion.BRepEdge",
      kind: "concrete",
    },
  ],
};
const typedComponentUniqueSource: CadSourceReference = {
  ...bodyUniqueSource,
  annotationBindings: [
    {
      symbol: "_CadItem",
      replacement: "adsk.fusion.Component",
      kind: "concrete",
    },
  ],
};
const typedOccurrenceUniqueSource: CadSourceReference = {
  ...bodyUniqueSource,
  annotationBindings: [
    {
      symbol: "_CadItem",
      replacement: "adsk.fusion.Occurrence",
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

const namedComponentWrapper = (
  name: string,
  aliases: CadAliasSnapshot
): string => {
  const expectedName = JSON.stringify(name);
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
    `    component = _cad_unique([candidate for candidate in components if candidate.name == ${expectedName}], ${JSON.stringify(`Reference ${name}`)})`,
    "    if component.objectType != 'adsk::fusion::Component':",
    "        raise ValueError('Component description shape changed')",
    "    reference = {'token': component.entityToken, 'kind': 'component', 'name': component.name}",
    "    result = _cad_entity_component_box_snapshot(component, reference)",
    `    if component.name != ${expectedName}:`,
    "        raise RuntimeError('Component name changed during entity inspection')",
    "    ctx.assert_identity()",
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

const edgeShapeWrapper = (token: string): string => {
  const expectedToken = JSON.stringify(token);
  return [
    "def _entity_inspect_observe_edge_shape() -> None:",
    "    doc = __swarm_document__",
    "    design = _cad_document_design(doc)",
    "    ctx = _CadDocumentContext(doc, design)",
    "    ctx.assert_identity()",
    "    edges = _cad_entities_edge(design.rootComponent)",
    `    edge = _cad_unique([candidate for candidate in edges if candidate.entityToken == ${expectedToken}], ${JSON.stringify(`Reference ${token}`)})`,
    "    if edge.objectType != 'adsk::fusion::BRepEdge' or edge.isValid is not True:",
    "        raise ValueError('Edge shape changed')",
    "    if edge.body.parentComponent != design.rootComponent or getattr(edge, 'assemblyContext', None) is not None:",
    "        raise RuntimeError('Edge owner changed during scoped entity resolution')",
    "    token = edge.entityToken",
    "    if not token:",
    "        raise ValueError('Edge identity changed')",
    "    geometry_object_type = edge.geometry.objectType",
    "    if not geometry_object_type:",
    "        raise ValueError('Edge geometry shape changed')",
    "    result = {'version': 1, 'document': {'name': doc.name, 'creationId': doc.creationId}, 'shape': {'token': token, 'edgeObjectType': edge.objectType, 'geometryObjectType': geometry_object_type}}",
    "    ctx.assert_identity()",
    "    print(json.dumps(result, allow_nan=False))",
    "_entity_inspect_observe_edge_shape()",
    "",
  ].join("\n");
};

const edgeWrapper = (
  token: string,
  shape: CadEntityInspectEdgeShape,
  geometryDescription: string
): string => {
  const requestedToken = JSON.stringify(token);
  const expectedToken = JSON.stringify(shape.token);
  const expectedGeometryType = JSON.stringify(shape.geometryObjectType);
  return [
    "def _entity_inspect_entrypoint() -> None:",
    "    doc = __swarm_document__",
    "    design = _cad_document_design(doc)",
    "    ctx = _CadDocumentContext(doc, design)",
    "    ctx.assert_identity()",
    "    edges = _cad_entities_edge(design.rootComponent)",
    `    edge = _cad_unique([candidate for candidate in edges if candidate.entityToken == ${requestedToken}], ${JSON.stringify(`Reference ${token}`)})`,
    `    if edge.entityToken != ${expectedToken} or edge.objectType != 'adsk::fusion::BRepEdge' or edge.isValid is not True:`,
    "        raise RuntimeError('Edge identity changed after shape observation')",
    "    if edge.body.parentComponent != design.rootComponent or getattr(edge, 'assemblyContext', None) is not None:",
    "        raise RuntimeError('Edge owner changed during scoped entity resolution')",
    `    if edge.geometry.objectType != ${expectedGeometryType}:`,
    "        raise RuntimeError('Edge geometry changed after shape observation')",
    "    reference = {'token': edge.entityToken, 'kind': 'edge', 'name': None, 'component': {'kind': 'component', 'name': 'root'}}",
    `    result = _cad_entity_native_edge_snapshot(edge, reference, ${geometryDescription})`,
    "    ctx.assert_identity()",
    "    print(json.dumps(result, allow_nan=False))",
    "_entity_inspect_entrypoint()",
    "",
  ].join("\n");
};

const occurrenceWrapper = (name: string, aliases: CadAliasSnapshot): string => {
  const expectedName = JSON.stringify(name);
  return [
    "def _entity_inspect_entrypoint() -> None:",
    "    doc = __swarm_document__",
    "    design = _cad_document_design(doc)",
    "    ctx = _CadDocumentContext(doc, design)",
    "    ctx.assert_identity()",
    ...cadAliasObservationGuardLines(aliases, "ctx.root").map(
      (line) => `    ${line}`
    ),
    "    occurrences = _cad_entities_occurrence(ctx.root)",
    `    occurrence = _cad_unique([candidate for candidate in occurrences if candidate.name == ${expectedName} or candidate.fullPathName == ${expectedName}], ${JSON.stringify(`Reference ${name}`)})`,
    "    if occurrence.objectType != 'adsk::fusion::Occurrence':",
    "        raise ValueError('Occurrence description shape changed')",
    "    reference = {'token': occurrence.entityToken, 'kind': 'occurrence', 'name': occurrence.name, 'path': occurrence.fullPathName}",
    "    result = _cad_entity_native_occurrence_snapshot(occurrence, reference)",
    `    if occurrence.name != ${expectedName} and occurrence.fullPathName != ${expectedName}:`,
    "        raise RuntimeError('Occurrence identity changed during entity inspection')",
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

    if (stage.kind === "execute-named-component") {
      const aliasPlan = aliasExecutionPlan(stage.aliases);
      return {
        roots: [
          "_CadDocumentContext",
          "_cad_document_design",
          "json",
          ...cadEntityComponentEnumerationPlan.roots,
          ...cadEntityComponentBoxDescriptionPlan.roots,
          "_cad_unique",
          ...aliasPlan.roots,
        ],
        definitions: uniqueDefinitions(
          cadDocumentDefinitions,
          documentContextDefinitions,
          cadEntityComponentEnumerationPlan.definitions,
          cadEntityComponentBoxDescriptionPlan.definitions,
          aliasPlan.definitions,
          [jsonDefinition],
          [bodyUniqueDefinition]
        ),
        sources: uniqueSources(
          cadDocumentSources,
          documentContextSources,
          cadEntityComponentEnumerationPlan.sources,
          cadEntityComponentBoxDescriptionPlan.sources,
          aliasPlan.sources,
          [jsonSource],
          [typedComponentUniqueSource]
        ),
        typeCheckSources: uniqueSources(
          documentTypeCheckSources,
          cadDocumentTypingSources,
          cadEntityContextTypingSources,
          cadEntityComponentEnumerationPlan.typeCheckSources,
          cadEntityComponentBoxDescriptionPlan.typeCheckSources
        ),
        wrapper: namedComponentWrapper(stage.name, stage.aliases),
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

    if (stage.kind === "execute-occurrence") {
      const aliasPlan = aliasExecutionPlan(stage.aliases);
      return {
        roots: [
          "_CadDocumentContext",
          "_cad_document_design",
          "json",
          ...cadEntityOccurrenceEnumerationPlan.roots,
          ...cadEntityOccurrenceDescriptionPlan.roots,
          "_cad_unique",
          ...aliasPlan.roots,
        ],
        definitions: uniqueDefinitions(
          cadDocumentDefinitions,
          documentContextDefinitions,
          cadEntityOccurrenceEnumerationPlan.definitions,
          cadEntityOccurrenceDescriptionPlan.definitions,
          aliasPlan.definitions,
          [jsonDefinition],
          [bodyUniqueDefinition]
        ),
        sources: uniqueSources(
          cadDocumentSources,
          documentContextSources,
          cadEntityOccurrenceEnumerationPlan.sources,
          cadEntityOccurrenceDescriptionPlan.sources,
          aliasPlan.sources,
          [jsonSource],
          [typedOccurrenceUniqueSource]
        ),
        typeCheckSources: uniqueSources(
          documentTypeCheckSources,
          cadDocumentTypingSources,
          cadEntityContextTypingSources,
          cadEntityOccurrenceEnumerationPlan.typeCheckSources,
          cadEntityOccurrenceDescriptionPlan.typeCheckSources
        ),
        wrapper: occurrenceWrapper(stage.name, stage.aliases),
      };
    }

    if (stage.kind === "edge-shape") {
      return {
        roots: [
          "_CadDocumentContext",
          "_cad_document_design",
          "json",
          ...cadEntityEdgeEnumerationPlan.roots,
          "_cad_unique",
        ],
        definitions: uniqueDefinitions(
          cadDocumentDefinitions,
          documentContextDefinitions,
          cadEntityEdgeEnumerationPlan.definitions,
          [jsonDefinition],
          [bodyUniqueDefinition]
        ),
        sources: uniqueSources(
          cadDocumentSources,
          documentContextSources,
          cadEntityEdgeEnumerationPlan.sources,
          [jsonSource],
          [typedEdgeUniqueSource]
        ),
        typeCheckSources: uniqueSources(
          documentTypeCheckSources,
          cadDocumentTypingSources,
          cadEntityContextTypingSources,
          cadEntityEdgeEnumerationPlan.typeCheckSources
        ),
        wrapper: edgeShapeWrapper(stage.token),
      };
    }

    if (stage.kind === "execute-edge") {
      const geometryPlan = edgeGeometryPlan(stage.shape.geometryObjectType);
      return {
        roots: [
          "_CadDocumentContext",
          "_cad_document_design",
          "json",
          ...cadEntityEdgeEnumerationPlan.roots,
          ...cadEntityNativeEdgeDescriptionPlan.roots,
          ...geometryPlan.roots,
          "_cad_unique",
        ],
        definitions: uniqueDefinitions(
          cadDocumentDefinitions,
          documentContextDefinitions,
          cadEntityEdgeEnumerationPlan.definitions,
          cadEntityNativeEdgeDescriptionPlan.definitions,
          geometryPlan.definitions,
          [jsonDefinition],
          [bodyUniqueDefinition]
        ),
        sources: uniqueSources(
          cadDocumentSources,
          documentContextSources,
          cadEntityEdgeEnumerationPlan.sources,
          cadEntityNativeEdgeDescriptionPlan.sources,
          geometryPlan.sources,
          [jsonSource],
          [typedEdgeUniqueSource]
        ),
        typeCheckSources: uniqueSources(
          documentTypeCheckSources,
          cadDocumentTypingSources,
          cadEntityContextTypingSources,
          cadEntityEdgeEnumerationPlan.typeCheckSources,
          cadEntityNativeEdgeDescriptionPlan.typeCheckSources
        ),
        wrapper: edgeWrapper(stage.token, stage.shape, geometryPlan.roots[0]!),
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
 * Method-owned staged preparation for component, body, named-parameter,
 * occurrence, and token-pinned edge profiles. Frame/schemaVersion, query refs,
 * and other kinds fail closed until their exact per-input source profiles exist.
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
      const namedComponent =
        profile.kind === "component" &&
        isRecord(profile.reference) &&
        profile.reference["name"] !== "root";
      if (prefix.kind === "closed" && prefix.queries.length > 0)
        throw new Error(
          "entity.inspect alias contains an unqualified query reference."
        );
      if (
        namedComponent &&
        Object.values(prefix.snapshot).some((value) => value !== null)
      )
        throw new Error(
          "entity.inspect component profile requires an observed absent alias."
        );
      if (
        profile.kind === "occurrence" &&
        Object.values(prefix.snapshot).some((value) => value !== null)
      )
        throw new Error(
          "entity.inspect occurrence profile requires an observed absent alias."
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
        if (namedComponent) {
          if (observations.length !== prefix.consumed)
            throw new Error(
              "entity.inspect component profile received an unexpected observed suffix."
            );
          const name = decodeComponentName(profile.reference, prefix.snapshot);
          if (name === undefined)
            throw new Error(
              "entity.inspect component reference is outside the qualified name profile."
            );
          return {
            kind: "execute",
            prepared: compile(
              root,
              prefix.consumed,
              moduleForStage({
                kind: "execute-named-component",
                name,
                aliases: prefix.snapshot,
              })
            ),
          };
        }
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
      if (profile.kind === "occurrence") {
        if (observations.length !== prefix.consumed)
          throw new Error(
            "entity.inspect occurrence profile received an unexpected observed suffix."
          );
        const name = decodeOccurrenceName(profile.reference, prefix.snapshot);
        if (name === undefined)
          throw new Error(
            "entity.inspect occurrence reference is outside the qualified name profile."
          );
        return {
          kind: "execute",
          prepared: compile(
            root,
            prefix.consumed,
            moduleForStage({
              kind: "execute-occurrence",
              name,
              aliases: prefix.snapshot,
            })
          ),
        };
      }
      if (profile.kind === "edge") {
        const token = decodeEdgeToken(profile.reference);
        if (token === undefined)
          throw new Error(
            "entity.inspect edge reference is outside the qualified token profile."
          );
        if (observations.length === prefix.consumed)
          return {
            kind: "observe",
            prepared: compile(
              root,
              observations.length,
              moduleForStage({
                kind: "edge-shape",
                token,
              })
            ),
          };
        if (observations.length !== prefix.consumed + 1)
          throw new Error(
            "entity.inspect edge profile received an unexpected observed suffix."
          );
        const shape = decodeEdgeShape(
          observations[prefix.consumed]!,
          root.input.document
        );
        if (shape.token !== token)
          throw new Error(
            "entity.inspect edge shape token differs from its reference."
          );
        return {
          kind: "execute",
          prepared: compile(
            root,
            observations.length,
            moduleForStage({
              kind: "execute-edge",
              token,
              shape,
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
