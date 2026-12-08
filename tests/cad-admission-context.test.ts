import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import os from "node:os";
import * as path from "node:path";
import test from "node:test";
import type {
  CadFileSubmission,
  ExecuteRequest,
  JobView,
} from "../src/contracts";
import {
  decodeCadFileSubmission,
  decodeExecuteRequest,
  decodeOperationRequest,
  hostOperationRequestId,
} from "../src/contracts";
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
    compileCadFile: (file: CadFileSubmission) => ({
      request: decodeExecuteRequest({
        requestId: file.requestId,
        code: "print('compiled by the host file compiler')",
        document: file.document,
      }),
      typeCheckPrelude: "class InternalFileTyping: pass\n",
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

test("CAD file source is bound to the host-compiled intent and rejects foreign context", async () => {
  const f = fixture();
  const file: CadFileSubmission = {
    requestId: "cad-file-root",
    source: "print('literal caller source')\n",
    filename: "fixture.py",
    document: { name: "Owned", creationId: "owned" },
  };
  try {
    const authority = createCadAdmissionContext(f.options);
    await authority.submitCadFile("client", file);
    const request = f.requests[0]!;
    assert.equal(
      request.requestId,
      hostOperationRequestId("client", file.requestId)
    );
    assert.equal(request.code, "print('compiled by the host file compiler')");
    assert.equal(Object.hasOwn(file, "timeoutMs"), false);
    assert.equal(Object.hasOwn(request, "timeoutMs"), false);
    assert.equal(Object.hasOwn(request, "typeCheckPrelude"), false);
    const context = await authority.resolve(prepareInput(request));
    assert.equal(context?.typeCheckPrelude, "class InternalFileTyping: pass\n");
    assert.equal(
      context?.operationInputHash,
      hash(
        JSON.stringify(
          decodeOperationRequest({
            requestId: file.requestId,
            operation: "cad.file",
            data: { filename: file.filename, source: file.source },
            document: file.document,
          })
        )
      )
    );
    assert.throws(() =>
      decodeCadFileSubmission({
        ...file,
        typeCheckPrelude: "class ForgedTyping: pass\n",
      })
    );
    assert.throws(() => assertRawCadAdmissionRequest(request), /mismatch/);

    const foreign = decodeExecuteRequest({
      ...request,
      requestId: hostOperationRequestId("another-client", file.requestId),
    });
    await assert.rejects(authority.resolve(prepareInput(foreign)), /mismatch/);
    const unregistered = decodeExecuteRequest({
      ...request,
      requestId: hostOperationRequestId("client", "unregistered-file"),
    });
    assert.throws(() => assertRawCadAdmissionRequest(unregistered), /mismatch/);
    await assert.rejects(
      authority.resolve(prepareInput(unregistered)),
      /mismatch/
    );
    const intentFile = path.join(
      f.directory,
      `${hash(request.requestId)}.json`
    );
    const recorded = JSON.parse(fs.readFileSync(intentFile, "utf8"));
    recorded.value.operationInput.data.source = "print('altered source')\n";
    fs.writeFileSync(intentFile, JSON.stringify(recorded));
    await assert.rejects(authority.resolve(prepareInput(request)), /mismatch/);
    assert.equal(f.requests.length, 1, "Rejected contexts submit no new work");
  } finally {
    f.cleanup();
  }
});

test("CAD file timeout and execution options survive host admission", async () => {
  const f = fixture();
  const file: CadFileSubmission = {
    requestId: "cad-file-options",
    source: "pass\n",
    filename: "fixture.py",
    document: { name: "Owned", creationId: "owned" },
    timeoutMs: 750,
  };
  let compilerTimeoutMs: number | undefined;
  const options = {
    ...f.options,
    compileCadFile: (input: CadFileSubmission) => {
      compilerTimeoutMs = input.timeoutMs;
      return {
        request: decodeExecuteRequest({
          requestId: input.requestId,
          code: "print('compiled file')",
          document: input.document,
          timeoutMs: input.timeoutMs,
          resultMode: "none",
          activateDocument: false,
          documentBinding: "__swarm_document__",
        }),
      };
    },
  };
  try {
    await createCadAdmissionContext(options).submitCadFile("client", file);
    const request = f.requests[0]!;
    assert.equal(compilerTimeoutMs, 750);
    assert.equal(request.timeoutMs, 750);
    assert.equal(request.resultMode, "none");
    assert.equal(request.activateDocument, false);
    assert.equal(request.documentBinding, "__swarm_document__");
  } finally {
    f.cleanup();
  }
});

test("CAD file compilation cannot drop or change the caller timeout", async () => {
  for (const compiledTimeoutMs of [undefined, 251]) {
    const f = fixture();
    const file: CadFileSubmission = {
      requestId: "cad-file-timeout",
      source: "pass\n",
      filename: "fixture.py",
      document: { name: "Owned", creationId: "owned" },
      timeoutMs: 250,
    };
    const options = {
      ...f.options,
      compileCadFile: (input: CadFileSubmission) => ({
        request: decodeExecuteRequest({
          requestId: input.requestId,
          code: "print('compiled file')",
          document: input.document,
          ...(compiledTimeoutMs === undefined
            ? {}
            : { timeoutMs: compiledTimeoutMs }),
        }),
      }),
    };
    try {
      const authority = createCadAdmissionContext(options);
      await assert.rejects(authority.submitCadFile("client", file), {
        code: "CAD_ADMISSION_CONFLICT",
      });
      assert.equal(f.requests.length, 0);
      assert.equal(
        await options.journal.read(
          hostOperationRequestId("client", file.requestId)
        ),
        undefined
      );
    } finally {
      f.cleanup();
    }
  }
});

test("CAD file submission fails closed when host compilation is not configured", async () => {
  const f = fixture();
  const options = {
    buildId: f.options.buildId,
    journal: f.options.journal,
    broker: f.options.broker,
    compile: f.options.compile,
    assertOwner: f.options.assertOwner,
  };
  const file: CadFileSubmission = {
    requestId: "cad-file-without-compiler",
    source: "pass\n",
    filename: "fixture.py",
    document: { name: "Owned", creationId: "owned" },
  };
  try {
    const authority = createCadAdmissionContext(options);
    await assert.rejects(authority.submitCadFile("client", file), {
      code: "CAD_ADMISSION_CONFLICT",
    });
    assert.equal(f.requests.length, 0);
    assert.equal(
      await options.journal.read(
        hostOperationRequestId("client", file.requestId)
      ),
      undefined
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
