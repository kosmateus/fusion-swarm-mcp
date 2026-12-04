import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type {
  BrokerPort,
  BrokerSnapshot,
  ExecuteRequest,
  JobView,
  OperationRequest,
} from "../src/contracts";
import { decodeExecuteRequest, hostOperationRequestId } from "../src/contracts";
import {
  cadObservedAdmissionContextKey,
  cadObservedChildRequestId,
} from "../src/cad/observed-advance";
import { createCadObservationJournal } from "../src/cad/observed-journal";
import { loadPackagedCadMethodModules } from "../src/cad/compiler";
import { createBrokerIpcClient } from "../src/ipc/client";
import { listenBrokerIpc } from "../src/ipc/server";
import { createObservedCadAdmission } from "../src/runtime/observed-cad-admission";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const hash = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

const operation: OperationRequest = {
  requestId: "entity-list-public-root",
  operation: "entity.list",
  data: { kind: "body", component: { name: "Part" } },
  document: {
    name: "Owned entity-list document",
    creationId: "owned-entity-list",
  },
};
const entityListMethod = loadPackagedCadMethodModules().find(
  (method) => method.operation === "entity.list"
);
assert.ok(
  entityListMethod,
  "the packaged CAD method catalog must expose entity.list"
);

class FakeBroker implements BrokerPort {
  readonly preparationAttempts: ExecuteRequest[] = [];
  readonly requests: {
    readonly clientId: string;
    readonly request: ExecuteRequest;
  }[] = [];
  readonly jobs = new Map<string, JobView>();
  loseNextSubmitReply = false;

  constructor(
    private readonly admit: (request: ExecuteRequest) => Promise<void>
  ) {}

  private key = (clientId: string, requestId: string): string =>
    JSON.stringify([clientId, requestId]);

  async submit(clientId: string, supplied: ExecuteRequest): Promise<JobView> {
    // The real broker decodes before resolving the private admission context.
    const request = decodeExecuteRequest(supplied);
    this.preparationAttempts.push(request);
    await this.admit(request);
    this.requests.push({ clientId, request });
    const job: JobView = {
      id: `job-${this.requests.length}`,
      requestId: request.requestId,
      state: "queued",
      sourceHash: hash(request.code),
    };
    this.jobs.set(this.key(clientId, request.requestId), job);
    if (this.loseNextSubmitReply) {
      this.loseNextSubmitReply = false;
      throw new Error("Submit reply lost after acceptance");
    }
    return job;
  }

  async get(clientId: string, requestId: string): Promise<JobView> {
    const job = this.jobs.get(this.key(clientId, requestId));
    if (!job)
      throw Object.assign(new Error("NOT_FOUND"), { code: "NOT_FOUND" });
    return job;
  }

  async cancel(clientId: string, requestId: string): Promise<JobView> {
    const job = await this.get(clientId, requestId);
    const cancelled = { ...job, state: "cancelled" as const };
    this.jobs.set(this.key(clientId, requestId), cancelled);
    return cancelled;
  }

  async status(): Promise<BrokerSnapshot> {
    return {
      instanceId: "entity-list-test",
      generation: 1,
      paused: false,
      active: null,
      unresolved: 0,
    };
  }

  async control(): Promise<BrokerSnapshot> {
    return this.status();
  }

  setSucceeded(
    clientId: string,
    requestId: string,
    result: NonNullable<JobView["result"]>
  ): void {
    const key = this.key(clientId, requestId);
    const job = this.jobs.get(key);
    assert.ok(job);
    this.jobs.set(key, { ...job, state: "succeeded", result });
  }
}

const createFixture = async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "entity-list-"));
  const admission = createPythonAdmission({
    typingRoot: path.join(process.cwd(), "runtime/python/typing"),
    pythonExecutable: process.env["FMCAD_PYTHON"] ?? "python3",
  });
  const admissionEvidence: {
    readonly typeCheckPrelude?: string;
    readonly nativeCode: string;
    readonly admissionCode: string;
  }[] = [];
  const broker = new FakeBroker(async (request) => {
    const context = await observedAdmission.resolveAdmissionContext({
      jobId: "entity-list-admission-test",
      request,
      hashes: {
        inputHash: hash(JSON.stringify(request)),
        sourceHash: hash(request.code),
      },
    });
    const native = preparePinnedPython(
      request.code,
      request.document,
      request.resultMode,
      request.activateDocument,
      request.documentBinding,
      [],
      context?.typeCheckPrelude
    );
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
    admissionEvidence.push({
      ...(context?.typeCheckPrelude === undefined
        ? {}
        : { typeCheckPrelude: context.typeCheckPrelude }),
      nativeCode: native.code,
      admissionCode: native.admissionCode,
    });
  });
  const createObserved = () =>
    createObservedCadAdmission({
      sourceRoot: process.cwd(),
      buildId: hash("entity-list-public-build"),
      methods: [entityListMethod],
      journal: createCadObservationJournal(path.join(directory, "journal")),
      broker,
      fallback: async () =>
        assert.fail("entity.list must use observed admission"),
      assertOwner: () => {},
    });
  const observedAdmission = createObserved();
  const endpoint = path.join(directory, "broker.sock");
  const server = await listenBrokerIpc(
    endpoint,
    async (message) => {
      switch (message.method) {
        case "cad-submit":
          return observedAdmission.submitOperation(
            message.clientId,
            message.input
          );
        case "get":
          return observedAdmission.get(
            message.clientId,
            message.input.requestId
          );
        case "cancel":
          return observedAdmission.cancel(
            message.clientId,
            message.input.requestId
          );
        case "submit":
          return assert.fail("Source-free client attempted raw submit");
        case "status":
          return broker.status();
        case "control":
          return broker.control();
        default:
          return assert.fail(`Unexpected IPC method: ${message.method}`);
      }
    },
    { assertOwner: () => {} }
  );
  const client = createBrokerIpcClient(endpoint);
  return {
    broker,
    client,
    admissionEvidence,
    observed: observedAdmission,
    reopenObserved: createObserved,
    readAdmissionContext: (requestId: string) =>
      createCadObservationJournal(path.join(directory, "journal")).read(
        cadObservedAdmissionContextKey(requestId)
      ),
    close: async () => {
      await server.close();
      fs.rmSync(directory, { recursive: true });
    },
  };
};

test("observed typing context hashes the broker-decoded request, not JSON insertion order", async () => {
  const f = await createFixture();
  try {
    let submitError: unknown;
    try {
      await f.client.submitOperation("normalized-request-client", {
        ...operation,
        data: { kind: "component" },
      });
    } catch (error) {
      submitError = error;
    }
    const request = f.broker.preparationAttempts[0];
    assert.ok(request);
    const stored = await f.readAdmissionContext(request.requestId);
    assert.equal(typeof stored, "string");
    assert.ok(typeof stored === "string");
    const context: { readonly inputHash: string } = JSON.parse(stored);
    assert.equal(
      context.inputHash,
      hash(JSON.stringify(decodeExecuteRequest(request))),
      "private context must bind the exact normalized input consumed by admission"
    );
    assert.equal(submitError, undefined);
  } finally {
    await f.close();
  }
});

test("public entity.list observes aliases and routes query scopes through strict admission", async () => {
  const f = await createFixture();
  const { broker, client } = f;
  try {
    const clientId = "entity-list-client";
    const rootId = hostOperationRequestId(clientId, operation.requestId);
    const submitted = await client.submitOperation(clientId, operation);
    assert.equal(submitted.requestId, rootId);
    assert.equal(submitted.state, "queued");
    assert.equal(broker.requests.length, 1);
    const observation = broker.requests[0]!.request;
    assert.equal(
      observation.requestId,
      cadObservedChildRequestId({ clientId, requestId: rootId }, 0)
    );
    assert.deepEqual(observation.document, operation.document);
    assert.match(observation.code, /_cad_alias_snapshot\(ctx\.root, "Part"\)/);
    assert.doesNotMatch(observation.code, /_cad_entity_candidate_bodies\(/);

    broker.setSucceeded(clientId, observation.requestId, {
      stdout: JSON.stringify({
        version: 1,
        document: {
          name: operation.document.name,
          creationId: operation.document.creationId,
        },
        aliases: { Part: null },
      }),
      stderr: "",
      returnValue: null,
    });

    const advanced = await client.get(clientId, rootId);
    assert.equal(advanced.requestId, rootId);
    assert.equal(advanced.state, "queued");
    assert.equal(broker.requests.length, 2);
    const execution = broker.requests[1]!.request;
    assert.equal(
      execution.requestId,
      cadObservedChildRequestId({ clientId, requestId: rootId }, 1)
    );
    assert.match(execution.code, /_cad_entity_candidate_bodies\(component\)/);
    assert.match(
      execution.code,
      /def _cad_entity_list_root_body_description\(/
    );
    const aliasGuard = '_cad_alias_assert_absent(ctx.root, "Part")';
    assert.equal(execution.code.split(aliasGuard).length - 1, 2);

    broker.setSucceeded(clientId, execution.requestId, {
      stdout: JSON.stringify({ entities: [] }),
      stderr: "",
      returnValue: null,
    });
    assert.equal((await client.get(clientId, rootId)).state, "succeeded");

    const queryOperation: OperationRequest = {
      ...operation,
      requestId: "entity-list-query-public-root",
      data: {
        kind: "body",
        component: {
          query: {
            kind: "component",
            filters: {
              name: "Part",
              bbox: {
                min: ["0 cm", "0 cm", "0 cm"],
                max: ["1 cm", "1 cm", "1 cm"],
              },
            },
          },
        },
      },
    };
    const queryRootId = hostOperationRequestId(
      clientId,
      queryOperation.requestId
    );
    const querySubmitted = await client.submitOperation(
      clientId,
      queryOperation
    );
    assert.equal(querySubmitted.requestId, queryRootId);
    assert.equal(querySubmitted.state, "queued");
    assert.equal(broker.requests.length, 3);
    const queryExecution = broker.requests[2]!.request;
    assert.equal(
      queryExecution.requestId,
      cadObservedChildRequestId({ clientId, requestId: queryRootId }, 0)
    );
    assert.match(queryExecution.code, /def _cad_entity_list_query_for_scope\(/);
    assert.match(
      queryExecution.code,
      /Reference query changed after scope planning/
    );
    assert.doesNotMatch(
      queryExecution.code,
      /def _cad_basic_reference_resolver\(/
    );
    broker.setSucceeded(clientId, queryExecution.requestId, {
      stdout: JSON.stringify({ entities: [] }),
      stderr: "",
      returnValue: null,
    });
    assert.equal((await client.get(clientId, queryRootId)).state, "succeeded");

    const queryAliasOperation: OperationRequest = {
      ...operation,
      requestId: "entity-list-query-alias-public-root",
      data: {
        kind: "body",
        component: {
          query: {
            kind: "component",
            filters: {
              adjacency: {
                kind: "body",
                refs: ["BodyAlias"],
              },
            },
          },
        },
      },
    };
    const queryAliasRootId = hostOperationRequestId(
      clientId,
      queryAliasOperation.requestId
    );
    const queryAliasSubmitted = await client.submitOperation(
      clientId,
      queryAliasOperation
    );
    assert.equal(queryAliasSubmitted.requestId, queryAliasRootId);
    assert.equal(queryAliasSubmitted.state, "queued");
    assert.equal(broker.requests.length, 4);
    const queryAliasObservation = broker.requests[3]!.request;
    assert.match(
      queryAliasObservation.code,
      /_cad_alias_snapshot\(ctx\.root, "BodyAlias"\)/
    );
    const rawAlias = JSON.stringify({
      query: {
        kind: "body",
        filters: { name: "Body" },
      },
    });
    broker.setSucceeded(clientId, queryAliasObservation.requestId, {
      stdout: JSON.stringify({
        version: 1,
        document: {
          name: operation.document.name,
          creationId: operation.document.creationId,
        },
        aliases: { BodyAlias: rawAlias },
      }),
      stderr: "",
      returnValue: null,
    });
    const queryAliasAdvanced = await client.get(clientId, queryAliasRootId);
    assert.equal(queryAliasAdvanced.requestId, queryAliasRootId);
    assert.equal(queryAliasAdvanced.state, "queued");
    assert.equal(broker.requests.length, 5);
    const queryAliasExecution = broker.requests[4]!.request;
    assert.match(
      queryAliasExecution.code,
      /def _cad_entity_list_query_for_scope\(/
    );
    const currentGuardPrefix = `_cad_alias_assert_current(ctx.root, "BodyAlias", ${JSON.stringify(rawAlias)})`;
    assert.equal(
      queryAliasExecution.code.split(currentGuardPrefix).length - 1,
      2
    );
    broker.setSucceeded(clientId, queryAliasExecution.requestId, {
      stdout: JSON.stringify({ entities: [] }),
      stderr: "",
      returnValue: null,
    });
    assert.equal(
      (await client.get(clientId, queryAliasRootId)).state,
      "succeeded"
    );
  } finally {
    await f.close();
  }
});

test("public entity.list keeps occurrence Protocol declarations in durable private admission context", async () => {
  const f = await createFixture();
  try {
    const clientId = "entity-list-occurrence-client";
    const occurrenceOperation: OperationRequest = {
      ...operation,
      requestId: "entity-list-occurrence-public-root",
      data: { kind: "occurrence" },
    };
    const rootId = hostOperationRequestId(
      clientId,
      occurrenceOperation.requestId
    );
    const submitted = await f.client.submitOperation(
      clientId,
      occurrenceOperation
    );
    assert.equal(submitted.requestId, rootId);
    assert.equal(f.broker.requests.length, 1);
    const child = f.broker.requests[0]!.request;
    const checked = f.admissionEvidence[0];
    assert.ok(checked?.typeCheckPrelude);
    assert.match(
      checked.typeCheckPrelude,
      /class _CadOccurrenceDescriptionInput/
    );
    assert.match(checked.typeCheckPrelude, /from typing import Protocol/);
    assert.match(checked.admissionCode, /class _CadOccurrenceDescriptionInput/);
    for (const payload of [child.code, checked.nativeCode]) {
      assert.doesNotMatch(
        payload,
        /class _CadOccurrenceDescriptionInput|from typing import Protocol/
      );
    }
    assert.equal(Object.hasOwn(child, "typeCheckPrelude"), false);

    const restartedContext = await f.reopenObserved().resolveAdmissionContext({
      jobId: "entity-list-admission-restart-test",
      request: child,
      hashes: {
        inputHash: hash(JSON.stringify(child)),
        sourceHash: hash(child.code),
      },
    });
    assert.equal(restartedContext?.typeCheckPrelude, checked.typeCheckPrelude);
    for (const changedChild of [
      { ...child, code: `${child.code}\n# changed` },
      { ...child, resultMode: "capture" as const },
      { ...child, timeoutMs: 1_000 },
      { ...child, document: { ...child.document, name: "Another document" } },
    ]) {
      const request = decodeExecuteRequest(changedChild);
      await assert.rejects(
        () =>
          f.reopenObserved().resolveAdmissionContext({
            jobId: "entity-list-admission-tamper-test",
            request,
            hashes: {
              inputHash: hash(JSON.stringify(request)),
              sourceHash: hash(request.code),
            },
          }),
        { code: "CAD_OBSERVATION_CONFLICT" }
      );
    }
  } finally {
    await f.close();
  }
});

test("public entity.list preserves UNKNOWN without replaying an accepted child", async () => {
  const f = await createFixture();
  const { broker, client } = f;
  try {
    const clientId = "entity-list-unknown-client";
    const rootId = hostOperationRequestId(clientId, operation.requestId);
    broker.loseNextSubmitReply = true;

    const submitted = await client.submitOperation(clientId, operation);
    assert.equal(submitted.requestId, rootId);
    assert.equal(submitted.state, "needs_reconciliation");
    assert.equal(broker.requests.length, 1);
    const childId = broker.requests[0]!.request.requestId;
    assert.equal(
      childId,
      cadObservedChildRequestId({ clientId, requestId: rootId }, 0)
    );

    assert.equal(
      (await client.submitOperation(clientId, operation)).state,
      "needs_reconciliation"
    );
    assert.equal(
      (await client.get(clientId, rootId)).state,
      "needs_reconciliation"
    );
    assert.equal(broker.requests.length, 1);
  } finally {
    await f.close();
  }
});

test("public entity.list cancellation targets the current observation child", async () => {
  const f = await createFixture();
  const { broker, client } = f;
  try {
    const clientId = "entity-list-cancel-client";
    const rootId = hostOperationRequestId(clientId, operation.requestId);
    await client.submitOperation(clientId, operation);
    assert.equal(broker.requests.length, 1);
    const observation = broker.requests[0]!.request;

    const cancelled = await client.cancel(clientId, rootId);
    assert.equal(cancelled.requestId, rootId);
    assert.equal(cancelled.state, "cancelled");
    assert.equal(cancelled.sourceHash, hash(observation.code));
    assert.equal(broker.requests.length, 1);
    assert.equal((await client.get(clientId, rootId)).state, "cancelled");
  } finally {
    await f.close();
  }
});
