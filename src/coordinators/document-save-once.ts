import { createHash } from "node:crypto";
import type {
  DocumentStatusReadbackResult,
  DocumentStatusSnapshot,
} from "./document-status-readback";

export type SaveStatus =
  | "submit_uncertain"
  | "accepted"
  | "pending"
  | "complete"
  | "failed"
  | "blocked"
  | "unknown"
  | "noop";

export interface DocumentSaveOnceRequest {
  readonly requestId: string;
  readonly operationId: string;
  readonly projectId: string;
  readonly fileId: string;
  readonly creationId: string;
  readonly expectedVersion: number;
  readonly reportPath: string;
  readonly confirm: true;
  readonly description?: string;
  readonly timeBudgetMs?: number;
}

export interface DocumentSaveOnceContext {
  readonly doc?: string | null;
  readonly docId?: string | null;
  readonly docFileId?: string | null;
  readonly projectId?: string | null;
}

export interface SaveTarget {
  readonly creationId: string;
  readonly fileId: string;
  readonly projectId: string;
  readonly version: number;
}

export interface SaveBinding {
  readonly operation: "document.save.once";
  readonly requestId: string;
  readonly operationId: string;
  readonly requestHash: string;
  readonly target: SaveTarget;
}

export interface SaveChildEvidence {
  readonly requestId: string;
  readonly state: string;
  readonly sourceHash?: string;
  readonly nativePayloadHash?: string;
  readonly nativeRpcHash?: string;
  readonly reason?: string;
}

export interface SaveChildReadbackEvidence {
  readonly requestId: string;
  readonly status: "read" | "blocked" | "unknown";
  readonly sourceHash?: string;
  readonly nativePayloadHash?: string;
  readonly nativeRpcHash?: string;
  readonly reason?: string;
}

export interface SaveEvidence {
  readonly status: SaveStatus;
  readonly accepted?: boolean | null;
  readonly changed?: boolean | null;
  readonly baselineVersion?: number;
  readonly resultingVersion?: number | null;
  readonly cloudComplete?: boolean | null;
  readonly unavailableEvidence?: string[];
  readonly childReadbacks?: readonly SaveChildReadbackEvidence[];
  readonly saveChild?: SaveChildEvidence;
}

export interface SaveRecord {
  readonly result: SaveEvidence;
}

export interface SaveJournal {
  load(): Promise<{ records: SaveRecord[]; binding: SaveBinding }>;
  acquireSubmission(): Promise<null | (() => Promise<void>)>;
  submissionExists(): Promise<boolean>;
  append(
    binding: SaveBinding,
    records: SaveRecord[],
    evidence: SaveEvidence
  ): Promise<void>;
}

export interface SaveChildExecution {
  readonly status: "accepted" | "noop" | "blocked" | "failed" | "unknown";
  readonly accepted: boolean | null;
  readonly changed: boolean | null;
  readonly resultingVersion?: number | null;
  readonly cloudComplete?: boolean | null;
  readonly reason?: string;
  readonly evidence: SaveChildEvidence;
}

export interface DocumentSaveOnceResult extends SaveEvidence {
  readonly success: boolean;
  readonly operation: "document.save.once";
  readonly requestId: string;
  readonly operationId: string;
  readonly requestHash: string;
  readonly target: SaveTarget;
  readonly receipt: SaveEvidence | null;
  readonly replayedReceipt: boolean;
  readonly baselineVersion: number;
  readonly resultingVersion: number | null;
  readonly cloudComplete: boolean | null;
  readonly unavailableEvidence: string[];
}

export interface DocumentSaveOnceInvocation {
  readonly data: unknown;
  readonly context: DocumentSaveOnceContext;
}

export interface DocumentSaveOncePorts {
  openJournal(
    request: DocumentSaveOnceRequest,
    binding: SaveBinding,
    create: true
  ): Promise<SaveJournal>;
  status(
    context: DocumentSaveOnceContext,
    requestId: string,
    timeoutMs: number
  ): Promise<DocumentStatusReadbackResult>;
  save(
    request: DocumentSaveOnceRequest,
    context: DocumentSaveOnceContext
  ): Promise<SaveChildExecution>;
  now(): number;
  sleep(ms: number): Promise<void>;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.getPrototypeOf(value) === Object.prototype;

const exactContextText = (
  value: unknown,
  label: string,
  maxLength: number,
  identity = false
): string => {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > maxLength ||
    (identity && (/\s/.test(value) || value.startsWith("-")))
  )
    throw new TypeError(label + " must be a bounded exact value");
  return value;
};

export const decodeDocumentSaveOnceInvocation = (
  value: unknown
): DocumentSaveOnceInvocation => {
  if (
    !isObject(value) ||
    Object.keys(value).some(
      (key) => !["data", "doc", "docId", "docFileId", "projectId"].includes(key)
    ) ||
    !Object.hasOwn(value, "data")
  )
    throw new TypeError("document.save.once coordinator input is invalid");
  return {
    data: value["data"],
    context: {
      doc: exactContextText(value["doc"], "doc", 1024),
      docId: exactContextText(value["docId"], "docId", 256, true),
      docFileId: exactContextText(value["docFileId"], "docFileId", 1024, true),
      projectId: exactContextText(value["projectId"], "projectId", 1024, true),
    },
  };
};

const canonical = (value: unknown, stack = new Set<object>()): string => {
  if (value === null) return "null";
  if (typeof value === "string" || typeof value === "boolean")
    return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value))
    return JSON.stringify(value);
  if (typeof value !== "object" || stack.has(value))
    throw new TypeError("Expected acyclic JSON data");
  if (
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) !== Object.prototype &&
    Object.getPrototypeOf(value) !== null
  )
    throw new TypeError("Expected plain JSON objects");
  stack.add(value);
  const result = Array.isArray(value)
    ? "[" + value.map((item) => canonical(item, stack)).join(",") + "]"
    : "{" +
      Object.keys(value)
        .sort()
        .map(
          (key) =>
            JSON.stringify(key) +
            ":" +
            canonical((value as Record<string, unknown>)[key], stack)
        )
        .join(",") +
      "}";
  stack.delete(value);
  return result;
};

const hash = (value: unknown): string =>
  createHash("sha256").update(canonical(value)).digest("hex");

export const validateDocumentSaveOnce = (value: unknown): void => {
  if (!isObject(value))
    throw new TypeError("document.save.once data must be an object");
  const required = [
    "requestId",
    "operationId",
    "projectId",
    "fileId",
    "creationId",
    "expectedVersion",
    "reportPath",
    "confirm",
  ];
  const allowed = [...required, "description", "timeBudgetMs"];
  for (const key of Object.keys(value))
    if (!allowed.includes(key))
      throw new TypeError("Unknown document.save.once input: " + key);
  for (const key of required)
    if (!Object.hasOwn(value, key))
      throw new TypeError("document.save.once requires " + key);
  for (const key of ["requestId", "operationId"]) {
    if (
      typeof value[key] !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(value[key] as string)
    )
      throw new TypeError(
        key + " must contain 1..128 letters, digits, underscores or hyphens"
      );
  }
  for (const key of ["projectId", "fileId", "creationId", "reportPath"])
    if (typeof value[key] !== "string" || !(value[key] as string).trim())
      throw new TypeError(key + " must be a nonempty exact value");
  if (
    !Number.isSafeInteger(value["expectedVersion"]) ||
    Number(value["expectedVersion"]) <= 0
  )
    throw new TypeError("expectedVersion must be a positive safe integer");
  if (value["confirm"] !== true)
    throw new TypeError("confirm must be boolean true");
  if (
    value["description"] !== undefined &&
    typeof value["description"] !== "string"
  )
    throw new TypeError("description must be a string");
  const budget = value["timeBudgetMs"];
  if (
    budget !== undefined &&
    (!Number.isSafeInteger(budget) ||
      Number(budget) < 1 ||
      Number(budget) > 120000)
  )
    throw new TypeError("timeBudgetMs must be an integer in 1..120000");
};

export const saveBindingFor = (
  request: DocumentSaveOnceRequest
): SaveBinding => {
  const target = {
    creationId: request.creationId,
    fileId: request.fileId,
    projectId: request.projectId,
    version: request.expectedVersion,
  };
  return {
    operation: "document.save.once",
    requestId: request.requestId,
    operationId: request.operationId,
    requestHash: hash({
      requestId: request.requestId,
      operationId: request.operationId,
      target,
    }),
    target,
  };
};

const resultFor = (
  binding: SaveBinding,
  evidence: SaveEvidence,
  replayedReceipt = false,
  receipt: SaveEvidence | null = evidence
): DocumentSaveOnceResult => ({
  success: ["complete", "noop"].includes(evidence.status),
  operation: "document.save.once",
  requestId: binding.requestId,
  operationId: binding.operationId,
  requestHash: binding.requestHash,
  target: binding.target,
  ...evidence,
  accepted: evidence.accepted ?? null,
  changed: evidence.changed ?? null,
  baselineVersion: evidence.baselineVersion ?? binding.target.version,
  resultingVersion: evidence.resultingVersion ?? null,
  cloudComplete: evidence.cloudComplete ?? null,
  receipt,
  replayedReceipt,
  unavailableEvidence: evidence.unavailableEvidence ?? [],
});

const blocked = (
  binding: SaveBinding,
  reason: string
): DocumentSaveOnceResult =>
  resultFor(
    binding,
    {
      status: "blocked",
      accepted: false,
      changed: false,
      unavailableEvidence: [reason],
    },
    false,
    null
  );

export const saveChildRequestIdFor = (
  request: DocumentSaveOnceRequest,
  phase: string
): string =>
  "save-" +
  createHash("sha256")
    .update(
      JSON.stringify([request.requestId, request.operationId, phase]),
      "utf8"
    )
    .digest("hex")
    .slice(0, 40);

const readbackEvidence = (
  value: DocumentStatusReadbackResult
): SaveChildReadbackEvidence => ({
  requestId: value.requestId,
  status: value.status,
  ...("sourceHash" in value && value.sourceHash
    ? { sourceHash: value.sourceHash }
    : {}),
  ...("nativePayloadHash" in value && value.nativePayloadHash
    ? { nativePayloadHash: value.nativePayloadHash }
    : {}),
  ...("nativeRpcHash" in value && value.nativeRpcHash
    ? { nativeRpcHash: value.nativeRpcHash }
    : {}),
  ...(value.status === "read" ? {} : { reason: value.reason }),
});

const observedPublication = (
  snapshot: DocumentStatusSnapshot,
  binding: SaveBinding,
  accepted: boolean | null
): SaveEvidence => {
  const target = binding.target;
  if (
    snapshot.creationId !== target.creationId ||
    snapshot.fileId !== target.fileId ||
    snapshot.projectId !== target.projectId
  )
    return {
      status: "unknown",
      accepted,
      changed: true,
      unavailableEvidence: [
        "current document identity no longer matches the original save target",
      ],
    };
  if (
    typeof snapshot.version !== "number" ||
    !Number.isSafeInteger(snapshot.version) ||
    snapshot.version < target.version
  )
    return {
      status: "unknown",
      accepted,
      changed: true,
      unavailableEvidence: [
        "current version is unavailable or precedes the saved baseline",
      ],
    };
  if (
    snapshot.version > target.version &&
    snapshot.saved === true &&
    snapshot.modified === false &&
    snapshot.isComplete === true
  )
    return {
      status: "complete",
      accepted,
      changed: true,
      resultingVersion: snapshot.version,
      cloudComplete: true,
    };
  if (snapshot.modified === true && snapshot.version > target.version)
    return {
      status: "unknown",
      accepted,
      changed: true,
      unavailableEvidence: [
        "target became modified after the submitted save; publication attribution is ambiguous",
      ],
    };
  return {
    status: "pending",
    accepted,
    changed: true,
    resultingVersion: snapshot.version,
    cloudComplete: snapshot.isComplete === true ? true : null,
  };
};

const preflightReason = (
  snapshot: DocumentStatusSnapshot,
  binding: SaveBinding
): string | undefined => {
  const target = binding.target;
  if (
    snapshot.creationId !== target.creationId ||
    snapshot.fileId !== target.fileId ||
    snapshot.projectId !== target.projectId ||
    snapshot.version !== target.version
  )
    return "name/creationId/fileId/projectId/version differs from requested target";
  if (snapshot.saved !== true) return "target must already be saved";
  if (snapshot.modified !== true && snapshot.modified !== false)
    return "target modified state is unavailable";
  return undefined;
};

const resultFromRecords = (loaded: {
  records: SaveRecord[];
  binding: SaveBinding;
}): DocumentSaveOnceResult | undefined => {
  const last = loaded.records.at(-1);
  if (!last) return undefined;
  const evidence =
    last.result.status === "submit_uncertain"
      ? {
          ...last.result,
          status: "unknown" as const,
          unavailableEvidence: [
            "a pre-submit receipt exists; save is never replayed",
          ],
        }
      : last.result;
  return resultFor(loaded.binding, evidence, true, last.result);
};

const existingResult = async (
  binding: SaveBinding,
  journal: SaveJournal
): Promise<DocumentSaveOnceResult | undefined> => {
  const loaded = await journal.load();
  const existing = resultFromRecords(loaded);
  if (existing) return existing;
  if (await journal.submissionExists())
    return resultFor(
      binding,
      {
        status: "unknown",
        unavailableEvidence: [
          "an interrupted submission lock exists without a complete receipt; save is not replayed",
        ],
      },
      false,
      null
    );
  return undefined;
};

const appendResult = async (
  journal: SaveJournal,
  binding: SaveBinding,
  records: SaveRecord[],
  evidence: SaveEvidence
): Promise<void> => journal.append(binding, records, evidence);

const preflightReadback = async (
  request: DocumentSaveOnceRequest,
  binding: SaveBinding,
  context: DocumentSaveOnceContext,
  ports: DocumentSaveOncePorts
): Promise<
  | {
      readonly evidence: SaveChildReadbackEvidence;
      readonly snapshot: DocumentStatusSnapshot;
    }
  | { readonly result: DocumentSaveOnceResult }
> => {
  const requestId = saveChildRequestIdFor(request, "before");
  let readback: DocumentStatusReadbackResult;
  try {
    readback = await ports.status(context, requestId, 30_000);
  } catch (error) {
    return {
      result: blocked(
        binding,
        "exact target preflight status unavailable: " +
          (error instanceof Error ? error.message : String(error))
      ),
    };
  }
  const evidence = readbackEvidence(readback);
  if (readback.status !== "read")
    return {
      result: blocked(
        binding,
        "exact target preflight status " +
          readback.status +
          ": " +
          readback.reason
      ),
    };
  const reason = preflightReason(readback.snapshot, binding);
  if (reason)
    return {
      result: blocked(binding, reason),
    };
  return { evidence, snapshot: readback.snapshot };
};

const observePublication = async (
  request: DocumentSaveOnceRequest,
  binding: SaveBinding,
  context: DocumentSaveOnceContext,
  ports: DocumentSaveOncePorts,
  initialReadback: SaveChildReadbackEvidence,
  saveChild: SaveChildEvidence
): Promise<SaveEvidence> => {
  const deadline = ports.now() + (request.timeBudgetMs ?? 30_000);
  const readbacks = [initialReadback];
  let last: SaveEvidence | undefined;
  while (ports.now() < deadline) {
    const remaining = Math.max(1, Math.ceil(deadline - ports.now()));
    let readback: DocumentStatusReadbackResult;
    try {
      readback = await ports.status(
        context,
        saveChildRequestIdFor(request, "after-" + String(readbacks.length - 1)),
        remaining
      );
    } catch (error) {
      last = {
        status: "unknown",
        accepted: true,
        changed: true,
        unavailableEvidence: [
          "document.status readback failed: " +
            (error instanceof Error ? error.message : String(error)),
        ],
      };
      break;
    }
    readbacks.push(readbackEvidence(readback));
    if (readback.status !== "read") {
      last = {
        status: "unknown",
        accepted: true,
        changed: true,
        unavailableEvidence: [
          "document.status readback " +
            readback.status +
            ": " +
            readback.reason,
        ],
      };
      break;
    }
    last = observedPublication(readback.snapshot, binding, true);
    if (last.status !== "pending" || ports.now() >= deadline) break;
    await ports.sleep(Math.min(100, Math.max(1, deadline - ports.now())));
  }
  last ??= {
    status: "accepted",
    accepted: true,
    changed: true,
    unavailableEvidence: [
      "observation budget expired before a publication status read",
    ],
  };
  if (last.status === "pending" && ports.now() >= deadline)
    last = {
      ...last,
      unavailableEvidence: [
        "publication remains pending at the bounded observation deadline",
      ],
    };
  return {
    ...last,
    childReadbacks: readbacks,
    saveChild,
  };
};

const runClaimed = async (
  request: DocumentSaveOnceRequest,
  binding: SaveBinding,
  context: DocumentSaveOnceContext,
  journal: SaveJournal,
  ports: DocumentSaveOncePorts
): Promise<DocumentSaveOnceResult> => {
  const loaded = await journal.load();
  const existing = resultFromRecords(loaded);
  if (existing) return existing;
  const records = loaded.records;
  const before = await preflightReadback(request, binding, context, ports);
  if ("result" in before) return before.result;
  const preflight = before.snapshot;
  if (preflight.modified === false) {
    const evidence: SaveEvidence = {
      status: "noop",
      accepted: false,
      changed: false,
      resultingVersion: binding.target.version,
      cloudComplete: preflight.isComplete,
      childReadbacks: [before.evidence],
    };
    try {
      await appendResult(journal, loaded.binding, records, evidence);
      return resultFor(binding, evidence);
    } catch (error) {
      return resultFor(
        binding,
        {
          ...evidence,
          status: "unknown",
          unavailableEvidence: [
            "no-op receipt publication failed: " +
              (error instanceof Error ? error.message : String(error)),
          ],
        },
        false,
        null
      );
    }
  }

  const claim: SaveEvidence = {
    status: "submit_uncertain",
    accepted: null,
    changed: true,
    baselineVersion: binding.target.version,
    childReadbacks: [before.evidence],
  };
  try {
    await appendResult(journal, loaded.binding, records, claim);
  } catch (error) {
    return resultFor(
      binding,
      {
        ...claim,
        status: "blocked",
        accepted: false,
        changed: false,
        unavailableEvidence: [
          "durable pre-submit receipt could not be published; save was not sent: " +
            (error instanceof Error ? error.message : String(error)),
        ],
      },
      false,
      null
    );
  }

  let child: SaveChildExecution;
  try {
    child = await ports.save(request, context);
  } catch (error) {
    child = {
      status: "unknown",
      accepted: null,
      changed: true,
      reason:
        "save RPC outcome is unknown: " +
        (error instanceof Error ? error.message : String(error)),
      evidence: {
        requestId: saveChildRequestIdFor(request, "mutation"),
        state: "unknown",
      },
    };
  }
  const childEvidence = child.evidence;
  let evidence: SaveEvidence;
  if (child.status === "noop") {
    evidence = {
      status: "noop",
      accepted: false,
      changed: false,
      resultingVersion: binding.target.version,
      cloudComplete: child.cloudComplete ?? null,
      childReadbacks: [before.evidence],
      saveChild: childEvidence,
    };
  } else if (child.status === "blocked") {
    evidence = {
      status: "blocked",
      accepted: false,
      changed: false,
      unavailableEvidence: [
        child.reason ?? "native pre-save guard refused the target",
      ],
      childReadbacks: [before.evidence],
      saveChild: childEvidence,
    };
  } else if (child.status === "failed" && child.accepted === false) {
    evidence = {
      status: "failed",
      accepted: false,
      changed: true,
      unavailableEvidence: [child.reason ?? "Fusion did not accept the save"],
      childReadbacks: [before.evidence],
      saveChild: childEvidence,
    };
  } else if (child.status !== "accepted" || child.accepted !== true) {
    evidence = {
      status: "unknown",
      accepted: child.accepted,
      changed: true,
      unavailableEvidence: [
        child.reason ??
          "native save result is not a known accepted/no-op/failed result",
      ],
      childReadbacks: [before.evidence],
      saveChild: childEvidence,
    };
  } else {
    const accepted: SaveEvidence = {
      status: "accepted",
      accepted: true,
      changed: true,
      baselineVersion: binding.target.version,
      childReadbacks: [before.evidence],
      saveChild: childEvidence,
    };
    try {
      await appendResult(journal, loaded.binding, records, accepted);
    } catch (error) {
      return resultFor(
        binding,
        {
          ...accepted,
          status: "unknown",
          unavailableEvidence: [
            "accepted save receipt publication failed: " +
              (error instanceof Error ? error.message : String(error)),
            "inspect the original request; no second save is authorized",
          ],
        },
        false,
        null
      );
    }
    evidence = await observePublication(
      request,
      binding,
      context,
      ports,
      before.evidence,
      childEvidence
    );
  }

  try {
    await appendResult(journal, loaded.binding, records, evidence);
  } catch (error) {
    return resultFor(
      binding,
      {
        ...evidence,
        status: "unknown",
        unavailableEvidence: [
          "save result receipt publication failed: " +
            (error instanceof Error ? error.message : String(error)),
          "inspect the original request; no second save is authorized",
        ],
      },
      false,
      null
    );
  }
  return resultFor(binding, evidence);
};

export const executeDocumentSaveOnce = async (
  input: unknown,
  inputContext: DocumentSaveOnceContext,
  ports: DocumentSaveOncePorts
): Promise<DocumentSaveOnceResult> => {
  validateDocumentSaveOnce(input);
  const request = input as DocumentSaveOnceRequest;
  const binding = saveBindingFor(request);
  const context = { ...inputContext };
  if (
    !context.doc ||
    context.docId !== request.creationId ||
    context.docFileId !== request.fileId ||
    context.projectId !== request.projectId
  )
    return blocked(
      binding,
      "document save target requires matching --doc, --doc-id, --doc-file-id and --project-id context"
    );

  let journal: SaveJournal;
  try {
    journal = await ports.openJournal(request, binding, true);
  } catch (error) {
    return blocked(
      binding,
      "save receipt directory could not be opened: " +
        (error instanceof Error ? error.message : String(error))
    );
  }
  try {
    const existing = await existingResult(binding, journal);
    if (existing) return existing;
  } catch (error) {
    return blocked(
      binding,
      "save receipt identity or journal is invalid; no replay: " +
        (error instanceof Error ? error.message : String(error))
    );
  }

  let release: null | (() => Promise<void>);
  try {
    release = await journal.acquireSubmission();
  } catch (error) {
    return resultFor(
      binding,
      {
        status: "unknown",
        unavailableEvidence: [
          "submission claim could not be acquired; no save was sent: " +
            (error instanceof Error ? error.message : String(error)),
        ],
      },
      false,
      null
    );
  }
  if (!release)
    return resultFor(
      binding,
      {
        status: "unknown",
        unavailableEvidence: [
          "another submission owns this request identity; no second save was sent",
        ],
      },
      false,
      null
    );

  let result: DocumentSaveOnceResult;
  try {
    result = await runClaimed(request, binding, context, journal, ports);
  } catch (error) {
    result = resultFor(
      binding,
      {
        status: "unknown",
        accepted: null,
        changed: true,
        unavailableEvidence: [
          "save outcome is uncertain; inspect the original request and do not resubmit: " +
            (error instanceof Error ? error.message : String(error)),
        ],
      },
      false,
      null
    );
  }
  try {
    await release();
  } catch (error) {
    result = resultFor(
      binding,
      {
        ...result,
        status: result.changed === false ? result.status : "unknown",
        unavailableEvidence: [
          ...result.unavailableEvidence,
          "submission lock cleanup failed; inspect the original request: " +
            (error instanceof Error ? error.message : String(error)),
        ],
      },
      result.replayedReceipt,
      result.receipt
    );
  }
  return result;
};
