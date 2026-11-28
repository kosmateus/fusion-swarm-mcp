const { createBroker } = require("../../dist/broker");
const {
  createBrokerEvidenceStore,
  createSnapshotStore,
} = require("../../dist/broker/store");

const main = async () => {
  const directory = process.argv[2];
  const executor = {
    prepare: async ({ request }) => Buffer.from(request.code, "utf8"),
    execute: async () => {
      process.stdout.write("PHYSICAL_DISPATCH\n");
      return new Promise(() => {});
    },
    recover: async () => ({ kind: "released" }),
    reconcile: async (input) => ({
      kind: "unresolved",
      jobId: input.jobId,
      requestId: input.requestId,
      attempt: input.attempt,
      attemptId: input.attemptId,
      document: input.document,
      hashes: input.hashes,
      turn: { kind: "unknown" },
    }),
  };
  const broker = await createBroker({
    snapshotStore: createSnapshotStore(directory),
    evidenceStore: createBrokerEvidenceStore(directory),
    executor,
  });
  await broker.submit("restart-owner", {
    requestId: "restart-request",
    code: "print('restart-request')",
    document: {
      name: "restart-document",
      creationId: "restart-document",
    },
  });
  setInterval(() => {}, 60_000);
};

void main();
