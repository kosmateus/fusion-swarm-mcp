import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { decodeExecuteRequest } from "../src/contracts";
import { preparePinnedPython } from "../src/runtime/python";
import { createPythonAdmission } from "../src/python";
import { cadMethod } from "../src/cad/methods/measure-draft";

const sourceRoot = process.cwd();
const fixture = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/measure-draft-input.json"),
    "utf8"
  )
) as {
  document: DocumentPin;
  data: JsonValue;
  expected: {
    faceCount: number;
    pullCount: number;
    violationCount: number;
    demoldableByDraft: boolean;
    demoldableIsNotDraftAlone: boolean;
    signedDraftByFaceAndPull: Record<string, number>;
  };
};
const payloadEvidence = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/measure-draft-payload-evidence.json"),
    "utf8"
  )
) as {
  qualification: string;
  methodSourceBlobs: Record<string, string>;
  sdkDefinitions: {
    repositoryCommit: string;
    snapshotSha256: string;
  };
  variants: Record<
    "analytic" | "native",
    {
      callerSha256: string;
      callerBytes: number;
      nativeWireSha256: string;
      nativeBytes: number;
      typePreludeSha256: string;
      strictAdmission: string;
    }
  >;
  rootGrant: {
    status: string;
  };
  liveFusionExecution: string;
  exactTargetReadback: string;
  fixtureCleanup: string;
};

const runtime = createCadRuntime({
  sourceRoot,
  methods: [cadMethod],
});
const python =
  process.env["FMCAD_PYTHON"] ??
  process.env["REFERENCE_TEST_PYTHON"] ??
  "python3";

const gitBlob = (path: string) => {
  const contents = readFileSync(resolve(sourceRoot, path));
  return createHash("sha1")
    .update(`blob ${contents.length}\0`)
    .update(contents)
    .digest("hex");
};

const prepare = (data: JsonValue = fixture.data, document = fixture.document) =>
  runtime.prepare({
    operation: "measure.draft",
    data,
    document,
    requestId: "measure-draft-offline-request",
  });

const executionHarness = `
import contextlib, io, json, math, re, sys, types

request = json.load(sys.stdin)
trace = {"productLookups": [], "unitCalls": []}

class UnitsManager:
    def __init__(self):
        self.named = {
            "draft_limit": ("angle", math.radians(1.0)),
            "wall_height": ("length", 1.0),
        }

    def isValidExpression(self, expression, units):
        if expression in self.named:
            return units == ("rad" if self.named[expression][0] == "angle" else "cm")
        match = re.fullmatch(r"([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?)\\s*(mm|cm|in|deg|rad)", expression)
        if match:
            return units == ("rad" if match.group(2) in ("deg", "rad") else "cm")
        return units == "cm/cm" and bool(re.fullmatch(r"[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)", expression))

    def evaluateExpression(self, expression, units):
        trace["unitCalls"].append((expression, units))
        if expression in self.named:
            return self.named[expression][1]
        match = re.fullmatch(r"([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?)\\s*(mm|cm|in|deg|rad)", expression)
        if not match:
            raise ValueError("fixture cannot evaluate " + expression)
        value = float(match.group(1))
        unit = match.group(2)
        if unit == "mm":
            return value / 10.0
        if unit == "cm":
            return value
        if unit == "in":
            return value * 2.54
        if unit == "deg":
            return math.radians(value)
        return value

class Design:
    def __init__(self):
        self.unitsManager = UnitsManager()

    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None

class Products:
    def __init__(self, design, document):
        self.design = design
        self.document = document

    def itemByProductType(self, product_type):
        trace["productLookups"].append({
            "name": self.document.name,
            "creationId": self.document.creationId,
            "productType": product_type,
        })
        return self.design if product_type == "DesignProductType" else None

class Document:
    def __init__(self, entry, design):
        self.name = entry["name"]
        self.creationId = entry["creationId"]
        self.ownerId = entry.get("ownerId")
        self.saved = entry.get("saved", False)
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        file_id = entry.get("fileId")
        self.dataFile = (
            None if file_id is None else
            types.SimpleNamespace(id=file_id, versionNumber=entry.get("version", 1))
        )
        self.products = Products(design, self)

design = Design()
documents = [Document(item, design) for item in request["actualDocuments"]]
collection = types.SimpleNamespace(
    count=len(documents),
    item=lambda index: documents[index],
)
application = types.SimpleNamespace(documents=collection)
core = types.ModuleType("adsk.core")
core.Application = types.SimpleNamespace(get=lambda: application)
fusion = types.ModuleType("adsk.fusion")
fusion.Design = Design
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = core
adsk.fusion = fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

expected = request["expectedDocument"]
def exact_target(document):
    return (
        document.name == expected["name"]
        and document.creationId == expected["creationId"]
    )
def identity_snapshot(document):
    return {
        "name": document.name,
        "creationId": document.creationId,
        "ownerId": document.ownerId,
        "saved": document.saved,
        "fileId": document.dataFile.id if document.dataFile else None,
    }
anchor_before = [
    identity_snapshot(document) for document in documents
    if not exact_target(document)
]

capture = io.StringIO()
try:
    with contextlib.redirect_stdout(capture):
        exec(compile(request["code"], "<measure-draft-prepared>", "exec"), {"__name__": "__main__"})
    response = {
        "payload": json.loads(capture.getvalue()),
        "trace": trace,
    }
except Exception as error:
    response = {
        "error": type(error).__name__,
        "message": str(error),
        "trace": trace,
    }
targets = [document for document in documents if exact_target(document)]
anchor_after = [
    identity_snapshot(document) for document in documents
    if not exact_target(document)
]
response["readback"] = {
    "exactTargetCount": len(targets),
    "target": identity_snapshot(targets[0]) if len(targets) == 1 else None,
    "anchorBefore": anchor_before,
    "anchorAfter": anchor_after,
}
json.dump(response, sys.stdout, allow_nan=False)
`;

const executePrepared = (
  code: string,
  actualDocuments: readonly Record<string, unknown>[] = [
    {
      name: fixture.document.name,
      creationId: fixture.document.creationId,
    },
  ],
  expectedDocument = fixture.document
) => {
  const result = spawnSync(python, ["-I", "-S", "-B", "-c", executionHarness], {
    input: JSON.stringify({ code, actualDocuments, expectedDocument }),
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    error?: string;
    message?: string;
    payload?: Record<string, unknown>;
    trace: {
      productLookups: {
        name: string;
        creationId: string;
        productType: string;
      }[];
      unitCalls: [string, string][];
    };
    readback: {
      exactTargetCount: number;
      target: Record<string, unknown> | null;
      anchorBefore: Record<string, unknown>[];
      anchorAfter: Record<string, unknown>[];
    };
  };
};

const payloadSummary = (source: string) => {
  const result = spawnSync(
    python,
    [
      "-I",
      "-S",
      "-B",
      "-c",
      'import ast, json, sys; tree=ast.parse(sys.stdin.read()); classes={node.name: sorted(child.name for child in node.body if isinstance(child, ast.FunctionDef)) for node in ast.walk(tree) if isinstance(node, ast.ClassDef)}; json.dump({"functions": sorted(node.name for node in tree.body if isinstance(node, ast.FunctionDef)), "classes": classes, "imports": [ast.unparse(node) for node in tree.body if isinstance(node, (ast.Import, ast.ImportFrom))]}, sys.stdout)',
    ],
    { input: source, encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    functions: string[];
    classes: Record<string, string[]>;
    imports: string[];
  };
};

test("discovers measure.draft through the packaged method registry", () => {
  const methods = loadCadMethodModules(resolve(sourceRoot, "dist/cad/methods"));
  assert.equal(
    methods.filter((method) => method.operation === "measure.draft").length,
    1
  );
});

test("offline evidence binds source blobs and leaves live qualification explicit", () => {
  assert.equal(payloadEvidence.qualification, "NOTQUALIFIED");
  assert.equal(payloadEvidence.rootGrant.status, "pending");
  assert.match(payloadEvidence.liveFusionExecution, /^not-run;/);
  assert.match(payloadEvidence.exactTargetReadback, /^not-run;/);
  assert.match(payloadEvidence.fixtureCleanup, /^not-applicable;/);
  for (const [path, expected] of Object.entries(
    payloadEvidence.methodSourceBlobs
  )) {
    assert.equal(gitBlob(path), expected);
  }
});

test("analytic payload contains only its face/pull, expression, and draft closure", () => {
  const prepared = prepare();
  const summary = payloadSummary(prepared.request.code);

  assert.deepEqual(summary.functions, [
    "_cad_document_design",
    "_cad_document_pin_fields",
    "_cad_document_target_identity",
    "_measure_draft",
    "_measure_draft_angle",
    "_measure_draft_contract",
    "_measure_draft_degrees",
    "_measure_draft_direction",
    "_measure_draft_dot",
    "_measure_draft_expression",
    "_measure_draft_face",
    "_measure_draft_fields",
    "_measure_draft_point",
    "_measure_draft_pull",
    "_measure_draft_validate",
  ]);
  assert.deepEqual(summary.classes, {
    _CadPinDocument: ["allDocumentReferences", "creationId", "name"],
    _CadPinDocumentReferences: ["count"],
    _CadProducts: ["itemByProductType"],
    _MeasureDraftUnitsManager: ["evaluateExpression", "isValidExpression"],
  });
  assert.deepEqual(summary.imports, [
    "from typing import cast as _measure_draft_cast",
    "from typing import TYPE_CHECKING",
    "import math as _measure_draft_math",
    "import re as _measure_draft_re",
    "from typing import cast as _cad_document_cast",
    "import adsk.fusion as _cad_document_fusion",
    "import adsk.core",
    "import json",
  ]);
  assert.match(prepared.request.code, /import math as _measure_draft_math/);
  assert.match(prepared.request.code, /import re as _measure_draft_re/);
  assert.match(prepared.request.code, /_MeasureDraftUnitsManager/);
  assert.doesNotMatch(
    prepared.request.code,
    /_measure_draft_native|undercut\.check|measure\.wall-map|_cad_document_root/
  );
  assert.doesNotMatch(
    prepared.request.code.slice(
      prepared.request.code.indexOf("def _measure_draft(")
    ),
    /method == ["']native["']|native B-Rep/
  );
  assert.equal(
    prepared.artifact.sha256,
    createHash("sha256").update(prepared.request.code, "utf8").digest("hex")
  );
  assert.equal(prepared.request.resultMode, "none");
});

test("omitting the required draft-dot dependency fails on the prepared call", () => {
  const missingDotMethod = {
    ...cadMethod,
    definitions: cadMethod.definitions.map((definition) =>
      definition.symbol === "_measure_draft"
        ? {
            ...definition,
            dependencies: definition.dependencies.filter(
              (dependency) => dependency.symbol !== "_measure_draft_dot"
            ),
          }
        : definition
    ),
  };
  const missingDotRuntime = createCadRuntime({
    sourceRoot,
    methods: [missingDotMethod],
  });
  const prepared = missingDotRuntime.prepare({
    operation: "measure.draft",
    data: fixture.data,
    document: fixture.document,
    requestId: "measure-draft-missing-dot",
  });

  assert.doesNotMatch(prepared.request.code, /def _measure_draft_dot\(/);
  const response = executePrepared(prepared.request.code);
  assert.equal(response.error, "NameError");
  assert.match(response.message!, /_measure_draft_dot/);
});

test("native method remains blocked and omits analytic geometry and unit code", () => {
  const prepared = prepare({
    schemaVersion: 1,
    method: "native",
    faces: [{ point: ["0 mm", "0 mm", "1 mm"], normal: [0, 0, 1] }],
    pullDirections: [[0, 0, 1]],
  });
  const summary = payloadSummary(prepared.request.code);

  assert.deepEqual(summary.functions, [
    "_cad_document_pin_fields",
    "_cad_document_target_identity",
    "_measure_draft_contract",
    "_measure_draft_fields",
    "_measure_draft_native",
    "_measure_draft_validate",
  ]);
  assert.deepEqual(summary.classes, {
    _CadPinDocument: ["allDocumentReferences", "creationId", "name"],
    _CadPinDocumentReferences: ["count"],
  });
  assert.deepEqual(summary.imports, [
    "from typing import cast as _measure_draft_cast",
    "from typing import TYPE_CHECKING",
    "import adsk.core",
    "import json",
  ]);
  assert.doesNotMatch(
    prepared.request.code,
    /_cad_document_design|_cad_document_fusion|_measure_draft_math|_measure_draft_re|_measure_draft_point|_measure_draft_direction|acos/
  );

  const response = executePrepared(prepared.request.code);
  const result = response.payload!;
  assert.equal(result["status"], "blocked");
  assert.equal(result["success"], false);
  assert.equal(result["blocked"], true);
  assert.equal(result["requestedMethod"], "native");
  assert.deepEqual(result["nativeSampling"], {
    available: false,
    reason:
      "Native B-Rep face/wall sampling is a gated availability; it is not faked. Use the analytic declared-sample method.",
  });
  assert.deepEqual(response.trace.productLookups, []);
});

test("prepared analytic input matches independent signed-draft and pull-wall oracle", () => {
  const prepared = prepare();
  const response = executePrepared(prepared.request.code);
  const result = response.payload!;
  const rows = result["draftMap"] as Record<string, unknown>[];
  const actual = Object.fromEntries(
    rows.map((row) => [`${row["face"]}/${row["pull"]}`, row["signedDraft"]])
  ) as Record<string, number>;

  for (const [key, expected] of Object.entries(
    fixture.expected.signedDraftByFaceAndPull
  )) {
    assert.ok(
      Math.abs(actual[key]! - expected) < 1e-8,
      `${key}: expected ${expected}, got ${actual[key]}`
    );
  }
  assert.equal(result["status"], "pass");
  assert.equal(result["success"], true);
  assert.equal(
    result["documentIdentity"] &&
      (result["documentIdentity"] as Record<string, unknown>)["name"],
    fixture.document.name
  );
  assert.equal(result["faceCount"], fixture.expected.faceCount);
  assert.equal(result["pullCount"], fixture.expected.pullCount);
  assert.equal(result["violationCount"], fixture.expected.violationCount);
  assert.equal(result["demoldableByDraft"], fixture.expected.demoldableByDraft);
  assert.equal(
    result["demoldableIsNotDraftAlone"],
    fixture.expected.demoldableIsNotDraftAlone
  );
  assert.equal(rows[0]?.["pullWall"], true);
  assert.equal(rows[0]?.["draftViolation"], true);
  assert.equal(rows[1]?.["pullWall"], true);
  assert.equal(rows[1]?.["draftViolation"], false);
  assert.equal(response.trace.productLookups.length, 1);
});

test("native blocking occurs before parsing declared face values", () => {
  const prepared = prepare({
    schemaVersion: 1,
    method: "native",
    faces: [{ point: "not-a-point", normal: [0, 0, 0] }],
    pullDirections: [{ axis: [0, 0, 0] }],
  });
  const response = executePrepared(prepared.request.code);

  assert.equal(response.error, undefined);
  assert.equal(response.payload?.["status"], "blocked");
  assert.deepEqual(response.trace.unitCalls, []);
});

test("analytic angle parameters, bare pull axes, and input defaults stay supported", () => {
  const prepared = prepare({
    faces: [
      {
        name: "drafted",
        point: ["0 mm", "0 mm", "wall_height"],
        normal: [0.9993908270190958, 0, 0.03489949670250097],
      },
    ],
    pullDirections: [[0, 0, 1]],
    minDraft: "draft_limit",
  });
  const response = executePrepared(prepared.request.code);
  const result = response.payload!;
  const row = (result["draftMap"] as Record<string, unknown>[])[0]!;

  assert.equal(result["status"], "pass");
  assert.equal(row["pull"], "pull-0");
  assert.ok(Math.abs((row["signedDraft"] as number) - 2) < 1e-8);
  assert.equal(row["draftViolation"], false);
  assert.ok(
    Math.abs(
      ((result["pullWallWindow"] as Record<string, unknown>)[
        "value"
      ] as number) - 30
    ) < 1e-8
  );
});

test("invalid inputs preserve legacy field, schema, direction, and angle failures", () => {
  const unsupported = executePrepared(
    prepare({ ...(fixture.data as Record<string, JsonValue>), extra: true })
      .request.code
  );
  assert.equal(unsupported.error, "ValueError");
  assert.match(unsupported.message!, /unsupported inputs: \['extra'\]/);

  const schema = executePrepared(
    prepare({
      ...(fixture.data as Record<string, JsonValue>),
      schemaVersion: 2,
    }).request.code
  );
  assert.equal(schema.error, "ValueError");
  assert.equal(schema.message, "measure.draft requires schemaVersion 1");

  const direction = executePrepared(
    prepare({
      faces: [{ point: ["0 mm", "0 mm", "0 mm"], normal: [0, 0, 0] }],
      pullDirections: [[0, 0, 1]],
    }).request.code
  );
  assert.equal(direction.error, "ValueError");
  assert.equal(
    direction.message,
    "Direction cannot be zero or have non-finite magnitude"
  );

  const angle = executePrepared(
    prepare({
      faces: [{ point: ["0 mm", "0 mm", "0 mm"], normal: [0, 0, 1] }],
      pullDirections: [[0, 0, 1]],
      minDraft: "-1 deg",
    }).request.code
  );
  assert.equal(angle.error, "ValueError");
  assert.equal(angle.message, "draft angles must be nonnegative");

  assert.throws(
    () =>
      prepare({
        ...(fixture.data as Record<string, JsonValue>),
        method: "bogus",
      }),
    /method must be analytic or native/
  );
});

test("document pins remain bound to exact identity, file ID, and version", () => {
  const identityPrepared = prepare();
  const wrongIdentity = executePrepared(identityPrepared.request.code, [
    {
      name: fixture.document.name,
      creationId: "different-creation",
    },
  ]);
  assert.equal(wrongIdentity.error, "ValueError");
  assert.match(wrongIdentity.message!, /doc-id mismatch/);

  const fileDocument: DocumentPin = {
    name: fixture.document.name,
    creationId: "measure-draft-offline-179",
    fileId: "fixture-file",
    version: 3,
  };
  const filePrepared = prepare(fixture.data, fileDocument);
  const wrongVersion = executePrepared(filePrepared.request.code, [
    {
      name: fileDocument.name,
      creationId: fileDocument.creationId,
      fileId: fileDocument.fileId,
      version: 4,
    },
  ]);
  assert.equal(wrongVersion.error, "ValueError");
  assert.match(wrongVersion.message!, /document\.version mismatch/);
});

test("offline independent readback selects the exact owned unsaved target and preserves anchors", () => {
  const prepared = prepare();
  const anchorDocuments = [
    {
      name: "Lookalike offline document",
      creationId: "measure-draft-lookalike-not-target",
      ownerId: "offline-test-only:foreign",
      saved: true,
    },
    {
      name: "Untouched offline anchor",
      creationId: "offline-test-only-anchor-179",
      ownerId: "offline-test-only:anchor",
      saved: false,
    },
  ];
  const target = {
    name: fixture.document.name,
    creationId: fixture.document.creationId,
    ownerId: "offline-test-only:measure-draft-qualification-kit",
    saved: false,
  };
  const response = executePrepared(prepared.request.code, [
    ...anchorDocuments,
    target,
  ]);

  assert.equal(response.error, undefined);
  assert.deepEqual(response.trace.productLookups, [
    {
      name: target.name,
      creationId: target.creationId,
      productType: "DesignProductType",
    },
  ]);
  assert.deepEqual(response.readback.target, {
    ...target,
    fileId: null,
  });
  assert.equal(response.readback.exactTargetCount, 1);
  assert.deepEqual(response.readback.anchorBefore, [
    ...anchorDocuments.map((document) => ({ ...document, fileId: null })),
  ]);
  assert.deepEqual(
    response.readback.anchorAfter,
    response.readback.anchorBefore
  );
  assert.doesNotMatch(prepared.request.code, /\.save(?:As)?\(|\.close\(/);
});

test("typed IPC request, Native wrapper, and detached type prelude bind the same bytes", async () => {
  const detachedRuntime = createCadRuntime({
    sourceRoot,
    methods: [cadMethod],
    detachTypeCheckSources: true,
  });
  const inputs = [
    {
      method: "analytic" as const,
      data: fixture.data,
      requestId: "measure-draft-analytic-evidence",
    },
    {
      method: "native" as const,
      data: {
        ...(fixture.data as Record<string, JsonValue>),
        method: "native",
      },
      requestId: "measure-draft-native-evidence",
    },
  ];

  const admission = createPythonAdmission({
    typingRoot:
      process.env["FMCAD_TYPING_ROOT"] ??
      resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const { method, data, requestId } of inputs) {
    const expected = payloadEvidence.variants[method];
    const prepared = detachedRuntime.prepare({
      operation: "measure.draft",
      data,
      document: fixture.document,
      requestId,
    });
    assert.ok(prepared.typeCheckPrelude);
    if (method === "analytic") {
      assert.doesNotMatch(
        prepared.request.code,
        /class _MeasureDraftUnitsManager/
      );
      assert.match(
        prepared.typeCheckPrelude!,
        /class _MeasureDraftUnitsManager/
      );
    } else {
      assert.doesNotMatch(
        prepared.typeCheckPrelude!,
        /class _MeasureDraftUnitsManager/
      );
      assert.doesNotMatch(prepared.request.code, /_cad_document_design/);
    }
    assert.equal(
      prepared.sourceHash,
      createHash("sha256").update(prepared.request.code, "utf8").digest("hex")
    );
    assert.equal(prepared.sourceHash, expected.callerSha256);
    assert.equal(
      Buffer.byteLength(prepared.request.code),
      expected.callerBytes
    );
    assert.equal(
      createHash("sha256")
        .update(prepared.typeCheckPrelude, "utf8")
        .digest("hex"),
      expected.typePreludeSha256
    );

    const typedRequest = decodeExecuteRequest(prepared.request);
    assert.equal(typedRequest.requestId, requestId);
    assert.deepEqual(typedRequest.document, fixture.document);
    assert.equal(typedRequest.code, prepared.request.code);

    const native = preparePinnedPython(
      typedRequest.code,
      typedRequest.document,
      typedRequest.resultMode,
      true,
      undefined,
      [],
      prepared.typeCheckPrelude
    );
    assert.equal(native.sourceHash, prepared.sourceHash);
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code, "utf8").digest("hex")
    );
    assert.equal(native.wireHash, expected.nativeWireSha256);
    assert.equal(Buffer.byteLength(native.code), expected.nativeBytes);
    assert.match(native.code, /_swarm_assert_target\(\)/);
    assert.match(native.code, /"swarmSourceHash":/);
    assert.match(native.code, /"returnValue": None/);

    const checked = admission.prepare(native.admissionCode);
    const certificate = await admission.check(checked);
    assert.equal(certificate.report.status, expected.strictAdmission);
    assert.equal(
      certificate.report.provenance.definitionsHash,
      payloadEvidence.sdkDefinitions.snapshotSha256
    );
  }
});
