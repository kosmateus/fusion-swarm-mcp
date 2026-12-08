import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { resolve } from "node:path";
import { preparePinnedPython } from "../src/runtime/python";
import { createPythonAdmission } from "../src/python";

const sdk = `
from __future__ import annotations
import sys, types
class Document:
    def __init__(self, name, creationId):
        self.name, self.creationId = name, creationId
        self.dataFile = None
        self.isValid = True
    def activate(self):
        app.activeDocument = self
        return True
    def close(self, save):
        self.isValid = False
        app.activeDocument = None
        return True
class Documents:
    def __init__(self):
        self.items = [Document("peer", "peer"), Document("target", "target")]
        self.count = len(self.items)
    def item(self, i): return self.items[i]
class Application:
    @staticmethod
    def get(): return app
app = types.SimpleNamespace(documents=Documents(), activeDocument=None)
adsk = types.ModuleType("adsk")
core = types.ModuleType("adsk.core")
core.Application = Application
adsk.core = core
sys.modules["adsk"] = adsk
sys.modules["adsk.core"] = core
`;

test("explicit handoff passes the checked handle without another document lookup", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(__dirname, "../../runtime/python/typing"),
  });
  const caller = [
    "from typing import TYPE_CHECKING, cast",
    "if TYPE_CHECKING:",
    "    import adsk.core",
    'doc = cast("adsk.core.Document", globals()["__swarm_document__"])',
    'assert doc.name == "target"',
    'assert doc.creationId == "target"',
    'globals()["_" + "mcp_result"] = doc.creationId',
    "",
  ].join("\n");
  for (const extra of [
    {},
    { fileId: "file" },
    { fileId: "file", version: 7 },
  ]) {
    for (const mode of ["capture", "none"] as const) {
      const prepared = preparePinnedPython(
        caller,
        { name: "target", creationId: "target", ...extra },
        mode,
        false,
        "__swarm_document__"
      );
      await admission.check(admission.prepare(prepared.code));
      const child = spawnSync(
        "python3",
        [
          "-I",
          "-c",
          sdk +
            `
calls = []
def fetch(index):
    calls.append(index)
    return app.documents.items[index]
app.documents.item = fetch
app.activeDocument = app.documents.items[0]
app.documents.items[1].dataFile = types.SimpleNamespace(id="file", versionNumber=7)
` +
            prepared.code +
            `
assert calls == [0, 1], calls
assert app.activeDocument is app.documents.items[0]
print(_mcp_result)
`,
        ],
        { encoding: "utf8" }
      );
      assert.equal(child.status, 0, child.stderr);
      assert.equal(
        JSON.parse(child.stdout).returnValue,
        mode === "capture" ? "target" : null
      );
      assert.match(prepared.code, /"__swarm_document__": _swarm_document/);
      assert.doesNotMatch(
        prepared.code,
        /activeDocument|\.activate\(|_swarm_app/
      );
      if (mode === "none") assert.doesNotMatch(prepared.code, /_swarm_scope/);
    }
  }
  const closesBoundTarget = preparePinnedPython(
    caller + "doc.close(False)\n",
    { name: "target", creationId: "target" },
    "none",
    false,
    "__swarm_document__"
  );
  await admission.check(admission.prepare(closesBoundTarget.code));
  const closed = spawnSync(
    "python3",
    ["-I", "-c", sdk + closesBoundTarget.code],
    { encoding: "utf8" }
  );
  assert.notEqual(closed.status, 0);
  assert.match(closed.stderr, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.equal(closed.stdout, "");
  assert.throws(
    () =>
      preparePinnedPython(
        caller,
        { name: "target", creationId: "target" },
        "none",
        true,
        "__swarm_document__"
      ),
    /documentBinding requires activateDocument: false/
  );
});

test("background postguard runs after caller-result coercion, before publishing a receipt", async () => {
  const caller = [
    "from typing import TYPE_CHECKING, cast",
    "if TYPE_CHECKING:",
    "    import adsk.core",
    'doc = cast("adsk.core.Document", globals()["__swarm_document__"])',
    "class Result:",
    "    def __str__(self) -> str:",
    "        doc.close(False)",
    '        return "closed during result conversion"',
    'globals()["_" + "mcp_result"] = Result()',
    "",
  ].join("\n");
  const admission = createPythonAdmission({
    typingRoot: resolve(__dirname, "../../runtime/python/typing"),
  });
  for (const mode of ["capture", "none"] as const) {
    const prepared = preparePinnedPython(
      caller,
      { name: "target", creationId: "target" },
      mode,
      false,
      "__swarm_document__"
    );
    await admission.check(admission.prepare(prepared.code));
    const child = spawnSync(
      "python3",
      [
        "-I",
        "-c",
        sdk +
          prepared.code +
          (mode === "none"
            ? "\nassert app.documents.items[1].isValid\n"
            : "\n") +
          "print(_mcp_result)\n",
      ],
      { encoding: "utf8" }
    );
    if (mode === "capture") {
      assert.notEqual(child.status, 0);
      assert.match(child.stderr, /DOCUMENT_IDENTITY_MISMATCH/);
      assert.equal(child.stdout, "");
    } else {
      assert.equal(child.status, 0, child.stderr);
      assert.equal(JSON.parse(child.stdout).returnValue, null);
    }
  }
});

test("a guarded close pins the unchanged anchor rather than the closed fixture", () => {
  const caller = [
    "import adsk.core",
    "fixture = adsk.core.Application.get().documents.item(1)",
    'assert fixture.creationId == "target"',
    "assert fixture.close(False)",
    'globals()["_mcp_result"] = \'{"phase":"guarded-close","closed":true}\'',
    "",
  ].join("\n");
  const targetPin = {
    name: "target",
    creationId: "target",
  };
  const anchorPin = {
    name: "peer",
    creationId: "peer",
  };
  const wrongTarget = preparePinnedPython(
    caller,
    targetPin,
    "capture",
    false,
    "__swarm_document__"
  );
  const wrongRun = spawnSync("python3", ["-I", "-c", sdk + wrongTarget.code], {
    encoding: "utf8",
  });

  assert.notEqual(wrongRun.status, 0);
  assert.match(wrongRun.stderr, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.equal(wrongRun.stdout, "");

  const correctTarget = preparePinnedPython(
    caller,
    anchorPin,
    "capture",
    false,
    "__swarm_document__"
  );
  const correctRun = spawnSync(
    "python3",
    ["-I", "-c", sdk + correctTarget.code + "\nprint(_mcp_result)\n"],
    { encoding: "utf8" }
  );

  assert.equal(correctRun.status, 0, correctRun.stderr);
  const receipt = JSON.parse(correctRun.stdout);
  assert.deepEqual(receipt.document, anchorPin);
  assert.equal(receipt.returnValue, '{"phase":"guarded-close","closed":true}');
});

test("background serialization callbacks cannot publish a receipt for an invalid target", async () => {
  const caller = [
    "from typing import TYPE_CHECKING, cast",
    "if TYPE_CHECKING:",
    "    import adsk.core",
    "import json",
    'doc = cast("adsk.core.Document", globals()["__swarm_document__"])',
    "def serialize(*_args: object, **_kwargs: object) -> str:",
    "    doc.close(False)",
    '    return "{}"',
    "json.dumps = serialize",
    "",
  ].join("\n");
  const admission = createPythonAdmission({
    typingRoot: resolve(__dirname, "../../runtime/python/typing"),
  });
  for (const mode of ["capture", "none"] as const) {
    const prepared = preparePinnedPython(
      caller,
      { name: "target", creationId: "target" },
      mode,
      false,
      "__swarm_document__"
    );
    await admission.check(admission.prepare(prepared.code));
    const child = spawnSync(
      "python3",
      [
        "-I",
        "-c",
        sdk +
          "\ntry:\n" +
          prepared.code
            .split("\n")
            .map((line) => "    " + line)
            .join("\n") +
          `
except ValueError as error:
    assert str(error) == "DOCUMENT_IDENTITY_MISMATCH"
    assert "_mcp_result" not in globals()
    assert not app.documents.items[1].isValid
    print("refused-before-receipt")
else:
    raise AssertionError("serialization invalidated the target without refusal")
`,
      ],
      { encoding: "utf8" }
    );
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stdout.trim(), "refused-before-receipt");
  }
});

test("each pinned document candidate is fetched once for both identities and the match", () => {
  for (const optional of [
    {},
    { fileId: "file" },
    { fileId: "file", version: 7 },
  ]) {
    for (const mode of ["capture", "none"] as const) {
      const prepared = preparePinnedPython(
        'globals()["_" + "mcp_result"] = "dynamic-capture"',
        { name: "target", creationId: "target", ...optional },
        mode
      );
      const run = spawnSync(
        "python3",
        [
          "-I",
          "-c",
          sdk +
            `
calls = []
def fetch(index):
    calls.append(index)
    return app.documents.items[index]
app.documents.item = fetch
app.documents.items[1].dataFile = types.SimpleNamespace(id="file", versionNumber=7)
` +
            prepared.code +
            `
assert calls == [0, 1], calls
print(_mcp_result)
`,
        ],
        { encoding: "utf8" }
      );
      assert.equal(run.status, 0, run.stderr);
      assert.equal(
        (prepared.code.match(/_swarm_documents\.item\(i\)/g) ?? []).length,
        1
      );
      assert.equal(
        JSON.parse(run.stdout).returnValue,
        mode === "none" ? null : "dynamic-capture"
      );
    }
  }
});

test("default result mode retains explicit capture semantics with the narrowed selector", () => {
  const code = 'print("legacy-default")\n';
  const document = {
    name: "Target",
    creationId: "creation",
  };
  const prepared = preparePinnedPython(code, document);
  const explicitCapture = preparePinnedPython(code, document, "capture");
  const noCallerResult = preparePinnedPython(code, document, "none");
  assert.equal(
    prepared.wireHash,
    "b2116ac3a2c24dbb32cc732399be49881659afeeb4ebabe961481f6279f0bb6a"
  );
  assert.equal(explicitCapture.code, prepared.code);
  assert.match(noCallerResult.code, /"returnValue": None/);
  assert.doesNotMatch(
    noCallerResult.code,
    /_swarm_scope\.(?:get)|_swarm_scope\[/
  );
});

test("no-result Native globals need no scope binding or annotation", () => {
  const prepared = preparePinnedPython(
    'from __future__ import annotations\nglobals()["_mcp_result"] = "ignored"\nprint(__name__)\n',
    { name: "target", creationId: "target" },
    "none"
  );
  assert.doesNotMatch(prepared.code, /_swarm_scope/);
  assert.match(prepared.code, /, \{"__name__": "__main__"\}\)/);
  const run = spawnSync(
    "python3",
    ["-I", "-c", sdk + prepared.code + "\nprint(_mcp_result)\n"],
    { encoding: "utf8" }
  );
  assert.equal(run.status, 0, run.stderr);
  const lines = run.stdout.trim().split("\n");
  assert.equal(lines[0], "__main__");
  const envelope = lines[1];
  assert.ok(envelope);
  assert.equal(JSON.parse(envelope).returnValue, null);
});

test("single-fetch Native selection passes strict admission for each identity and result mode", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve("runtime/python/typing"),
  });
  for (const optional of [
    {},
    { fileId: "file" },
    { fileId: "file", version: 7 },
  ]) {
    for (const mode of ["capture", "none"] as const) {
      for (const activateDocument of [true, false]) {
        const prepared = preparePinnedPython(
          '_mcp_result = "captured"\n',
          { name: "target", creationId: "target", ...optional },
          mode,
          activateDocument
        );
        await admission.check(admission.prepare(prepared.code));
      }
    }
  }
});

test("background pin emits no activation code and retains peer focus or no active document", () => {
  for (const mode of ["capture", "none"] as const) {
    for (const peerFocused of [true, false]) {
      const prepared = preparePinnedPython(
        'from __future__ import annotations\nglobals()["_" + "mcp_result"] = "background-capture"\n',
        { name: "target", creationId: "target", fileId: "file", version: 7 },
        mode,
        false
      );
      assert.doesNotMatch(
        prepared.code,
        /activeDocument|\.activate\(|DOCUMENT_ACTIVATION/
      );
      const run = spawnSync(
        "python3",
        [
          "-I",
          "-c",
          sdk +
            `
peer = app.documents.items[0]
target = app.documents.items[1]
target.dataFile = types.SimpleNamespace(id="file", versionNumber=7)
app.activeDocument = peer if ${peerFocused ? "True" : "False"} else None
before = app.activeDocument
def refuse_activation():
    raise AssertionError("Background target must not be activated")
target.activate = refuse_activation
` +
            prepared.code +
            `
assert app.activeDocument is before
print(_mcp_result)
`,
        ],
        { encoding: "utf8" }
      );
      assert.equal(run.status, 0, run.stderr);
      assert.equal(
        JSON.parse(run.stdout).returnValue,
        mode === "none" ? null : "background-capture"
      );
    }
  }
});

test("background pin refuses invalid, renamed, substituted, or changed-file targets after caller execution", () => {
  for (const caller of [
    'import adsk.core\nadsk.core.Application.get().documents.item(1).name = "renamed"',
    'import adsk.core\nadsk.core.Application.get().documents.item(1).creationId = "foreign"',
    "import adsk.core\nassert adsk.core.Application.get().documents.item(1).close(False)",
    'import adsk.core\nadsk.core.Application.get().documents.item(1).dataFile.id = "foreign"',
    "import adsk.core\nadsk.core.Application.get().documents.item(1).dataFile.versionNumber = 8",
  ]) {
    const prepared = preparePinnedPython(
      caller,
      { name: "target", creationId: "target", fileId: "file", version: 7 },
      "none",
      false
    );
    const run = spawnSync(
      "python3",
      [
        "-I",
        "-c",
        sdk +
          '\napp.documents.items[1].dataFile = types.SimpleNamespace(id="file", versionNumber=7)\n' +
          prepared.code +
          '\nprint("MUST_NOT_SUCCEED")\n',
      ],
      { encoding: "utf8" }
    );
    assert.notEqual(run.status, 0);
    assert.doesNotMatch(run.stdout, /MUST_NOT_SUCCEED/);
    assert.match(run.stderr, /DOCUMENT_(IDENTITY|FILE|VERSION)_MISMATCH/);
  }
});

test("exact pinned document is activated and literal caller retains future imports and globals", () => {
  const caller =
    'from __future__ import annotations\nimport adsk.core\nassert __name__ == "__main__"\nassert adsk.core.Application.get().activeDocument.creationId == "target"\nprint("CALLER_OK")\n';
  const prepared = preparePinnedPython(caller, {
    name: "target",
    creationId: "target",
  });
  const run = spawnSync(
    "python3",
    ["-I", "-c", sdk + prepared.code + "\nprint(_mcp_result)\n"],
    { encoding: "utf8" }
  );
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /CALLER_OK/);
  assert.match(run.stdout, new RegExp(prepared.sourceHash));
});

test("wrong document identity refuses caller before any side effect", () => {
  const prepared = preparePinnedPython('print("MUST_NOT_RUN")', {
    name: "target",
    creationId: "foreign",
  });
  const run = spawnSync("python3", ["-I", "-c", sdk + prepared.code], {
    encoding: "utf8",
  });
  assert.notEqual(run.status, 0);
  assert.doesNotMatch(run.stdout, /MUST_NOT_RUN/);
  assert.match(run.stderr, /DOCUMENT_IDENTITY_MISMATCH/);
});

test("single-fetch selection still rejects duplicate identities before activation or caller effects", () => {
  for (const mode of ["capture", "none"] as const) {
    const prepared = preparePinnedPython(
      'raise AssertionError("CALLER_MUST_NOT_RUN")',
      { name: "target", creationId: "target" },
      mode
    );
    const run = spawnSync(
      "python3",
      [
        "-I",
        "-c",
        sdk +
          `
app.documents.items = [Document("target", "target"), Document("target", "target")]
calls = []
def fetch(index):
    calls.append(index)
    return app.documents.items[index]
app.documents.item = fetch
try:
    exec(${JSON.stringify(prepared.code)})
except ValueError as error:
    assert str(error) == "DOCUMENT_IDENTITY_MISMATCH", error
else:
    raise AssertionError("Duplicate identities were accepted")
assert calls == [0, 1], calls
assert app.activeDocument is None
`,
      ],
      { encoding: "utf8" }
    );
    assert.equal(run.status, 0, run.stderr);
  }
});

test("activation reporting success cannot let the caller run in a peer document", () => {
  const prepared = preparePinnedPython('print("MUST_NOT_RUN")', {
    name: "target",
    creationId: "target",
  });
  const run = spawnSync(
    "python3",
    [
      "-I",
      "-c",
      sdk +
        "\napp.activeDocument = app.documents.item(0)\n" +
        "app.documents.item(1).activate = lambda: True\n" +
        prepared.code,
    ],
    { encoding: "utf8" }
  );
  assert.notEqual(run.status, 0);
  assert.doesNotMatch(run.stdout, /MUST_NOT_RUN/);
  assert.match(run.stderr, /DOCUMENT_ACTIVATION_MISMATCH/);
});

test("file pin refuses an unsaved target before caller execution", () => {
  const prepared = preparePinnedPython('print("MUST_NOT_RUN")', {
    name: "target",
    creationId: "target",
    fileId: "required-file",
    version: 7,
  });
  const run = spawnSync("python3", ["-I", "-c", sdk + prepared.code], {
    encoding: "utf8",
  });
  assert.notEqual(run.status, 0);
  assert.doesNotMatch(run.stdout, /MUST_NOT_RUN/);
  assert.match(run.stderr, /DOCUMENT_FILE_MISMATCH/);
});

test("peer focus changes are not identity failures but target substitution is", () => {
  for (const [caller, success] of [
    [
      "import adsk.core\nadsk.core.Application.get().documents.item(0).activate()",
      true,
    ],
    [
      'import adsk.core\nadsk.core.Application.get().activeDocument.name = "renamed"',
      true,
    ],
    [
      "import adsk.core\nassert adsk.core.Application.get().activeDocument.close(False)",
      true,
    ],
    [
      'import adsk.core\nadsk.core.Application.get().activeDocument.creationId = "foreign"',
      false,
    ],
  ] as const) {
    const prepared = preparePinnedPython(caller, {
      name: "target",
      creationId: "target",
    });
    const run = spawnSync("python3", ["-I", "-c", sdk + prepared.code], {
      encoding: "utf8",
    });
    assert.equal(run.status === 0, success, run.stderr);
  }
});
