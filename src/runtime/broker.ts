import { createHash } from "node:crypto";
import path from "node:path";
import { createBroker } from "../broker";
import { createBrokerEvidenceStore, createSnapshotStore } from "../broker/adapters/fs-store";
import * as records from "../broker/adapters/records";
import type { BrokerEvidenceStore } from "../broker/persistence";
import { decodeExecuteRequest } from "../contracts";
import { claimBrokerLifetime } from "../lifecycle";
import { listenBrokerIpc, resolveBrokerIpcEndpoint } from "../ipc";
import { prepareNativeRuntime } from "../native/runtime";
import { createPythonAdmission } from "../python";
import { bootstrapPython } from "./bootstrap";
import { createNativeExecutor } from "./native-executor";
import { createSourceFence } from "./source";
import { ensurePrivateDirectory } from "./paths";

export const startBrokerRuntime = async (options: {
  root: string;
  directory: string;
  prepareConcurrency?: number;
}) => {
  const root = path.resolve(options.root);
  const directory = path.resolve(options.directory);
  ensurePrivateDirectory(directory);
  const lifetime = claimBrokerLifetime({ dir: directory, store: records });
  let ipc: Awaited<ReturnType<typeof listenBrokerIpc>> | undefined;
  let createdBroker: Awaited<ReturnType<typeof createBroker>> | undefined;
  const drain = async () => {
    if (!createdBroker) return;
    const shutdown: unknown = Reflect.get(createdBroker.internal, "shutdown");
    if (typeof shutdown !== "function")
      throw new Error("Broker core does not implement its required shutdown port");
    await shutdown();
  };
  try {
    // Claim first: concurrent clients must not refresh shared resources under a
    // broker that has already taken its source/checker fingerprint.
    await bootstrapPython(root);
    lifetime.assertOwned();
    const admission = createPythonAdmission({ typingRoot: path.join(root, "runtime/python/typing") });
    const probe = admission.prepare("pass\n");
    (await admission.check(probe)).fence(probe.source);
    const source = createSourceFence(root);
    const assertOwner = () => { lifetime.assertOwned(); source.assert(); };
    const runtime = await prepareNativeRuntime({
      directory, owner: lifetime.owner, buildHash: source.hash,
      configHash: createHash("sha256").update(JSON.stringify({
        directory, prepareConcurrency: options.prepareConcurrency ?? 10,
      })).digest("hex"),
      assertBrokerOwner: assertOwner,
    });
    const snapshot = createSnapshotStore(directory);
    const evidence = createBrokerEvidenceStore(directory);
    const evidenceStore: BrokerEvidenceStore = {
      createRequest: (...args) => { assertOwner(); evidence.createRequest(...args); },
      readRequest: <T>(id: string) => { assertOwner(); return evidence.readRequest<T>(id); },
      createDispatch: (...args) => { assertOwner(); evidence.createDispatch(...args); },
      hasDispatch: (...args) => { assertOwner(); return evidence.hasDispatch(...args); },
      createResponse: (...args) => { assertOwner(); evidence.createResponse(...args); },
      readResponse: <T>(id: string, sequence: number) => {
        assertOwner(); return evidence.readResponse<T>(id, sequence);
      },
      createEvent: (...args) => { assertOwner(); evidence.createEvent(...args); },
      createReconciliation: (...args) => { assertOwner(); evidence.createReconciliation(...args); },
    };
    const broker = await createBroker({
      snapshotStore: {
        restore: () => { assertOwner(); return snapshot.restore(); },
        commit: (serialized) => { assertOwner(); snapshot.commit(serialized); },
      },
      evidenceStore,
      executor: createNativeExecutor({ directory, runtime, admission, assertOwner }),
      prepareConcurrency: options.prepareConcurrency ?? 10,
    });
    createdBroker = broker;
    ipc = await listenBrokerIpc(resolveBrokerIpcEndpoint(directory), async (message) => {
      assertOwner();
      switch (message.method) {
        case "submit": return broker.submit(message.clientId, decodeExecuteRequest(message.input));
        case "get": return broker.get(message.clientId, message.input.requestId);
        case "cancel": return broker.cancel(message.clientId, message.input.requestId);
        case "status": return broker.status();
        case "control": return broker.control(message.input.action, message.input.requestId);
      }
    }, { assertOwner });
    const close = async () => {
      // A missing lifecycle port is an explicit compatibility error, never a
      // reason to release ownership under still-running asynchronous callbacks.
      await drain();
      await ipc?.close();
      lifetime.release();
    };
    return Object.freeze({ broker, close, directory, endpoint: resolveBrokerIpcEndpoint(directory) });
  } catch (error) {
    await drain();
    await ipc?.close();
    lifetime.release();
    throw error;
  }
};
