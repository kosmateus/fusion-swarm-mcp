import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

const source = readFileSync(
  join(process.cwd(), "src/cad/methods/simulation-capabilities.py"),
  "utf8"
);

const harness = `
import ast, importlib, json, sys, types

request = json.load(sys.stdin)
tree = ast.parse(request['source'])
functions = {node.name for node in tree.body if isinstance(node, ast.FunctionDef)}
assert functions == {'_simulation_capabilities'}, functions
imports = sorted(ast.unparse(node) for node in tree.body if isinstance(node, (ast.Import, ast.ImportFrom)))
assert imports == ['import importlib'], imports
assert not any(isinstance(node, (ast.ClassDef, ast.Assign)) for node in tree.body)
import_calls = []
namespace = {}
exec(compile(request['source'], 'simulation_capabilities.py', 'exec'), namespace)

class Preview:
    """This class is a preview feature. Do not use it in distributed programs."""

    def __init__(self):
        raise AssertionError('No preview construction')

    @staticmethod
    def get(*args):
        raise AssertionError('No get-or-create product access')

    def solve(self):
        raise AssertionError('No solve')

def import_module(name):
    import_calls.append(name)
    mode = request['mode']
    if mode == 'missing':
        raise ModuleNotFoundError('adsk.sim')
    if mode == 'failure':
        raise RuntimeError('binary unavailable')
    if mode == 'preview':
        return types.SimpleNamespace(**{
            name: Preview for name in (
                'Simulations', 'SimulationModel', 'SimulationModels', 'Studies', 'Study'
            )
        })
    if mode == 'stripped-doc':
        return types.SimpleNamespace(Study=type('Study', (), {'__doc__': None}))
    raise AssertionError('Unknown fixture mode')

namespace['importlib'].import_module = import_module
try:
    result = namespace['_simulation_capabilities'](object(), {})
    response = {'result': result, 'importCalls': import_calls}
except Exception as exc:
    response = {
        'error': type(exc).__name__ + ': ' + str(exc),
        'importCalls': import_calls,
    }
json.dump(response, sys.stdout)
`;

const run = (mode: string) => {
  const result = spawnSync("python3", ["-I", "-c", harness], {
    input: JSON.stringify({ source, mode }),
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    error?: string;
    importCalls: string[];
    result?: Record<string, unknown>;
  };
};

test("available SDK module reports preview class discovery without invoking simulation APIs", () => {
  const response = run("preview");
  const result = response.result!;
  const classes = result["classes"] as Record<string, unknown>[];

  assert.deepEqual(response.importCalls, ["adsk.sim"]);
  assert.deepEqual(Object.keys(result).sort(), [
    "classes",
    "entitlement",
    "importError",
    "limitations",
    "module",
    "moduleAvailable",
    "nativeExamples",
    "productAccessed",
    "profile",
    "stableFEASolve",
  ]);
  assert.equal(result["profile"], "stable-distributed");
  assert.equal(result["moduleAvailable"], true);
  assert.equal(result["importError"], null);
  assert.equal(result["productAccessed"], false);
  assert.equal(result["entitlement"], "notChecked");
  assert.deepEqual(
    classes.map((item) => item["name"]),
    ["Simulations", "SimulationModel", "SimulationModels", "Studies", "Study"]
  );
  assert.ok(
    classes.every(
      (item) =>
        item["available"] === true &&
        item["preview"] === true &&
        item["runtimeDocMarksPreview"] === true &&
        item["supported"] === false
    )
  );
  assert.equal(
    (result["stableFEASolve"] as Record<string, unknown>)["available"],
    false
  );
  assert.deepEqual(result["limitations"], [
    "Module presence is not solve support or entitlement evidence.",
    "All known Simulation/Study APIs are preview and not for distributed programs.",
    "No study creation, editing, meshing, solving, results access or workspace activation.",
    "Simulations.get is deliberately not called: it can create a product.",
    "Joint sampling is kinematic evidence, not FEA or dynamics.",
  ]);
});

test("missing simulation module is distinct from entitlement and solve support", () => {
  const response = run("missing");
  const result = response.result!;
  const classes = result["classes"] as Record<string, unknown>[];

  assert.equal(result["moduleAvailable"], false);
  assert.match(
    result["importError"] as string,
    /^ModuleNotFoundError: adsk\.sim$/
  );
  assert.equal(result["entitlement"], "notChecked");
  assert.equal(
    (result["stableFEASolve"] as Record<string, unknown>)["available"],
    false
  );
  assert.ok(
    classes.every(
      (item) =>
        item["available"] === false &&
        item["preview"] === true &&
        item["supported"] === false
    )
  );
});

test("module import failures are reported instead of hidden", () => {
  const response = run("failure");

  assert.match(
    response.result?.["importError"] as string,
    /binary unavailable/
  );
  assert.equal(response.result?.["moduleAvailable"], false);
});

test("runtime documentation cannot promote a known preview class", () => {
  const response = run("stripped-doc");
  const study = (response.result?.["classes"] as Record<string, unknown>[])[4]!;

  assert.equal(study["available"], true);
  assert.equal(study["preview"], true);
  assert.equal(study["runtimeDocMarksPreview"], false);
  assert.match(study["statusSource"] as string, /known SDK specification/);
  assert.equal(study["supported"], false);
});
