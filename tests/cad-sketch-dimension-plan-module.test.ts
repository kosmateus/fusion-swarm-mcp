import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import path from "node:path";
import test from "node:test";
import {
  createCadObservedBuildFence,
  createCadRuntime,
  loadCadMethodModules,
} from "../src/cad";
import { cadMethod } from "../src/cad/methods/sketch-dimension-plan";
import type { CadMethodBuildInput } from "../src/cad/types";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = path.resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Dimension plan",
  creationId: "dimension-plan-offline",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "sketch.dimension-plan",
    data,
    document,
    requestId: "sketch-dimension-plan-offline",
  });
const definitionsRoot =
  process.env["FUSION_SWARM_PYTHON_DEFINITIONS_ROOT"] ??
  path.resolve(sourceRoot, "runtime/python/typing");
const admission = createPythonAdmission({
  typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  definitionsRoot,
});

const contains = (code: string, source: string): boolean =>
  code.includes(source);

const assertClosure = (
  code: string,
  required: readonly string[],
  excluded: readonly string[]
) => {
  for (const source of required)
    assert.ok(
      contains(code, source),
      `missing expected payload source: ${source}`
    );
  for (const source of excluded)
    assert.equal(
      contains(code, source),
      false,
      `unexpected payload source: ${source}`
    );
};

const rootsFor = (methodInput: CadMethodBuildInput): readonly string[] =>
  typeof cadMethod.roots === "function"
    ? cadMethod.roots(methodInput)
    : cadMethod.roots;

const observedPrepare = (
  data: JsonValue,
  observedAliases: Readonly<Record<string, string | null>> = {}
) => {
  if (!cadMethod.createObservedPlanner)
    throw new Error("Expected an observed sketch resolver planner");
  const root = {
    clientId: "sketch-dimension-plan-test-client",
    requestId: "sketch-dimension-plan-test-request",
    buildId: "sketch-dimension-plan-test-build",
    input: {
      operation: "sketch.dimension-plan",
      data,
      document,
    },
  };
  const planner = cadMethod.createObservedPlanner({
    sourceRoot,
    build: createCadObservedBuildFence(root.buildId),
  });
  const observations: JsonValue[] = [];
  let step = planner.next(root, observations);
  for (let turn = 0; turn < 16; turn += 1) {
    if (step.kind === "execute") return step.prepared;
    const names = [
      ...step.prepared.request.code.matchAll(
        /_cad_alias_snapshot\(ctx\.root, ("(?:\\.|[^"\\])*")\)/g
      ),
    ].map(([, literal]) => JSON.parse(literal ?? '""') as string);
    const aliases = Object.fromEntries(
      names.map((name) => [
        name,
        Object.hasOwn(observedAliases, name) ? observedAliases[name]! : null,
      ])
    );
    observations.push({
      stdout: JSON.stringify({
        version: 1,
        document,
        aliases,
      }),
      stderr: "",
      returnValue: null,
    });
    step = planner.next(root, observations);
  }
  throw new Error("Sketch alias observation exceeded the test turn budget");
};

const functionSource = (code: string, name: string): string => {
  const start = code.indexOf(`def ${name}(`);
  assert.notEqual(start, -1, `missing emitted function: ${name}`);
  const lines = code.slice(start).split("\n");
  const body = [lines[0]!];
  let bodyStarted = lines[0]!.endsWith(":");
  for (const line of lines.slice(1)) {
    if (!bodyStarted) {
      body.push(line);
      if (line.endsWith(":")) bodyStarted = true;
      continue;
    }
    if (line && !line.startsWith(" ")) break;
    body.push(line);
  }
  return body.join("\n");
};

test("sketch.dimension-plan is discovered exactly once", () => {
  const methods = loadCadMethodModules(
    path.resolve(__dirname, "../src/cad/methods")
  );
  assert.equal(
    methods.filter((method) => method.operation === "sketch.dimension-plan")
      .length,
    1
  );
});

test(
  "each declared input shape emits its independent helper closure and passes strict admission",
  { timeout: 120_000 },
  async () => {
    const cases = [
      {
        data: { sketch: "Sketch A" },
        required: [
          "def _sketch_plan_start(",
          "def _sketch_plan_finish(",
          "def _sketch_plan_existing(",
          "def _sketch_plan_rectangles(",
          "def _sketch_plan_recognize_all(",
          "def _sketch_plan_recognize_circle(",
          "def _sketch_plan_recognize_ellipse(",
          "def _sketch_plan_recognize_rectangles(",
          "def _sketch_plan_curve_snapshot(",
          "def _sketch_plan_state(",
          "def _cad_document_target_identity(",
        ],
        excluded: [
          "def _sketch_plan_entities(",
          "def _sketch_plan_relations(",
          "def _sketch_plan_length(",
          "import re as _sketch_plan_re",
          "def _sketch_plan_relation_horizontal(",
          "def _sketch_plan_propose_constraint(",
          "def _sketch_plan_candidate_points(",
          "def _sketch_plan_candidate_curves(",
          "def sketch_dimension_plan(",
          '"sketch.constrain"',
        ],
      },
      {
        data: {
          sketch: "Sketch A",
          entities: [{ kind: "SketchCircle", name: "Circle A" }],
        },
        required: [
          "def _sketch_plan_entities(",
          "def _sketch_plan_resolve(",
          "def _sketch_plan_alias_value_unobserved(",
          "def _sketch_plan_candidate_curves(",
          "def _sketch_plan_candidate_sketches(",
          "def _sketch_plan_resolve_name_unobserved_alias(",
          "def _sketch_plan_unique(",
          "def _sketch_plan_recognize_circle(",
          "def _sketch_plan_has_radius(",
        ],
        excluded: [
          "def _sketch_plan_relations(",
          "def _sketch_plan_relation_horizontal(",
          "def _sketch_plan_recognize_all(",
          "def _sketch_plan_recognize_ellipse(",
          "def _sketch_plan_recognize_rectangles(",
          "def _sketch_plan_rectangles(",
          "def _sketch_plan_has_direct(",
          "def _sketch_plan_has_distance(",
          "def _sketch_plan_candidate_points(",
          "def _sketch_plan_resolve_name_alias_present_typed(",
        ],
      },
      {
        data: {
          sketch: "Sketch A",
          entities: [{ kind: "SketchEllipse", name: "Ellipse A" }],
        },
        required: [
          "def _sketch_plan_recognize_ellipse(",
          "def _sketch_plan_has_direct(",
          "def _sketch_plan_candidate_curves(",
          "def _sketch_plan_candidate_sketches(",
        ],
        excluded: [
          "def _sketch_plan_recognize_all(",
          "def _sketch_plan_recognize_circle(",
          "def _sketch_plan_recognize_rectangles(",
          "def _sketch_plan_has_radius(",
          "def _sketch_plan_has_distance(",
          "def _sketch_plan_candidate_points(",
          "def _sketch_plan_resolve_name_alias_present_typed(",
        ],
      },
      {
        data: {
          sketch: "Sketch A",
          entities: [{ kind: "SketchLine", name: "Line A" }],
        },
        required: [
          "def _sketch_plan_start(",
          "def _sketch_plan_finish(",
          "def _sketch_plan_candidate_curves(",
          "def _sketch_plan_candidate_sketches(",
        ],
        excluded: [
          "def _sketch_plan_recognize_all(",
          "def _sketch_plan_recognize_circle(",
          "def _sketch_plan_recognize_ellipse(",
          "def _sketch_plan_recognize_rectangles(",
          "def _sketch_plan_has_radius(",
          "def _sketch_plan_has_distance(",
          "def _sketch_plan_candidate_points(",
        ],
      },
      {
        data: {
          sketch: "Sketch A",
          entities: [{ kind: "SketchPoint", name: "Point A" }],
        },
        required: [
          "def _sketch_plan_entities(",
          "def _sketch_plan_resolve(",
          "def _sketch_plan_candidate_points(",
          "def _sketch_plan_candidate_sketches(",
        ],
        excluded: [
          "def _sketch_plan_recognize_circle(",
          "def _sketch_plan_recognize_ellipse(",
          "def _sketch_plan_recognize_rectangles(",
          "def _sketch_plan_candidate_curves(",
        ],
      },
      {
        data: {
          sketch: "Sketch A",
          entities: [
            { kind: "SketchLine", name: "Line A" },
            { kind: "SketchLine", name: "Line B" },
            { kind: "SketchLine", name: "Line C" },
            { kind: "SketchLine", name: "Line D" },
          ],
        },
        required: [
          "def _sketch_plan_recognize_rectangles(",
          "def _sketch_plan_has_distance(",
          "def _sketch_plan_candidate_curves(",
          "def _sketch_plan_candidate_sketches(",
        ],
        excluded: [
          "def _sketch_plan_recognize_all(",
          "def _sketch_plan_recognize_circle(",
          "def _sketch_plan_recognize_ellipse(",
          "def _sketch_plan_has_radius(",
          "def _sketch_plan_has_direct(",
          "def _sketch_plan_candidate_points(",
        ],
      },
      {
        data: { sketch: "Sketch A", tolerance: "0.001 cm" },
        required: [
          "def _sketch_plan_length(",
          "import re as _sketch_plan_re",
          'tolerance = _sketch_plan_length(ctx, data["tolerance"])',
          "def _sketch_plan_recognize_all(",
        ],
        excluded: [
          "def _sketch_plan_entities(",
          "def _sketch_plan_add_relation_one(",
        ],
      },
      {
        data: {
          sketch: "Sketch A",
          entities: [{ kind: "SketchLine", name: "Line A" }],
          relations: [
            {
              type: "horizontal",
              entities: [{ kind: "SketchLine", name: "Line A" }],
            },
          ],
        },
        required: [
          "def _sketch_plan_entities(",
          "def _sketch_plan_add_relation_one(",
          "def _sketch_plan_propose_constraint(",
          "def _sketch_plan_relation_horizontal(",
          '"sketch.constrain"',
          '_sketch_plan_add_relation_one(ctx, sketch, work, "horizontal"',
        ],
        excluded: [
          "def _sketch_plan_add_relation_two(",
          "def _sketch_plan_relation_vertical(",
          "def _sketch_plan_relation_parallel(",
          "def _sketch_plan_relation_perpendicular(",
          "def _sketch_plan_relation_equal(",
          "def _sketch_plan_recognize_all(",
          "def _sketch_plan_recognize_circle(",
          "def _sketch_plan_recognize_ellipse(",
          "def _sketch_plan_recognize_rectangles(",
          "def _sketch_plan_has_radius(",
          "def _sketch_plan_has_distance(",
        ],
      },
    ] satisfies readonly {
      data: JsonValue;
      required: readonly string[];
      excluded: readonly string[];
    }[];

    for (const { data, required, excluded } of cases) {
      const prepared = prepare(data);
      const code = prepared.request.code;
      assert.deepEqual(prepared.request.document, document);
      assert.equal(prepared.request.resultMode, "none");
      assert.equal(
        prepared.sourceHash,
        createHash("sha256").update(code).digest("hex")
      );
      assertClosure(code, required, excluded);
      assert.doesNotMatch(
        code,
        /\.activate\(|\.save\(|\.add(?:ByCopy)?\(|\.delete\(/
      );
      assert.doesNotMatch(
        code,
        /if "entities" in data|if data\.get\("relations"\)|def _sketch_plan_options\(|if expression is not None/
      );
      assert.doesNotMatch(
        code,
        /_SketchPlanEnum|def _sketch_plan_json\(|"area"|"volume"|"isSolid"|"isSuppressed"|worldGeometry/
      );
      await admission.check(admission.prepare(code));
    }

    const allRelations = prepare({
      sketch: "Sketch A",
      relations: [
        { type: "horizontal", entities: [{ name: "Line A" }] },
        { type: "vertical", entities: [{ name: "Line A" }] },
        {
          type: "parallel",
          entities: [{ name: "Line A" }, { name: "Line B" }],
        },
        {
          type: "perpendicular",
          entities: [{ name: "Line A" }, { name: "Line B" }],
        },
        {
          type: "concentric",
          entities: [{ name: "Circle A" }, { name: "Arc A" }],
        },
        { type: "equal", entities: [{ name: "Line A" }, { name: "Line B" }] },
        {
          type: "coincident",
          entities: [{ name: "Point A" }, { name: "Line A" }],
        },
        {
          type: "horizontalPoints",
          entities: [{ name: "Point A" }, { name: "Point B" }],
        },
        {
          type: "verticalPoints",
          entities: [{ name: "Point A" }, { name: "Point B" }],
        },
      ],
    });
    assertClosure(
      allRelations.request.code,
      [
        "def _sketch_plan_relation_horizontal(",
        "def _sketch_plan_relation_vertical(",
        "def _sketch_plan_relation_parallel(",
        "def _sketch_plan_relation_perpendicular(",
        "def _sketch_plan_relation_concentric(",
        "def _sketch_plan_relation_equal(",
        "def _sketch_plan_relation_coincident(",
        "def _sketch_plan_relation_horizontal_points(",
        "def _sketch_plan_relation_vertical_points(",
      ],
      ["def _sketch_plan_relations("]
    );
    await admission.check(admission.prepare(allRelations.request.code));

    const caller = prepare({ sketch: "Sketch A" });
    const native = preparePinnedPython(
      caller.request.code,
      document,
      "none",
      cadMethod.activateDocument ?? true,
      cadMethod.documentBinding
    );
    assert.equal(native.sourceHash, caller.sourceHash);
    assert.equal(
      caller.artifact.sha256,
      createHash("sha256").update(caller.request.code).digest("hex")
    );
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code).digest("hex")
    );
    assert.ok(native.code.includes(JSON.stringify(caller.request.code)));
    assert.match(native.code, /"returnValue": None/);
    assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
    assert.doesNotMatch(native.code, /DOCUMENT_ACTIVATION_MISMATCH/);
    assert.match(native.code, /__swarm_document__/);
    assert.doesNotMatch(native.code, /_swarm_scope(?:\.get|\[)/);
    await admission.check(admission.prepare(native.code));
  }
);

test(
  "observed caller and Native payloads select only resolver branches reachable from their references",
  { timeout: 120_000 },
  async () => {
    const nameOnly = observedPrepare({ sketch: "Sketch A" });
    const nameResolver = functionSource(
      nameOnly.request.code,
      "_sketch_plan_resolve"
    );
    assert.match(nameResolver, /_sketch_plan_candidate_sketches\(ctx\)/);
    assert.doesNotMatch(
      nameResolver,
      /findEntityByToken|component_ref|occurrence|path|_sketch_plan_alias_stack|ctx\.resolve/
    );
    assertClosure(
      nameOnly.request.code,
      [
        "def _sketch_plan_resolve_name_without_alias(",
        '_cad_alias_assert_absent(ctx.root, "Sketch A")',
      ],
      [
        "def _sketch_plan_candidate_points(",
        "def _sketch_plan_candidate_curves(",
        "def _sketch_plan_resolve_name_alias_present_",
        "def _sketch_plan_alias_value_observed(",
        "findEntityByToken(",
      ]
    );
    const absentAliasResolver = functionSource(
      nameOnly.request.code,
      "_sketch_plan_resolve_name_without_alias"
    );
    assert.doesNotMatch(
      absentAliasResolver,
      /ctx\.resolve|json_module|alias_stack/
    );
    await admission.check(admission.prepare(nameOnly.request.code));

    const tokenReference = observedPrepare({
      sketch: "Sketch A",
      entities: [{ kind: "SketchCircle", token: "circle-token" }],
    });
    const tokenResolver = functionSource(
      tokenReference.request.code,
      "_sketch_plan_resolve"
    );
    assert.match(tokenResolver, /findEntityByToken\(token\)/);
    assert.match(tokenResolver, /parentSketch/);
    assert.doesNotMatch(
      tokenResolver,
      /component_ref|occurrence|path|_sketch_plan_alias_stack/
    );
    assertClosure(
      tokenReference.request.code,
      ["def _sketch_plan_candidate_sketches(", "findEntityByToken("],
      [
        "def _sketch_plan_candidate_points(",
        "def _sketch_plan_candidate_curves(",
        "def _sketch_plan_resolve_name_alias_present_",
        "def _sketch_plan_alias_value_observed(",
      ]
    );

    const aliasReference = observedPrepare(
      {
        sketch: "Sketch A",
        entities: ["Circle alias"],
      },
      {
        "Circle alias": JSON.stringify({
          kind: "SketchCircle",
          name: "Circle token alias",
        }),
        "Circle token alias": JSON.stringify({
          kind: "SketchCircle",
          token: "circle-token",
        }),
      }
    );
    const aliasResolver = functionSource(
      aliasReference.request.code,
      "_sketch_plan_resolve"
    );
    assert.doesNotMatch(aliasResolver, /component_ref|occurrence|path/);
    const aliasFunction = functionSource(
      aliasReference.request.code,
      "_sketch_plan_resolve_name_alias_present_typed"
    );
    assert.match(aliasFunction, /ctx\.resolve\(/);
    assert.match(aliasFunction, /_sketch_plan_json_module\.loads/);
    assertClosure(
      aliasReference.request.code,
      [
        "def _sketch_plan_resolve_name_alias_present_typed(",
        "def _sketch_plan_alias_value_observed(",
        "def _sketch_plan_candidate_points(",
        "def _sketch_plan_candidate_curves(",
        "findEntityByToken(",
      ],
      ["def _sketch_plan_alias_value_unobserved("]
    );

    for (const prepared of [nameOnly, tokenReference, aliasReference]) {
      const native = preparePinnedPython(
        prepared.request.code,
        document,
        "none",
        cadMethod.activateDocument ?? true,
        cadMethod.documentBinding
      );
      assert.equal(
        native.sourceHash,
        createHash("sha256").update(prepared.request.code).digest("hex")
      );
      assert.equal(
        native.wireHash,
        createHash("sha256").update(native.code).digest("hex")
      );
      assert.ok(native.code.includes(JSON.stringify(prepared.request.code)));
      await admission.check(admission.prepare(native.code));
    }

    const scoped = prepare({
      sketch: {
        kind: "Sketch",
        name: "Sketch A",
        occurrence: "Root+Sketch A",
      },
    });
    const scopedResolver = functionSource(
      scoped.request.code,
      "_sketch_plan_resolve"
    );
    assert.match(scopedResolver, /occurrence/);
    assert.doesNotMatch(scopedResolver, /path/);
    assert.doesNotMatch(
      scopedResolver,
      /findEntityByToken|component_ref|candidate_sketches/
    );
    await admission.check(admission.prepare(scoped.request.code));

    const pathScoped = prepare({
      sketch: {
        kind: "Sketch",
        name: "Sketch A",
        path: "Root+Sketch A",
      },
    });
    const pathResolver = functionSource(
      pathScoped.request.code,
      "_sketch_plan_resolve"
    );
    assert.match(pathResolver, /path/);
    assert.doesNotMatch(pathResolver, /occurrence|findEntityByToken/);
    await admission.check(admission.prepare(pathScoped.request.code));

    const componentReference = observedPrepare({
      sketch: {
        kind: "Sketch",
        name: "Sketch A",
        component: "root",
      },
    });
    const componentResolver = functionSource(
      componentReference.request.code,
      "_sketch_plan_resolve"
    );
    assert.match(
      componentResolver,
      /ctx\.resolve\(component_ref, "component"\)/
    );
    assert.match(componentResolver, /selected component/);
    assert.doesNotMatch(componentResolver, /occurrence|path|findEntityByToken/);
    await admission.check(admission.prepare(componentReference.request.code));
  }
);

test("invalid static options and relation shapes fail before payload preparation", () => {
  for (const [data, message] of [
    [{ sketch: "Sketch A", schemaVersion: 2 }, /schemaVersion/],
    [{ sketch: "Sketch A", maxEntities: 0 }, /maxEntities/],
    [
      {
        sketch: "Sketch A",
        relations: [{ type: "unknown", entities: [] }],
      },
      /Unsupported relation/,
    ],
  ] as const)
    assert.throws(() => prepare(data), message);
});

test("the closure oracle detects omitted required and added unrelated helpers", () => {
  const baseline = prepare({ sketch: "Sketch A" });
  assertClosure(
    baseline.request.code,
    ["def _sketch_plan_rectangles(", "def _sketch_plan_state("],
    ["def _sketch_plan_relation_perpendicular("]
  );

  const missingDefinition: typeof cadMethod = {
    ...cadMethod,
    definitions: cadMethod.definitions.filter(
      ({ symbol }) => symbol !== "_sketch_plan_rectangles"
    ),
  };
  assert.throws(
    () =>
      createCadRuntime({ sourceRoot, methods: [missingDefinition] }).prepare({
        operation: "sketch.dimension-plan",
        data: { sketch: "Sketch A" },
        document,
        requestId: "sketch-dimension-plan-missing-definition",
      }),
    /Missing payload definition: _sketch_plan_rectangles/
  );

  const missingResolverDefinition: typeof cadMethod = {
    ...cadMethod,
    definitions: cadMethod.definitions.filter(
      ({ symbol }) => symbol !== "_sketch_plan_candidate_sketches"
    ),
  };
  assert.throws(
    () =>
      createCadRuntime({
        sourceRoot,
        methods: [missingResolverDefinition],
      }).prepare({
        operation: "sketch.dimension-plan",
        data: { sketch: "Sketch A" },
        document,
        requestId: "sketch-dimension-plan-missing-resolver-definition",
      }),
    /Missing payload definition: _sketch_plan_candidate_sketches/
  );

  const widened: typeof cadMethod = {
    ...cadMethod,
    roots: (input) => [
      ...rootsFor(input),
      "_sketch_plan_relation_perpendicular",
    ],
  };
  const widenedPayload = createCadRuntime({
    sourceRoot,
    methods: [widened],
  }).prepare({
    operation: "sketch.dimension-plan",
    data: { sketch: "Sketch A" },
    document,
    requestId: "sketch-dimension-plan-widened",
  });
  assert.throws(
    () =>
      assertClosure(
        widenedPayload.request.code,
        ["def _sketch_plan_rectangles("],
        ["def _sketch_plan_relation_perpendicular("]
      ),
    /unexpected payload source: def _sketch_plan_relation_perpendicular/
  );

  const widenedResolver: typeof cadMethod = {
    ...cadMethod,
    roots: (input) => [...rootsFor(input), "_sketch_plan_candidate_curves"],
  };
  const widenedResolverPayload = createCadRuntime({
    sourceRoot,
    methods: [widenedResolver],
  }).prepare({
    operation: "sketch.dimension-plan",
    data: { sketch: "Sketch A" },
    document,
    requestId: "sketch-dimension-plan-widened-resolver",
  });
  assert.throws(
    () =>
      assertClosure(
        widenedResolverPayload.request.code,
        ["def _sketch_plan_candidate_sketches("],
        ["def _sketch_plan_candidate_curves("]
      ),
    /unexpected payload source: def _sketch_plan_candidate_curves/
  );
});
