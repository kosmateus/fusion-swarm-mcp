import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "../src/cad/methods/shared/document";
import {
  cadEntityBodyCandidatesPlan,
  cadEntityRootBodyContextPlan,
  cadEntityRootBodyContextTypingSources,
} from "../src/cad/methods/shared/entity-context";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../src/cad/types";
import { createPythonAdmission } from "../src/python";

interface BodyFixture {
  readonly entityToken: string;
  readonly name: string;
  readonly isValid: boolean;
  readonly isVisible: boolean;
  readonly isSolid: boolean;
  readonly boundingBox: {
    readonly min: readonly [number, number, number];
    readonly max: readonly [number, number, number];
  };
  readonly area: number;
  readonly volume: number;
}

interface OracleCase {
  readonly name: string;
  readonly bodies: readonly BodyFixture[];
  readonly result: { readonly entities: readonly Record<string, unknown>[] };
}

interface BodyOracle {
  readonly runtimeCommit: string;
  readonly runtimePath: string;
  readonly runtimeSha256: string;
  readonly compilerBase: string;
  readonly operation: string;
  readonly input: { readonly kind: "body" };
  readonly cases: readonly OracleCase[];
}

const oracle = JSON.parse(
  readFileSync(
    path.resolve("tests/fixtures/entity-list-root-body-oracle.json"),
    "utf8"
  )
) as BodyOracle;

const operation = oracle.operation;
const filename = "src/cad/methods/entity-list.py";
const describeSourceId = "entity-list.root-body.describe";
const handlerSourceId = "entity-list.root-body.handler";

const isRecord = (
  value: CadMethodBuildInput["data"]
): value is { readonly [key: string]: CadMethodBuildInput["data"] } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const assertRootBodyInput = (data: CadMethodBuildInput["data"]): void => {
  if (
    !isRecord(data) ||
    data["kind"] !== "body" ||
    Object.keys(data).length !== 1
  )
    throw new Error(
      "The private body-root profile requires exactly {kind: body}"
    );
};

const documentPinPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const methodDefinitions: readonly CadSourceDefinition[] = [
  ...cadDocumentPinDefinitions,
  ...cadEntityRootBodyContextPlan.definitions,
  ...cadEntityBodyCandidatesPlan.definitions,
  {
    symbol: "_cad_entity_list_root_body_description",
    sourceId: describeSourceId,
    dependencies: [],
  },
  {
    symbol: "entity_list_root_body",
    sourceId: handlerSourceId,
    dependencies: [
      { symbol: "_cad_entity_list_root_body_description" },
      { symbol: "_cad_entity_candidate_bodies" },
    ],
  },
];

const methodSources: readonly CadSourceReference[] = [
  ...cadDocumentPinSources,
  ...cadEntityRootBodyContextPlan.sources,
  ...cadEntityBodyCandidatesPlan.sources,
  {
    id: describeSourceId,
    filename,
    symbol: "_cad_entity_list_root_body_description",
  },
  {
    id: handlerSourceId,
    filename,
    symbol: "entity_list_root_body",
  },
];

const methodTypingSources: readonly CadSourceReference[] = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(({ symbol }) =>
    ["_CAD_FUSION", "Callable", "_CadProducts"].includes(symbol)
  ),
  ...cadEntityRootBodyContextTypingSources,
];

const assertQualifiedInput = ({ data }: CadMethodBuildInput): void =>
  assertRootBodyInput(data);

const privateBodyRootMethod: CadMethodModule = {
  operation,
  resultMode: "none",
  roots: (input) => {
    assertQualifiedInput(input);
    return [
      ...documentPinPlan(input.document).roots,
      "_cad_document_design",
      ...cadEntityRootBodyContextPlan.roots,
      "entity_list_root_body",
    ];
  },
  conditions: (input) => {
    assertQualifiedInput(input);
    return documentPinPlan(input.document).conditions;
  },
  definitions: methodDefinitions,
  sources: methodSources,
  typingSources: methodTypingSources,
  buildWrapper: ({ data, document }) => {
    assertRootBodyInput(data);
    const pinLiteral = JSON.stringify(document);
    if (!pinLiteral) throw new Error("An exact document pin is required");
    const pinPlan = documentPinPlan(document);
    return [
      "import adsk.core",
      "import json",
      "app = adsk.core.Application.get()",
      ...pinPlan.selectionLines({ pin: pinLiteral }),
      'doc = _cad_document_cast("adsk.core.Document", doc)',
      "design = _cad_document_design(doc)",
      "ctx = _cad_entity_root_body_context(doc, design)",
      "print(json.dumps(entity_list_root_body(ctx), allow_nan=False))",
      "",
    ].join("\n");
  },
};

const privateRuntime = createCadRuntime({
  sourceRoot: process.cwd(),
  methods: [privateBodyRootMethod],
});

const prepared = privateRuntime.prepare({
  operation,
  data: oracle.input,
  document: { name: "Root body profile", creationId: "root-body-doc" },
});

const requiredPayload = [
  "class _CadDocumentContext",
  "class _CadRootBodyContext",
  "def _cad_entity_root_body_context(",
  "def _cad_entity_candidate_bodies(",
  "def _cad_entity_list_root_body_description(",
  "def entity_list_root_body(",
  "self.doc.isValid",
  "self.design.parentDocument != self.doc",
  "component.bRepBodies",
  "entity.entityToken",
  "body.boundingBox",
  "body.area",
  "body.volume",
  "print(json.dumps(entity_list_root_body(ctx), allow_nan=False))",
] as const;

const excludedPayload = [
  "class CadContext",
  "class _CadQueryContext",
  "_cad_entity_native_body_snapshot",
  "_cad_entity_assert_body_valid",
  "_cad_entity_resolve_query",
  "_cad_resolve_basic_reference",
  "def _scope(",
  "def _proxy(",
  "_CAD_KINDS",
  "_CAD_ORIGINS",
  "FeatureHealthStates",
  "_cad_geometry",
  "healthState",
  "isSuppressed",
  "errorOrWarningMessage",
  "Mapping",
  "import math",
  "import re",
  "_cad_entity_list_cast",
] as const;

const assertRootBodyPayloadMinimum = (code: string): void => {
  for (const required of requiredPayload)
    assert.ok(code.includes(required), required);
  for (const excluded of excludedPayload)
    assert.equal(code.includes(excluded), false, excluded);

  const runtimeFunctions = [...code.matchAll(/^def ([A-Za-z_]\w*)\(/gm)]
    .map((match) => match[1])
    .sort();
  assert.deepEqual(runtimeFunctions, [
    "_cad_document_design",
    "_cad_document_pin_fields",
    "_cad_document_target_identity",
    "_cad_entity_candidate_bodies",
    "_cad_entity_list_root_body_description",
    "_cad_entity_root_body_context",
    "entity_list_root_body",
  ]);
  const runtimeClasses = [...code.matchAll(/^class ([A-Za-z_]\w*)/gm)]
    .map((match) => match[1])
    .sort();
  assert.deepEqual(runtimeClasses, [
    "_CadDocumentContext",
    "_CadRootBodyContext",
  ]);
  const descriptionStart = code.indexOf(
    "def _cad_entity_list_root_body_description("
  );
  const handlerStart = code.indexOf(
    "def entity_list_root_body(",
    descriptionStart
  );
  const description = code.slice(descriptionStart, handlerStart);
  assert.ok(descriptionStart >= 0);
  assert.ok(handlerStart > descriptionStart);
  assert.equal(description.includes("if "), false);
};

const python =
  process.env["REFERENCE_TEST_PYTHON"] ??
  process.env["FMCAD_REFERENCE_PYTHON"] ??
  process.env["FMCAD_PYTHON"] ??
  "python3";

const runFakeSdk = (
  code: string,
  fixture: Readonly<Record<string, unknown>>
): {
  readonly stdout?: string | null;
  readonly errorType?: string;
  readonly error?: string;
  readonly events: readonly string[];
} => {
  const encodedCode = Buffer.from(code, "utf8").toString("base64");
  const runner = [
    "import base64, builtins, json, sys, types",
    "events = []",
    "fixture = json.loads(sys.stdin.read())",
    "class Collection:",
    "    def __init__(self, values, label): self.values, self.label = values, label",
    "    @property",
    "    def count(self): events.append(self.label + '.count'); return len(self.values)",
    "    def item(self, index): events.append(self.label + '.item.' + str(index)); return self.values[index]",
    "class Point:",
    "    def __init__(self, xyz): self.x, self.y, self.z = xyz",
    "class BoundingBox:",
    "    objectType = 'adsk::core::BoundingBox3D'",
    "    def __init__(self, value): self.minPoint, self.maxPoint = Point(value['min']), Point(value['max'])",
    "class Root:",
    "    def __init__(self, bodies): self._bodies = Collection(bodies, 'bodies')",
    "    @property",
    "    def bRepBodies(self): events.append('root.bRepBodies'); return self._bodies",
    "class Design:",
    "    def __init__(self, root): self._root, self._parent = root, None",
    "    @staticmethod",
    "    def cast(value): events.append('Design.cast'); return value",
    "    @property",
    "    def rootComponent(self): events.append('design.rootComponent'); return self._root",
    "    @property",
    "    def parentDocument(self): events.append('design.parentDocument'); return self._parent",
    "class Products:",
    "    def __init__(self, design): self.design = design",
    "    def itemByProductType(self, product_type): events.append('products.itemByProductType'); return self.design",
    "class Document:",
    "    def __init__(self, design):",
    "        self.name = 'Root body profile'",
    "        self._creation_id = fixture.get('actualCreationId', 'root-body-doc')",
    "        self._is_valid = fixture.get('documentValid', True)",
    "        self.allDocumentReferences = Collection([], 'references')",
    "        self.products = Products(design)",
    "    @property",
    "    def creationId(self): events.append('doc.creationId'); return self._creation_id",
    "    @property",
    "    def isValid(self): events.append('doc.isValid'); return self._is_valid",
    "class Application:",
    "    @staticmethod",
    "    def get(): events.append('Application.get'); return app",
    "bodies = []",
    "for value in fixture.get('bodies', []):",
    "    body = types.SimpleNamespace(",
    "        objectType='adsk::fusion::BRepBody',",
    "        entityToken=value['entityToken'], name=value['name'],",
    "        isValid=value['isValid'], isVisible=value['isVisible'], isSolid=value['isSolid'],",
    "        boundingBox=BoundingBox(value['boundingBox']), area=value['area'], volume=value['volume'])",
    "    bodies.append(body)",
    "root = Root(bodies)",
    "design = Design(root)",
    "doc = Document(design)",
    "design._parent = doc if fixture.get('designMatchesDocument', True) else object()",
    "app = types.SimpleNamespace(documents=Collection([doc], 'documents'))",
    "adsk = types.ModuleType('adsk'); adsk.__path__ = []",
    "core = types.ModuleType('adsk.core'); fusion = types.ModuleType('adsk.fusion')",
    "core.Application = Application; fusion.Design = Design",
    "adsk.core, adsk.fusion = core, fusion",
    "sys.modules.update({'adsk': adsk, 'adsk.core': core, 'adsk.fusion': fusion})",
    "prepared_code = base64.b64decode('" + encodedCode + "').decode('utf-8')",
    "printed = []",
    "original_print = builtins.print",
    "builtins.print = lambda *args, **kwargs: printed.append(' '.join(str(arg) for arg in args))",
    "try:",
    "    exec(compile(prepared_code, '<prepared-entity-list-root-body>', 'exec'), globals())",
    "except BaseException as error:",
    "    outcome = {'errorType': type(error).__name__, 'error': str(error)}",
    "else:",
    "    outcome = {'stdout': printed[-1] if printed else None}",
    "finally:",
    "    builtins.print = original_print",
    "outcome['events'] = events",
    "original_print(json.dumps(outcome, allow_nan=False))",
  ].join("\n");
  const execution = spawnSync(python, ["-I", "-S", "-B", "-c", runner], {
    encoding: "utf8",
    input: JSON.stringify(fixture),
  });
  assert.equal(execution.status, 0, `${execution.stdout}\n${execution.stderr}`);
  return JSON.parse(execution.stdout.trim()) as ReturnType<typeof runFakeSdk>;
};

test("private entity.list root-body caller is minimal and matches the pinned oracle", async () => {
  assert.equal(
    oracle.runtimeCommit,
    "d4d5b6d127a89b9b05b325f235b4a56e478176ab"
  );
  assert.equal(oracle.runtimePath, "assets/cad/core.py");
  assert.equal(
    oracle.runtimeSha256,
    "35cd446efe4c9d7921972b88a84aa412673c87771291b79381165afba9197014"
  );
  assert.equal(oracle.compilerBase, "2970166763408db5c9ade33b72f605ac2e46f475");
  assert.equal(oracle.operation, "entity.list");
  assert.deepEqual(oracle.input, { kind: "body" });

  const code = prepared.request.code;
  assertRootBodyPayloadMinimum(code);
  assert.equal(prepared.request.resultMode, "none");
  assert.notEqual(prepared.request.activateDocument, true);
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(code).digest("hex")
  );
  assert.equal(prepared.artifact.script, code);
  for (const data of [
    { kind: "body", component: "Part" },
    { kind: "body", occurrence: "Assembly:1+Part:1" },
    { kind: "body", query: {} },
  ]) {
    assert.throws(
      () =>
        privateRuntime.prepare({
          operation,
          data,
          document: { name: "Root body profile", creationId: "root-body-doc" },
        }),
      /private body-root profile requires exactly/
    );
  }

  const unexpectedFunction =
    code + "\ndef _cad_entity_unused_geometry():\n    return None\n";
  assert.throws(() => assertRootBodyPayloadMinimum(unexpectedFunction));
  const unnecessaryBranch = code.replace(
    /result\[['"]isValid['"]\] = body\.isValid/,
    "if body.isValid:\n        result['isValid'] = body.isValid"
  );
  assert.notEqual(unnecessaryBranch, code);
  assert.throws(() => assertRootBodyPayloadMinimum(unnecessaryBranch));

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));

  for (const oracleCase of oracle.cases) {
    const execution = runFakeSdk(code, { bodies: oracleCase.bodies });
    assert.equal(
      execution.errorType,
      undefined,
      `${oracleCase.name}: ${execution.error}`
    );
    assert.deepEqual(JSON.parse(execution.stdout ?? "null"), oracleCase.result);

    const identityGuard = execution.events.indexOf("doc.isValid");
    const designGuard = execution.events.indexOf("design.parentDocument");
    const enumeration = execution.events.indexOf("root.bRepBodies");
    assert.ok(identityGuard >= 0, `${oracleCase.name}: document guard ran`);
    assert.ok(
      designGuard > identityGuard,
      `${oracleCase.name}: design guard order`
    );
    assert.ok(
      enumeration > designGuard,
      `${oracleCase.name}: guard before enumeration`
    );
  }

  const empty = oracle.cases.find(({ bodies }) => bodies.length === 0);
  assert.ok(empty);
  const emptyExecution = runFakeSdk(code, { bodies: empty.bodies });
  assert.equal(emptyExecution.events.includes("bodies.item.0"), false);

  const wrongDocument = runFakeSdk(code, {
    bodies: [],
    actualCreationId: "replacement-doc",
  });
  assert.equal(wrongDocument.errorType, "ValueError");
  assert.match(wrongDocument.error ?? "", /doc-id mismatch/);
  assert.equal(wrongDocument.events.includes("root.bRepBodies"), false);

  const invalidDocument = runFakeSdk(code, {
    bodies: [],
    documentValid: false,
  });
  assert.equal(invalidDocument.errorType, "RuntimeError");
  assert.match(invalidDocument.error ?? "", /identity changed/);
  assert.equal(invalidDocument.events.includes("root.bRepBodies"), false);

  const designMismatch = runFakeSdk(code, {
    bodies: [],
    designMatchesDocument: false,
  });
  assert.equal(designMismatch.errorType, "RuntimeError");
  assert.match(designMismatch.error ?? "", /Design no longer belongs/);
  assert.equal(designMismatch.events.includes("root.bRepBodies"), false);

  const missingArea = code.replace(
    'result["area"] = {"value": float(body.area), "units": "cm^2"}',
    ""
  );
  assert.notEqual(missingArea, code);
  const missingAreaExecution = runFakeSdk(missingArea, {
    bodies: oracle.cases[0]!.bodies,
  });
  const missingAreaResult = JSON.parse(
    missingAreaExecution.stdout ?? "null"
  ) as { entities: Record<string, unknown>[] };
  assert.equal(Object.hasOwn(missingAreaResult.entities[0]!, "area"), false);
  assert.notDeepEqual(missingAreaResult, oracle.cases[0]!.result);

  const missingIdentityGuard = code.replace(
    "if not self.doc.isValid or self.doc.creationId != self._document_creation_id:",
    "if False:"
  );
  assert.notEqual(missingIdentityGuard, code);
  const identityMutation = runFakeSdk(missingIdentityGuard, {
    bodies: [],
    documentValid: false,
  });
  assert.equal(identityMutation.errorType, undefined);
  assert.deepEqual(JSON.parse(identityMutation.stdout ?? "null"), {
    entities: [],
  });
});
