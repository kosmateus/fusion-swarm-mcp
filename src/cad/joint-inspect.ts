import type { JsonValue } from "../contracts";
import {
  cadObservedBasicReferenceSourcePlan,
  type CadBasicReferenceSourcePlan,
} from "./basic-reference-plan";
import {
  cadObservedChildRequestId,
  type CadObservedPlanner,
  type CadObservedRoot,
  type CadObservedStep,
} from "./observed-advance";
import {
  cadAliasObservationGuardLines,
  createCadAliasObservationPreparer,
} from "./alias-observation-preparer";
import { createCadRuntime } from "./compiler";
import { reduceCadObservedAliasPrefix } from "./observed-alias-prefix";
import {
  cadJointMotionDefinitions,
  cadJointMotionSources,
  cadJointMotionTypingSources,
  type CadJointMotionObservation,
  type CadJointMotionDimension,
} from "./methods/shared/joint-motion";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinSources,
  cadDocumentTypingSources,
} from "./methods/shared/document";
import { cadEntityContextMethodProjection } from "./methods/shared/entity-context";
import {
  cadObservedReferenceQueryPlans,
  cadReferenceQueryResolverSource,
  type CadReferenceQueryPlan,
} from "./methods/shared/reference-query-plan";
import type {
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "./types";
import type { CadAliasSnapshot } from "./routing/alias-observations";
import { discoverCadReferenceObservations } from "./routing/alias-observations";
import type { CadObservedBuildFence } from "./observed-build";

type JsonRecord = { readonly [key: string]: JsonValue };
type Axis = CadJointMotionDimension;
type PreparedStep = CadObservedStep["prepared"];
type DocumentIdentity = { readonly name: string; readonly creationId: string };

const operation = "joint.inspect";
const filename = "src/cad/methods/joint-inspect.py";
const jointInspectReferenceSerializer = "_joint_inspect_reference";
const queryRuntimeContextMembers = new Set(["length", "angle", "point"]);

const isRecord = (value: JsonValue): value is JsonRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const jointReference = (root: CadObservedRoot): JsonValue => {
  if (root.input.operation !== operation || !isRecord(root.input.data))
    throw new Error("joint.inspect requires an object input.");
  documentIdentity(root.input.document);
  const data = root.input.data;
  if (
    Object.keys(data).length !== 1 ||
    !Object.hasOwn(data, "joint") ||
    data["joint"] === undefined
  )
    throw new Error("joint.inspect accepts only joint.");
  return data["joint"];
};

const documentIdentity = (
  document: CadObservedRoot["input"]["document"]
): DocumentIdentity => {
  if (typeof document.creationId !== "string" || !document.creationId)
    throw new Error(
      "joint.inspect observations require a creationId document pin."
    );
  return { name: document.name, creationId: document.creationId };
};

const dimensionsByMotionType: Readonly<Record<string, readonly Axis[]>> = {
  RevoluteJointMotion: ["rotation"],
  SliderJointMotion: ["slide"],
  CylindricalJointMotion: ["rotation", "slide"],
  RigidJointMotion: [],
};

const unscopedTokenReference = (
  reference: JsonValue
): { readonly token: string; readonly kind?: JsonValue } | undefined => {
  if (
    !isRecord(reference) ||
    typeof reference["token"] !== "string" ||
    ["path", "component", "occurrence", "query"].some((key) =>
      Object.hasOwn(reference, key)
    )
  )
    return undefined;
  const kind = reference["kind"];
  return {
    token: reference["token"],
    ...(kind === undefined ? {} : { kind }),
  };
};

const isTypedJointTokenReference = (reference: JsonValue): boolean => {
  const tokenReference = unscopedTokenReference(reference);
  return (
    tokenReference?.kind === "Joint" || tokenReference?.kind === "AsBuiltJoint"
  );
};

const jointTargetRoot = (reference: JsonValue): string =>
  isTypedJointTokenReference(reference)
    ? "_cad_joint_motion_cast"
    : "_cad_joint_motion_read_target";

const jointTargetLine = (reference: JsonValue): string =>
  isTypedJointTokenReference(reference)
    ? 'joint = _cad_joint_motion_cast("_CadJointMotionReadJoint", ctx.resolve(joint_ref))'
    : "joint = _cad_joint_motion_read_target(ctx, joint_ref)";

const decodeObservation = (
  result: JsonValue,
  document: DocumentIdentity,
  requiredKeys: readonly string[]
): Readonly<Record<string, string | boolean>> => {
  const stdout = isRecord(result) ? result["stdout"] : undefined;
  if (
    !isRecord(result) ||
    typeof stdout !== "string" ||
    result["stderr"] !== "" ||
    result["returnValue"] !== null
  )
    throw new Error("Invalid joint.inspect observation result.");
  const decoded: JsonValue = JSON.parse(stdout) as JsonValue;
  const decodedDocument: JsonValue = isRecord(decoded)
    ? (decoded["document"] ?? null)
    : null;
  const decodedObservation: JsonValue = isRecord(decoded)
    ? (decoded["observation"] ?? null)
    : null;
  if (
    !isRecord(decoded) ||
    Object.keys(decoded).sort().join(",") !== "document,observation" ||
    !isRecord(decodedDocument) ||
    Object.keys(decodedDocument).sort().join(",") !== "creationId,name" ||
    decodedDocument["name"] !== document.name ||
    decodedDocument["creationId"] !== document.creationId ||
    !isRecord(decodedObservation)
  )
    throw new Error(
      "Joint.inspect observation has a foreign target or schema."
    );
  const observation = decodedObservation;
  const keys = Object.keys(observation).sort();
  const required = [...requiredKeys].sort();
  if (
    keys.length !== required.length ||
    keys.some((key, index) => key !== required[index]) ||
    keys.some((key) =>
      key === "motionType"
        ? typeof observation[key] !== "string"
        : typeof observation[key] !== "boolean"
    )
  )
    throw new Error(
      "Joint.inspect observation does not match its planned stage."
    );
  return observation as Readonly<Record<string, string | boolean>>;
};

const methodDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_joint_inspect_validate",
    sourceId: "joint.inspect.validate",
    dependencies: [],
  },
  {
    symbol: "_joint_inspect_reference_kind",
    sourceId: "joint.inspect.reference-kind",
    dependencies: [],
  },
  {
    symbol: "_joint_inspect_resolve_token",
    sourceId: "joint.inspect.resolve-token",
    dependencies: [
      { symbol: "_cad_joint_motion_cast" },
      { symbol: "_cad_unique" },
      { symbol: "_joint_inspect_reference_kind" },
    ],
  },
  {
    symbol: "_joint_inspect_resolve_typed_joint_token",
    sourceId: "joint.inspect.resolve-typed-joint-token",
    dependencies: [
      { symbol: "_cad_joint_motion_type_name" },
      { symbol: "_cad_unique" },
    ],
  },
  {
    symbol: "_joint_inspect_document_design",
    sourceId: "joint.inspect.document-design",
    dependencies: [{ symbol: "_cad_joint_motion_cast" }, { symbol: "adsk" }],
  },
  {
    symbol: "_joint_inspect_reference_owner",
    sourceId: "joint.inspect.reference-owner",
    dependencies: [
      { symbol: "_cad_joint_motion_cast" },
      { symbol: "_joint_inspect_reference_kind" },
    ],
  },
  {
    symbol: "_joint_inspect_reference",
    sourceId: "joint.inspect.reference",
    dependencies: [
      { symbol: "_cad_joint_motion_cast" },
      { symbol: "_joint_inspect_reference_kind" },
      { symbol: "_joint_inspect_reference_owner" },
    ],
  },
  {
    symbol: "_joint_inspect_describe",
    sourceId: "joint.inspect.describe",
    dependencies: [{ symbol: "_cad_joint_motion_cast" }, { symbol: "adsk" }],
  },
  {
    symbol: "_joint_inspect_resolve_query",
    sourceId: "joint.inspect.resolve-query",
    dependencies: [{ symbol: "_cad_joint_motion_cast" }, { symbol: "json" }],
  },
  {
    symbol: "_joint_inspect_base",
    sourceId: "joint.inspect.base",
    dependencies: [
      { symbol: "_cad_joint_motion_read_target" },
      { symbol: "_cad_joint_motion_type_name" },
      { symbol: "_joint_inspect_describe" },
      { symbol: "_joint_inspect_base_resolved" },
    ],
  },
  {
    symbol: "_joint_inspect_base_resolved",
    sourceId: "joint.inspect.base-resolved",
    dependencies: [
      { symbol: "_cad_joint_motion_cast" },
      { symbol: "_cad_joint_motion_type_name" },
      { symbol: "_joint_inspect_describe" },
    ],
  },
  {
    symbol: "_joint_inspect_observe_motion_type",
    sourceId: "joint.inspect.observe-motion-type",
    dependencies: [{ symbol: "_cad_joint_motion_type_name" }],
  },
  {
    symbol: "_joint_inspect_observe_rotation",
    sourceId: "joint.inspect.observe-rotation",
    dependencies: [{ symbol: "_cad_joint_motion_type_name" }],
  },
  {
    symbol: "_joint_inspect_observe_slide",
    sourceId: "joint.inspect.observe-slide",
    dependencies: [{ symbol: "_cad_joint_motion_type_name" }],
  },
  {
    symbol: "_joint_inspect_observe_slide_after_rotation",
    sourceId: "joint.inspect.observe-slide-after-rotation",
    dependencies: [{ symbol: "_cad_joint_motion_type_name" }],
  },
  {
    symbol: "_joint_inspect_rotation_capabilities",
    sourceId: "joint.inspect.rotation-capabilities",
    dependencies: [],
  },
  {
    symbol: "_joint_inspect_slide_capabilities",
    sourceId: "joint.inspect.slide-capabilities",
    dependencies: [],
  },
];

const methodSources: readonly CadSourceReference[] = methodDefinitions.map(
  ({ symbol, sourceId }) => ({
    id: sourceId,
    filename,
    symbol,
  })
);

const methodTypingSources: readonly CadSourceReference[] = [
  {
    id: "joint.inspect.type.protocol",
    filename,
    symbol: "Protocol",
    importName: "typing.Protocol",
    typeOnly: true,
  },
  {
    id: "joint.inspect.type.query-resolver",
    filename,
    symbol: "_CadJointInspectQueryResolver",
    typeOnly: true,
  },
  {
    id: "joint.inspect.type.basic-resolver",
    filename,
    symbol: "_CadJointInspectBasicResolver",
    typeOnly: true,
  },
  ...[
    "_CadJointInspectContext",
    "_CadJointInspectTokenContext",
    "_CadJointInspectJoint",
    "_CadJointInspectRotationLimits",
    "_CadJointInspectSlideLimits",
  ].map((symbol) => ({
    id: `joint.inspect.type.${symbol}`,
    filename,
    symbol,
    typeOnly: true,
  })),
];

const jointMotionTypeSymbols = new Set([
  "Protocol",
  "_CadJointMotionLimitRead",
  "_CadJointMotionReadContext",
  "_CadJointMotionReadJoint",
  "_CadJointMotionRotationRead",
  "_CadJointMotionSlideRead",
  "_CadJointMotionRotationInspect",
  "_CadJointMotionSlideInspect",
]);

const jointMotionTyping = cadJointMotionTypingSources.filter(({ symbol }) =>
  jointMotionTypeSymbols.has(symbol)
);

const sourceMap = (
  references: readonly CadSourceReference[]
): Map<string, CadSourceReference> => {
  const output = new Map<string, CadSourceReference>();
  for (const reference of references) {
    if (!output.has(reference.id)) output.set(reference.id, reference);
  }
  return output;
};

const definitionMap = (
  definitions: readonly CadSourceDefinition[]
): Map<string, CadSourceDefinition> => {
  const output = new Map<string, CadSourceDefinition>();
  for (const definition of definitions) {
    if (!output.has(definition.symbol))
      output.set(definition.symbol, definition);
  }
  return output;
};

const mergedDefinitions = (
  ...groups: readonly (readonly CadSourceDefinition[])[]
): readonly CadSourceDefinition[] => [...definitionMap(groups.flat()).values()];

const mergedSources = (
  ...groups: readonly (readonly CadSourceReference[])[]
): readonly CadSourceReference[] => [...sourceMap(groups.flat()).values()];

const pythonString = (value: string): string => JSON.stringify(value);

const pythonValue = (value: JsonValue): string => JSON.stringify(value);

const aliasGuardRoots = (snapshot: CadAliasSnapshot): readonly string[] => [
  ...(Object.values(snapshot).some((value) => value !== null)
    ? ["_cad_alias_assert_current"]
    : []),
  ...(Object.values(snapshot).includes(null)
    ? ["_cad_alias_assert_absent"]
    : []),
];

const contextConstructionLines = (
  reference: JsonValue,
  basicPlan: CadBasicReferenceSourcePlan,
  includeReferenceSerializer: boolean
): readonly string[] => {
  const tokenReference = unscopedTokenReference(reference);
  if (tokenReference) {
    const referenceKind = tokenReference.kind;
    if (referenceKind && typeof referenceKind !== "string")
      throw new Error("joint.inspect token reference kind must be a string.");
    const resolveLines =
      typeof referenceKind === "string" && referenceKind
        ? [
            "        return _joint_inspect_resolve_typed_joint_token(",
            "            self, _cad_joint_motion_cast('str', reference),",
            `            ${pythonString(referenceKind)},`,
            "        )",
          ]
        : [
            "        return _cad_unique(",
            "            self.design.findEntityByToken(_cad_joint_motion_cast('str', reference)),",
            "            'Entity token',",
            "        )",
          ];
    return [
      "class _JointInspectTokenContext:",
      "    def __init__(self, doc: 'adsk.core.Document', design: 'adsk.fusion.Design') -> None:",
      "        self.doc = doc",
      "        self.design = design",
      ...(includeReferenceSerializer
        ? ["        self.root = design.rootComponent"]
        : []),
      "        self._document_creation_id = doc.creationId",
      "",
      "    def assert_identity(self) -> None:",
      "        if not self.doc.isValid or self.doc.creationId != self._document_creation_id:",
      "            raise RuntimeError('Pinned document identity changed during entity reference resolution')",
      "        if self.design.parentDocument != self.doc:",
      "            raise RuntimeError('Design no longer belongs to the pinned document')",
      "",
      "    def resolve(self, reference: object, /) -> 'CadEntity':",
      ...resolveLines,
      ...(includeReferenceSerializer
        ? [
            "",
            "    def ref(self, entity: 'adsk.core.Base') -> 'JsonRecord':",
            "        return _joint_inspect_reference(self, entity)",
          ]
        : []),
      "",
      "ctx = _JointInspectTokenContext(doc, design)",
    ];
  }
  const contextSource = basicPlan.sources.find(
    ({ symbol }) => symbol === "CadContext"
  );
  if (!contextSource)
    throw new Error("joint.inspect requires a projected CadContext.");
  const bound = new Set(
    Object.keys(contextSource.bindings?.["__init__"] ?? {})
  );
  const args = [
    "doc",
    "design",
    "_cad_basic_reference_resolver",
    basicPlan.referenceSerializerSymbol ??
      '_cad_cast("Callable[[CadContext, adsk.core.Base], JsonRecord]", None)',
  ];
  const optional: readonly [string, string][] = [
    ["basic_reference_aliases", basicPlan.aliasSnapshotExpression ?? "None"],
    [
      "track_profile_selections",
      basicPlan.trackProfileSelections ? "True" : "None",
    ],
    ["track_reference_scope", "True"],
  ];
  args.push(
    ...optional.filter(([name]) => !bound.has(name)).map(([, value]) => value)
  );
  const contextClass = basicPlan.roots.includes("_CadQueryContext")
    ? "_CadQueryContext"
    : "CadContext";
  return [
    `ctx = ${contextClass}(${args[0]}, ${args[1]},`,
    `    ${args[2]}, ${args[3]},`,
    ...args.slice(4).map((argument) => `    ${argument},`),
    ")",
  ];
};

const runtimeQueryContextMembers = (
  queryPlans: ReturnType<typeof queryPlanSources>
): readonly string[] => [
  ...new Set(
    queryPlans.plans.flatMap(({ typingSources }) =>
      typingSources
        .filter(({ symbol }) => symbol === "_CadComponentSelectionContext")
        .flatMap(({ members }) => members ?? [])
        .filter((member) => queryRuntimeContextMembers.has(member))
    )
  ),
];

const selectedContext = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  includeReferenceSerializer: boolean,
  queryPlans: ReturnType<typeof queryPlanSources>
): CadBasicReferenceSourcePlan => {
  const queryMembers = runtimeQueryContextMembers(queryPlans);
  const projectContext = (
    members: readonly string[],
    constructorBindings?: Readonly<Record<string, null>>
  ) =>
    cadEntityContextMethodProjection(
      [...new Set([...members, ...queryMembers])],
      constructorBindings
    );
  const plan = cadObservedBasicReferenceSourcePlan(
    reference,
    snapshot,
    projectContext,
    undefined,
    includeReferenceSerializer
  );
  const tokenReference = unscopedTokenReference(reference);
  const contextRoot = plan.roots.find(
    (root) => root === "CadContext" || root === "_CadQueryContext"
  );
  if (!tokenReference && !contextRoot)
    throw new Error("joint.inspect requires a projected CadContext.");
  const referenceKind = tokenReference?.kind;
  const useKindFilter = Boolean(referenceKind);
  if (referenceKind && typeof referenceKind !== "string")
    throw new Error("joint.inspect token reference kind must be a string.");
  const roots = tokenReference
    ? [
        useKindFilter
          ? "_joint_inspect_resolve_typed_joint_token"
          : "_cad_unique",
      ]
    : plan.roots.filter((root) => root !== plan.referenceSerializerSymbol);
  if (includeReferenceSerializer) roots.push(jointInspectReferenceSerializer);
  return {
    ...plan,
    roots,
    ...(tokenReference
      ? {
          resolverSource: "",
        }
      : {}),
    ...(includeReferenceSerializer
      ? { referenceSerializerSymbol: jointInspectReferenceSerializer }
      : {}),
  };
};

const queryPlanSources = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot
): {
  readonly plans: readonly CadReferenceQueryPlan[];
  readonly queries: readonly JsonValue[];
  readonly code: string;
} => {
  const queries = discoverCadReferenceObservations(reference, snapshot).queries;
  const plans = cadObservedReferenceQueryPlans(reference, snapshot);
  if (queries.length !== plans.length)
    throw new Error("Joint.inspect query source plan is incomplete.");
  const code = plans
    .map((plan, index) => {
      const suffix = `joint_${index}`;
      const source = cadReferenceQueryResolverSource(plan);
      return source.replace(
        /_reference_query_(candidates_for_plan|filter_values_for_plan|filter_adjacency_for_plan|reasons_for_plan|nested_reasons_for_plan|frame_matrix_for_plan|query_for_plan|resolve_for_plan)/g,
        `_joint_inspect_query_${suffix}_$1`
      );
    })
    .join("\n");
  return { plans, queries, code };
};

const jointReferenceExpression = (reference: JsonValue): string => {
  const tokenReference = unscopedTokenReference(reference);
  if (tokenReference) return pythonString(tokenReference.token);
  return `_cad_joint_motion_cast("object", json.loads(${pythonString(pythonValue(reference))}))`;
};

const canonicalQueryIdentity = (query: JsonValue): string => {
  if (!isRecord(query))
    throw new Error("Joint.inspect query source plan must be an object.");
  const normalized: Record<string, JsonValue> = { ...query };
  if (!Object.hasOwn(normalized, "expect") && !normalized["unique"])
    normalized["expect"] = 1;
  const sort = (value: JsonValue): JsonValue =>
    Array.isArray(value)
      ? value.map(sort)
      : isRecord(value)
        ? Object.fromEntries(
            Object.keys(value)
              .sort()
              .map((key) => [key, sort(value[key]!)])
          )
        : value;
  return JSON.stringify(sort(normalized));
};

const queryDispatchLines = (
  queryPlans: ReturnType<typeof queryPlanSources>
): readonly string[] => {
  if (!queryPlans.plans.length) return [];
  const resolverByQuery = queryPlans.plans
    .map(
      (plan, index) =>
        `    ${pythonString(canonicalQueryIdentity(queryPlans.queries[index]!))}: _joint_inspect_query_joint_${index}_resolve_for_plan`
    )
    .join(",\n");
  return [
    'query_resolvers: dict[str, "_CadJointInspectQueryResolver"] = {',
    resolverByQuery,
    "}",
    "basic_resolve = ctx.resolve",
    'def resolve_joint_reference(reference: object, kind: str | None = None) -> "CadEntity":',
    "    return _joint_inspect_resolve_query(",
    "        ctx, reference, kind, query_resolvers, basic_resolve,",
    "    )",
    'setattr(ctx, "resolve", resolve_joint_reference)',
  ];
};

const observationWrapper = (
  root: CadObservedRoot,
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  basicPlan: CadBasicReferenceSourcePlan,
  queryPlans: ReturnType<typeof queryPlanSources>,
  stage: "motionType" | Axis,
  motionType?: string,
  priorRotation?: {
    readonly rotationValue: boolean;
    readonly rotationLimits: boolean;
  }
): string => {
  const doc = pythonValue(documentIdentity(root.input.document));
  const queryRoot = queryPlans.plans.length > 0;
  const resolverLines = queryRoot ? queryDispatchLines(queryPlans) : [];
  const method =
    stage === "motionType"
      ? "_joint_inspect_observe_motion_type"
      : stage === "slide" && priorRotation
        ? "_joint_inspect_observe_slide_after_rotation"
        : `_joint_inspect_observe_${stage}`;
  const callArguments =
    stage === "motionType"
      ? "joint"
      : stage === "slide" && priorRotation
        ? `joint, ${pythonString(motionType!)}, ${priorRotation.rotationValue ? "True" : "False"}, ${priorRotation.rotationLimits ? "True" : "False"}`
        : `joint, ${pythonString(motionType!)}`;
  const observationValue =
    stage === "motionType"
      ? `{"motionType": ${method}(${callArguments})}`
      : `${method}(${callArguments})`;
  const queryCode = queryRoot ? queryPlans.code : "";
  return [
    'doc = _cad_joint_motion_cast("adsk.core.Document", globals()["__swarm_document__"])',
    "design = _joint_inspect_document_design(doc)",
    `expected_document = ${doc}`,
    "if doc.name != expected_document['name'] or doc.creationId != expected_document['creationId']:",
    "    raise RuntimeError('Pinned document target changed')",
    ...(queryCode ? [queryCode] : []),
    basicPlan.resolverSource,
    ...contextConstructionLines(reference, basicPlan, false),
    ...resolverLines,
    "ctx.assert_identity()",
    ...cadAliasObservationGuardLines(snapshot),
    `joint_ref: object = ${jointReferenceExpression(reference)}`,
    jointTargetLine(reference),
    `observation = ${observationValue}`,
    "ctx.assert_identity()",
    "print(json.dumps({'document': {'name': doc.name, 'creationId': doc.creationId}, 'observation': observation}, allow_nan=False))",
    "",
  ].join("\n");
};

const finalWrapper = (
  root: CadObservedRoot,
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  basicPlan: CadBasicReferenceSourcePlan,
  queryPlans: ReturnType<typeof queryPlanSources>,
  observation: CadJointMotionObservation
): string => {
  const doc = pythonValue(documentIdentity(root.input.document));
  const axes = dimensionsByMotionType[observation.motionType];
  if (!axes)
    throw new Error(`Unsupported joint motion type: ${observation.motionType}`);
  const axisGuards = axes.map((axis) => {
    const symbol =
      axis === "rotation"
        ? "_joint_inspect_rotation_capabilities"
        : "_joint_inspect_slide_capabilities";
    return `${symbol}(motion, ${observation[`${axis}Value`] ? "True" : "False"}, ${observation[`${axis}Limits`] ? "True" : "False"})`;
  });
  const limitLines = axes
    .filter((axis) => observation[`${axis}Limits`])
    .map((axis) => {
      const property = axis === "rotation" ? "rotationLimits" : "slideLimits";
      const protocol =
        axis === "rotation"
          ? "_CadJointInspectRotationLimits"
          : "_CadJointInspectSlideLimits";
      const units = axis === "rotation" ? "rad" : "cm";
      return [
        `joint_inspect_${axis}_limits = _cad_joint_motion_cast("${protocol}", motion).${property}`,
        `limits_result[${pythonString(axis)}] = _cad_joint_motion_limit_record(joint_inspect_${axis}_limits, ${pythonString(units)})`,
      ].join("\n");
    });
  const valueLines = axes
    .filter((axis) => observation[`${axis}Value`])
    .map((axis) => {
      const protocol =
        axis === "rotation"
          ? "_CadJointMotionRotationRead"
          : "_CadJointMotionSlideRead";
      return [
        `joint_inspect_${axis} = _cad_joint_motion_cast("${protocol}", motion)`,
        `joint_inspect_result[${pythonString(`${axis}Value`)}] = joint_inspect_${axis}.${axis}Value`,
      ].join("\n");
    });
  const limitsResultLines = axes.some((axis) => observation[`${axis}Limits`])
    ? [
        'limits_result = _cad_joint_motion_cast("dict[str, dict[str, float | bool | str]]", joint_inspect_result["limits"])',
      ]
    : [];
  const serializer = basicPlan.referenceSerializerSymbol;
  if (!serializer)
    throw new Error("joint.inspect requires reference serialization.");
  return [
    'doc = _cad_joint_motion_cast("adsk.core.Document", globals()["__swarm_document__"])',
    "design = _joint_inspect_document_design(doc)",
    `expected_document = ${doc}`,
    "if doc.name != expected_document['name'] or doc.creationId != expected_document['creationId']:",
    "    raise RuntimeError('Pinned document target changed')",
    ...(queryPlans.plans.length ? [queryPlans.code] : []),
    basicPlan.resolverSource,
    ...contextConstructionLines(reference, basicPlan, true),
    ...(queryPlans.plans.length ? queryDispatchLines(queryPlans) : []),
    "ctx.assert_identity()",
    ...cadAliasObservationGuardLines(snapshot),
    `joint_ref: object = ${jointReferenceExpression(reference)}`,
    jointTargetLine(reference),
    `expected_motion_type = ${pythonString(observation.motionType)}`,
    "joint, motion, joint_inspect_result = _joint_inspect_base_resolved(ctx, joint, expected_motion_type)",
    ...axisGuards,
    ...limitsResultLines,
    ...limitLines,
    'joint_inspect_result["units"] = "cm/rad"',
    'joint_inspect_result["parametricExpressions"] = False',
    'joint_inspect_result["scope"] = "occurrence proxy" if getattr(joint, "assemblyContext", None) is not None else "native component definition; affects all instances"',
    ...valueLines,
    "ctx.assert_identity()",
    "print(json.dumps(joint_inspect_result, allow_nan=False))",
    "",
  ].join("\n");
};

const methodModule = (
  roots: readonly string[],
  definitions: readonly CadSourceDefinition[],
  sources: readonly CadSourceReference[],
  typingSources: readonly CadSourceReference[],
  typeCheckSources: readonly CadSourceReference[],
  wrapper: string
): CadMethodModule => ({
  operation,
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots,
  conditions: {},
  definitions,
  sources,
  typingSources,
  typeCheckSources,
  buildWrapper: () => wrapper,
});

const prepareStep = (
  sourceRoot: string,
  root: CadObservedRoot,
  index: number,
  roots: readonly string[],
  definitions: readonly CadSourceDefinition[],
  sources: readonly CadSourceReference[],
  typingSources: readonly CadSourceReference[],
  typeCheckSources: readonly CadSourceReference[],
  wrapper: string
): PreparedStep => {
  const method = methodModule(
    roots,
    definitions,
    sources,
    typingSources,
    typeCheckSources,
    wrapper
  );
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [method],
    detachTypeCheckSources: true,
  });
  const prepared = runtime.prepare({
    operation,
    data: {},
    document: root.input.document,
    requestId: cadObservedChildRequestId(root, index),
    ...(root.input.timeoutMs === undefined
      ? {}
      : { timeoutMs: root.input.timeoutMs }),
  });
  return {
    request: prepared.request,
    sourceHash: prepared.sourceHash,
    ...(prepared.typeCheckPrelude === undefined
      ? {}
      : { typeCheckPrelude: prepared.typeCheckPrelude }),
  };
};

const baseDefinitions = (
  basicPlan: CadBasicReferenceSourcePlan,
  queryPlans: ReturnType<typeof queryPlanSources>
): readonly CadSourceDefinition[] =>
  mergedDefinitions(
    cadDocumentPinDefinitions,
    basicPlan.definitions,
    ...queryPlans.plans.map(({ definitions }) => definitions),
    cadJointMotionDefinitions,
    methodDefinitions
  );

const baseSources = (
  basicPlan: CadBasicReferenceSourcePlan,
  queryPlans: ReturnType<typeof queryPlanSources>
): readonly CadSourceReference[] =>
  mergedSources(
    cadDocumentPinSources,
    basicPlan.sources,
    ...queryPlans.plans.map(({ sources }) => sources),
    cadJointMotionSources,
    methodSources
  );

const referenceTyping = (
  basicPlan: CadBasicReferenceSourcePlan,
  queryPlans: ReturnType<typeof queryPlanSources>
): readonly CadSourceReference[] =>
  mergedSources(
    basicPlan.typeCheckSources,
    ...queryPlans.plans.map(({ typingSources }) => typingSources)
  );

const observedTypingSources = (
  basicPlan: CadBasicReferenceSourcePlan,
  queryPlans: ReturnType<typeof queryPlanSources>
): readonly CadSourceReference[] =>
  mergedSources(
    [
      ...cadDocumentTypingSources.filter(({ symbol }) =>
        ["_CAD_PROTOCOL", "Callable", "_CadProducts"].includes(symbol)
      ),
      ...jointMotionTyping,
      ...methodTypingSources,
    ],
    referenceTyping(basicPlan, queryPlans)
  );

const aliasStep = (
  aliasObservation: ReturnType<typeof createCadAliasObservationPreparer>,
  root: CadObservedRoot,
  names: readonly string[],
  snapshot: CadAliasSnapshot,
  index: number
): PreparedStep => {
  const prepared = aliasObservation(root, names, snapshot, index);
  return { request: prepared.request, sourceHash: prepared.sourceHash };
};

export interface CadJointInspectPlannerOptions {
  readonly sourceRoot: string;
  readonly build: CadObservedBuildFence;
}

/**
 * Prepare one identity-bound joint.inspect stage at a time from the public root
 * input and immutable observations accepted by advanceObservedCad.
 */
export const createCadObservedJointInspectPlanner = (
  options: CadJointInspectPlannerOptions
): CadObservedPlanner => {
  const aliasObservation = createCadAliasObservationPreparer({
    sourceRoot: options.sourceRoot,
  });
  return {
    currentBuildId: () => options.build.currentBuildId(),
    withBuild: (expected, admit) => options.build.withBuild(expected, admit),
    next: (root, observations) => {
      const reference = jointReference(root);
      const prefix = reduceCadObservedAliasPrefix(
        reference,
        documentIdentity(root.input.document),
        observations
      );
      if (prefix.kind === "observe")
        return {
          kind: "observe",
          prepared: aliasStep(
            aliasObservation,
            root,
            prefix.names,
            prefix.snapshot,
            prefix.consumed
          ),
        };
      const suffix = observations.slice(prefix.consumed);
      const queryPlans = queryPlanSources(reference, prefix.snapshot);
      const basicPlan = selectedContext(
        reference,
        prefix.snapshot,
        false,
        queryPlans
      );
      const definitions = baseDefinitions(basicPlan, queryPlans);
      const sources = baseSources(basicPlan, queryPlans);
      const typingSources: readonly CadSourceReference[] = [];
      const typeCheckSources = observedTypingSources(basicPlan, queryPlans);
      const commonRoots = [
        ...basicPlan.roots,
        ...queryPlans.plans.flatMap(({ roots }) => roots),
        ...aliasGuardRoots(prefix.snapshot),
        ...(queryPlans.plans.length ? ["_joint_inspect_resolve_query"] : []),
        "_joint_inspect_document_design",
        "json",
        jointTargetRoot(reference),
      ];
      const childIndex = prefix.consumed;

      if (suffix.length === 0) {
        const wrapper = observationWrapper(
          root,
          reference,
          prefix.snapshot,
          basicPlan,
          queryPlans,
          "motionType"
        );
        return {
          kind: "observe",
          prepared: prepareStep(
            options.sourceRoot,
            root,
            childIndex,
            [...commonRoots, "_joint_inspect_observe_motion_type"],
            definitions,
            sources,
            typingSources,
            typeCheckSources,
            wrapper
          ),
        };
      }

      const motionObservation = decodeObservation(
        suffix[0]!,
        documentIdentity(root.input.document),
        ["motionType"]
      );
      const motionType = motionObservation["motionType"];
      if (typeof motionType !== "string" || !dimensionsByMotionType[motionType])
        throw new Error("Unsupported joint motion type observation.");
      const axes = dimensionsByMotionType[motionType];
      const axisFacts: Partial<
        Record<Axis, { readonly value: boolean; readonly limits: boolean }>
      > = {};
      for (let axisIndex = 0; axisIndex < axes.length; axisIndex += 1) {
        const axis = axes[axisIndex]!;
        const suffixIndex = axisIndex + 1;
        const required = [`${axis}Value`, `${axis}Limits`];
        if (suffix.length <= suffixIndex) {
          const priorRotation =
            axis === "slide" && axisFacts["rotation"]
              ? {
                  rotationValue: axisFacts["rotation"].value,
                  rotationLimits: axisFacts["rotation"].limits,
                }
              : undefined;
          const symbol =
            axis === "slide" && priorRotation
              ? "_joint_inspect_observe_slide_after_rotation"
              : `_joint_inspect_observe_${axis}`;
          const roots = [...commonRoots, symbol];
          const wrapper = observationWrapper(
            root,
            reference,
            prefix.snapshot,
            basicPlan,
            queryPlans,
            axis,
            motionType,
            priorRotation
          );
          return {
            kind: "observe",
            prepared: prepareStep(
              options.sourceRoot,
              root,
              childIndex + suffixIndex,
              roots,
              definitions,
              sources,
              typingSources,
              typeCheckSources,
              wrapper
            ),
          };
        }
        const fact = decodeObservation(
          suffix[suffixIndex]!,
          documentIdentity(root.input.document),
          required
        );
        axisFacts[axis] = {
          value: fact[`${axis}Value`] as boolean,
          limits: fact[`${axis}Limits`] as boolean,
        };
      }

      if (suffix.length !== axes.length + 1)
        throw new Error("Unexpected additional joint.inspect observation.");
      const observation: CadJointMotionObservation = {
        motionType,
        rotationValue: axisFacts["rotation"]?.value ?? false,
        rotationLimits: axisFacts["rotation"]?.limits ?? false,
        slideValue: axisFacts["slide"]?.value ?? false,
        slideLimits: axisFacts["slide"]?.limits ?? false,
      };
      const finalBasicPlan = selectedContext(
        reference,
        prefix.snapshot,
        true,
        queryPlans
      );
      const finalDefinitions = baseDefinitions(finalBasicPlan, queryPlans);
      const finalSources = baseSources(finalBasicPlan, queryPlans);
      const finalTypingSources = observedTypingSources(
        finalBasicPlan,
        queryPlans
      );
      const finalRoots = [
        ...finalBasicPlan.roots,
        ...queryPlans.plans.flatMap(({ roots }) => roots),
        ...aliasGuardRoots(prefix.snapshot),
        ...(queryPlans.plans.length ? ["_joint_inspect_resolve_query"] : []),
        "_joint_inspect_document_design",
        "json",
        "_joint_inspect_base_resolved",
        "_joint_inspect_describe",
        jointTargetRoot(reference),
        "_cad_joint_motion_type_name",
        ...axes.map((axis) =>
          axis === "rotation"
            ? "_joint_inspect_rotation_capabilities"
            : "_joint_inspect_slide_capabilities"
        ),
        ...(axes.some((axis) => observation[`${axis}Limits`])
          ? ["_cad_joint_motion_limit_record", "_cad_joint_motion_cast"]
          : []),
        ...(axes.some((axis) => observation[`${axis}Value`])
          ? ["_cad_joint_motion_cast"]
          : []),
      ];
      const wrapper = finalWrapper(
        root,
        reference,
        prefix.snapshot,
        finalBasicPlan,
        queryPlans,
        observation
      );
      return {
        kind: "execute",
        prepared: prepareStep(
          options.sourceRoot,
          root,
          childIndex + axes.length + 1,
          finalRoots,
          finalDefinitions,
          finalSources,
          [],
          finalTypingSources,
          wrapper
        ),
      };
    },
  };
};

export type { CadJointMotionObservation };
