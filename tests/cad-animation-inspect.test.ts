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
  const request = prepare().request;
  assert.equal(request.resultMode, "none");
  assert.equal(request.activateDocument, false);
  assert.equal(request.documentBinding, "__swarm_document__");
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
    calls: [
      "products",
      "design-cast",
      "workspace-active",
      "storyboards-getter",
      "count",
      "item:0",
    ],
    mutations: [],
    focusUnchanged: true,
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
    calls: ["products", "design-cast", "workspace-active"],
    mutations: [],
    focusUnchanged: true,
  });

  const uninitialized = executePrepared(code, "asset-root");
  assert.equal(uninitialized.status, 0, uninitialized.stderr);
  assert.deepEqual(JSON.parse(uninitialized.stdout), {
    result: null,
    error:
      "RuntimeError: Storyboard data is not initialized (assetRoot); run animation.workspace with confirm:true explicitly, then retry. assetRoot",
    calls: [
      "products",
      "design-cast",
      "workspace-active",
      "storyboards-getter",
    ],
    mutations: [],
    focusUnchanged: true,
  });
});

test("missing manager, non-initialization SDK errors and empty items fail closed", () => {
  const code = prepare().request.code;
  const missingDesign = executePrepared(code, "missing-design");
  assert.equal(missingDesign.status, 0, missingDesign.stderr);
  assert.deepEqual(JSON.parse(missingDesign.stdout), {
    result: null,
    error:
      "ValueError: Document has no Fusion Design product: Animation inspect offline fixture",
    calls: ["products", "design-cast"],
    mutations: [],
    focusUnchanged: true,
  });

  const missingManager = executePrepared(code, "missing-manager");
  assert.equal(missingManager.status, 0, missingManager.stderr);
  assert.deepEqual(JSON.parse(missingManager.stdout), {
    result: null,
    error: "ValueError: Installed API does not expose Design.animationManager",
    calls: ["products", "design-cast"],
    mutations: [],
    focusUnchanged: true,
  });

  const collectionError = executePrepared(code, "storyboards-error");
  assert.equal(collectionError.status, 0, collectionError.stderr);
  assert.deepEqual(JSON.parse(collectionError.stdout), {
    result: null,
    error: "RuntimeError: unrelated SDK failure",
    calls: [
      "products",
      "design-cast",
      "workspace-active",
      "storyboards-getter",
    ],
    mutations: [],
    focusUnchanged: true,
  });

  const emptyItem = executePrepared(code, "missing-board");
  assert.equal(emptyItem.status, 0, emptyItem.stderr);
  assert.deepEqual(JSON.parse(emptyItem.stdout), {
    result: null,
    error:
      "RuntimeError: Read storyboard failed; inspect the document for partial changes",
    calls: [
      "products",
      "design-cast",
      "workspace-active",
      "storyboards-getter",
      "count",
      "item:0",
    ],
    mutations: [],
    focusUnchanged: true,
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
  assert.equal(JSON.parse(selected.stdout).focusUnchanged, true);
  assert.deepEqual(JSON.parse(selected.stdout).mutations, []);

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
    assert.equal(observed.focusUnchanged, true);
    assert.deepEqual(observed.mutations, []);
  }
});

const pythonHarness = `
import contextlib, io, json, sys, types

request = json.load(sys.stdin)
calls = []
mutations = []
scenario = request.get("scenario", "valid")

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
        calls.append("design-cast")
        if scenario == "missing-design":
            return None
        return product

class Products:
    def itemByProductType(self, product_type):
        calls.append("products")
        assert product_type == "DesignProductType"
        return Design()

class Document:
    def __init__(self, name, creation_id):
        self.name = name
        self.creationId = creation_id
        self.products = Products()

target = Document(request["document"]["name"], request["document"]["creationId"])
peer = Document(target.name, "same-name-different-document")
app = types.SimpleNamespace(activeDocument=peer)
boards = Boards()
core = types.ModuleType("adsk.core")
core.Application = type("Application", (), {"get": staticmethod(lambda: calls.append("application-get"))})
fusion = types.ModuleType("adsk.fusion")
fusion.Design = Design
adsk = types.ModuleType("adsk")
adsk.core = core
adsk.fusion = fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

output = io.StringIO()
try:
    with contextlib.redirect_stdout(output):
        exec(
            compile(request["code"], "<animation-inspect>", "exec"),
            {"__name__": "__main__", "__swarm_document__": target},
        )
    result = json.loads(output.getvalue())
    error = None
except Exception as exception:
    result = None
    error = type(exception).__name__ + ": " + str(exception)
print(json.dumps({
    "result": result,
    "error": error,
    "calls": calls,
    "mutations": mutations,
    "focusUnchanged": app.activeDocument is peer,
}, allow_nan=False))
`;
