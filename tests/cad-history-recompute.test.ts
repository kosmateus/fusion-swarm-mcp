import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { createPythonAdmission } from "../src/python";

test("historical recompute oracle retains the exact frozen function sources", () => {
  const run = spawnSync(
    "python3",
    [
      "-I",
      "-c",
      `import ast, hashlib
from pathlib import Path
source = Path("tests/fixtures/cad-history-recompute-oracle.py").read_text()
expected = {
    "_assembly_history": "641267113560ae91bb7d63f6452176aab4c38388f6d86339470cae3b91055984",
    "_cad_fields": "10fa5ff6c5bfa11323d0199c4ab6d04135ee7dd2bc1175f123ae9195cbe3cf9e",
    "_cad_require_result": "94bd3bd291688a8830a0334bd4c8e87394cfcadd5c9225c47a5250dc114dace7",
}
for node in ast.parse(source).body:
    if isinstance(node, ast.FunctionDef):
        text = ast.get_source_segment(source, node)
        assert hashlib.sha256(text.encode()).hexdigest() == expected.pop(node.name), node.name
assert not expected
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(run.status, 0, run.stderr);
});

test("narrow compute phase passes strict SDK admission", async () => {
  const source = readFileSync("src/cad/methods/history-recompute.py", "utf8");
  const admission = createPythonAdmission({
    typingRoot: resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare("import adsk.fusion\n" + source));
});

test("recompute preserves historical exact failure semantics and precedes health readback", () => {
  const oracle = readFileSync(
    "tests/fixtures/cad-history-recompute-oracle.py",
    "utf8"
  );
  const source = readFileSync("src/cad/methods/history-recompute.py", "utf8");
  const run = spawnSync(
    "python3",
    [
      "-I",
      "-c",
      `import types
historical = {}
exec(${JSON.stringify(oracle)}, historical)
candidate = {}
exec(${JSON.stringify(source)}, candidate)
for returned in [True, False, None, 0, "", []]:
    results = []
    for old in [True, False]:
        trace = []
        class Design:
            def computeAll(self):
                trace.append("compute")
                return returned
        design = Design()
        def report(ctx, data, recomputed=False):
            trace.append("health")
            assert data == {}
            return {"recomputed": recomputed}
        historical["_assembly_history_check"] = report
        try:
            if old:
                result = historical["_assembly_history"](types.SimpleNamespace(design=design), {}, "recompute")
            else:
                candidate["_history_recompute"](design)
                result = report(None, {}, recomputed=True)
            results.append(("ok", result, trace))
        except Exception as error:
            results.append((type(error).__name__, str(error), trace))
    assert results[0] == results[1], (returned, results)
    assert results[0][2] == (["compute"] if returned is False or returned is None else ["compute", "health"])
trace = []
class BrokenDesign:
    def computeAll(self):
        trace.append("compute")
        raise RuntimeError("SDK refused recompute")
try:
    candidate["_history_recompute"](BrokenDesign())
except RuntimeError as error:
    assert str(error) == "SDK refused recompute"
else:
    raise AssertionError("SDK failure was swallowed")
assert trace == ["compute"]
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(run.status, 0, run.stderr);
});
