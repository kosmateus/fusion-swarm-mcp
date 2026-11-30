import assert from "node:assert/strict";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { decodeExecuteRequest } from "../src/contracts";
import { sameTarget } from "../src/broker/state";
import { decodeNativeExecution } from "../src/runtime/execution-result";
import { preparePinnedPython } from "../src/runtime/python";
import { createPythonAdmission } from "../src/python";
import { tools } from "../src/mcp/tools";

const sdk = `
import sys, types
class DataFile:
    def __init__(self, file_id):
        self.id = file_id
        self.versionNumber = 3
class Document:
    def __init__(self, name, creation_id, file_id=None):
        self.name = name
        self.creationId = creation_id
        self.dataFile = DataFile(file_id) if file_id else None
        self.isValid = True
    def activate(self):
        app.activeDocument = self
        return True
class Documents:
    def __init__(self):
        self.items = [
            Document("Peer", "peer-creation", "peer-file"),
            Document("Target", "decoy-creation", "other-file"),
            Document("Target", "target-creation", "target-file"),
        ]
        self.count = len(self.items)
    def item(self, index):
        return self.items[index]
class Application:
    @staticmethod
    def get():
        return app
app = types.SimpleNamespace(documents=Documents(), activeDocument=None)
adsk = types.ModuleType("adsk")
core = types.ModuleType("adsk.core")
core.Application = Application
core.DataFile = DataFile
adsk.core = core
sys.modules["adsk"] = adsk
sys.modules["adsk.core"] = core
`;

const run = (code: string, extra = "") =>
  spawnSync("python3", ["-I", "-c", sdk + extra + code], {
    encoding: "utf8",
  });

const executeResult = (document: Record<string, unknown>) => ({
  isError: false,
  content: [
    {
      type: "text",
      text: JSON.stringify({
        stdout: "",
        stderr: "",
        success: true,
        return_value: JSON.stringify({
          swarmSourceHash: "a".repeat(64),
          pid: 42,
          document,
          returnValue: null,
        }),
      }),
    },
  ],
});

test("file-ID-only request pins are accepted, copied, and frozen", () => {
  const document = { name: "Target", fileId: "file-1" };
  const accepted = decodeExecuteRequest({
    requestId: "request",
    code: "print('read only')",
    document,
  });
  assert.deepEqual(accepted.document, document);
  assert.notEqual(accepted.document, document);
  assert.ok(Object.isFrozen(accepted.document));
});

test("MCP execution schema accepts either exact document identity pin", () => {
  const execute = tools.find((tool) => tool.name === "execute_python");
  assert.ok(execute);
  const documentSchema = execute.inputSchema.properties.document;
  assert.deepEqual(documentSchema.required, ["name"]);
  assert.deepEqual(documentSchema.anyOf, [
    { required: ["creationId"], not: { required: ["version"] } },
    { required: ["fileId"] },
  ]);
});

test("document pins require at least one exact identity and validate every supplied identity", () => {
  const request = {
    requestId: "request",
    code: "print('read only')",
  };
  for (const document of [
    { name: "Target" },
    { name: "Target", creationId: "" },
    { name: "Target", fileId: "bad pin" },
    { name: "Target", fileId: "file-1", version: 2.5 },
    { name: "Target", creationId: "creation-1", version: 2 },
    { name: "Target", fileId: "file-1", version: 2, creationId: undefined },
  ])
    assert.throws(() => decodeExecuteRequest({ ...request, document }));
});

test("the native wrapper selects and receipt-binds a file-ID-only target", async () => {
  const prepared = preparePinnedPython(
    "import adsk.core\nassert adsk.core.Application.get().activeDocument.creationId == 'target-creation'\nprint('CALLER_RAN')",
    { name: "Target", fileId: "target-file", version: 3 }
  );
  assert.match(
    prepared.code,
    /getattr\(_swarm_candidate_file := _swarm_candidate\.dataFile, "id", None\) == "target-file"/
  );
  assert.equal(prepared.code.match(/_swarm_documents\.item\(i\)/g)?.length, 1);
  assert.match(prepared.code, /versionNumber != 3/);
  assert.doesNotMatch(prepared.code, /creationId == "undefined"/);
  const admission = createPythonAdmission({
    typingRoot: path.resolve(__dirname, "../../runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.code));
  const result = run(prepared.code + "\nprint(_mcp_result)\n");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /CALLER_RAN/);
  const receipt = JSON.parse(
    result.stdout
      .trim()
      .split("\n")
      .find((line) => line.startsWith("{"))!
  );
  assert.deepEqual(receipt.document, {
    name: "Target",
    creationId: "target-creation",
    fileId: "target-file",
    version: 3,
  });
});

test("file-only selection fails closed for missing, ambiguous, or changed file identities", () => {
  const caller = 'print("CALLER_RAN")';
  for (const [fileId, extra] of [
    ["wrong-file", ""],
    [
      "target-file",
      `
app.documents.items.append(Document("Target", "duplicate", "target-file"))
app.documents.count = len(app.documents.items)
`,
    ],
    [
      "target-file",
      `
app.documents.items[2].dataFile = None
`,
    ],
  ] as const) {
    const prepared = preparePinnedPython(caller, { name: "Target", fileId });
    const result = run(prepared.code, extra);
    assert.notEqual(result.status, 0);
    assert.doesNotMatch(result.stdout, /CALLER_RAN/);
    assert.match(result.stderr, /DOCUMENT_IDENTITY_MISMATCH/);
  }

  const changed = preparePinnedPython(
    "import adsk.core\nadsk.core.Application.get().activeDocument.dataFile.id = 'changed-file'\nprint('CALLER_RAN')",
    { name: "Target", fileId: "target-file" }
  );
  const result = run(changed.code);
  assert.notEqual(result.status, 0);
  assert.match(result.stdout, /CALLER_RAN/);
  assert.match(result.stderr, /DOCUMENT_FILE_MISMATCH/);

  const changedVersion = preparePinnedPython(
    "import adsk.core\nadsk.core.Application.get().activeDocument.dataFile.versionNumber = 4\nprint('CALLER_RAN')",
    { name: "Target", fileId: "target-file", version: 3 }
  );
  const versionResult = run(changedVersion.code);
  assert.notEqual(versionResult.status, 0);
  assert.match(versionResult.stdout, /CALLER_RAN/);
  assert.match(versionResult.stderr, /DOCUMENT_VERSION_MISMATCH/);

  const changedCreationId = preparePinnedPython(
    "import adsk.core\nadsk.core.Application.get().activeDocument.creationId = 'changed-creation'\nprint('CALLER_RAN')",
    { name: "Target", fileId: "target-file" }
  );
  const creationResult = run(changedCreationId.code);
  assert.notEqual(creationResult.status, 0);
  assert.match(creationResult.stderr, /DOCUMENT_IDENTITY_MISMATCH/);
});

test("Native receipt proves the file pin and binds its observed creation ID", () => {
  const completed = decodeNativeExecution(
    executeResult({
      name: "Target",
      creationId: "observed",
      fileId: "file-1",
      version: 4,
    }),
    {
      sourceHash: "a".repeat(64),
      pid: 42,
      document: { name: "Target", fileId: "file-1", version: 4 },
    }
  );
  assert.equal(completed.kind, "completed");
  assert.equal(
    completed.kind === "completed" ? completed.resolvedCreationId : undefined,
    "observed"
  );
  for (const document of [
    { name: "Target" },
    { name: "Target", creationId: "", fileId: "file-1", version: 4 },
    { name: "Target", creationId: "observed", fileId: "other-file" },
    { name: "Target", creationId: "observed", fileId: "file-1", version: 3 },
  ])
    assert.throws(() =>
      decodeNativeExecution(executeResult(document), {
        sourceHash: "a".repeat(64),
        pid: 42,
        document: { name: "Target", fileId: "file-1", version: 4 },
      })
    );
});

test("file-only targets remain guarded after result coercion in both activation modes", () => {
  for (const activateDocument of [true, false]) {
    for (const mutation of [
      "target.isValid = False",
      "target.name = 'changed'",
      "target.creationId = 'changed'",
      "target.dataFile.id = 'changed'",
      "target.dataFile.versionNumber = 4",
    ]) {
      const caller = [
        "import adsk.core",
        "target = adsk.core.Application.get().documents.item(2)",
        "class Result:",
        "    def __str__(self):",
        `        ${mutation}`,
        "        return 'must not publish'",
        "_mcp_result = Result()",
      ].join("\n");
      const prepared = preparePinnedPython(
        caller,
        { name: "Target", fileId: "target-file", version: 3 },
        "capture",
        activateDocument
      );
      const result = run(prepared.code);
      assert.notEqual(result.status, 0, mutation);
      assert.match(result.stderr, /DOCUMENT_(IDENTITY|FILE|VERSION)_MISMATCH/);
    }
  }
});

test("file-only Native exclusion guards reject before activation or caller execution", async () => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve(__dirname, "../../runtime/python/typing"),
  });
  for (const activateDocument of [true, false]) {
    const blocked = preparePinnedPython(
      'print("CALLER_RAN")',
      { name: "Target", fileId: "target-file" },
      "none",
      activateDocument,
      undefined,
      ["target-creation"]
    );
    await admission.check(admission.prepare(blocked.code));
    const result = run(
      blocked.code,
      '\nDocument.activate = lambda self: print("ACTIVATION_RAN")\n'
    );
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /DOCUMENT_QUARANTINED/);
    assert.equal(result.stdout, "");

    const allowed = preparePinnedPython(
      'print("CALLER_RAN")',
      { name: "Target", fileId: "target-file" },
      "none",
      activateDocument,
      undefined,
      ["peer-creation", "peer-creation"]
    );
    const passed = run(allowed.code);
    assert.equal(passed.status, 0, passed.stderr);
    assert.match(passed.stdout, /CALLER_RAN/);
    assert.match(
      allowed.code,
      /_swarm_resolved_creation_id in \("peer-creation",\):/
    );
  }
});

test("Native exclusion preparation fails closed for invalid or inapplicable constraints", () => {
  for (const id of ["", "-invalid", "has space", "x".repeat(257)]) {
    assert.throws(() =>
      preparePinnedPython(
        "",
        { name: "Target", fileId: "target-file" },
        "none",
        true,
        undefined,
        [id]
      )
    );
  }
  assert.throws(() =>
    preparePinnedPython(
      "",
      { name: "Target", creationId: "target-creation" },
      "none",
      true,
      undefined,
      ["peer-creation"]
    )
  );
  assert.doesNotMatch(
    preparePinnedPython("", { name: "Target", fileId: "target-file" }).code,
    /DOCUMENT_QUARANTINED/
  );
});

test("observed creation identity rejects empty and whitespace without redundant stripping", () => {
  const prepared = preparePinnedPython(
    'print("CALLER_RAN")',
    { name: "Target", fileId: "target-file" },
    "none",
    false
  );
  assert.doesNotMatch(prepared.code, /_swarm_resolved_creation_id\.strip\(/);
  for (const identity of [
    "",
    " ",
    "\t",
    "\n",
    "id with space",
    "-invalid",
    "x".repeat(257),
  ]) {
    const result = run(
      prepared.code,
      `\napp.documents.items[2].creationId = ${JSON.stringify(identity)}\n`
    );
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /DOCUMENT_IDENTITY_MISMATCH/);
    assert.equal(result.stdout, "");
  }
});

test("broker target matching blocks uncertain cross-kind aliases conservatively", () => {
  assert.equal(
    sameTarget(
      { name: "Before SaveAs", fileId: "file-1" },
      { name: "After SaveAs", fileId: "file-2" }
    ),
    true
  );
  for (const unresolved of [
    { name: "Before SaveAs", creationId: "creation-1", fileId: "file-1" },
    { name: "Before SaveAs", fileId: "file-1" },
  ]) {
    assert.equal(
      sameTarget(
        unresolved,
        { name: "After SaveAs", fileId: "file-2" },
        "creation-1"
      ),
      true
    );
    assert.equal(
      sameTarget(
        { name: "After SaveAs", fileId: "file-2" },
        unresolved,
        undefined,
        "creation-1"
      ),
      true
    );
  }
  assert.equal(
    sameTarget(
      { name: "First", fileId: "file-1" },
      { name: "Second", creationId: "created", fileId: "file-1" }
    ),
    true
  );
  assert.equal(
    sameTarget(
      { name: "Target", creationId: "creation-1" },
      { name: "Target", creationId: "creation-1", fileId: "file-2" }
    ),
    true
  );
  assert.equal(
    sameTarget(
      { name: "Target", creationId: "creation-1" },
      { name: "Target", fileId: "file-2" }
    ),
    true
  );
  assert.equal(
    sameTarget(
      { name: "Target", creationId: "creation-1" },
      { name: "Target", fileId: "file-2" },
      undefined,
      "different-creation"
    ),
    false
  );
  assert.equal(
    sameTarget(
      { name: "Target", creationId: "creation-1" },
      { name: "Target", fileId: "file-2" },
      undefined,
      "creation-1"
    ),
    true
  );
});
