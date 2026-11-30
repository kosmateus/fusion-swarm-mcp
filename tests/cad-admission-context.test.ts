import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import os from "node:os";
import * as path from "node:path";
import test from "node:test";
import type { ExecuteRequest, JobView } from "../src/contracts";
import { decodeExecuteRequest, decodeOperationRequest } from "../src/contracts";
import {
  assertRawCadAdmissionRequest,
  createCadAdmissionContext,
} from "../src/cad/admission-context";
import { createCadObservationJournal } from "../src/cad/observed-journal";

const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const input = {
  operation: "fixture.checked",
  requestId: "caller-root",
  data: {},
  document: { name: "Owned", creationId: "owned" },
};
const raw = decodeExecuteRequest({
  requestId: "raw",
  document: input.document,
  code: "print('raw')",
});
const fixture = () => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "cad-admission-context-")
  );
  const requests: ExecuteRequest[] = [];
  const options = {
    buildId: hash("frozen-build"),
    journal: createCadObservationJournal(directory),
    broker: {
      submit: async (
        _client: string,
        request: ExecuteRequest
      ): Promise<JobView> => {
        requests.push(request);
        return {
          id: "job",
          requestId: request.requestId,
          state: "queued",
          sourceHash: hash(request.code),
        };
      },
    },
    compile: () => ({
      request: decodeExecuteRequest({
        requestId: input.requestId,
        code: "print('compiled by server')",
        document: input.document,
      }),
      typeCheckPrelude: "class InternalTyping: pass\n",
    }),
    assertOwner: () => {},
  };
  return {
    options,
    requests,
    directory,
    cleanup: () => fs.rmSync(directory, { recursive: true }),
  };
};
const prepareInput = (request: ExecuteRequest) => ({
  request,
  hashes: {
    inputHash: hash(JSON.stringify(request)),
    sourceHash: hash(request.code),
  },
});

test("only the host compiler produces durable context, never the public request", async () => {
  const f = fixture();
  try {
    const authority = createCadAdmissionContext(f.options);
    await authority.submit("client", input);
    const request = f.requests[0]!;
    assert.match(request.requestId, /^cad-checked:[a-f0-9]{64}$/);
    assert.equal(Object.hasOwn(request, "typeCheckPrelude"), false);
    assert.equal(request.code, "print('compiled by server')");
    const context = await authority.resolve(prepareInput(request));
    assert.equal(
      context?.typeCheckPrelude,
      f.options.compile().typeCheckPrelude
    );
    assert.equal(context?.contextHash, hash(context!.typeCheckPrelude!));
    assert.equal(context?.sourceHash, hash(request.code));
    assert.equal(
      context?.operationInputHash,
      hash(JSON.stringify(decodeOperationRequest(input)))
    );
    assert.throws(() => assertRawCadAdmissionRequest(request), /mismatch/);
    assert.doesNotThrow(() => assertRawCadAdmissionRequest(raw));
    assert.equal(await authority.resolve(prepareInput(raw)), undefined);
    assert.throws(() =>
      decodeExecuteRequest({ ...raw, typeCheckPrelude: "client supplied" })
    );
  } finally {
    f.cleanup();
  }
});

test("restart preserves the exact context and rejects build or byte changes", async () => {
  const f = fixture();
  try {
    await createCadAdmissionContext(f.options).submit("client", input);
    const request = f.requests[0]!;
    const restarted = createCadAdmissionContext({
      ...f.options,
      journal: createCadObservationJournal(f.directory),
    });
    const context = await restarted.resolve(prepareInput(request));
    assert.equal(
      context?.contextHash,
      hash(f.options.compile().typeCheckPrelude)
    );
    await assert.rejects(
      createCadAdmissionContext({
        ...f.options,
        buildId: hash("replacement-build"),
      }).resolve(prepareInput(request)),
      /mismatch/
    );
    for (const replacement of [
      { ...request, code: "print('untrusted replacement')" },
      { ...request, document: { name: "Other", creationId: "other" } },
    ])
      await assert.rejects(
        restarted.resolve(prepareInput(replacement)),
        /mismatch/
      );
    await assert.rejects(
      restarted.resolve({
        request,
        hashes: {
          ...prepareInput(request).hashes,
          inputHash: hash("different"),
        },
      }),
      /mismatch/
    );
  } finally {
    f.cleanup();
  }
});

test("missing or corrupted trusted intent fails closed, without raw fallback", async () => {
  const f = fixture();
  try {
    const authority = createCadAdmissionContext(f.options);
    await authority.submit("client", input);
    const request = f.requests[0]!;
    const filename = path.join(f.directory, `${hash(request.requestId)}.json`);
    const original = fs.readFileSync(filename, "utf8");
    const record = JSON.parse(original);
    record.value.typeCheckPrelude = "class AlteredTyping: pass\n";
    fs.writeFileSync(filename, JSON.stringify(record));
    await assert.rejects(authority.resolve(prepareInput(request)), /mismatch/);
    fs.unlinkSync(filename);
    await assert.rejects(authority.resolve(prepareInput(request)), /mismatch/);
    assert.equal(f.requests.length, 1);
  } finally {
    f.cleanup();
  }
});

test("an interrupted registration or conflicting context never submits", async () => {
  const f = fixture();
  try {
    const authority = createCadAdmissionContext(f.options);
    await authority.submit("client", input);
    await assert.rejects(
      authority.submit("client", { ...input, data: { different: true } }),
      /mismatch/
    );
    assert.equal(
      f.requests.length,
      1,
      "Public input is immutable even if code is identical"
    );
    const changed = createCadAdmissionContext({
      ...f.options,
      compile: () => ({
        ...f.options.compile(),
        typeCheckPrelude: "class ConflictingTyping: pass\n",
      }),
    });
    await assert.rejects(changed.submit("client", input), /mismatch/);
    assert.equal(f.requests.length, 1);
    const interrupted = createCadAdmissionContext({
      ...f.options,
      journal: {
        read: f.options.journal.read,
        create: async () => {
          throw new Error("registration interrupted");
        },
      },
    });
    await assert.rejects(
      interrupted.submit("another-client", input),
      /registration interrupted/
    );
    assert.equal(f.requests.length, 1);
  } finally {
    f.cleanup();
  }
});

test("host compilation cannot silently replace the requested identity", async () => {
  const f = fixture();
  try {
    for (const replacement of [
      { requestId: "different-root" },
      { document: { name: "Other", creationId: "other" } },
    ]) {
      const authority = createCadAdmissionContext({
        ...f.options,
        compile: () => ({
          ...f.options.compile(),
          request: { ...f.options.compile().request, ...replacement },
        }),
      });
      await assert.rejects(authority.submit("client", input), /mismatch/);
      assert.equal(f.requests.length, 0);
      assert.deepEqual(fs.readdirSync(f.directory), []);
    }
  } finally {
    f.cleanup();
  }
});
