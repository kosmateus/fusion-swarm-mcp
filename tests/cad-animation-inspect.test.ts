import assert from "node:assert/strict";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";

const sourceRoot = resolve(__dirname, "../..");
const methodsDirectory = resolve(__dirname, "../src/cad/methods");
const document: DocumentPin = {
  name: "Animation inspect offline fixture",
  creationId: "animation-inspect-offline",
};
const modules = loadCadMethodModules(methodsDirectory);
const runtime = createCadRuntime({ sourceRoot, methods: modules });

const prepare = (
  data: JsonValue = {
    storyboard: { document: document.creationId, index: 0 },
  }
) =>
  runtime.prepare({
    operation: "animation.inspect",
    data,
    document,
    requestId: "animation-inspect-offline-request",
  });

const executePrepared = (code: string, scenario = "valid") =>
  spawnSync("python3", ["-I", "-S", "-B", "-c", pythonHarness], {
    input: JSON.stringify({ code, document, scenario }),
    encoding: "utf8",
  });

test("animation.inspect is discovered as one independent CAD method", () => {
  assert.equal(
    modules.filter((method) => method.operation === "animation.inspect").length,
    1
  );
});

test("animation.inspect omits Native caller-result capture", () => {
  assert.equal(prepare().request.resultMode, "none");
});

test("prepared animation.inspect reads only its storyboard without activating it", () => {
  const code = prepare().request.code;
  const execution = executePrepared(code);

  assert.equal(execution.status, 0, execution.stderr);
  const observed: unknown = JSON.parse(execution.stdout);
  assert.deepEqual(observed, {
    result: {
      ref: { document: document.creationId, index: 0 },
      isActive: true,
      end: 10,
      playheadPosition: 2,
      isInPlayMode: false,
      methods: { activate: true, play: true },
      seekExposed: true,
      limitations: [
        "No exposed stable action-creation interface or video publishing in this supported SDK profile.",
        "Storyboard refs use document creationId and zero-based index, not name/id properties.",
        "Indices are not persistent after reorder, insertion or deletion; relist before use.",
        "Playback returns started, not completed; no stop method is assumed.",
      ],
    },
    error: null,
    calls: ["workspace-active", "storyboards-getter", "count", "item:0"],
    mutations: [],
  });
});

test("storyboard selector rejects unsupported shapes before preparing Python", () => {
  for (const data of [
    {},
    null,
    [],
    { storyboard: [] },
    {
      storyboard: {
        document: document.creationId,
        index: 0,
        name: "not a supported selector",
      },
    },
    { storyboard: { document: document.creationId } },
    { storyboard: { document: "another-document", index: 0 } },
    { storyboard: { document: document.creationId, index: true } },
    { storyboard: { document: document.creationId, index: -1 } },
    { storyboard: { document: document.creationId, index: 0.5 } },
    { storyboard: { document: document.creationId, index: 0 }, confirm: true },
  ] as const) {
    assert.throws(() => prepare(data), /animation\.inspect/);
  }
});

test("inactive and uninitialized storyboard access fail without activation", () => {
  const code = prepare().request.code;
  const inactive = executePrepared(code, "inactive");
  assert.equal(inactive.status, 0, inactive.stderr);
  assert.deepEqual(JSON.parse(inactive.stdout), {
    result: null,
    error:
      "ValueError: Storyboard access requires an active Animation workspace; run animation.workspace with confirm:true explicitly, then retry",
    calls: ["workspace-active"],
    mutations: [],
  });

  const uninitialized = executePrepared(code, "asset-root");
  assert.equal(uninitialized.status, 0, uninitialized.stderr);
  assert.deepEqual(JSON.parse(uninitialized.stdout), {
    result: null,
    error:
      "RuntimeError: Storyboard data is not initialized (assetRoot); run animation.workspace with confirm:true explicitly, then retry. assetRoot",
    calls: ["workspace-active", "storyboards-getter"],
    mutations: [],
  });
});

test("missing manager, non-initialization SDK errors and empty items fail closed", () => {
  const code = prepare().request.code;
  const missingManager = executePrepared(code, "missing-manager");
  assert.equal(missingManager.status, 0, missingManager.stderr);
  assert.deepEqual(JSON.parse(missingManager.stdout), {
    result: null,
    error: "ValueError: Installed API does not expose Design.animationManager",
    calls: [],
    mutations: [],
  });

  const collectionError = executePrepared(code, "storyboards-error");
  assert.equal(collectionError.status, 0, collectionError.stderr);
  assert.deepEqual(JSON.parse(collectionError.stdout), {
    result: null,
    error: "RuntimeError: unrelated SDK failure",
    calls: ["workspace-active", "storyboards-getter"],
    mutations: [],
  });

  const emptyItem = executePrepared(code, "missing-board");
  assert.equal(emptyItem.status, 0, emptyItem.stderr);
  assert.deepEqual(JSON.parse(emptyItem.stdout), {
    result: null,
    error:
      "RuntimeError: Read storyboard failed; inspect the document for partial changes",
    calls: ["workspace-active", "storyboards-getter", "count", "item:0"],
    mutations: [],
  });
});

test("selector index is used for bounded read and invalid current indices fail", () => {
  const selected = executePrepared(
    prepare({
      storyboard: { document: document.creationId, index: 1 },
    }).request.code
  );
  assert.equal(selected.status, 0, selected.stderr);
  assert.equal(JSON.parse(selected.stdout).result.ref.index, 1);
  assert.ok(JSON.parse(selected.stdout).calls.includes("item:1"));

  for (const index of [2, Number.MAX_SAFE_INTEGER + 1]) {
    const outOfRange = executePrepared(
      prepare({
        storyboard: { document: document.creationId, index },
      }).request.code
    );
    assert.equal(outOfRange.status, 0, outOfRange.stderr);
    const observed = JSON.parse(outOfRange.stdout);
    assert.equal(
      observed.error,
      "ValueError: Storyboard index out of range; relist storyboards"
    );
    assert.ok(!observed.calls.some((call: string) => call.startsWith("item:")));
  }
});

const pythonHarness = `
import contextlib, io, json, sys, types

request = json.load(sys.stdin)
calls = []
mutations = []
scenario = request.get("scenario", "valid")

class References:
    count = 0

class Documents:
    def __init__(self, items):
        self.items = items
        self.count = len(items)

    def item(self, index):
        return self.items[index]

class Board:
    def __init__(self, index):
        self.isActive = index == 0
        self.end = 10 + index
        self.index = index
        self.isInPlayMode = False

    @property
    def playheadPosition(self):
        return 2 + self.index

    @playheadPosition.setter
    def playheadPosition(self, value):
        mutations.append(("seek", value))

    def activate(self):
        mutations.append("activate-board")

    def play(self, *args):
        mutations.append("play")

class Boards:
    def __init__(self):
        self.values = [Board(0), Board(1)]

    @property
    def count(self):
        calls.append("count")
        return len(self.values)

    def item(self, index):
        calls.append("item:" + str(index))
        if scenario == "missing-board":
            return None
        return self.values[index]

class AnimationManager:
    @property
    def isAnimationWorkspaceActive(self):
        calls.append("workspace-active")
        return scenario != "inactive"

    @property
    def storyboards(self):
        calls.append("storyboards-getter")
        if scenario == "asset-root":
            raise RuntimeError("assetRoot")
        if scenario == "storyboards-error":
            raise RuntimeError("unrelated SDK failure")
        return boards

    def activateAnimationWorkspace(self):
        mutations.append("activate-workspace")

class Design:
    def __init__(self):
        if scenario != "missing-manager":
            self.animationManager = AnimationManager()

    @staticmethod
    def cast(product):
        return product

class Document:
    def __init__(self, name, creation_id, top_level=True):
        self.name = name
        self.creationId = creation_id
        self.top_level = top_level
        self.products = types.SimpleNamespace(
            itemByProductType=lambda product_type: Design()
        )

    @property
    def allDocumentReferences(self):
        if not self.top_level:
            raise RuntimeError("non-top-level document")
        return References()

target = Document(request["document"]["name"], request["document"]["creationId"])
child = Document(target.name, "nested-document", top_level=False)
app = types.SimpleNamespace(documents=Documents([child, target]))
boards = Boards()
core = types.ModuleType("adsk.core")
core.Application = type("Application", (), {"get": staticmethod(lambda: app)})
fusion = types.ModuleType("adsk.fusion")
fusion.Design = Design
adsk = types.ModuleType("adsk")
adsk.core = core
adsk.fusion = fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

output = io.StringIO()
try:
    with contextlib.redirect_stdout(output):
        exec(compile(request["code"], "<animation-inspect>", "exec"), {"__name__": "__main__"})
    result = json.loads(output.getvalue())
    error = None
except Exception as exception:
    result = None
    error = type(exception).__name__ + ": " + str(exception)
print(json.dumps({"result": result, "error": error, "calls": calls, "mutations": mutations}, allow_nan=False))
`;
