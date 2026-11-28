const { createBroker } = require("../../dist/broker");
const {
  createBrokerEvidenceStore,
  createSnapshotStore,
} = require("../../dist/broker/store");

const main = async () => {
  const directory = process.argv[2];
  const executor = {
    async prepare({ request }) {
      return Buffer.from(request.code, "utf8");
    },
    async execute() {
      process.stdout.write("PHYSICAL_DISPATCH\n");
      return new Promise(() => {});
    },
    async recover() {
      return { kind: "released" };
    },
    async reconcile(input) {
      return {
        kind: "unresolved",
        jobId: input.jobId,
        requestId: input.requestId,
        attempt: input.attempt,
        attemptId: input.attemptId,
        document: input.document,
        hashes: input.hashes,
        turn: { kind: "unknown" },
      };
    },
  };
  const broker = await createBroker({
    snapshotStore: createSnapshotStore(directory),
    evidenceStore: createBrokerEvidenceStore(directory),
    executor,
  });
  await broker.submit(
    "restart-owner",
    {
      requestId: "restart-request",
      code: "print('restart-request')",
      document: {
        name: "restart-document",
        creationId: "restart-document",
      },
    },
  );
  setInterval(() => {}, 60_000);
};

void main();
