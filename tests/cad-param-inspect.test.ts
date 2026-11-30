import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/param-inspect";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import type { DocumentPin, JsonValue } from "../src/contracts";

const sourceRoot = resolve(__dirname, "../..");
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
const document = { name: "Parameter fixture", creationId: "parameter-fixture" };

const harness = String.raw`
import json, sys, types

request = json.load(sys.stdin)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")
app = None

class Application:
    @staticmethod
    def get():
        return app

class Design:
    @staticmethod
    def cast(value):
        return value

core.Application = Application
core.Base = type("Base", (), {})
fusion.Design = Design
adsk.core, adsk.fusion = core, fusion
sys.modules.update({
    "adsk": adsk,
    "adsk.core": core,
    "adsk.fusion": fusion,
})

class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]

class Attributes:
    def __init__(self, values):
        self.values = values
    def itemByName(self, group, name):
        value = self.values.get((group, name))
        return types.SimpleNamespace(value=value) if value is not None else None

class Parameter:
    def __init__(self, name, unit, expression, value, text_value, comment, metadata):
        self.name, self.unit, self.expression = name, unit, expression
        self._value, self.textValue, self.comment = value, text_value, comment
        self.attributes = Attributes(metadata)
    @property
    def value(self):
        if self.unit.lower() == "text":
            raise AssertionError("text parameters must not read numeric value")
        return self._value

def parameter(name, unit, expression, value, text_value, comment, metadata):
    return Parameter(
        name, unit, expression, value, text_value, comment,
        {("fmcad.parameter", "metadata"): json.dumps(metadata)} if metadata else {},
    )

primary = parameter(
    "primary", "mm", "12 mm", 1.2, None, "primary comment",
    {"source": "fixture-primary", "rank": 1},
)
model = parameter(
    "model-dimension", "mm", "25 mm", 2.5, None, "model comment",
    {"source": "fixture-model"},
)
secondary = parameter(
    "secondary", "cm", "2 cm", 2.0, None, "secondary comment",
    {"source": "fixture-secondary"},
)
label = parameter(
    "label", "Text", "'alpha'", None, "alpha", "text comment",
    {"source": "fixture-text"},
)
user_parameters = [primary, secondary, label]
all_parameters = [primary, model, secondary, label]
if request["mode"] == "ambiguous":
    user_parameters.append(parameter("primary", "mm", "99 mm", 9.9, None, "", {}))

class Document:
    name = "Parameter fixture"
    creationId = "parameter-fixture"
    isValid = True
    allDocumentReferences = Collection([])
    def __init__(self, design):
        self.products = types.SimpleNamespace(
            itemByProductType=lambda product_type: design
        )

document = Document(None)
design = types.SimpleNamespace(
    parentDocument=document,
    rootComponent=object(),
    userParameters=Collection(user_parameters),
    allParameters=Collection(all_parameters),
)
document.products = types.SimpleNamespace(
    itemByProductType=lambda product_type: design
)
app = types.SimpleNamespace(
    documents=Collection([document]),
    activeDocument=document,
)

try:
    globals()["__swarm_document__"] = document
    exec(compile(request["source"], "<param-inspect>", "exec"), globals())
except Exception as error:
    print(json.dumps({"error": type(error).__name__ + ": " + str(error)}))
`;

const prepare = (data: JsonValue, pin: DocumentPin = document) =>
  runtime.prepare({
    operation: "param.inspect",
    data,
    document: pin,
    requestId: "param-inspect-offline",
  });

const nativeFor = (prepared: ReturnType<typeof prepare>) =>
  preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    prepared.request.typeCheckPrelude
  );

test("param.inspect uses the checked background document binding", () => {
  const prepared = prepare({});
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.match(
    prepared.request.code,
    /doc = _cad_document_cast\("object", globals\(\)\["__swarm_document__"\]\)/
  );
  assert.doesNotMatch(
    prepared.request.code,
    /Application\.get\(\)|_cad_document_target|\.documents\.item\(/
  );
});

test("param.inspect print-only inputs omit Native caller-result capture", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const data of [
    { includeModel: true, names: ["d1"] },
    { includeModel: true },
  ]) {
    const prepared = prepare(data);
    assert.equal(prepared.request.resultMode, "none");

    const native = nativeFor(prepared);
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    assert.doesNotMatch(native.code, /activeDocument|\.activate\(/);
    assert.match(native.code, /"__swarm_document__": _swarm_document/);
    assert.match(native.code, /"returnValue": None/);
    assert.equal(native.code.includes('_swarm_scope["_mcp_result"]'), false);
    assert.equal(
      native.code.includes('_swarm_scope.get("_mcp_result")'),
      false
    );
    assert.equal(native.code.includes("str(_swarm_scope"), false);
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
});

const run = (data: JsonValue, mode = "normal") => {
  const prepared = prepare(data);
  const execution = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", harness],
    {
      input: JSON.stringify({ source: prepared.request.code, mode }),
      encoding: "utf8",
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );
  assert.equal(execution.error, undefined, execution.error?.message);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  return {
    prepared,
    result: JSON.parse(execution.stdout) as Record<string, unknown>,
  };
};

test("param.inspect NameCID caller omits generic document pin typing", () => {
  const pin = {
    name: "SwarmMigration-param-inspect-20261129-luna023",
    creationId: "5c34e542-1b66-4efb-9c34-7a34a3c5c03a",
  };
  const prepared = prepare(
    {
      includeModel: true,
      names: [
        "PI_Secondary",
        "PI_Primary",
        "PI_Label",
        "d2",
        "d1",
        "PI_Secondary",
      ],
    },
    pin
  );
  const source = prepared.request.code;
  const native = nativeFor(prepared);

  assertBoundDocument(source, pin);
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.equal([...source.matchAll(/from typing import cast as /g)].length, 1);
  assert.doesNotMatch(native.code, /TYPE_CHECKING|TypeVar as _CAD_TYPEVAR/);
  assert.equal(
    [
      ...(prepared.request.typeCheckPrelude ?? "").matchAll(
        /from typing import TypeVar as _CAD_TYPEVAR/g
      ),
    ].length,
    1
  );
  for (const excluded of [
    "_CAD_GENERIC",
    "_CadPinDocumentT",
    "_CadPinApplicationT",
    "class _CadPinDocuments",
    "class _CadPinApplication",
    "_CadPinDocuments[",
    "_CadPinApplication[",
  ]) {
    assert.equal(source.includes(excluded), false, excluded);
  }
});

const assertBoundDocument = (source: string, pin: DocumentPin = document) => {
  assert.match(
    source,
    /doc = _cad_document_cast\("object", globals\(\)\["__swarm_document__"\]\)/
  );
  assert.doesNotMatch(
    source,
    /request\[['"]document['"]\]|document_pin|_cad_document_pin_|_cad_document_target|Application\.get\(\)|\.documents\.item\(/
  );
  assert.doesNotMatch(source, new RegExp(JSON.stringify(pin.name)));
  assert.doesNotMatch(source, new RegExp(JSON.stringify(pin.creationId)));
};

test("param.inspect uses only its basic context and canonical snapshot closure", async () => {
  const prepared = prepare({});
  const source = prepared.request.code;

  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assertBoundDocument(source);
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(source).digest("hex")
  );
  assert.match(source, /design\.userParameters/);
  assert.match(
    source,
    /_cad_parameter_snapshot\(design\.userParameters\.item\(index\)\)/
  );
  for (const required of [
    "def _cad_parameter_snapshot(",
    "def _cad_parameter_snapshot_record(",
    'doc = _cad_document_cast("object", globals()["__swarm_document__"])',
    "_ENTITY_PARAMETER_GROUP",
  ]) {
    assert.ok(source.includes(required), required);
  }
  for (const excluded of [
    /def _param_inspect\(/,
    /def _cad_unique\(/,
    /unknown = data\.keys/,
    /includeModel must be boolean/,
    /names must be an array/,
    "def _cad_entity_context(",
    "def _cad_items(",
    "class CadContext:",
    "def _entity_fields(",
    "def _cad_owner(",
    "def _cad_kind(",
    "class _CadQueryContext",
    "def _entity_query(",
    "def _entity_geometry(",
    "def _entity_resolve_reference(",
    "def _cad_document_target_identity(",
    "def _cad_document_target(",
    "_cad_document_pin_",
    "document_pin",
    "allDocumentReferences",
    "class _CadApplication",
    "list[_CadDocument] | tuple[_CadDocument",
    "isinstance(collection, (list, tuple))",
    "fileId",
    "version",
    "dataFile",
    "doc-file-id",
    "_CadPinFileDataFile",
    "_CadPinVersionDataFile",
    "_CadPinFileIdDocument",
    "_CadPinVersionDocument",
    "_CadDataFile",
    "_cad_parameter_info",
    "CadContext",
  ]) {
    if (typeof excluded === "string")
      assert.equal(source.includes(excluded), false, excluded);
    else assert.doesNotMatch(source, excluded);
  }

  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const native = nativeFor(prepared);
  await admission.check(admission.prepare(native.admissionCode));
  assert.equal(
    [...native.code.matchAll(/_swarm_documents\.item\(i\)/g)].length,
    1
  );
  assert.doesNotMatch(native.code, /activeDocument|\.activate\(/);
  const nativeChecked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(nativeChecked.report.status, "passed");
  assert.deepEqual(nativeChecked.report.diagnostics, []);
});

test("param.inspect preserves default order, caller name order, and metadata", () => {
  const { prepared: defaultPrepared, result: defaults } = run({});
  assertBoundDocument(defaultPrepared.request.code);
  assert.deepEqual(Object.keys(defaults), ["parameters"]);
  assert.deepEqual(
    (defaults["parameters"] as Record<string, unknown>[]).map(
      (item) => item["name"]
    ),
    ["primary", "secondary", "label"]
  );

  const { prepared: namesPrepared, result } = run({
    names: ["secondary", "primary", "secondary"],
  });
  assertBoundDocument(namesPrepared.request.code);
  assert.deepEqual(
    (result["parameters"] as Record<string, unknown>[]).map(
      (item) => item["name"]
    ),
    ["secondary", "primary", "secondary"]
  );
  assert.deepEqual(result["parameters"], [
    {
      name: "secondary",
      expression: "2 cm",
      unit: "cm",
      value: 2,
      valueType: "numeric",
      valueUnits: "Fusion internal units (cm, rad, kg, s)",
      comment: "secondary comment",
      metadata: { source: "fixture-secondary" },
    },
    {
      name: "primary",
      expression: "12 mm",
      unit: "mm",
      value: 1.2,
      valueType: "numeric",
      valueUnits: "Fusion internal units (cm, rad, kg, s)",
      comment: "primary comment",
      metadata: { source: "fixture-primary", rank: 1 },
    },
    {
      name: "secondary",
      expression: "2 cm",
      unit: "cm",
      value: 2,
      valueType: "numeric",
      valueUnits: "Fusion internal units (cm, rad, kg, s)",
      comment: "secondary comment",
      metadata: { source: "fixture-secondary" },
    },
  ]);
});

test("param.inspect compiles only the named model-parameter path", async () => {
  const { prepared, result } = run({
    includeModel: true,
    names: ["model-dimension", "primary", "model-dimension"],
  });
  const source = prepared.request.code;
  const parameters = result["parameters"] as Record<string, unknown>[];
  assertBoundDocument(source);

  assert.deepEqual(
    parameters.map((item) => item["name"]),
    ["model-dimension", "primary", "model-dimension"]
  );
  assert.deepEqual(parameters[0], {
    name: "model-dimension",
    expression: "25 mm",
    unit: "mm",
    value: 2.5,
    valueType: "numeric",
    valueUnits: "Fusion internal units (cm, rad, kg, s)",
    comment: "model comment",
    metadata: { source: "fixture-model" },
  });
  assert.ok(source.includes("def _param_inspect_names("));
  assert.ok(source.includes("design.allParameters"));
  assert.doesNotMatch(
    source,
    /def _param_inspect\(|unknown = data\.keys|includeModel must be boolean|names must be an array/
  );
  for (const excluded of [
    "def _param_inspect(",
    "def _cad_parameter_info(",
    "design.userParameters",
    "parameters = [collection.item(index) for index in range(collection.count)]",
    "parameter for parameter in parameters if parameter.name == name",
  ]) {
    assert.equal(source.includes(excluded), false, excluded);
  }

  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const native = nativeFor(prepared);
  await admission.check(admission.prepare(native.admissionCode));
});

test("param.inspect emits no parameter code for an empty named model selection", async () => {
  const { prepared, result } = run({ includeModel: true, names: [] });

  assert.deepEqual(result["parameters"], []);
  assertBoundDocument(prepared.request.code);
  for (const excluded of [
    "def _param_inspect(",
    "def _param_inspect_names(",
    "def _cad_parameter_snapshot(",
    "def _cad_parameter_info(",
    "design.allParameters",
    "design.userParameters",
  ]) {
    assert.equal(prepared.request.code.includes(excluded), false, excluded);
  }
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const native = nativeFor(prepared);
  assert.doesNotMatch(
    native.code,
    /TYPE_CHECKING|TypeVar as _CAD_TYPEVAR|class _CadProducts/
  );
  await admission.check(admission.prepare(native.admissionCode));
});

test("param.inspect selects optional pin guards only for pinned file identity", async () => {
  const filePin = prepare({}, { ...document, fileId: "parameter-file" });
  const versionPin = prepare(
    {},
    { ...document, fileId: "parameter-file", version: 3 }
  );
  for (const prepared of [filePin, versionPin]) {
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    assertBoundDocument(prepared.request.code, prepared.request.document);
    assert.doesNotMatch(
      prepared.request.code,
      /fileId|version|dataFile|_cad_document_pin_/
    );
  }

  const fileNative = nativeFor(filePin);
  const versionNative = nativeFor(versionPin);
  assert.match(
    fileNative.code,
    /_swarm_assert_file\(_swarm_document\.dataFile\)/
  );
  assert.doesNotMatch(fileNative.code, /versionNumber/);
  assert.match(versionNative.code, /versionNumber/);
  assert.match(versionNative.code, /DOCUMENT_VERSION_MISMATCH/);
  assert.doesNotMatch(
    fileNative.code + versionNative.code,
    /activeDocument|\.activate\(/
  );

  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const native of [fileNative, versionNative]) {
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
});

test("param.inspect includes model parameters only when requested and reads text values", async () => {
  const { prepared, result } = run({ includeModel: true });
  assertBoundDocument(prepared.request.code);
  const parameters = result["parameters"] as Record<string, unknown>[];
  assert.deepEqual(
    parameters.map((item) => item["name"]),
    ["primary", "model-dimension", "secondary", "label"]
  );
  assert.deepEqual(parameters[1], {
    name: "model-dimension",
    expression: "25 mm",
    unit: "mm",
    value: 2.5,
    valueType: "numeric",
    valueUnits: "Fusion internal units (cm, rad, kg, s)",
    comment: "model comment",
    metadata: { source: "fixture-model" },
  });
  assert.deepEqual(parameters[3], {
    name: "label",
    expression: "'alpha'",
    unit: "Text",
    value: "alpha",
    valueType: "text",
    valueUnits: null,
    comment: "text comment",
    metadata: { source: "fixture-text" },
  });
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const native = nativeFor(prepared);
  assert.doesNotMatch(
    native.code,
    /TYPE_CHECKING|TypeVar as _CAD_TYPEVAR|class _CadProducts/
  );
  await admission.check(admission.prepare(native.admissionCode));
});

test("param.inspect fails closed for malformed, missing, or ambiguous names", () => {
  assert.throws(
    () => prepare({ names: "primary" }),
    /names must be an array of parameter names/
  );
  assert.throws(
    () => prepare({ names: ["primary", 1] }),
    /names must be an array of parameter names/
  );
  assert.throws(
    () => prepare({ includeModel: 1 }),
    /includeModel must be boolean/
  );
  assert.throws(
    () => prepare({ unexpected: true }),
    /unsupported inputs: \['unexpected'\]/
  );
  assert.match(
    run({ names: ["missing"] }).result["error"] as string,
    /Parameter missing: expected one match, found 0/
  );
  assert.match(
    run({ names: ["primary"] }, "ambiguous").result["error"] as string,
    /Parameter primary: expected one match, found 2/
  );
});
