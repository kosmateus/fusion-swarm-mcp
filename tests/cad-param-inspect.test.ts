import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/param-inspect";
import { createPythonAdmission } from "../src/python";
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

const assertKnownDictionaryPin = (source: string, pin: DocumentPin) => {
  assert.ok(
    source.includes(`pin: dict[str, object] = ${JSON.stringify(pin)}`),
    "the host-validated document pin is emitted as a Python dictionary literal"
  );
  assert.match(
    source,
    /cad_document_name, cad_document_creation_id = _cad_document_pin_fields\(pin\)/
  );
  assert.doesNotMatch(
    source,
    /request\["document"\]|def _cad_document_pin_names|def _cad_document_pin_identity|if not isinstance\(pin, dict\)/
  );
};

test("param.inspect NameCID caller uses the known dictionary pin without generic typing", () => {
  const pin = {
    name: "SwarmMigration-param-inspect-20261129-luna023",
    creationId: "5c34e542-1b66-4efb-9c34-7a34a3c5c03a",
  };
  const source = prepare(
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
  ).request.code;

  assertKnownDictionaryPin(source, pin);
  assert.match(source, /^app = adsk\.core\.Application\.get\(\)$/m);
  assert.match(source, /^_cad_cast = _cad_document_cast$/m);
  assert.equal([...source.matchAll(/from typing import cast as /g)].length, 1);
  assert.match(
    source,
    /doc = _cad_document_target_identity\(\[app\.documents\.item\(index\) for index in range\(app\.documents\.count\)\]/
  );
  for (const excluded of [
    "_CAD_GENERIC",
    "_CAD_TYPEVAR",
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

const assertNameCreationPin = (source: string) => {
  assertKnownDictionaryPin(source, document);
  assert.match(
    source,
    /cad_document_name, cad_document_creation_id = _cad_document_pin_fields\(pin\)/
  );
  assert.doesNotMatch(
    source,
    /_cad_document_pin_identity|cad_document_pin,\s*cad_document_name/
  );
  assert.match(
    source,
    /doc = _cad_document_target_identity\(\[.*\.documents\.item\(index\) for index in range\(.*\.documents\.count\)\], cad_document_name, cad_document_creation_id\)/
  );
  assert.match(source, /\.allDocumentReferences\.count/);
  assert.match(source, /doc-id mismatch for document/);
  assert.doesNotMatch(
    source,
    /_cad_document_target\(|fileId|version|dataFile|doc-file-id|_CadPinFileDataFile|_CadPinVersionDataFile|_CadPinFileIdDocument|_CadPinVersionDocument|_CadDataFile/
  );
};

test("param.inspect selects only the default user-parameter snapshot closure", async () => {
  const prepared = prepare({});
  const source = prepared.request.code;

  assert.deepEqual(prepared.request.document, document);
  assertNameCreationPin(source);
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(source).digest("hex")
  );
  for (const required of [
    "def _cad_parameter_snapshot(",
    "def _cad_document_pin_fields(",
    "def _cad_document_target_identity(",
    "_ENTITY_PARAMETER_GROUP",
    "design.userParameters.item(index)",
    "for index in range(design.userParameters.count)",
  ]) {
    assert.ok(source.includes(required), required);
  }
  for (const excluded of [
    "def _param_inspect(",
    "def _param_inspect_names(",
    "def _cad_unique(",
    "design.allParameters",
    "unknown = data.keys()",
    "names = data.get(",
    "request = _cad_cast(",
    "isinstance(pin, dict)",
    "_cad_document_pin_identity",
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
    "def _cad_document_target(",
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
    assert.equal(source.includes(excluded), false, excluded);
  }

  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(source));
});

test("param.inspect preserves default order, caller name order, and metadata", () => {
  const { prepared: defaultPrepared, result: defaults } = run({});
  assertNameCreationPin(defaultPrepared.request.code);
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
  const namesSource = namesPrepared.request.code;
  assertNameCreationPin(namesSource);
  assert.match(
    namesSource,
    /result = _param_inspect_names\(\[design\.userParameters\.item\(index\) for index in range\(design\.userParameters\.count\)\], \["secondary","primary","secondary"\]\)/
  );
  assert.doesNotMatch(
    namesSource,
    /def _param_inspect\(|design\.allParameters/
  );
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
  assertNameCreationPin(source);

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
  assert.match(
    source,
    /result = _param_inspect_names\(\[design\.allParameters\.item\(index\) for index in range\(design\.allParameters\.count\)\], \["model-dimension","primary","model-dimension"\]\)/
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
  await admission.check(admission.prepare(source));
});

test("param.inspect emits no parameter code for an empty named model selection", async () => {
  const { prepared, result } = run({ includeModel: true, names: [] });

  assert.deepEqual(result["parameters"], []);
  assertNameCreationPin(prepared.request.code);
  for (const excluded of [
    "def _param_inspect(",
    "def _param_inspect_model_names(",
    "def _cad_parameter_snapshot(",
    "def _cad_parameter_info(",
    "_cad_cast = _cad_document_cast",
    "design.allParameters",
    "design.userParameters",
  ]) {
    assert.equal(prepared.request.code.includes(excluded), false, excluded);
  }
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
});

test("param.inspect selects optional pin guards only for pinned file identity", async () => {
  const filePin = prepare({}, { ...document, fileId: "parameter-file" });
  assert.match(filePin.request.code, /doc-file-id mismatch/);
  assert.match(filePin.request.code, /_cad_document_pin_verify_file_id/);
  assert.doesNotMatch(
    filePin.request.code,
    /versionNumber|_CadPinVersionDataFile/
  );

  const versionPin = prepare(
    {},
    { ...document, fileId: "parameter-file", version: 3 }
  );
  assert.match(versionPin.request.code, /doc-file-id mismatch/);
  assert.match(versionPin.request.code, /document\.version mismatch/);
  assert.match(versionPin.request.code, /versionNumber/);
  assert.match(versionPin.request.code, /_cad_document_pin_verify_version/);

  for (const [source, pin] of [
    [filePin.request.code, { ...document, fileId: "parameter-file" }],
    [
      versionPin.request.code,
      { ...document, fileId: "parameter-file", version: 3 },
    ],
  ] as const) {
    assertKnownDictionaryPin(source, pin);
    assert.match(source, /_CAD_GENERIC/);
    assert.match(source, /_CAD_TYPEVAR/);
    assert.match(source, /_CadPinApplicationT/);
    assert.match(source, /_cad_cast\("_CadPinApplication\[/);
    assert.match(source, /^_cad_cast = _cad_document_cast$/m);
    assert.equal(
      [...source.matchAll(/from typing import cast as /g)].length,
      1
    );
  }

  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(filePin.request.code));
  await admission.check(admission.prepare(versionPin.request.code));
});

test("param.inspect preserves escaped strings in known dictionary pin literals", async () => {
  const pin = {
    name: 'Parameter "fixture" \\ Δ',
    creationId: "parameter-'fixture'-\\id",
  };
  const source = prepare({}, pin).request.code;

  assertKnownDictionaryPin(source, pin);
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(source));
});

test("param.inspect includes model parameters only when requested and reads text values", async () => {
  const { prepared, result } = run({ includeModel: true });
  const source = prepared.request.code;
  assertNameCreationPin(source);
  assert.match(
    source,
    /_cad_parameter_snapshot\(design\.allParameters\.item\(index\)\)/
  );
  assert.doesNotMatch(
    source,
    /def _param_inspect\(|def _param_inspect_names\(|def _cad_unique\(|design\.userParameters|names = data\.get\(/
  );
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
  await admission.check(admission.prepare(prepared.request.code));
});

test("param.inspect fails closed for malformed, missing, or ambiguous names", () => {
  assert.match(
    run({ names: "primary" }).result["error"] as string,
    /names must be an array of parameter names/
  );
  assert.match(
    run({ names: ["primary", 1] }).result["error"] as string,
    /names must be an array of parameter names/
  );
  assert.match(
    run({ includeModel: 1 }).result["error"] as string,
    /includeModel must be boolean/
  );
  assert.match(
    run({ unexpected: true }).result["error"] as string,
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
