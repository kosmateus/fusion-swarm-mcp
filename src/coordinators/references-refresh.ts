import { createHash } from "node:crypto";
import {
  decodeOperationRequest,
  hostOperationRequestId,
  type JobView,
  type OperationPort,
} from "../contracts";

type JsonRecord = Record<string, unknown>;
type Phase = "audit" | "plan" | "apply" | "inspect";
type Policy = "preserve" | "latest";
type Lifecycle = "existingOnly" | "openOwned";
type NativeFallback = "never" | "qualifiedOnce";
type Durability = "cold" | "cloud";

export interface ReferenceRoot {
  projectId: string;
  fileId: string;
  version: number;
}

export interface ReferencePin {
  edgeId: string;
  sourceFileId: string;
  version: number;
}

export interface ReferenceBinding {
  edgeId: string;
  sourceParameter: string;
  consumerAlias?: string;
  nativeDerivedParameter?: string;
}

export interface ReferenceInput extends JsonRecord {
  schemaVersion: 1;
  phase: Phase;
  root: ReferenceRoot;
  requestId: string;
  reportPath: string;
  planId?: string;
  scopeFileId?: string;
  policy: Policy;
  lifecycle: Lifecycle;
  nativeFallback: NativeFallback;
  durability: Durability;
  allowedProjectIds: string[];
  pins: ReferencePin[];
  parameterBindings: ReferenceBinding[];
  callerNamespaces: JsonRecord;
  maxFiles: number;
  maxUpdates: number;
  timeBudgetMs: number;
  uiLeases?: Record<string, JsonRecord>;
}

interface ReferenceParameter extends JsonRecord {
  name: string;
  expression?: unknown;
  internal_value?: unknown;
  internal_unit?: unknown;
  dependsOn?: string[];
}

interface BindingCoverage {
  complete: boolean;
  expected: string[];
  mapped: {
    sourceParameter: string;
    nativeDerivedParameter: string;
    consumerAlias: string | null;
  }[];
  valuesMatch: boolean | null;
  valueMismatches: JsonRecord[];
}

export interface ReferenceDocument extends JsonRecord {
  fileId: string;
  projectId: string;
  version: number;
  baselineVersion?: number;
  name?: string;
  latestVersion?: number;
  parameters?: ReferenceParameter[];
  userParameters?: unknown[];
  metadata?: unknown;
  health?: { healthy?: boolean; repairRequired?: boolean };
  history?: { healthy?: boolean; repairRequired?: boolean };
  creationId?: unknown;
  blocked?: boolean;
  blockedReason?: string;
  referenceCycle?: boolean;
  repairRequired?: boolean;
  consumedBodiesVerified?: boolean;
  historySnapshotSupported?: boolean;
  available?: boolean;
  dirty?: boolean;
  modified?: boolean;
  isComplete?: boolean;
  readOnly?: boolean;
  timelineAtEnd?: boolean;
  pendingSnapshot?: boolean;
  openedByRequest?: boolean;
  ownedCreationId?: unknown;
  status?: string;
  resultingVersion?: number | null;
  coldVerified?: boolean | null;
  saveStatus?: string;
  identityAfter?: unknown;
  method?: string | null;
  checks?: JsonRecord;
  metadataCoverage?: unknown;
}

export interface ReferenceEdge extends JsonRecord {
  edgeId: string;
  ownerFileId: string;
  sourceFileId: string;
  kind: string;
  ownerProjectId?: string;
  baselineVersion?: number;
  latestVersion?: number;
  targetVersion?: number | null;
  targetVersionSource?: string | null;
  effectiveTargetVersion?: number;
  status?: string;
  selfReference?: boolean;
  explicitPin?: boolean;
  edgeIdentityUnique?: boolean;
  sourceProjectId?: string | null;
  sourceAvailable?: boolean;
  projectAllowed?: boolean;
  isOccurrenceReference?: boolean;
  sourceParameters?: ReferenceParameter[];
  derivedParameters?: ReferenceParameter[];
  bindingCoverage?: BindingCoverage;
  bindingValuesMatch?: boolean | null;
  bindingValueMismatch?: boolean;
  getterError?: unknown;
  versionSource?: string;
  blockedReason?: string;
  bindingReadError?: unknown;
  sourceParameterVersion?: number;
  sourceParameterFileId?: string;
  sourceDocumentModified?: boolean;
  sourceLatestVersion?: number;
  observedAfter?: number;
}

interface ReferenceSnapshot extends JsonRecord {
  documents: ReferenceDocument[];
  edges: ReferenceEdge[];
  graphComplete?: boolean;
  getterErrors?: unknown[];
  lifecycleEffects?: unknown[];
  coverage?: unknown;
  environment?: JsonRecord;
  document?: ReferenceDocument;
}

interface ReferenceUpdate {
  fileId: string;
  method: string;
  fallback: null;
  reason: string;
  edgeIds: string[];
}

export interface ReferencePlan extends JsonRecord {
  requestId: string;
  root: ReferenceRoot;
  scopeFileId: string;
  policy: Policy;
  lifecycle: Lifecycle;
  nativeFallback: NativeFallback;
  durability: Durability;
  options: JsonRecord & { timeBudgetMs: number };
  documents: ReferenceDocument[];
  edges: ReferenceEdge[];
  order: string[];
  cycles: string[][];
  updates: ReferenceUpdate[];
  blocked: JsonRecord[];
  skipped: { fileId: string; reason: string }[];
  notPlanned: string[];
  graphComplete: boolean;
  allIntendedReferencesCurrent: boolean | null;
  allReferencesLatest: boolean | null;
}

export interface ReferenceJournalRecord extends JsonRecord {
  version: number;
  operation: string;
  sequence: number;
  requestId: string;
  commandId: string;
  sessionNonce: string;
  documentIdentity: unknown;
  event?: string;
  requestHash: string;
  invocationStatus?: string;
  inProgress?: unknown;
  result?: JsonRecord;
}

export interface ReferenceJournal {
  records: ReferenceJournalRecord[];
  report?: ReferenceJournalRecord;
  writerActive?: boolean;
}

export interface ReferenceJournalWriter {
  append(value: JsonRecord): Promise<void>;
  release(): Promise<void>;
}

/** Storage is injected by composition; the workflow stays filesystem-independent. */
export interface ReferenceRefreshStore {
  journal(input: ReferenceInput): Promise<ReferenceJournal>;
  readPlan(input: ReferenceInput): Promise<ReferencePlan>;
  publishPlan(input: ReferenceInput, plan: ReferencePlan): Promise<string>;
  acquireRead(
    input: ReferenceInput,
    requestHash: string,
    result: JsonRecord
  ): Promise<ReferenceJournalWriter>;
  acquireApply(
    input: ReferenceInput,
    plan: ReferencePlan,
    requestHash: string
  ): Promise<ReferenceJournalWriter | null>;
}

export interface ReferenceRefreshDependencies {
  readonly store: ReferenceRefreshStore;
  readonly hash: (value: unknown) => string;
  readonly operations?: OperationPort;
  readonly clientId?: string;
  readonly getOperation?: (
    clientId: string,
    requestId: string
  ) => Promise<JobView>;
  readonly now?: () => number;
}

const isObject = (value: unknown): value is JsonRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const nonempty = (value: unknown): value is string =>
  typeof value === "string" && value.trim() === value && value.length > 0;
const boundedInteger = (
  value: unknown,
  min: number,
  max: number
): value is number =>
  Number.isSafeInteger(value) && Number(value) >= min && Number(value) <= max;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
const record = (value: unknown, label: string): JsonRecord => {
  if (!isObject(value)) throw new TypeError(`${label} must be an object`);
  return value;
};
const records = (value: unknown, label: string): JsonRecord[] => {
  if (!Array.isArray(value) || !value.every(isObject))
    throw new TypeError(`${label} must be an array of objects`);
  return value;
};
const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical);
  if (isObject(value))
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonical(value[key])])
    );
  return value;
};
export const referenceRefreshHash = (value: unknown): string =>
  createHash("sha256")
    .update(JSON.stringify(canonical(value)))
    .digest("hex");

const phases = new Set<Phase>(["audit", "plan", "apply", "inspect"]);
const policies = new Set<Policy>(["preserve", "latest"]);
const lifecycles = new Set<Lifecycle>(["existingOnly", "openOwned"]);
const fallbackModes = new Set<NativeFallback>(["never", "qualifiedOnce"]);
const durabilities = new Set<Durability>(["cloud", "cold"]);

export const validateReferenceRefreshInput = (
  value: unknown
): ReferenceInput => {
  const data = record(value, "references.refresh data");
  const allowed = new Set([
    "schemaVersion",
    "phase",
    "root",
    "scopeFileId",
    "policy",
    "pins",
    "allowedProjectIds",
    "lifecycle",
    "nativeFallback",
    "durability",
    "parameterBindings",
    "callerNamespaces",
    "maxFiles",
    "maxUpdates",
    "timeBudgetMs",
    "requestId",
    "planId",
    "reportPath",
    "confirm",
    "uiLeases",
  ]);
  for (const key of Object.keys(data))
    if (!allowed.has(key))
      throw new TypeError(`Unknown references.refresh input: ${key}`);
  if (data["schemaVersion"] !== 1)
    throw new TypeError("references.refresh schemaVersion must be 1");
  const phase =
    data["phase"] === undefined ? "audit" : (data["phase"] as Phase);
  if (!phases.has(phase))
    throw new TypeError("phase must be audit, plan, apply or inspect");
  const rootValue = data["root"];
  if (
    !isObject(rootValue) ||
    Object.keys(rootValue).some(
      (key) => !["projectId", "fileId", "version"].includes(key)
    ) ||
    !nonempty(rootValue["projectId"]) ||
    !nonempty(rootValue["fileId"]) ||
    !boundedInteger(rootValue["version"], 1, 1_000_000)
  )
    throw new TypeError(
      "root must be the exact saved {projectId,fileId,version} baseline"
    );
  if (data["scopeFileId"] !== undefined && !nonempty(data["scopeFileId"]))
    throw new TypeError("scopeFileId must be an exact nonempty file ID");
  if (data["policy"] !== undefined && !policies.has(data["policy"] as Policy))
    throw new TypeError("policy must be preserve or latest");
  if (
    phase !== "apply" &&
    phase !== "inspect" &&
    Object.hasOwn(data, "confirm")
  )
    throw new TypeError("confirm is accepted only by apply");
  if (phase === "apply" && data["confirm"] !== true)
    throw new TypeError("apply requires confirm:true");
  if (phase === "plan" && !policies.has(data["policy"] as Policy))
    throw new TypeError("plan requires an explicit policy: preserve or latest");
  if (
    data["lifecycle"] !== undefined &&
    !lifecycles.has(data["lifecycle"] as Lifecycle)
  )
    throw new TypeError("lifecycle must be existingOnly or openOwned");
  if (
    data["nativeFallback"] !== undefined &&
    !fallbackModes.has(data["nativeFallback"] as NativeFallback)
  )
    throw new TypeError("nativeFallback must be never or qualifiedOnce");
  if (
    data["durability"] !== undefined &&
    !durabilities.has(data["durability"] as Durability)
  )
    throw new TypeError("durability must be cold or cloud");
  if (
    !nonempty(data["requestId"]) ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(data["requestId"])
  )
    throw new TypeError(
      "requestId must contain 1..128 letters, digits, underscores or hyphens"
    );
  if (!nonempty(data["reportPath"]))
    throw new TypeError(
      "reportPath must be a nonempty local journal directory"
    );
  if (phase === "apply" && !nonempty(data["planId"]))
    throw new TypeError("apply requires planId");
  if (
    data["planId"] !== undefined &&
    (typeof data["planId"] !== "string" ||
      !/^[0-9a-f]{64}$/.test(data["planId"]))
  )
    throw new TypeError("planId must be an exact SHA-256 plan identifier");
  for (const [key, item, max] of [
    ["maxFiles", data["maxFiles"], 1000],
    ["maxUpdates", data["maxUpdates"], 1000],
    ["timeBudgetMs", data["timeBudgetMs"], 1_200_000],
  ] as const)
    if (item !== undefined && !boundedInteger(item, 1, max))
      throw new TypeError(`${key} must be an integer in 1..${max}`);
  if (
    data["maxUpdates"] !== undefined &&
    data["maxFiles"] !== undefined &&
    Number(data["maxUpdates"]) > Number(data["maxFiles"])
  )
    throw new TypeError("maxUpdates cannot exceed maxFiles");
  if (
    data["allowedProjectIds"] !== undefined &&
    (!Array.isArray(data["allowedProjectIds"]) ||
      data["allowedProjectIds"].some((id) => !nonempty(id)) ||
      new Set(data["allowedProjectIds"]).size !==
        data["allowedProjectIds"].length)
  )
    throw new TypeError(
      "allowedProjectIds must contain unique exact project IDs"
    );
  const allowedProjectIds = (data["allowedProjectIds"] as
    string[] | undefined) ?? [rootValue["projectId"]];
  if (!allowedProjectIds.includes(rootValue["projectId"] as string))
    throw new TypeError(
      "allowedProjectIds must include the pinned root projectId"
    );
  if (
    data["pins"] !== undefined &&
    (!Array.isArray(data["pins"]) ||
      data["pins"].some(
        (pin) =>
          !isObject(pin) ||
          Object.keys(pin).some(
            (key) => !["edgeId", "sourceFileId", "version"].includes(key)
          ) ||
          !nonempty(pin["edgeId"]) ||
          !nonempty(pin["sourceFileId"]) ||
          !boundedInteger(pin["version"], 1, 1_000_000)
      ))
  )
    throw new TypeError(
      "pins must be [{edgeId,sourceFileId,version}] with exact IDs and positive versions"
    );
  const pins = (data["pins"] as ReferencePin[] | undefined) ?? [];
  if (new Set(pins.map((pin) => pin.edgeId)).size !== pins.length)
    throw new TypeError("pins must contain at most one version per edgeId");
  if (
    data["parameterBindings"] !== undefined &&
    (!Array.isArray(data["parameterBindings"]) ||
      data["parameterBindings"].some(
        (binding) =>
          !isObject(binding) ||
          Object.keys(binding).some(
            (key) =>
              ![
                "edgeId",
                "sourceParameter",
                "consumerAlias",
                "nativeDerivedParameter",
              ].includes(key)
          ) ||
          !nonempty(binding["edgeId"]) ||
          !nonempty(binding["sourceParameter"]) ||
          (!nonempty(binding["consumerAlias"]) &&
            !nonempty(binding["nativeDerivedParameter"]))
      ))
  )
    throw new TypeError(
      "parameterBindings require edgeId, sourceParameter and a caller-named consumerAlias or nativeDerivedParameter"
    );
  if (
    data["callerNamespaces"] !== undefined &&
    !isObject(data["callerNamespaces"])
  )
    throw new TypeError(
      "callerNamespaces must be an object of opaque caller-supplied context namespaces"
    );
  if (
    data["uiLeases"] !== undefined &&
    (!isObject(data["uiLeases"]) ||
      Object.entries(data["uiLeases"]).some(
        ([fileId, entry]) =>
          !nonempty(fileId) ||
          !isObject(entry) ||
          !isObject(entry["target"]) ||
          !isObject(entry["lease"]) ||
          entry["target"]["fileId"] !== fileId ||
          !nonempty(entry["target"]["name"]) ||
          (entry["target"]["creationId"] !== undefined &&
            !nonempty(entry["target"]["creationId"])) ||
          (entry["target"]["commandId"] !== undefined &&
            entry["target"]["commandId"] !== null) ||
          entry["lease"]["requestId"] !== data["requestId"] ||
          !nonempty(entry["lease"]["id"]) ||
          !nonempty(entry["lease"]["operationId"]) ||
          !Number.isSafeInteger(entry["lease"]["expiresAt"]) ||
          !isObject(entry["lease"]["target"]) ||
          referenceRefreshHash(entry["lease"]["target"]) !==
            referenceRefreshHash(entry["target"])
      ))
  )
    throw new TypeError(
      "uiLeases must map exact file IDs to .11 leases bound to this requestId and exact target identity"
    );
  return {
    ...data,
    schemaVersion: 1,
    phase,
    root: {
      projectId: rootValue["projectId"] as string,
      fileId: rootValue["fileId"] as string,
      version: rootValue["version"] as number,
    },
    requestId: data["requestId"] as string,
    reportPath: data["reportPath"],
    policy: (data["policy"] as Policy | undefined) ?? "preserve",
    lifecycle: (data["lifecycle"] as Lifecycle | undefined) ?? "existingOnly",
    nativeFallback:
      (data["nativeFallback"] as NativeFallback | undefined) ?? "never",
    durability: (data["durability"] as Durability | undefined) ?? "cold",
    allowedProjectIds,
    pins,
    parameterBindings:
      (data["parameterBindings"] as ReferenceBinding[] | undefined) ?? [],
    callerNamespaces:
      (data["callerNamespaces"] as JsonRecord | undefined) ?? {},
    maxFiles: (data["maxFiles"] as number | undefined) ?? 100,
    maxUpdates:
      (data["maxUpdates"] as number | undefined) ??
      (data["maxFiles"] as number | undefined) ??
      100,
    timeBudgetMs: (data["timeBudgetMs"] as number | undefined) ?? 180_000,
  };
};

const edgeKey = (edge: ReferenceEdge): string => {
  if (!isObject(edge) || !nonempty(edge.edgeId))
    throw new Error("Reference edge is missing its stable edgeId");
  return edge.edgeId;
};

export const dependencyOrder = (
  nodes: ReferenceDocument[],
  edges: ReferenceEdge[]
): { order: string[]; cycles: string[][] } => {
  const state = new Map<string, string>();
  const result: string[] = [];
  const cycles: string[][] = [];
  const ids = new Set(nodes.map((node) => node.fileId));
  const outgoing = new Map<string, string[]>(
    nodes.map((node) => [node.fileId, []])
  );
  for (const edge of edges)
    if (
      edge.selfReference !== true &&
      outgoing.has(edge.ownerFileId) &&
      ids.has(edge.sourceFileId)
    )
      outgoing.get(edge.ownerFileId)!.push(edge.sourceFileId);
  const visit = (fileId: string, stack: string[]) => {
    const mark = state.get(fileId);
    if (mark === "done") return;
    if (mark === "visiting") {
      cycles.push([...stack, fileId]);
      return;
    }
    state.set(fileId, "visiting");
    for (const child of outgoing.get(fileId) ?? [])
      visit(child, [...stack, fileId]);
    state.set(fileId, "done");
    result.push(fileId);
  };
  for (const node of nodes) visit(node.fileId, []);
  return { order: result, cycles };
};

const explicitBindingCoverage = (
  edge: ReferenceEdge,
  document: ReferenceDocument,
  bindings: ReferenceBinding[]
): BindingCoverage => {
  const derived = Array.isArray(edge.derivedParameters)
    ? edge.derivedParameters
    : [];
  if (!derived.length)
    return {
      complete: true,
      expected: [],
      mapped: [],
      valuesMatch: true,
      valueMismatches: [],
    };
  const sourceNames = new Set(
    (edge.sourceParameters ?? []).map((row) => row.name)
  );
  const aliases = new Map(
    (document.parameters ?? [])
      .filter((row) => nonempty(row?.name))
      .map((row) => [row.name, row])
  );
  const candidates = bindings.filter(
    (binding) => binding.edgeId === edge.edgeId
  );
  const mapped: BindingCoverage["mapped"] = [];
  for (const binding of candidates) {
    if (!sourceNames.has(binding.sourceParameter)) continue;
    let nativeName = binding.nativeDerivedParameter;
    if (nativeName && !derived.some((row) => row.name === nativeName)) continue;
    if (!nativeName && binding.consumerAlias) {
      const alias = aliases.get(binding.consumerAlias);
      if (!alias) continue;
      const matches = derived.filter(
        (row) =>
          alias.expression === row.name ||
          (Array.isArray(alias.dependsOn) && alias.dependsOn.includes(row.name))
      );
      if (matches.length !== 1) continue;
      nativeName = matches[0]!.name;
    }
    if (!nativeName) continue;
    if (binding.consumerAlias) {
      const alias = aliases.get(binding.consumerAlias);
      if (
        !alias ||
        !(
          alias.expression === nativeName ||
          (Array.isArray(alias.dependsOn) &&
            alias.dependsOn.includes(nativeName))
        )
      )
        continue;
    }
    mapped.push({
      sourceParameter: binding.sourceParameter,
      nativeDerivedParameter: nativeName,
      consumerAlias: binding.consumerAlias ?? null,
    });
  }
  const mappedNames = new Set(mapped.map((row) => row.nativeDerivedParameter));
  const complete =
    mapped.length === candidates.length &&
    derived.every((row) => mappedNames.has(row.name)) &&
    mapped.length === derived.length;
  const valueMismatches: JsonRecord[] = [];
  let valuesUnknown = false;
  for (const binding of mapped) {
    const source = (edge.sourceParameters ?? []).find(
      (row) => row.name === binding.sourceParameter
    );
    const target = derived.find(
      (row) => row.name === binding.nativeDerivedParameter
    );
    if (
      !source ||
      !target ||
      source.internal_unit !== target.internal_unit ||
      source.internal_value === undefined ||
      target.internal_value === undefined
    ) {
      valuesUnknown = true;
      continue;
    }
    const matches =
      typeof source.internal_value === "number" &&
      typeof target.internal_value === "number"
        ? Math.abs(source.internal_value - target.internal_value) <=
          1e-9 * Math.max(1, Math.abs(source.internal_value))
        : source.internal_value === target.internal_value;
    if (!matches)
      valueMismatches.push({
        sourceParameter: source.name,
        nativeDerivedParameter: target.name,
        sourceValue: source.internal_value,
        derivedValue: target.internal_value,
        unit: source.internal_unit,
      });
  }
  return {
    complete,
    expected: derived.map((row) => row.name),
    mapped,
    valuesMatch:
      !complete || valuesUnknown ? null : valueMismatches.length === 0,
    valueMismatches,
  };
};

export const makeReferencePlan = (
  value: unknown,
  request: ReferenceInput
): ReferencePlan => {
  if (
    !isObject(value) ||
    !Array.isArray(value["documents"]) ||
    !Array.isArray(value["edges"])
  )
    throw new Error("Graph audit did not return documents and forward edges");
  const snapshot = value as unknown as ReferenceSnapshot;
  const documents = snapshot.documents;
  const byId = new Map<string, ReferenceDocument>();
  for (const doc of documents) {
    if (
      !nonempty(doc.fileId) ||
      !nonempty(doc.projectId) ||
      !boundedInteger(doc.version, 1, 1_000_000)
    )
      throw new Error(
        "Audited document is missing exact project/file/version identity"
      );
    if (byId.has(doc.fileId))
      throw new Error(
        `Duplicate document identity in reference graph: ${doc.fileId}`
      );
    byId.set(doc.fileId, doc);
  }
  const root = byId.get(request.root.fileId);
  if (
    !root ||
    root.projectId !== request.root.projectId ||
    root.version !== request.root.version
  )
    throw new Error(
      "Root audit does not match the exact requested project/file/version baseline"
    );
  const edgeIds = new Set<string>();
  const edges = snapshot.edges.map((edge, edgeIndex): ReferenceEdge => {
    if (
      !isObject(edge) ||
      !byId.has(edge.ownerFileId) ||
      !nonempty(edge.sourceFileId) ||
      !nonempty(byId.get(edge.ownerFileId)!.projectId)
    )
      throw new Error(
        "Audited forward edge has incomplete owner/source file identity"
      );
    const id = edgeKey(edge);
    const duplicateId = edgeIds.has(id);
    const resolvedEdgeId =
      duplicateId || edge.edgeIdentityUnique === false
        ? `${id}:unresolved:${edgeIndex}`
        : id;
    edgeIds.add(resolvedEdgeId);
    const explicitPin = request.pins.find(
      (pin) => pin.edgeId === resolvedEdgeId || pin.edgeId === id
    );
    if (explicitPin && explicitPin.sourceFileId !== edge.sourceFileId)
      throw new Error("Pin sourceFileId differs from its audited edge");
    const source = byId.get(edge.sourceFileId);
    const sourceProjectId = edge.sourceProjectId ?? source?.projectId ?? null;
    const projectAllowed =
      nonempty(sourceProjectId) &&
      request.allowedProjectIds.includes(sourceProjectId);
    const pinVersion = explicitPin?.version;
    const baselineVersion = edge.baselineVersion;
    const resolved =
      Number.isSafeInteger(baselineVersion) && Number(baselineVersion) > 0;
    const latestVersion = edge.latestVersion;
    const latestKnown =
      Number.isSafeInteger(latestVersion) && Number(latestVersion) > 0;
    let targetVersion: number | null = null;
    let targetVersionSource: string | null = null;
    let status = edge.status ?? "current";
    if (duplicateId || edge.edgeIdentityUnique === false) status = "blocked";
    else if (!nonempty(sourceProjectId)) status = "unresolved";
    else if (!projectAllowed) status = "blocked";
    else if (status === "blocked") {
      // Preserve source-observed blockers; policy must not rewrite them.
    } else if (
      !resolved ||
      (edge.getterError && edge.versionSource === "unresolved")
    )
      status = "unresolved";
    else if (pinVersion !== undefined) {
      targetVersion = pinVersion;
      targetVersionSource = "explicitPin";
      status =
        pinVersion < Number(baselineVersion) ||
        (latestKnown && pinVersion > Number(latestVersion))
          ? "blocked"
          : pinVersion === baselineVersion
            ? "pinned"
            : "outdated";
    } else if (edge.selfReference === true) {
      targetVersion = Number(baselineVersion);
      targetVersionSource = "historicalSelfReference";
      status = "pinned";
    } else if (request.policy === "latest") {
      if (!latestKnown) status = "unresolved";
      else {
        targetVersion = Number(latestVersion);
        targetVersionSource = "planLatest";
        status = baselineVersion === latestVersion ? "current" : "outdated";
      }
    } else {
      targetVersion = Number(baselineVersion);
      targetVersionSource = "preservedBaseline";
      status =
        latestKnown && Number(baselineVersion) < Number(latestVersion)
          ? "pinned"
          : "current";
    }
    if (source && sourceProjectId !== source.projectId)
      throw new Error(
        "Edge source project differs from audited source document"
      );
    if (
      !source &&
      edge.selfReference !== true &&
      status !== "pinned" &&
      targetVersion !== null &&
      targetVersion !== baselineVersion
    )
      status = "unresolved";
    return {
      ...edge,
      edgeId: resolvedEdgeId,
      sourceProjectId,
      ownerProjectId:
        edge.ownerProjectId ?? byId.get(edge.ownerFileId)!.projectId,
      edgeIdentityUnique: !duplicateId && edge.edgeIdentityUnique !== false,
      explicitPin: pinVersion !== undefined,
      projectAllowed,
      ...(resolved ? { baselineVersion: Number(baselineVersion) } : {}),
      ...(latestKnown ? { latestVersion: Number(latestVersion) } : {}),
      targetVersion,
      targetVersionSource,
      status,
      sourceAvailable: Boolean(source),
    };
  });
  for (const pin of request.pins)
    if (!edgeIds.has(pin.edgeId))
      throw new Error(
        `Pin does not match a proven reachable forward edge: ${pin.edgeId}`
      );
  for (const edge of edges)
    if (edge.kind === "derive") {
      const coverage = explicitBindingCoverage(
        edge,
        byId.get(edge.ownerFileId)!,
        request.parameterBindings
      );
      edge.bindingCoverage = coverage;
      edge.bindingValuesMatch = coverage.valuesMatch;
      if (
        coverage.complete &&
        coverage.valuesMatch === false &&
        !edge.explicitPin &&
        !edge.selfReference &&
        edge.targetVersion !== null &&
        !["blocked", "unresolved"].includes(String(edge.status))
      ) {
        edge.bindingValueMismatch = true;
        if (edge.baselineVersion === edge.targetVersion) {
          edge.status = "blocked";
          edge.blockedReason = "currentVersionBindingMismatch";
        } else edge.status = "outdated";
      }
    }
  const reachableFromRoot = new Set([request.root.fileId]);
  let reachChanged = true;
  while (reachChanged) {
    reachChanged = false;
    for (const edge of edges)
      if (
        !edge.selfReference &&
        reachableFromRoot.has(edge.ownerFileId) &&
        byId.has(edge.sourceFileId) &&
        !reachableFromRoot.has(edge.sourceFileId)
      ) {
        reachableFromRoot.add(edge.sourceFileId);
        reachChanged = true;
      }
  }
  const rootScope = request.scopeFileId ?? request.root.fileId;
  if (!reachableFromRoot.has(rootScope))
    throw new Error("scopeFileId is not proven reachable from the pinned root");
  const selected = new Set([rootScope]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const edge of edges)
      if (
        !edge.selfReference &&
        selected.has(edge.ownerFileId) &&
        byId.has(edge.sourceFileId) &&
        !selected.has(edge.sourceFileId)
      ) {
        selected.add(edge.sourceFileId);
        changed = true;
      }
  }
  const selectedDocs = documents.filter((doc) => selected.has(doc.fileId));
  const limitedIds = new Set(
    selectedDocs.slice(0, request.maxFiles).map((doc) => doc.fileId)
  );
  const scopedDocs = selectedDocs.filter((doc) => limitedIds.has(doc.fileId));
  const scopedEdges = edges.filter((edge) => limitedIds.has(edge.ownerFileId));
  const ordered = dependencyOrder(scopedDocs, scopedEdges);
  for (const cycle of ordered.cycles) {
    const cycleNodes = new Set(cycle);
    for (const doc of scopedDocs)
      if (cycleNodes.has(doc.fileId)) doc.referenceCycle = true;
    for (const edge of scopedEdges)
      if (cycleNodes.has(edge.ownerFileId) && cycleNodes.has(edge.sourceFileId))
        edge.status = "blocked";
  }
  const updates: ReferenceUpdate[] = [];
  const blocked: JsonRecord[] = [];
  const skipped: { fileId: string; reason: string }[] = [];
  for (const fileId of ordered.order) {
    const doc = byId.get(fileId)!;
    const outgoing = scopedEdges.filter((edge) => edge.ownerFileId === fileId);
    const unknownEdge = outgoing.some((edge) =>
      ["unresolved", "blocked"].includes(String(edge.status))
    );
    const health = doc.health ?? doc.history ?? {};
    const incoming = scopedEdges.filter(
      (edge) => !edge.selfReference && edge.sourceFileId === fileId
    );
    const pinnedDependency =
      fileId !== rootScope &&
      incoming.length > 0 &&
      incoming.every(
        (edge) => edge.status === "pinned" && edge.targetVersion === doc.version
      ) &&
      outgoing.every(
        (edge) =>
          ["current", "pinned"].includes(String(edge.status)) &&
          !edge.bindingValueMismatch
      );
    const repairRequired =
      doc.repairRequired === true ||
      health.repairRequired === true ||
      health.healthy !== true ||
      doc.consumedBodiesVerified === false ||
      doc.historySnapshotSupported === false;
    let blocker: string | null = null;
    if (!request.allowedProjectIds.includes(doc.projectId))
      blocker = "projectNotAllowed";
    else if (doc.referenceCycle === true) blocker = "referenceCycle";
    else if (doc.available !== true) blocker = "documentUnavailable";
    else if (
      !Number.isSafeInteger(doc.version) ||
      !Number.isSafeInteger(doc.latestVersion)
    )
      blocker = "cloudVersionUnresolved";
    else if (doc.dirty !== false && doc.modified !== false)
      blocker = "dirtyOrModifiedStatusUnknown";
    else if (
      Number.isSafeInteger(doc.latestVersion) &&
      doc.version !== doc.latestVersion &&
      !pinnedDependency
    )
      blocker = "olderRevisionOpen";
    else if (doc.isComplete !== true) blocker = "cloudIncompleteOrUnknown";
    else if (doc.readOnly !== false) blocker = "uneditableOrUnknown";
    else if (doc.timelineAtEnd !== true || doc.pendingSnapshot !== false)
      blocker = "historyPositionNotReadyOrUnknown";
    else if (repairRequired) blocker = "repairRequired";
    else if (
      outgoing.some(
        (edge) => edge.blockedReason === "currentVersionBindingMismatch"
      )
    )
      blocker = "repairRequired";
    else if (unknownEdge)
      blocker = outgoing.some((edge) => edge.status === "blocked")
        ? "edgeConflictOrOutOfScope"
        : "unresolvedReferenceVersion";
    const targets = new Map<string, Set<number>>();
    for (const edge of outgoing.filter(
      (row) => !row.selfReference && row.targetVersion !== null
    )) {
      if (!targets.has(edge.sourceFileId))
        targets.set(edge.sourceFileId, new Set());
      targets.get(edge.sourceFileId)!.add(edge.targetVersion!);
    }
    if (
      [...targets.values()].some((versions) => versions.size > 1) &&
      outgoing.some((edge) => edge.kind === "derive")
    ) {
      doc.blocked = true;
      doc.blockedReason = "multipleVersionsOfOneDeriveSource";
      blocked.push({ fileId, reason: doc.blockedReason });
      continue;
    }
    const stale = outgoing.filter(
      (edge) =>
        !edge.selfReference &&
        edge.status !== "pinned" &&
        edge.targetVersion !== null &&
        (edge.baselineVersion !== edge.targetVersion ||
          edge.bindingValueMismatch === true)
    );
    const blockedDependency = outgoing.some(
      (edge) =>
        edge.sourceAvailable && byId.get(edge.sourceFileId)?.blocked === true
    );
    if (!blocker && blockedDependency) blocker = "blockedDependency";
    if (blocker) {
      doc.blocked = true;
      doc.blockedReason = blocker;
      blocked.push({ fileId, reason: blocker });
      continue;
    }
    if (!stale.length) {
      skipped.push({ fileId, reason: "alreadyAtIntendedTargets" });
      continue;
    }
    const linked = outgoing.filter(
      (edge) =>
        edge.kind === "linked" &&
        edge.status !== "pinned" &&
        edge.isOccurrenceReference !== false
    );
    const derives = outgoing.filter(
      (edge) => edge.kind === "derive" && edge.status !== "pinned"
    );
    const staleDerives = stale.filter((edge) => edge.kind === "derive");
    const incompleteBinding = staleDerives.find(
      (edge) =>
        !explicitBindingCoverage(edge, doc, request.parameterBindings).complete
    );
    if (incompleteBinding) {
      doc.blocked = true;
      doc.blockedReason = "explicitParameterBindingsRequired";
      blocked.push({
        fileId,
        edgeId: incompleteBinding.edgeId,
        reason: doc.blockedReason,
        bindingCoverage: explicitBindingCoverage(
          incompleteBinding,
          doc,
          request.parameterBindings
        ),
      });
      continue;
    }
    if (outgoing.some((edge) => !["linked", "derive"].includes(edge.kind))) {
      doc.blocked = true;
      doc.blockedReason = "unsupportedReferenceKind";
      blocked.push({ fileId, reason: "unsupportedReferenceKind" });
      continue;
    }
    const conflictingPins = outgoing.some(
      (edge) => edge.explicitPin || edge.status === "pinned"
    );
    const massUpdateSafe =
      !conflictingPins &&
      !outgoing.some((edge) => edge.selfReference) &&
      outgoing.every(
        (edge) =>
          edge.projectAllowed && edge.targetVersion === edge.latestVersion
      );
    if (derives.length && linked.length) {
      if (!massUpdateSafe) {
        doc.blocked = true;
        doc.blockedReason = "mixedParentCouldAdvancePinnedOrOutOfScopeEdge";
        blocked.push({ fileId, reason: doc.blockedReason });
        continue;
      }
      updates.push({
        fileId,
        method:
          request.nativeFallback === "qualifiedOnce"
            ? "UpdateAllLatestCmd"
            : "document.updateAllReferences",
        fallback: null,
        reason: "mixedOwnedDeriveAndLinkedReferences",
        edgeIds: stale.map((edge) => edge.edgeId),
      });
    } else if (derives.length) {
      if (!massUpdateSafe) {
        doc.blocked = true;
        doc.blockedReason = "deriveUpdateCouldAdvancePinnedOrOutOfScopeEdge";
        blocked.push({ fileId, reason: doc.blockedReason });
        continue;
      }
      updates.push({
        fileId,
        method: "document.updateAllReferences",
        fallback: null,
        reason: "ownedDeriveReferences",
        edgeIds: stale.map((edge) => edge.edgeId),
      });
    } else {
      updates.push({
        fileId,
        method: "DocumentReference.getLatestVersion",
        fallback: null,
        reason: "edgeScopedLinkedReferences",
        edgeIds: stale.map((edge) => edge.edgeId),
      });
    }
  }
  const truncatedFiles = selectedDocs
    .filter((doc) => !limitedIds.has(doc.fileId))
    .map((doc) => doc.fileId);
  const limitedUpdates = updates.slice(0, request.maxUpdates);
  const updateLimited = updates.length > limitedUpdates.length;
  const notPlanned = [
    ...truncatedFiles,
    ...(updateLimited
      ? updates.slice(limitedUpdates.length).map((row) => row.fileId)
      : []),
  ];
  const updateById = new Map(limitedUpdates.map((row) => [row.fileId, row]));
  const blockedById = new Map(blocked.map((row) => [row["fileId"], row]));
  const skippedById = new Map(skipped.map((row) => [row.fileId, row]));
  const plannedDocuments = scopedDocs.map((doc) => ({
    ...doc,
    baselineVersion: doc.version,
    resultingVersion: null,
    identityBefore: {
      projectId: doc.projectId,
      fileId: doc.fileId,
      version: doc.version,
      creationId: doc.creationId ?? null,
    },
    identityAfter: null,
    method: updateById.get(doc.fileId)?.method ?? null,
    status: blockedById.has(doc.fileId)
      ? "blocked"
      : skippedById.has(doc.fileId)
        ? "up_to_date"
        : updateById.has(doc.fileId)
          ? "planned"
          : "notProcessed",
    saveStatus: "notStarted",
    coldVerified: null,
    commandReceipt: null,
  }));
  return {
    schemaVersion: 1,
    root: { ...request.root },
    scopeFileId: rootScope,
    policy: request.policy,
    lifecycle: request.lifecycle,
    nativeFallback: request.nativeFallback,
    durability: request.durability,
    requestId: request.requestId,
    options: {
      pins: clone(request.pins),
      allowedProjectIds: [...request.allowedProjectIds],
      parameterBindings: clone(request.parameterBindings),
      callerNamespaces: clone(request.callerNamespaces),
      maxFiles: request.maxFiles,
      maxUpdates: request.maxUpdates,
      timeBudgetMs: request.timeBudgetMs,
    },
    documents: plannedDocuments,
    edges: scopedEdges,
    order: ordered.order,
    cycles: ordered.cycles,
    updates: limitedUpdates,
    blocked,
    skipped,
    notPlanned,
    limits: {
      maxFiles: request.maxFiles,
      maxUpdates: request.maxUpdates,
      totalReachableFiles: selectedDocs.length,
      plannedFiles: scopedDocs.length,
      requestedUpdates: updates.length,
      plannedUpdates: limitedUpdates.length,
    },
    graphComplete:
      snapshot.graphComplete === true &&
      scopedDocs.every((doc) => doc.available !== false) &&
      !truncatedFiles.length,
    allIntendedReferencesCurrent: scopedEdges.some(
      (edge) =>
        edge.status === "unresolved" ||
        (edge.kind === "derive" &&
          (edge.bindingCoverage?.valuesMatch === null || edge.bindingReadError))
    )
      ? null
      : updates.length ||
          blocked.length ||
          scopedEdges.some((edge) => edge.status === "outdated")
        ? false
        : true,
    allReferencesLatest: scopedEdges.some(
      (edge) =>
        edge.status === "unresolved" ||
        !Number.isSafeInteger(edge.latestVersion)
    )
      ? null
      : scopedEdges.every(
          (edge) =>
            edge.selfReference || edge.baselineVersion === edge.latestVersion
        ),
    getterErrors: snapshot.getterErrors ?? [],
    lifecycleEffects: snapshot.lifecycleEffects ?? [],
    coverage: snapshot.coverage ?? {},
    environment: snapshot.environment ?? {
      backend: null,
      fusionVersion: null,
      osBuild: null,
      locale: null,
      adapterQualification: null,
    },
  } as ReferencePlan;
};

const bindingEvidenceMatches = (
  edge: ReferenceEdge,
  currentEdge: ReferenceEdge,
  baseline: ReferenceDocument,
  current: ReferenceDocument,
  bindings: ReferenceBinding[]
): boolean => {
  const binding = explicitBindingCoverage(currentEdge, current, bindings);
  if (binding.complete !== edge.bindingCoverage?.complete) return false;
  if (binding.valuesMatch === edge.bindingValuesMatch) return true;
  const versions = [edge.baselineVersion, edge.targetVersion];
  if (
    !(Number(versions[1]) > Number(versions[0])) ||
    edge.sourceParameterVersion === currentEdge.sourceParameterVersion ||
    !versions.includes(edge.sourceParameterVersion as number) ||
    !versions.includes(currentEdge.sourceParameterVersion as number) ||
    edge.sourceParameterFileId !== edge.sourceFileId ||
    currentEdge.sourceParameterFileId !== edge.sourceFileId ||
    edge.sourceDocumentModified !== false ||
    currentEdge.sourceDocumentModified !== false
  )
    return false;
  const rows = (items: ReferenceParameter[] | undefined) =>
    (items ?? [])
      .map((row) => ({
        name: row.name,
        expression: row.expression,
        internal_value: row.internal_value,
        internal_unit: row.internal_unit,
        dependsOn: row.dependsOn ?? [],
      }))
      .sort((left, right) => left.name.localeCompare(right.name));
  const aliases = new Set(
    bindings
      .filter((row) => row.edgeId === edge.edgeId)
      .map((row) => row.consumerAlias)
      .filter((name): name is string => Boolean(name))
  );
  const schema = (items: ReferenceParameter[] | undefined) =>
    rows(items).map(({ name, internal_unit }) => ({ name, internal_unit }));
  return (
    referenceRefreshHash(rows(edge.derivedParameters)) ===
      referenceRefreshHash(rows(currentEdge.derivedParameters)) &&
    referenceRefreshHash(
      rows((baseline.parameters ?? []).filter((row) => aliases.has(row.name)))
    ) ===
      referenceRefreshHash(
        rows((current.parameters ?? []).filter((row) => aliases.has(row.name)))
      ) &&
    referenceRefreshHash(schema(edge.sourceParameters)) ===
      referenceRefreshHash(schema(currentEdge.sourceParameters))
  );
};

export const staleBeforeReferenceStep = (
  storedPlan: ReferencePlan,
  freshValue: unknown,
  fileId: string,
  effectiveTargets: Record<string, number | undefined> = {}
): string | JsonRecord | null => {
  const value = isObject(freshValue) ? freshValue : {};
  const baseline = storedPlan.documents.find((doc) => doc.fileId === fileId);
  const snapshot = value as Partial<ReferenceSnapshot> & JsonRecord;
  const current =
    snapshot.documents?.find((doc) => doc.fileId === fileId) ??
    (snapshot.document?.fileId === fileId ? snapshot.document : null);
  if (!baseline || !current)
    return {
      reason: "documentUnavailable",
      preflight: {
        status: snapshot["status"] ?? null,
        reason: snapshot["reason"] ?? null,
        error: snapshot["error"] ?? null,
        identity: snapshot["identity"] ?? null,
      },
    };
  const health = current.health ?? current.history ?? {};
  for (const key of ["projectId", "fileId", "version"] as const)
    if (baseline[key] !== current[key]) return "identityOrVersionDrift";
  if (
    Number.isSafeInteger(baseline.latestVersion) &&
    Number.isSafeInteger(current.latestVersion) &&
    baseline.latestVersion !== current.latestVersion
  )
    return "unrelatedRevisionDrift";
  if (
    current.modified !== false ||
    current.isComplete !== true ||
    current.readOnly !== false ||
    current.timelineAtEnd !== true ||
    current.pendingSnapshot !== false ||
    health.healthy !== true
  )
    return "documentPreconditionChanged";
  const plannedEdges = storedPlan.edges.filter(
    (edge) => edge.ownerFileId === fileId
  );
  const currentEdges = new Map(
    (snapshot.edges ?? [])
      .filter((edge) => edge.ownerFileId === fileId)
      .map((edge) => [edge.edgeId, edge])
  );
  for (const edge of plannedEdges) {
    const now = currentEdges.get(edge.edgeId);
    if (
      !now ||
      now.sourceFileId !== edge.sourceFileId ||
      now.kind !== edge.kind
    )
      return {
        reason: "edgeSetDrift",
        expectedEdgeId: edge.edgeId,
        observedEdges: [...currentEdges.values()].map((row) => ({
          edgeId: row.edgeId,
          kind: row.kind,
          sourceFileId: row.sourceFileId,
        })),
      };
    if (
      edge.kind === "derive" &&
      !bindingEvidenceMatches(
        edge,
        now,
        baseline,
        current,
        (storedPlan.options["parameterBindings"] as ReferenceBinding[]) ?? []
      )
    )
      return "derivedBindingEvidenceDrift";
    const expected = effectiveTargets[edge.edgeId] ?? edge.targetVersion;
    if (
      now.baselineVersion !== edge.baselineVersion &&
      now.baselineVersion !== expected
    )
      return "edgeVersionDrift";
    const latestNow = now.latestVersion ?? now.sourceLatestVersion;
    const targetNow = effectiveTargets[edge.edgeId];
    if (
      latestNow !== undefined &&
      edge.latestVersion !== undefined &&
      latestNow !== (targetNow ?? edge.latestVersion)
    )
      return "unrelatedSourceVersionDrift";
  }
  return null;
};

export const referencePlanFreshness = (
  storedPlan: ReferencePlan,
  value: unknown
): JsonRecord[] => {
  const blockers: JsonRecord[] = [];
  if (
    !isObject(value) ||
    !Array.isArray(value["documents"]) ||
    !Array.isArray(value["edges"])
  )
    return [{ reason: "auditGraphUnavailable" }];
  const snapshot = value as unknown as ReferenceSnapshot;
  const root = snapshot.documents.find(
    (doc) => doc.fileId === storedPlan.root.fileId
  );
  if (
    !root ||
    root.projectId !== storedPlan.root.projectId ||
    root.version !== storedPlan.root.version
  )
    return [
      { fileId: storedPlan.root.fileId, reason: "rootIdentityOrVersionDrift" },
    ];
  for (const update of storedPlan.updates) {
    const baseline = storedPlan.documents.find(
      (doc) => doc.fileId === update.fileId
    );
    const current = snapshot.documents.find(
      (doc) => doc.fileId === update.fileId
    );
    if (!baseline || !current) {
      blockers.push({ fileId: update.fileId, reason: "documentUnavailable" });
      continue;
    }
    const health = current.health ?? current.history ?? {};
    for (const key of [
      "projectId",
      "fileId",
      "version",
      "latestVersion",
    ] as const)
      if (baseline[key] !== current[key])
        blockers.push({
          fileId: update.fileId,
          reason: "documentVersionDrift",
          field: key,
          expected: baseline[key],
          actual: current[key],
        });
    if (
      current.modified !== false ||
      current.readOnly !== false ||
      current.isComplete !== true ||
      current.timelineAtEnd !== true ||
      current.pendingSnapshot === true ||
      health.healthy !== true
    )
      blockers.push({
        fileId: update.fileId,
        reason: health.repairRequired
          ? "repairRequired"
          : "documentPreconditionChanged",
      });
    const plannedEdges = storedPlan.edges.filter(
      (edge) => edge.ownerFileId === update.fileId
    );
    const currentEdges = snapshot.edges.filter(
      (edge) => edge.ownerFileId === update.fileId
    );
    if (plannedEdges.length !== currentEdges.length)
      blockers.push({ fileId: update.fileId, reason: "forwardEdgeSetDrift" });
    const observedById = new Map(
      currentEdges.map((edge) => [edge.edgeId, edge])
    );
    for (const edge of plannedEdges) {
      const now = observedById.get(edge.edgeId);
      if (
        !now ||
        now.sourceFileId !== edge.sourceFileId ||
        now.kind !== edge.kind ||
        now.baselineVersion !== edge.baselineVersion ||
        now.latestVersion !== edge.latestVersion
      ) {
        blockers.push({
          fileId: update.fileId,
          edgeId: edge.edgeId,
          reason: "forwardEdgeVersionDrift",
        });
        continue;
      }
      if (
        edge.kind === "derive" &&
        !bindingEvidenceMatches(
          edge,
          now,
          baseline,
          current,
          (storedPlan.options["parameterBindings"] as ReferenceBinding[]) ?? []
        )
      )
        blockers.push({
          fileId: update.fileId,
          edgeId: edge.edgeId,
          reason: "derivedBindingEvidenceDrift",
        });
    }
  }
  return blockers;
};

const terminalStates = new Set([
  "succeeded",
  "failed",
  "cancelled",
  "expired",
  "needs_reconciliation",
]);

const childRequestId = (
  parentRequestId: string,
  action: string,
  payload: JsonRecord,
  hash: (value: unknown) => string
): string =>
  `references-refresh-${hash({
    parentRequestId,
    action,
    payload,
  })}`;

const jsonObject = (value: unknown, label: string): JsonRecord => {
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(value);
  } catch {
    throw new TypeError(`${label} must contain JSON values only`);
  }
  if (serialized === undefined)
    throw new TypeError(`${label} must contain JSON values only`);
  const parsed: unknown = JSON.parse(serialized);
  return record(parsed, label);
};

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const childResult = async (
  action: string,
  suppliedPayload: JsonRecord,
  input: ReferenceInput,
  dependencies: ReferenceRefreshDependencies,
  timeoutMs = input.timeBudgetMs
): Promise<JsonRecord> => {
  const operations = dependencies.operations;
  const clientId = dependencies.clientId;
  if (!operations || !clientId)
    throw new Error(
      "references.refresh audit, plan and apply require the public OperationPort"
    );
  const payload = jsonObject(suppliedPayload, `${action} action payload`);
  const requestId = childRequestId(
    input.requestId,
    action,
    payload,
    dependencies.hash
  );
  const request = decodeOperationRequest({
    requestId,
    operation: "references.refresh",
    data: { action, data: payload },
    timeoutMs: Math.max(1, Math.min(1_200_000, Math.floor(timeoutMs))),
  });
  let job = await operations.submitOperation(clientId, request);
  const expectedJobRequestId = hostOperationRequestId(clientId, requestId);
  if (job.requestId !== expectedJobRequestId)
    throw new Error(
      `${action} child request identity mismatch; outcome is unknown`
    );
  const expectedJobId = job.id;
  const expectedSourceHash = job.sourceHash;
  const deadline = (dependencies.now ?? Date.now)() + timeoutMs;
  while (!terminalStates.has(job.state)) {
    if (!dependencies.getOperation)
      throw new Error(
        `${action} child operation was accepted without a public readback port; outcome is unknown`
      );
    if ((dependencies.now ?? Date.now)() >= deadline)
      throw new Error(
        `${action} child operation did not settle; outcome is unknown`
      );
    await sleep(
      Math.min(25, Math.max(1, deadline - (dependencies.now ?? Date.now)()))
    );
    job = await dependencies.getOperation(clientId, expectedJobRequestId);
    if (
      job.requestId !== expectedJobRequestId ||
      job.id !== expectedJobId ||
      job.sourceHash !== expectedSourceHash
    )
      throw new Error(
        `${action} child readback identity mismatch; outcome is unknown`
      );
  }
  if (job.state !== "succeeded")
    throw new Error(
      `${action} child operation ended in ${job.state}; outcome is not safe to replay`
    );
  if (job.result === undefined)
    throw new Error(`${action} child operation has no settled result`);
  return jsonObject(job.result, `${action} child result`);
};

const readResult = (
  plan: ReferencePlan,
  phase: Phase,
  extra: JsonRecord = {}
): JsonRecord => ({
  ...plan,
  phase,
  ...extra,
});

const finishRead = async (
  input: ReferenceInput,
  result: JsonRecord,
  dependencies: ReferenceRefreshDependencies
): Promise<JsonRecord> => {
  const requestHash = dependencies.hash({
    operation: "references.refresh",
    request: { ...input, phase: result["phase"] },
  });
  const prior = await dependencies.store.journal(input);
  if (prior.writerActive)
    return {
      ...result,
      invocationStatus: "unknown",
      success: false,
      unavailableEvidence: [
        "existing request writer is active; no replay or lock theft",
      ],
    };
  if (prior.report) {
    if (prior.report.requestHash !== requestHash)
      throw new Error(
        "requestId already belongs to a different immutable request"
      );
    return {
      ...(prior.report.result ?? {}),
      replayedReceipt: true,
    };
  }
  const writer = await dependencies.store.acquireRead(
    input,
    requestHash,
    result
  );
  try {
    await writer.append({
      event: `${String(result["phase"])}_settled`,
      phase: result["phase"],
      invocationStatus: result["invocationStatus"],
      planId: result["planId"] ?? null,
      result,
    });
  } finally {
    await writer.release();
  }
  return result;
};

const inspectReferences = async (
  input: ReferenceInput,
  dependencies: ReferenceRefreshDependencies
): Promise<JsonRecord> => {
  const result: JsonRecord = {
    operation: "references.refresh",
    schemaVersion: 1,
    phase: "inspect",
    requestId: input.requestId,
    ...(input.planId === undefined ? {} : { planId: input.planId }),
    root: input.root,
    invocationStatus: "complete",
    success: true,
    modelValidated: false,
    lifecycleEffects: [],
    errors: [],
  };
  if (input.planId) {
    try {
      result["plan"] = await dependencies.store.readPlan(input);
    } catch (error) {
      result["planStatus"] = "unavailable";
      result["errors"] = [{ stage: "planRead", message: message(error) }];
    }
  }
  const journal = await dependencies.store.journal(input);
  result["receipts"] = journal.records;
  result["latestReceipt"] = journal.report ?? null;
  if (journal.writerActive !== undefined)
    result["writerActive"] = journal.writerActive;
  if (journal.writerActive) {
    result["invocationStatus"] = "unknown";
    result["success"] = false;
  }
  return result;
};

const phaseRequestHash = (
  input: ReferenceInput,
  hash: (value: unknown) => string
): string =>
  hash({
    operation: "references.refresh",
    request: { ...input, phase: input.phase },
  });

const executeReferences = async (
  supplied: unknown,
  dependencies: ReferenceRefreshDependencies
): Promise<JsonRecord> => {
  const original = record(supplied, "references.refresh data");
  let input = validateReferenceRefreshInput(original);
  if (input.phase === "inspect") return inspectReferences(input, dependencies);
  if (input.phase === "apply") {
    const plan = await dependencies.store.readPlan(input);
    if (plan.requestId === input.requestId)
      throw new Error(
        "apply requires a new requestId distinct from its immutable plan request"
      );
    if (
      plan.root.projectId !== input.root.projectId ||
      plan.root.fileId !== input.root.fileId ||
      plan.root.version !== input.root.version ||
      plan.scopeFileId !== (input.scopeFileId ?? input.root.fileId)
    )
      throw new Error("apply root/scope differs from the immutable plan");
    for (const key of [
      "policy",
      "pins",
      "allowedProjectIds",
      "scopeFileId",
      "lifecycle",
      "nativeFallback",
      "durability",
      "parameterBindings",
      "callerNamespaces",
      "maxFiles",
      "maxUpdates",
    ]) {
      if (!Object.hasOwn(original, key)) continue;
      const expected =
        key === "scopeFileId"
          ? plan.scopeFileId
          : ["policy", "lifecycle", "nativeFallback", "durability"].includes(
                key
              )
            ? plan[key]
            : plan.options[key];
      if (dependencies.hash(original[key]) !== dependencies.hash(expected))
        throw new Error(`apply ${key} differs from the immutable plan`);
    }
    if (
      typeof original["timeBudgetMs"] === "number" &&
      original["timeBudgetMs"] > plan.options["timeBudgetMs"]
    )
      throw new Error("apply cannot expand the immutable plan timeBudgetMs");
    input = validateReferenceRefreshInput({
      ...original,
      ...clone(plan.options),
      phase: "apply",
      root: plan.root,
      policy: plan.policy,
      scopeFileId: plan.scopeFileId,
      lifecycle: plan.lifecycle,
      nativeFallback: plan.nativeFallback,
      durability: plan.durability,
      planId: input.planId,
      confirm: true,
      ...(original["timeBudgetMs"] === undefined
        ? {}
        : { timeBudgetMs: original["timeBudgetMs"] }),
      ...(original["uiLeases"] === undefined
        ? {}
        : { uiLeases: original["uiLeases"] }),
    });
    const requestHash = dependencies.hash({
      request: { ...input, phase: "apply", confirm: true },
      planId: input.planId,
    });
    const prior = await dependencies.store.journal(input);
    if (prior.writerActive)
      return {
        operation: "references.refresh",
        schemaVersion: 1,
        requestId: input.requestId,
        planId: input.planId,
        invocationStatus: "unknown",
        success: false,
        modelValidated: false,
        inProgress: prior.report?.inProgress ?? null,
        unavailableEvidence: [
          "existing request writer is active; no replay or lock theft",
        ],
      };
    if (prior.report) {
      if (prior.report.requestHash !== requestHash)
        throw new Error(
          "requestId already belongs to a different immutable apply request"
        );
      if (prior.report.result && prior.report.event === "apply_settled")
        return { ...prior.report.result, replayedReceipt: true };
      const priorResult = prior.report.result ?? {};
      if (priorResult["invocationStatus"] === "unknown")
        return { ...priorResult, replayedReceipt: true };
      return {
        ...priorResult,
        operation: "references.refresh",
        schemaVersion: 1,
        requestId: input.requestId,
        planId: input.planId,
        invocationStatus: "unknown",
        success: false,
        modelValidated: false,
        inProgress: prior.report.inProgress ?? null,
        replayedReceipt: true,
        unavailableEvidence: [
          "existing immutable apply receipt is not settled; no replay",
        ],
      };
    }
    if (
      input.nativeFallback === "qualifiedOnce" &&
      plan.updates.some(
        (update) =>
          update.method === "UpdateAllLatestCmd" ||
          update.fallback === "UpdateAllLatestCmd"
      )
    )
      return applyReferences(
        input,
        plan,
        {
          initialBlockers: plan.updates
            .filter(
              (update) =>
                update.method === "UpdateAllLatestCmd" ||
                update.fallback === "UpdateAllLatestCmd"
            )
            .map((update) => ({
              fileId: update.fileId,
              reason: "shippedUiWatcherUnavailable",
            })),
        },
        dependencies
      );
    const snapshot = await childResult(
      "graph",
      { ...input, phase: "audit", policy: plan.policy },
      input,
      dependencies
    );
    return applyReferences(
      input,
      plan,
      {
        initialSnapshot: snapshot,
        initialBlockers: referencePlanFreshness(plan, snapshot),
      },
      dependencies
    );
  }
  const requestHash = phaseRequestHash(input, dependencies.hash);
  const previous = await dependencies.store.journal(input);
  if (previous.writerActive)
    return {
      operation: "references.refresh",
      schemaVersion: 1,
      requestId: input.requestId,
      root: input.root,
      invocationStatus: "unknown",
      success: false,
      modelValidated: false,
      unavailableEvidence: [
        "existing request writer is active; no replay or lock theft",
      ],
    };
  if (previous.report) {
    if (previous.report.requestHash !== requestHash)
      throw new Error(
        "requestId already belongs to a different immutable read/plan request"
      );
    return { ...(previous.report.result ?? {}), replayedReceipt: true };
  }
  const snapshot = await childResult(
    "graph",
    { ...input },
    input,
    dependencies
  );
  const plan = makeReferencePlan(snapshot, input);
  if (input.phase === "audit") {
    let invocationStatus = plan.blocked.length > 0 ? "blocked" : "complete";
    if (
      (plan.notPlanned.length > 0 || !plan.graphComplete) &&
      invocationStatus === "complete"
    )
      invocationStatus = "partial";
    return finishRead(
      input,
      readResult(plan, input.phase, {
        invocationStatus,
        completed: [],
        skipped: plan.skipped,
        failed: [],
        notProcessed: [],
        inProgress: null,
        budgetExceeded: false,
        continuation: null,
        errors: [],
        success: invocationStatus === "complete",
        modelValidated: true,
      }),
      dependencies
    );
  }
  if (input.phase === "plan") {
    const planId = await dependencies.store.publishPlan(input, plan);
    const invocationStatus =
      plan.blocked.length > 0
        ? "blocked"
        : plan.notPlanned.length > 0
          ? "partial"
          : "complete";
    return finishRead(
      input,
      readResult(plan, "plan", {
        planId,
        invocationStatus,
        success: invocationStatus === "complete",
        modelValidated: true,
      }),
      dependencies
    );
  }
  throw new Error("Unsupported references.refresh phase");
};

interface ApplyPreflight {
  initialBlockers: JsonRecord[];
  initialSnapshot?: JsonRecord;
}

const applyReferences = async (
  input: ReferenceInput,
  plan: ReferencePlan,
  preflight: ApplyPreflight,
  dependencies: ReferenceRefreshDependencies
): Promise<JsonRecord> => {
  const now = dependencies.now ?? Date.now;
  const started = now();
  const deadline = started + input.timeBudgetMs;
  const result: JsonRecord = {
    operation: "references.refresh",
    schemaVersion: 1,
    requestId: input.requestId,
    planId: input.planId,
    root: plan.root,
    scope: plan.scopeFileId,
    invocationStatus: "complete",
    success: false,
    modelValidated: false,
    graphComplete: plan.graphComplete,
    allIntendedReferencesCurrent: plan.allIntendedReferencesCurrent,
    allReferencesLatest: plan.allReferencesLatest,
    documents: clone(plan.documents),
    edges: clone(plan.edges),
    order: [...plan.order],
    completed: [],
    skipped: clone(plan.skipped),
    blocked: clone(plan.blocked),
    failed: [],
    notProcessed: [...plan.notPlanned],
    inProgress: null,
    budgetExceeded: false,
    continuation: null,
    lifecycleEffects: [
      ...(Array.isArray(plan["lifecycleEffects"])
        ? plan["lifecycleEffects"]
        : []),
      ...(preflight.initialSnapshot &&
      Array.isArray(preflight.initialSnapshot["lifecycleEffects"])
        ? preflight.initialSnapshot["lifecycleEffects"]
        : []),
    ],
    environment: plan["environment"],
    errors: [],
  };
  const documents = result["documents"] as ReferenceDocument[];
  const edges = result["edges"] as ReferenceEdge[];
  const completed = result["completed"] as JsonRecord[];
  const skipped = result["skipped"] as JsonRecord[];
  const blocked = result["blocked"] as JsonRecord[];
  const failed = result["failed"] as JsonRecord[];
  const notProcessed = result["notProcessed"] as unknown[];
  const errors = result["errors"] as JsonRecord[];
  const nodeFor = (fileId: string): ReferenceDocument => {
    const node = documents.find((row) => row.fileId === fileId);
    if (!node) throw new Error(`Missing planned document: ${fileId}`);
    return node;
  };
  const mark = (fileId: string, values: JsonRecord) =>
    Object.assign(nodeFor(fileId), values);
  const requestHash = dependencies.hash({
    request: { ...input, phase: "apply", confirm: true },
    planId: input.planId,
  });
  const prior = await dependencies.store.journal(input);
  if (prior.writerActive)
    return {
      ...result,
      invocationStatus: "unknown",
      errors: [
        {
          stage: "journal",
          message: "existing request writer is active; no replay or lock theft",
        },
      ],
    };
  if (prior.report) {
    if (prior.report.requestHash !== requestHash)
      throw new Error(
        "requestId already belongs to another immutable apply request"
      );
    result["invocationStatus"] =
      prior.report.invocationStatus === "unknown" ? "unknown" : "blocked";
    result["replayedReceipt"] = true;
    result["priorReceipt"] = prior.report;
    return result;
  }
  if (input.requestId === plan.requestId)
    throw new Error(
      "apply needs a new requestId distinct from the immutable plan request"
    );
  const writer = await dependencies.store.acquireApply(
    input,
    plan,
    requestHash
  );
  if (!writer)
    return {
      ...result,
      invocationStatus: "unknown",
      errors: [
        {
          stage: "journal",
          message:
            "request writer is active or outcome is unresolved; no replay",
        },
      ],
    };
  const persist = async (
    event: string,
    fields: JsonRecord = {}
  ): Promise<void> => {
    const elapsed = Math.max(0, now() - started);
    result["actualElapsedMs"] = elapsed;
    result["budgetExceeded"] =
      result["budgetExceeded"] === true || now() > deadline;
    await writer.append({
      event,
      invocationStatus: result["invocationStatus"],
      planId: input.planId,
      inProgress: result["inProgress"],
      result: clone(result),
      ...fields,
    });
  };
  const setUnknown = async (
    fileId: string,
    stage: string,
    error: unknown,
    event: string
  ): Promise<JsonRecord> => {
    result["invocationStatus"] = "unknown";
    mark(fileId, {
      status: "unknown",
      ...(stage === "save" ? { saveStatus: "unknown" } : {}),
    });
    result["inProgress"] = { fileId, stage, outcome: "unknown" };
    errors.push({ fileId, stage, message: message(error) });
    await persist(event, { fileId, message: message(error) });
    return result;
  };
  try {
    await persist("apply_authorized");
    if (preflight.initialBlockers.length) {
      result["invocationStatus"] = "blocked";
      blocked.push(...preflight.initialBlockers);
      for (const blocker of preflight.initialBlockers)
        if (typeof blocker["fileId"] === "string")
          mark(blocker["fileId"], {
            status: "blocked",
            blockedReason: blocker["reason"],
          });
      await persist("preflight_blocked", {
        blockers: preflight.initialBlockers,
      });
      return result;
    }
    if (
      input.durability === "cold" &&
      input.lifecycle !== "openOwned" &&
      plan.updates.length
    ) {
      result["invocationStatus"] = "blocked";
      for (const update of plan.updates) {
        blocked.push({
          fileId: update.fileId,
          reason: "coldRequiresOpenOwnedLifecycle",
        });
        mark(update.fileId, {
          status: "blocked",
          blockedReason: "coldRequiresOpenOwnedLifecycle",
        });
      }
      await persist("preflight_blocked");
      return result;
    }
    const effectiveTargets: Record<string, number | undefined> = {};
    const saved: Record<string, unknown> = {};
    for (const doc of documents) {
      doc.openedByRequest = false;
      doc.ownedCreationId = null;
    }
    for (const fileId of plan.order) {
      const update = plan.updates.find((row) => row.fileId === fileId);
      if (!update || blocked.some((row) => row["fileId"] === fileId)) continue;
      const unsettled = new Set(
        [...blocked, ...failed]
          .map((row) => row["fileId"])
          .filter((id): id is string => typeof id === "string")
      );
      const blockedDependencies = plan.edges.filter(
        (edge) =>
          edge.ownerFileId === fileId &&
          !edge.selfReference &&
          unsettled.has(edge.sourceFileId)
      );
      if (blockedDependencies.length) {
        const diagnostic = {
          fileId,
          reason: "blockedDependencyAfterUnsettledChild",
          dependencies: blockedDependencies.map((edge) => ({
            edgeId: edge.edgeId,
            sourceFileId: edge.sourceFileId,
          })),
        };
        blocked.push(diagnostic);
        mark(fileId, {
          status: "blocked",
          blockedReason: diagnostic.reason,
        });
        result["invocationStatus"] = "blocked";
        await persist("dependent_blocked", diagnostic);
        continue;
      }
      const remaining = (after = false): string[] =>
        plan.order
          .slice(plan.order.indexOf(fileId) + Number(after))
          .filter((id) => plan.updates.some((row) => row.fileId === id));
      const budgetStop = async (
        event: string,
        progress: JsonRecord | null,
        fields: JsonRecord = {}
      ): Promise<JsonRecord> => {
        result["budgetExceeded"] =
          result["budgetExceeded"] === true || now() > deadline;
        result["invocationStatus"] = "partial";
        result["inProgress"] = progress;
        notProcessed.push(...remaining());
        result["continuation"] = { reason: "budgetExhausted" };
        await persist(event, fields);
        return result;
      };
      if (now() >= deadline) {
        result["budgetExceeded"] =
          result["budgetExceeded"] === true || now() > deadline;
        result["invocationStatus"] = "partial";
        result["inProgress"] = null;
        notProcessed.push(
          ...plan.order
            .slice(plan.order.indexOf(fileId))
            .filter((id) => !skipped.some((row) => row["fileId"] === id))
        );
        result["continuation"] = { reason: "budgetExhausted" };
        await persist("budget_exhausted");
        return result;
      }
      const node = nodeFor(fileId);
      const before = await childResult(
        "preflight",
        {
          fileId,
          projectId: node.projectId,
          version: node.version,
          allowedProjectIds: plan.options["allowedProjectIds"] ?? [
            plan.root.projectId,
          ],
          lifecycle: input.lifecycle,
          openedByRequest: false,
          requestId: input.requestId,
          root: plan.root,
        },
        input,
        dependencies,
        Math.max(1, deadline - now())
      ).catch(async (error) => {
        result["invocationStatus"] = "unknown";
        result["inProgress"] = {
          fileId,
          stage: "preflight",
          outcome: "unknown",
        };
        errors.push({ fileId, stage: "preflight", message: message(error) });
        await persist("preflight_unknown", {
          fileId,
          message: message(error),
        });
        return null;
      });
      if (!before) return result;
      if (Array.isArray(before["lifecycleEffects"]))
        (result["lifecycleEffects"] as unknown[]).push(
          ...before["lifecycleEffects"]
        );
      const drift = staleBeforeReferenceStep(
        plan,
        before,
        fileId,
        effectiveTargets
      );
      if (drift) {
        const blocker = typeof drift === "string" ? { reason: drift } : drift;
        blocked.push({ fileId, ...blocker });
        mark(fileId, {
          status: "blocked",
          blockedReason: blocker["reason"],
        });
        result["invocationStatus"] = "blocked";
        await persist("step_blocked", {
          fileId,
          ...blocker,
          preflight: before,
        });
        continue;
      }
      if (now() >= deadline)
        return budgetStop("budget_exhausted_after_preflight", null);
      if (isObject(before["identity"]) && before["identity"]["creationId"])
        node.ownedCreationId = before["identity"]["creationId"];
      else if (isObject(before["document"]) && before["document"]["creationId"])
        node.ownedCreationId = before["document"]["creationId"];
      if (before["openedByRequest"] === true) node.openedByRequest = true;
      if (
        update.method === "UpdateAllLatestCmd" ||
        update.fallback === "UpdateAllLatestCmd"
      ) {
        result["invocationStatus"] = "blocked";
        blocked.push({
          fileId,
          stage: "nativeUpdate",
          reason: "shippedUiWatcherUnavailable",
        });
        mark(fileId, {
          status: "blocked",
          blockedReason: "shippedUiWatcherUnavailable",
        });
        result["inProgress"] = null;
        await persist("native_direct_blocked", { fileId });
        continue;
      }
      const stepData: JsonRecord = {
        plan,
        update,
        fileId,
        projectId: node.projectId,
        version: node.version,
        latestVersion: node.latestVersion,
        allowedProjectIds: plan.options["allowedProjectIds"] ?? [
          plan.root.projectId,
        ],
        nativeFallback: plan.nativeFallback,
        method: update.method,
        lifecycle: input.lifecycle,
        ownedCreationId: node.ownedCreationId,
        openedByRequest: node.openedByRequest === true,
        edgeIds: update.edgeIds,
        planEdges: plan.edges,
        effectiveTargets,
        parameterBindings: input.parameterBindings,
        expectedSourceParameters: Object.fromEntries(
          plan.documents.map((doc) => [
            doc.fileId,
            saved[`${doc.fileId}:parameters`] ?? doc.parameters ?? [],
          ])
        ),
        baselineMetadata: node.metadata ?? {},
        baselineUserParameters: node.userParameters ?? [],
        confirm: true,
        requestId: input.requestId,
        timeBudgetMs: Math.max(1, deadline - now()),
      };
      mark(fileId, { status: "updating" });
      result["inProgress"] = {
        fileId,
        stage: "sdkUpdate",
        method: update.method,
      };
      await persist("sdk_update_uncertain", {
        fileId,
        method: update.method,
      });
      let step: JsonRecord;
      try {
        step = await childResult(
          "sdkUpdate",
          stepData,
          input,
          dependencies,
          Math.max(1, deadline - now())
        );
      } catch (error) {
        return setUnknown(fileId, "sdkUpdate", error, "sdk_update_unknown");
      }
      if (Array.isArray(step["lifecycleEffects"]))
        (result["lifecycleEffects"] as unknown[]).push(
          ...step["lifecycleEffects"]
        );
      if (isObject(step["identity"]) && step["identity"]["creationId"])
        node.ownedCreationId = step["identity"]["creationId"];
      if (step["openedByRequest"] === true) node.openedByRequest = true;
      if (step["notStarted"] === true || step["status"] === "notStarted") {
        result["invocationStatus"] = "blocked";
        blocked.push({
          fileId,
          stage: "sdkUpdate",
          reason: "requestNotSubmitted",
          error: step["error"] ?? null,
        });
        mark(fileId, {
          status: "blocked",
          blockedReason: "requestNotSubmitted",
        });
        result["inProgress"] = null;
        await persist("sdk_update_not_started", {
          fileId,
          stepResult: step,
        });
        continue;
      }
      if (step["status"] === "unknown" || step["outcome"] === "unknown")
        return setUnknown(
          fileId,
          "sdkUpdate",
          step["error"] ?? "SDK update outcome unknown",
          "sdk_update_unknown"
        );
      if (
        step["status"] === "knownStale" &&
        update.fallback === "UpdateAllLatestCmd" &&
        input.nativeFallback === "qualifiedOnce"
      ) {
        const reason = "shippedUiWatcherUnavailable";
        result["invocationStatus"] = "blocked";
        blocked.push({
          fileId,
          stage: "nativeFallback",
          reason,
          priorSdkResult: step,
        });
        mark(fileId, { status: "blocked", blockedReason: reason });
        result["inProgress"] = null;
        await persist("native_fallback_blocked", {
          fileId,
          reason,
          priorSdkResult: step,
        });
        continue;
      }
      if (step["status"] !== "complete") {
        const status = step["status"] === "blocked" ? "blocked" : "failed";
        result["invocationStatus"] = status;
        (status === "blocked" ? blocked : failed).push({
          fileId,
          stage: "sdkUpdate",
          result: step,
        });
        mark(fileId, { status, sdkUpdateStatus: step["status"] });
        result["inProgress"] = null;
        await persist("sdk_update_failed", { fileId, stepResult: step });
        continue;
      }
      const checks = isObject(step["checks"]) ? step["checks"] : {};
      if (
        checks["bindingsPass"] !== true ||
        checks["healthPass"] !== true ||
        checks["scopePass"] !== true ||
        checks["metadataPass"] !== true ||
        checks["localParametersPreserved"] !== true ||
        checks["consumedBodiesVerified"] !== true ||
        checks["getterState"] === "unresolved"
      ) {
        result["invocationStatus"] = "failed";
        failed.push({ fileId, stage: "postUpdateChecks", checks });
        mark(fileId, { status: "failed", checks });
        result["inProgress"] = null;
        await persist("postcheck_failed", { fileId, checks });
        continue;
      }
      if (now() >= deadline) {
        result["budgetExceeded"] =
          result["budgetExceeded"] === true || now() > deadline;
        result["invocationStatus"] = "partial";
        result["inProgress"] = {
          fileId,
          stage: "saveRequired",
          modelMutation: "knownSettled",
          documentMayBeModified: step["modified"] === true,
        };
        mark(fileId, { status: "partial", checks });
        notProcessed.push(...remaining(true));
        result["continuation"] = { reason: "budgetExhausted" };
        await persist("budget_exhausted_before_save", { fileId, checks });
        return result;
      }
      result["inProgress"] = { fileId, stage: "save", outcome: "pending" };
      await persist("save_uncertain", { fileId, checks });
      let save: JsonRecord;
      try {
        save = await childResult(
          "save",
          {
            ...stepData,
            ownedCreationId: node.ownedCreationId,
            openedByRequest: node.openedByRequest === true,
            checks,
            postUpdateEdges:
              step["after"] && isObject(step["after"])
                ? step["after"]["edges"]
                : undefined,
          },
          input,
          dependencies,
          Math.max(1, deadline - now())
        );
      } catch (error) {
        return setUnknown(fileId, "save", error, "save_unknown");
      }
      if (save["status"] === "unknown" || save["outcome"] === "unknown")
        return setUnknown(
          fileId,
          "save",
          save["error"] ?? "Save outcome unknown",
          "save_unknown"
        );
      if (save["status"] !== "complete") {
        result["invocationStatus"] = "failed";
        failed.push({ fileId, stage: "save", result: save });
        mark(fileId, {
          status: "failed",
          saveStatus: save["status"] ?? "failed",
        });
        result["inProgress"] = null;
        await persist("save_failed", { fileId, save });
        continue;
      }
      const resultingVersion = save["resultingVersion"];
      if (
        resultingVersion !== undefined &&
        !boundedInteger(resultingVersion, 1, 1_000_000)
      ) {
        return setUnknown(
          fileId,
          "save",
          "Save returned an invalid resulting version",
          "save_identity_unknown"
        );
      }
      if (
        isObject(save["identityAfter"]) &&
        (save["identityAfter"]["projectId"] !== node.projectId ||
          save["identityAfter"]["fileId"] !== fileId ||
          (resultingVersion !== undefined &&
            save["identityAfter"]["version"] !== resultingVersion) ||
          (node.ownedCreationId !== null &&
            node.ownedCreationId !== undefined &&
            save["identityAfter"]["creationId"] !== node.ownedCreationId))
      ) {
        return setUnknown(
          fileId,
          "save",
          "Save returned a different exact document identity",
          "save_identity_unknown"
        );
      }
      saved[fileId] = resultingVersion;
      if (Array.isArray(save["parameters"]))
        saved[`${fileId}:parameters`] = save["parameters"];
      if (save["changed"] === true)
        for (const edge of plan.edges)
          if (edge.sourceFileId === fileId && !edge.explicitPin) {
            effectiveTargets[edge.edgeId] =
              typeof resultingVersion === "number"
                ? resultingVersion
                : undefined;
            edge.targetVersionSource = "dependencyReceipt";
            if (typeof resultingVersion === "number") {
              edge.targetVersion = resultingVersion;
              edge.effectiveTargetVersion = resultingVersion;
            }
          }
      let cold: JsonRecord | undefined;
      if (input.durability === "cold") {
        if (now() >= deadline) {
          result["budgetExceeded"] =
            result["budgetExceeded"] === true || now() > deadline;
          result["invocationStatus"] = "partial";
          result["inProgress"] = null;
          notProcessed.push(`coldVerification:${fileId}`);
          result["continuation"] = { reason: "budgetExhausted" };
          node.status = "partial";
          node.saveStatus = "complete";
          node.coldVerified = false;
          await persist("budget_exhausted_before_cold_verify", {
            fileId,
            save,
          });
          return result;
        }
        result["inProgress"] = {
          fileId,
          stage: "coldReopen",
          outcome: "pending",
        };
        await persist("cold_read_uncertain", { fileId, save });
        try {
          cold = await childResult(
            "coldVerify",
            {
              ...stepData,
              version: resultingVersion,
              ownedCreationId: node.ownedCreationId,
              openedByRequest: node.openedByRequest === true,
              plan,
              update,
              fileId,
              save,
              resultingVersion,
              effectiveTargets,
            },
            input,
            dependencies,
            Math.max(1, deadline - now())
          );
        } catch (error) {
          return setUnknown(fileId, "coldVerify", error, "cold_verify_unknown");
        }
        if (cold["status"] !== "complete" || cold["coldVerified"] !== true) {
          result["invocationStatus"] =
            cold["status"] === "unknown" ? "unknown" : "failed";
          result["inProgress"] =
            cold["status"] === "unknown"
              ? { fileId, stage: "coldReopen", outcome: "unknown" }
              : null;
          failed.push({ fileId, stage: "coldVerify", result: cold });
          mark(fileId, {
            status: result["invocationStatus"],
            saveStatus: "complete",
            coldVerified: cold["coldVerified"] ?? false,
          });
          await persist(
            cold["status"] === "unknown"
              ? "cold_verify_unknown"
              : "cold_verify_failed",
            { fileId, cold }
          );
          if (cold["status"] === "unknown") return result;
          continue;
        }
        node.resultingVersion =
          typeof resultingVersion === "number" ? resultingVersion : null;
        node.coldVerified = true;
        node.identityAfter = cold["identity"] ?? {
          projectId: node.projectId,
          fileId,
          version: resultingVersion,
        };
        if (Array.isArray(cold["parameters"]))
          saved[`${fileId}:parameters`] = cold["parameters"];
      } else {
        node.resultingVersion =
          typeof resultingVersion === "number" ? resultingVersion : null;
        node.coldVerified = false;
      }
      if (update.method !== undefined) node.method = update.method;
      node.saveStatus = "complete";
      node.status = "complete";
      if (input.durability !== "cold") node.coldVerified = false;
      node.identityAfter = save["identityAfter"] ??
        node.identityAfter ?? {
          projectId: node.projectId,
          fileId,
          version: resultingVersion,
        };
      node.checks = checks;
      node.metadataCoverage =
        save["metadataCoverage"] ?? checks["metadataCoverage"] ?? null;
      completed.push({
        fileId,
        baselineVersion: node.version,
        resultingVersion,
        method: node.method,
        commandReceipt: null,
        saveStatus: "complete",
        coldVerified: node.coldVerified,
        health: checks["health"] ?? null,
        checks,
        metadataCoverage: node.metadataCoverage,
      });
      result["inProgress"] = null;
      if (Array.isArray(save["lifecycleEffects"]))
        (result["lifecycleEffects"] as unknown[]).push(
          ...save["lifecycleEffects"]
        );
      await persist("document_completed", { fileId, resultingVersion });
      if (now() > deadline) {
        result["budgetExceeded"] = true;
        const rest = remaining(true);
        if (rest.length) {
          result["invocationStatus"] = "partial";
          notProcessed.push(...rest);
          result["continuation"] = { reason: "budgetExhausted" };
          await persist("budget_overrun_settled", { notProcessed: rest });
          return result;
        }
      }
    }
    if (blocked.length || failed.length || notProcessed.length)
      result["invocationStatus"] =
        notProcessed.length || completed.length
          ? "partial"
          : blocked.length
            ? "blocked"
            : "failed";
    const finalRoot = {
      ...input.root,
      version:
        typeof saved[input.root.fileId] === "number"
          ? (saved[input.root.fileId] as number)
          : input.root.version,
    };
    let finalSnapshot: JsonRecord;
    try {
      finalSnapshot = await childResult(
        "graph",
        {
          ...input,
          root: finalRoot,
          policy: plan.policy,
          phase: "audit",
          effectiveTargets,
          savedVersions: saved,
        },
        input,
        dependencies,
        Math.max(1, deadline - now())
      );
    } catch (error) {
      return setUnknown(
        input.root.fileId,
        "graph",
        error,
        "final_graph_unknown"
      );
    }
    let finalEdges: ReferenceEdge[];
    try {
      finalEdges = records(
        finalSnapshot["edges"],
        "final graph edges"
      ) as ReferenceEdge[];
    } catch (error) {
      return setUnknown(
        input.root.fileId,
        "graph",
        error,
        "final_graph_unknown"
      );
    }
    result["edges"] = edges.map((edge) => {
      const fresh = finalEdges.find((row) => row.edgeId === edge.edgeId);
      const target = effectiveTargets[edge.edgeId] ?? edge.targetVersion;
      return {
        ...edge,
        ...(fresh
          ? {
              ...(fresh.baselineVersion === undefined
                ? {}
                : { observedAfter: fresh.baselineVersion }),
              status:
                fresh.baselineVersion === target
                  ? edge.explicitPin
                    ? "pinned"
                    : "current"
                  : "outdated",
            }
          : { status: "unresolved" }),
      };
    });
    const observedEdges = result["edges"] as ReferenceEdge[];
    const unresolved = observedEdges.some(
      (edge) => edge.status === "unresolved"
    );
    result["allIntendedReferencesCurrent"] = unresolved
      ? null
      : observedEdges.every(
          (edge) =>
            edge.selfReference ||
            edge["observedAfter"] ===
              (effectiveTargets[edge.edgeId] ?? edge.targetVersion)
        );
    result["allReferencesLatest"] = unresolved
      ? null
      : observedEdges.every(
          (edge) =>
            edge.selfReference || edge["observedAfter"] === edge.latestVersion
        );
    result["graphComplete"] = finalSnapshot["graphComplete"] === true;
    if (
      !["unknown", "failed", "blocked", "partial"].includes(
        String(result["invocationStatus"])
      )
    )
      result["invocationStatus"] =
        result["graphComplete"] === true &&
        result["allIntendedReferencesCurrent"] === true
          ? "complete"
          : "partial";
    result["success"] = result["invocationStatus"] === "complete";
    result["modelValidated"] = result["success"];
    await persist("apply_settled");
    return result;
  } finally {
    await writer.release();
  }
};

/** Source-backed reference workflow. Child CAD actions use the public operation route. */
export const createReferencesRefreshCoordinator =
  (
    dependencies: ReferenceRefreshDependencies
  ): ((input: unknown) => Promise<JsonRecord>) =>
  (input) =>
    executeReferences(input, dependencies);
