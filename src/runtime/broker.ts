import { createHash } from "node:crypto";
import path from "node:path";
import { createBroker } from "../broker";
import {
  createBrokerEvidenceStore,
  createSnapshotStore,
} from "../broker/adapters/fs-store";
import * as records from "../broker/adapters/records";
import type { BrokerEvidenceStore } from "../broker/persistence";
import { decodeExecuteRequest, type BrokerPort } from "../contracts";
import {
  assertRawCadAdmissionRequest,
  createCadAdmissionContext,
} from "../cad/admission-context";
import {
  createCadRuntime,
  loadPackagedCadMethodModules,
} from "../cad/compiler";
import { createCadObservationJournal } from "../cad/observed-journal";
import { createCadObservedAdmission } from "../cad/observed-admission";
import { createCadObservedBuildFence } from "../cad/observed-build";
import {
  cadObservedMaterialPropertiesOperation,
  createCadObservedMaterialPropertiesPlanner,
} from "../cad/observed-material-properties";
import {
  cadObservedMeasureVolumeOperation,
  createCadMeasureVolumeObservedPlanner,
} from "../cad/measure-volume";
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
    const cad = createCadRuntime({
      sourceRoot: root,
      methods: loadPackagedCadMethodModules(),
      detachTypeCheckSources: true,
    });
    const cadContexts = createCadObservationJournal(
      path.join(directory, "cad-admission-context")
    );
    const observedBuild = createCadObservedBuildFence(source.hash);
    const cadBroker: Pick<BrokerPort, "submit" | "get"> = {
      submit: async (clientId, request) => {
        if (!createdBroker) throw new Error("CAD broker is not ready");
        return createdBroker.submit(clientId, request);
      },
      get: async (clientId, requestId) => {
        if (!createdBroker) throw new Error("CAD broker is not ready");
        return createdBroker.get(clientId, requestId);
      },
    };
    const cadAdmission = createCadAdmissionContext({
      buildId: source.hash,
      journal: cadContexts,
      compile: cad.prepare,
      assertOwner,
      broker: cadBroker,
    });
    const observedAdmission = createCadObservedAdmission({
      buildId: source.hash,
      journal: createCadObservationJournal(
        path.join(directory, "cad-observations")
      ),
      contexts: cadContexts,
      broker: cadBroker,
      planners: new Map([
        [
          cadObservedMaterialPropertiesOperation,
          createCadObservedMaterialPropertiesPlanner({
            sourceRoot: root,
            build: observedBuild,
          }),
        ],
        [
          cadObservedMeasureVolumeOperation,
          createCadMeasureVolumeObservedPlanner({
            sourceRoot: root,
            build: observedBuild,
          }),
        ],
      ]),
      assertOwner,
    });
    const executor = createNativeExecutor({
      directory,
      runtime,
      admission,
      assertOwner,
      resolveAdmissionContext: cadAdmission.resolve,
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
      prepareConcurrency: options.prepareConcurrency ?? 10,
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
            return cadAdmission.submit(message.clientId, message.input);
          case "cad-advance":
            return observedAdmission.advance(message.clientId, message.input);
          case "submit": {
            const request = decodeExecuteRequest(message.input);
            assertRawCadAdmissionRequest(request);
            return broker.submit(message.clientId, request);
          }
          case "get":
            return broker.get(message.clientId, message.input.requestId);
          case "cancel":
            return broker.cancel(message.clientId, message.input.requestId);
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
