import { createHash } from "node:crypto";
import path from "node:path";
import { createBroker } from "../broker";
import {
  createBrokerEvidenceStore,
  createSnapshotStore,
} from "../broker/adapters/fs-store";
import * as records from "../broker/adapters/records";
import type { BrokerEvidenceStore } from "../broker/persistence";
import { decodeExecuteRequest } from "../contracts";
import {
  assertRawCadAdmissionRequest,
  createCadAdmissionContext,
} from "../cad/admission-context";
import {
  createCadApplicationRuntime,
  createCadRuntime,
  isCadApplicationMethodModule,
  isCadDocumentMethodModule,
  loadPackagedCadRegisteredMethodModules,
} from "../cad/compiler";
import { prepareApplicationDocumentsDiscovery } from "../cad/application-documents-discovery";
import { createApplicationCadAdmission } from "./application-cad-admission";
import { createCadObservationJournal } from "../cad/observed-journal";
import { createObservedCadAdmission } from "./observed-cad-admission";
import { claimBrokerLifetime } from "../lifecycle";
import { listenBrokerIpc, resolveBrokerIpcEndpoint } from "../ipc";
import { prepareNativeRuntime } from "../native/runtime";
import { discoverNormalNativeRuntime } from "../native/normal-native-runtime";
import { createPythonAdmission } from "../python";
import { bootstrapPython } from "./bootstrap";
import { createNativeExecutor } from "./native-executor";
import type { SourceFence } from "./source";
import { ensurePrivateDirectory } from "./paths";
import { prepareQueueNamespace } from "./queue-namespace";
import { monitorPhysicalTurn } from "./physical-monitor";

export const startBrokerRuntime = async (options: {
  root: string;
  directory: string;
  source: SourceFence;
  prepareConcurrency?: number;
  startPaused?: boolean;
}) => {
  const root = path.resolve(options.root);
  const source = options.source;
  if (source.root !== root)
    throw new Error("Executable build pin belongs to another root");
  source.assert();
  const directory = path.resolve(options.directory);
  ensurePrivateDirectory(directory);
  const lifetime = claimBrokerLifetime({ dir: directory, store: records });
  let physicalLifetime: ReturnType<typeof claimBrokerLifetime> | undefined;
  let ipc: Awaited<ReturnType<typeof listenBrokerIpc>> | undefined;
  let createdBroker: Awaited<ReturnType<typeof createBroker>> | undefined;
  let monitor: ReturnType<typeof monitorPhysicalTurn> | undefined;
  const drain = async () => {
    if (!createdBroker) return;
    await createdBroker.internal.shutdown();
  };
  try {
    const profile = await discoverNormalNativeRuntime(directory);
    if (!profile)
      throw new Error("The supported Fusion ADDIN runtime is unavailable");
    // Native authority is global to Fusion, not a second producer per logical
    // queue. Retain its observed namespace instead of bypassing it with a store.
    const physicalDirectory = profile.ownerQueueDirectory ?? directory;
    if (physicalDirectory !== directory)
      physicalLifetime = claimBrokerLifetime({
        dir: physicalDirectory,
        store: records,
      });
    const physicalOwner = physicalLifetime ?? lifetime;
    const namespace = prepareQueueNamespace({
      physicalDirectory,
      directory,
      existingPhysicalOwner: profile.ownerQueueDirectory !== undefined,
      assertOwned: () => {
        lifetime.assertOwned();
        physicalOwner.assertOwned();
      },
    });
    // Claim first: concurrent clients must not refresh shared resources under a
    // broker that has already taken its source/checker fingerprint.
    await bootstrapPython(root);
    lifetime.assertOwned();
    physicalOwner.assertOwned();
    const admission = createPythonAdmission({
      typingRoot: path.join(root, "runtime/python/typing"),
    });
    const probe = admission.prepare("pass\n");
    (await admission.check(probe)).fence(probe.source);
    source.assert();
    const assertOwner = () => {
      lifetime.assertOwned();
      physicalOwner.assertOwned();
      source.assert();
    };
    const runtime = await prepareNativeRuntime(
      {
        directory: physicalDirectory,
        owner: physicalOwner.owner,
        buildHash: source.hash,
        configHash: createHash("sha256")
          .update(
            JSON.stringify({
              directory,
              physicalDirectory,
              prepareConcurrency: options.prepareConcurrency ?? 10,
            })
          )
          .digest("hex"),
        assertBrokerOwner: assertOwner,
      },
      { discover: async () => profile }
    );
    const snapshot = createSnapshotStore(directory);
    const evidence = createBrokerEvidenceStore(directory);
    const evidenceStore: BrokerEvidenceStore = {
      createRequest: (...args) => {
        assertOwner();
        evidence.createRequest(...args);
      },
      readRequest: <T>(id: string) => {
        assertOwner();
        return evidence.readRequest<T>(id);
      },
      createApplicationOperationRequest: (...args) => {
        assertOwner();
        evidence.createApplicationOperationRequest(...args);
      },
      readApplicationOperationRequest: <T>(id: string) => {
        assertOwner();
        return evidence.readApplicationOperationRequest<T>(id);
      },
      createDispatch: (...args) => {
        assertOwner();
        evidence.createDispatch(...args);
      },
      hasDispatch: (...args) => {
        assertOwner();
        return evidence.hasDispatch(...args);
      },
      createResponse: (...args) => {
        assertOwner();
        evidence.createResponse(...args);
      },
      readResponse: <T>(id: string, sequence: number) => {
        assertOwner();
        return evidence.readResponse<T>(id, sequence);
      },
      createEvent: (...args) => {
        assertOwner();
        evidence.createEvent(...args);
      },
      createReconciliation: (...args) => {
        assertOwner();
        evidence.createReconciliation(...args);
      },
      listReconciliations: (...args) => {
        assertOwner();
        return evidence.listReconciliations(...args);
      },
    };
    const registeredMethodModules = loadPackagedCadRegisteredMethodModules();
    const registeredOperations = new Set<string>();
    for (const method of registeredMethodModules) {
      if (registeredOperations.has(method.operation))
        throw new Error(`Duplicate CAD operation: ${method.operation}`);
      registeredOperations.add(method.operation);
    }
    const methodModules = registeredMethodModules.filter(
      isCadDocumentMethodModule
    );
    const cad = createCadRuntime({
      sourceRoot: root,
      methods: methodModules,
      detachTypeCheckSources: true,
    });
    const cadAdmission = createCadAdmissionContext({
      buildId: source.hash,
      journal: createCadObservationJournal(
        path.join(directory, "cad-admission-context")
      ),
      compile: cad.prepare,
      assertOwner,
      broker: {
        submit: async (clientId, request) => {
          if (!createdBroker) throw new Error("CAD broker is not ready");
          return createdBroker.submit(clientId, request);
        },
      },
    });
    const applicationMethodModules = registeredMethodModules.filter(
      isCadApplicationMethodModule
    );
    const applicationMethodOperations = new Set(
      applicationMethodModules.map((method) => method.operation)
    );
    const applicationCad = createCadApplicationRuntime({
      sourceRoot: root,
      methods: applicationMethodModules,
      detachTypeCheckSources: true,
    });
    const applicationCadAdmission = createApplicationCadAdmission({
      buildId: source.hash,
      runtime: applicationCad,
      broker: {
        submitApplication: async (clientId, request) => {
          assertOwner();
          if (!createdBroker) throw new Error("CAD broker is not ready");
          const job = await createdBroker.submitApplication(clientId, request);
          assertOwner();
          return job;
        },
      },
      assertOwner,
    });
    const observedCad = createObservedCadAdmission({
      sourceRoot: root,
      buildId: source.hash,
      methods: methodModules,
      journal: createCadObservationJournal(
        path.join(directory, "cad-observed-continuation")
      ),
      broker: {
        submit: async (clientId, request) => {
          assertOwner();
          if (!createdBroker) throw new Error("CAD broker is not ready");
          const job = await createdBroker.submit(clientId, request);
          assertOwner();
          return job;
        },
        get: async (clientId, requestId) => {
          assertOwner();
          if (!createdBroker) throw new Error("CAD broker is not ready");
          const job = await createdBroker.get(clientId, requestId);
          assertOwner();
          return job;
        },
        cancel: async (clientId, requestId) => {
          assertOwner();
          if (!createdBroker) throw new Error("CAD broker is not ready");
          const job = await createdBroker.cancel(clientId, requestId);
          assertOwner();
          return job;
        },
      },
      fallback: (clientId, input) => {
        if (!registeredOperations.has(input.operation))
          throw Object.assign(
            new Error(`Unknown CAD operation: ${input.operation}`),
            { code: "UNKNOWN_CAD_OPERATION" }
          );
        if (applicationMethodOperations.has(input.operation)) {
          if (input.document !== undefined)
            throw Object.assign(
              new Error(
                "Application-target CAD operations cannot include a document pin"
              ),
              { code: "INVALID_APPLICATION_TARGET" }
            );
          return applicationCadAdmission.submitOperation(clientId, input);
        }
        const document = input.document;
        if (!document)
          throw Object.assign(
            new Error("Document-target CAD operations require a document pin"),
            { code: "DOCUMENT_PIN_REQUIRED" }
          );
        return cadAdmission.submit(clientId, {
          ...input,
          document,
        });
      },
      assertOwner,
    });
    const executor = createNativeExecutor({
      directory,
      runtime,
      admission,
      assertOwner,
      brokerNonce: physicalOwner.owner.nonce,
      prepareApplicationDocumentsDiscovery,
      resolveAdmissionContext: async (input) =>
        (await cadAdmission.resolve(input)) ??
        observedCad.resolveAdmissionContext(input),
    });
    const broker = await createBroker({
      snapshotStore: {
        restore: () => {
          assertOwner();
          return snapshot.restore();
        },
        commit: (serialized) => {
          assertOwner();
          snapshot.commit(serialized);
        },
      },
      evidenceStore,
      executor,
      applicationDocumentsDiscovery: {
        execute: executor.discoverOpenDocuments,
      },
      applicationOperation: executor.applicationOperation,
      prepareConcurrency: options.prepareConcurrency ?? 10,
      startPaused: options.startPaused ?? false,
    });
    createdBroker = broker;
    monitor = monitorPhysicalTurn({
      pending: executor.needsPhysicalRefresh,
      refresh: () => broker.internal.refreshPhysicalTurn(),
    });
    namespace.ready((await broker.status()).instanceId);
    ipc = await listenBrokerIpc(
      resolveBrokerIpcEndpoint(directory),
      async (message) => {
        assertOwner();
        switch (message.method) {
          case "cad-submit":
            return observedCad.submitOperation(message.clientId, message.input);
          case "submit": {
            const request = decodeExecuteRequest(message.input);
            assertRawCadAdmissionRequest(request);
            return broker.submit(message.clientId, request);
          }
          case "discover-open-documents":
            return broker.discoverOpenDocuments(
              message.clientId,
              message.input.requestId
            );
          case "get":
            return observedCad.get(message.clientId, message.input.requestId);
          case "cancel":
            return observedCad.cancel(
              message.clientId,
              message.input.requestId
            );
          case "status":
            return broker.status();
          case "control":
            return broker.control(
              message.input.action,
              message.input.requestId
            );
        }
      },
      { assertOwner }
    );
    const close = async () => {
      // A missing lifecycle port is an explicit compatibility error, never a
      // reason to release ownership under still-running asynchronous callbacks.
      await Promise.all([drain(), monitor?.close()]);
      await ipc?.close();
      physicalLifetime?.release();
      lifetime.release();
    };
    return Object.freeze({
      broker,
      close,
      directory,
      endpoint: resolveBrokerIpcEndpoint(directory),
    });
  } catch (error) {
    await Promise.all([drain(), monitor?.close()]);
    await ipc?.close();
    physicalLifetime?.release();
    lifetime.release();
    throw error;
  }
};
