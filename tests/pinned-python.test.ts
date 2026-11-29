import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { preparePinnedPython } from "../src/runtime/python";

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

test("exact pinned document is activated and literal caller retains future imports and globals", () => {
  const caller =
    'from __future__ import annotations\nimport adsk.core\nassert __name__ == "__main__"\nassert adsk.core.Application.get().activeDocument.creationId == "target"\nprint("CALLER_OK")\n';
  const prepared = preparePinnedPython(caller, {
    name: "target",
    creationId: "target",
  });
  assert.match(prepared.code, /"returnValue": None/);
  assert.doesNotMatch(prepared.code, /_swarm_scope\.get\("_mcp_result"\)/);
  const run = spawnSync(
    "python3",
    ["-I", "-c", sdk + prepared.code + "\nprint(_mcp_result)\n"],
    { encoding: "utf8" }
  );
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /CALLER_OK/);
  assert.match(run.stdout, new RegExp(prepared.sourceHash));
});

test("caller return values keep the generic receipt capture", () => {
  const caller = '_mcp_result = "caller-value"\n';
  const prepared = preparePinnedPython(caller, {
    name: "target",
    creationId: "target",
  });

  assert.match(
    prepared.code,
    /"returnValue": str\(_swarm_scope\["_mcp_result"\]\) if _swarm_scope\.get\("_mcp_result"\) is not None else None/
  );
  const run = spawnSync(
    "python3",
    ["-I", "-c", sdk + prepared.code + "\nprint(_mcp_result)\n"],
    { encoding: "utf8" }
  );
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /"returnValue": "caller-value"/);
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
