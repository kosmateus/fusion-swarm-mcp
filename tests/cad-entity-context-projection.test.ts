import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, type CadMethodModule } from "../src/cad";
import {
  cadEntityContextMethodProjection,
  type CadEntityContextMethodProjector,
} from "../src/cad/methods/shared/entity-context";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const contextSourcePath = "src/cad/methods/shared/entity-context.py";
const contextSource = readFileSync(join(sourceRoot, contextSourcePath), "utf8");
const interfaceWrapper = [
  'def _cad_context_interface_probe(ctx: "CadContextInterface") -> "adsk.fusion.Component":',
  '    return ctx.resolve("Root", "component")',
  "",
].join("\n");

const createMethod = (wrapper = "pass\n"): CadMethodModule => {
  const projection = cadEntityContextMethodProjection(["resolve"]);
  return {
    operation: "test.cad-entity-context-projection",
    roots: projection.roots,
    conditions: projection.conditions,
    definitions: projection.definitions,
    sources: projection.sources,
    typeCheckSources: projection.typeCheckSources,
    buildWrapper: () => wrapper,
  };
};

const prepare = (directory = sourceRoot, wrapper = "pass\n") =>
  createCadRuntime({
    sourceRoot: directory,
    methods: [createMethod(wrapper)],
    detachTypeCheckSources: true,
  }).prepare({
    operation: "test.cad-entity-context-projection",
    data: {},
    document: { name: "Projection test", creationId: "projection-test" },
  });

const prepareRuntimeProjection = (
  requestedMembers: readonly string[],
  requestedTypeOnlyMembers: readonly string[] = [],
  wrapper = "pass\n"
) => {
  const projection = cadEntityContextMethodProjection(
    requestedMembers,
    {},
    requestedTypeOnlyMembers
  );
  const operation = "test.cad-entity-context-runtime-projection";
  return createCadRuntime({
    sourceRoot,
    methods: [
      {
        operation,
        ...projection,
        buildWrapper: () => wrapper,
      },
    ],
    detachTypeCheckSources: true,
  }).prepare({
    operation,
    data: {},
    document: { name: "Projection test", creationId: "projection-test" },
  });
};

const checkStrictAdmission = async (
  prepared: ReturnType<typeof prepareRuntimeProjection>
) => {
  assert.ok(prepared.typeCheckPrelude);
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  const admission = createPythonAdmission({
    typingRoot: join(sourceRoot, "runtime/python/typing"),
  });

  await admission.check(admission.prepare(native.admissionCode));
};

const classMethods = (
  source: string,
  className = "CadContext"
): readonly string[] => {
  const script = [
    "import ast, json",
    `tree = ast.parse(${JSON.stringify(source)})`,
    `cls = next(node for node in ast.walk(tree) if isinstance(node, ast.ClassDef) and node.name == ${JSON.stringify(className)})`,
    "print(json.dumps([node.name for node in cls.body if isinstance(node, ast.FunctionDef)]))",
  ].join("\n");
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const moduleSymbols = (source: string): readonly string[] => {
  const script = [
    "import ast, json",
    `tree = ast.parse(${JSON.stringify(source)})`,
    "symbols = []",
    "for node in tree.body:",
    "    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):",
    "        symbols.append(node.name)",
    "    elif isinstance(node, (ast.Import, ast.ImportFrom)):",
    "        symbols.extend(alias.asname or (alias.name.split('.')[0] if isinstance(node, ast.Import) else alias.name) for alias in node.names)",
    "    elif isinstance(node, ast.Assign):",
    "        symbols.extend(child.id for target in node.targets for child in ast.walk(target) if isinstance(child, ast.Name) and isinstance(child.ctx, ast.Store))",
    "    elif isinstance(node, ast.AnnAssign):",
    "        symbols.extend(child.id for child in ast.walk(node.target) if isinstance(child, ast.Name) and isinstance(child.ctx, ast.Store))",
    "print(json.dumps(symbols))",
  ].join("\n");
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const createMutatedSourceRoot = (source: string): string => {
  const root = mkdtempSync(join(tmpdir(), "cad-context-projection-"));
  const extractor = join(root, "src/cad/payload_definitions.py");
  const context = join(root, contextSourcePath);
  mkdirSync(dirname(context), { recursive: true });
  copyFileSync(join(sourceRoot, "src/cad/payload_definitions.py"), extractor);
  writeFileSync(context, source);
  return root;
};

test("projects only the canonical runtime method closure and keeps type declarations host-only", () => {
  const prepared = prepare(sourceRoot, interfaceWrapper);

  assert.deepEqual(moduleSymbols(prepared.request.code), [
    "_cad_cast",
    "CadContext",
    "_cad_context_interface_probe",
  ]);
  assert.deepEqual(classMethods(prepared.request.code), [
    "__init__",
    "assert_identity",
    "resolve",
    "_cad_resolve_basic_reference",
  ]);
  assert.match(
    prepared.request.code,
    /basic_reference_resolver: 'Callable\[\[CadContext, object, str \| None\], CadEntity\]'/
  );
  assert.match(
    prepared.request.code,
    /basic_reference_serializer: 'Callable\[\[CadContext, adsk\.core\.Base\], JsonRecord\]'/
  );
  assert.match(
    prepared.request.code,
    /self\._basic_reference_resolver = basic_reference_resolver/
  );
  assert.doesNotMatch(prepared.request.code, /def describe\(/);
  assert.doesNotMatch(prepared.request.code, /def length\(/);
  assert.doesNotMatch(prepared.request.code, /def angle\(/);
  assert.doesNotMatch(prepared.request.code, /def point\(/);
  assert.equal(prepared.request.code.includes("if TYPE_CHECKING:"), false);

  assert.ok(prepared.typeCheckPrelude);
  const typingMethods = classMethods(
    prepared.typeCheckPrelude,
    "CadContextInterface"
  );
  assert.deepEqual(typingMethods, [
    "__init__",
    "assert_identity",
    ...Array.from({ length: 15 }, () => "resolve"),
    "_cad_resolve_basic_reference",
  ]);
  assert.match(
    prepared.typeCheckPrelude,
    /basic_reference_resolver: 'Callable\[\[CadContext, object, str \| None\], CadEntity\]'/
  );
  assert.match(
    prepared.typeCheckPrelude,
    /basic_reference_serializer: 'Callable\[\[CadContext, adsk\.core\.Base\], JsonRecord\]'/
  );
  assert.doesNotMatch(prepared.typeCheckPrelude, /def describe\(/);
  assert.doesNotMatch(prepared.typeCheckPrelude, /def length\(/);
  assert.match(
    prepared.typeCheckPrelude,
    /class CadContextInterface\(Protocol\)/
  );
  assert.doesNotMatch(prepared.typeCheckPrelude, /CadContextRuntimeInterface/);
  assert.doesNotMatch(
    prepared.request.code,
    /class CadContext(?:RuntimeInterface|Interface)\(Protocol\)/
  );
  const result = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "cls = next(node for node in ast.walk(tree) if isinstance(node, ast.ClassDef) and node.name == 'CadContextInterface')",
        "assert all(len(node.body) == 1 and isinstance(node.body[0], ast.Expr) and isinstance(node.body[0].value, ast.Constant) and node.body[0].value.value is Ellipsis for node in cls.body if isinstance(node, ast.FunctionDef))",
      ].join("\n"),
    ],
    { encoding: "utf8", input: prepared.typeCheckPrelude }
  );
  assert.equal(result.status, 0, result.stderr);
});

test("strict Python admission recognizes the selected host-only CadContext interface", async () => {
  const prepared = prepare(sourceRoot, interfaceWrapper);
  assert.ok(prepared.typeCheckPrelude);
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  const admission = createPythonAdmission({
    typingRoot: join(sourceRoot, "runtime/python/typing"),
  });

  await admission.check(admission.prepare(native.admissionCode));
});

test("projects and type-checks only explicitly selected TYPE_CHECKING members", async () => {
  const projection = cadEntityContextMethodProjection(["assert_identity"], {}, [
    "describe",
    "length",
  ]);
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [
      {
        operation: "test.cad-entity-context-type-only-projection",
        ...projection,
        buildWrapper: () =>
          [
            'def _cad_context_interface_probe(ctx: "CadContextInterface") -> float:',
            '    return ctx.length("1 cm")',
            "",
          ].join("\n"),
      },
    ],
    detachTypeCheckSources: true,
  });
  const prepared = runtime.prepare({
    operation: "test.cad-entity-context-type-only-projection",
    data: {},
    document: { name: "Projection test", creationId: "projection-test" },
  });

  assert.deepEqual(classMethods(prepared.request.code), [
    "__init__",
    "assert_identity",
  ]);
  assert.ok(prepared.typeCheckPrelude);
  assert.deepEqual(
    classMethods(prepared.typeCheckPrelude, "CadContextInterface"),
    ["describe", "length", "__init__", "assert_identity"]
  );
  assert.doesNotMatch(prepared.typeCheckPrelude, /CadContextRuntimeInterface/);
  assert.doesNotMatch(prepared.request.code, /def (describe|length)\(/);

  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  const admission = createPythonAdmission({
    typingRoot: join(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(native.admissionCode));
});

test("exposes the shared constructor-binding projector contract", () => {
  const project: CadEntityContextMethodProjector =
    cadEntityContextMethodProjection;
  const bindings = {
    basic_reference_aliases: null,
    track_profile_selections: null,
    track_reference_scope: null,
  };
  const projection = project(["resolve"], bindings);
  const contextSource = projection.sources.find(
    ({ symbol }) => symbol === "CadContext"
  );

  assert.deepEqual(projection.roots, ["CadContext"]);
  assert.deepEqual(contextSource?.bindings, { __init__: bindings });
  assert.ok(
    projection.typeCheckSources.some(({ symbol }) => symbol === "CadContext")
  );
  assert.throws(
    () =>
      cadEntityContextMethodProjection(["resolve"], {
        unrecognized_binding: null,
      }),
    /Expected unique CadContext methods and valid bindings/
  );
});

test("refuses disabled tracking when profile selection recording is selected", () => {
  assert.throws(
    () =>
      cadEntityContextMethodProjection(["record_profile_selection"], {
        track_profile_selections: null,
      }),
    /Profile selection tracking is required by record_profile_selection/
  );
  assert.doesNotThrow(() =>
    cadEntityContextMethodProjection(["record_profile_selection"])
  );
  assert.doesNotThrow(() =>
    cadEntityContextMethodProjection(["resolve"], {
      track_profile_selections: null,
    })
  );
});

test("projects root-expression callers without an unused basic reference resolver", async () => {
  const operation = "test.cad-root-expression-context-projection";
  const projection = cadEntityContextMethodProjection(["ref", "length"], {}, [
    "length",
  ]);
  const wrapper = [
    "def _cad_root_expression_probe(doc: 'adsk.core.Document', design: 'adsk.fusion.Design', expression: object) -> tuple[float, JsonRecord]:",
    "    runtime_ctx = _CadQueryContext(doc, design, _cad_basic_reference_ref_root)",
    '    ctx: "CadContextInterface" = runtime_ctx',
    "    ctx.assert_identity()",
    "    return ctx.length(expression), ctx.ref(runtime_ctx.root)",
    "",
  ].join("\n");
  const prepared = createCadRuntime({
    sourceRoot,
    methods: [
      {
        operation,
        ...projection,
        roots: [...projection.roots, "_cad_basic_reference_ref_root"],
        buildWrapper: () => wrapper,
      },
    ],
    detachTypeCheckSources: true,
  }).prepare({
    operation,
    data: {},
    document: {
      name: "Root expression projection",
      creationId: "root-expression-projection",
    },
  });

  assert.doesNotMatch(prepared.request.code, /basic_reference_resolver/);
  assert.doesNotMatch(
    prepared.typeCheckPrelude ?? "",
    /basic_reference_resolver/
  );
  assert.match(prepared.request.code, /self\._basic_reference_serializer/);
  assert.match(prepared.request.code, /Pinned document identity changed/);
  assert.match(
    prepared.request.code,
    /_CadQueryContext\(doc, design, _cad_basic_reference_ref_root\)/
  );
  assert.match(
    prepared.request.code,
    /Pinned document identity changed during entity reference resolution/
  );
  assert.match(prepared.request.code, /ctx\.length\(expression\)/);
  assert.match(prepared.request.code, /ctx\.ref\(runtime_ctx\.root\)/);

  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  assert.doesNotMatch(native.code, /basic_reference_resolver/);
  assert.match(native.code, /self\._basic_reference_serializer/);
  assert.match(native.code, /Pinned document identity changed/);
  assert.match(
    native.code,
    /_CadQueryContext\(doc, design, _cad_basic_reference_ref_root\)/
  );
  assert.match(native.admissionCode, /Pinned document identity changed/);
  const admission = createPythonAdmission({
    typingRoot: join(sourceRoot, "runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
  assert.deepEqual(checked.report.diagnostics, []);
});

test("projects canonical runtime expression, length, and point closures through the compiler", async () => {
  const cases = [
    {
      requested: ["_expression"],
      runtime: [
        "_expression_text",
        "_expression_require_explicit_units",
        "_expression",
      ],
      typeOnly: [],
      absent: ["describe", "length", "angle", "point"],
      absentSymbols: ["adsk", "json", "_CAD_KINDS"],
      wrapper: ['assert getattr(_CadQueryContext, "_expression")', ""].join(
        "\n"
      ),
    },
    {
      requested: ["length"],
      runtime: [
        "_expression_text",
        "_expression_require_explicit_units",
        "_expression_dimensional",
        "length",
      ],
      typeOnly: ["length"],
      absent: ["describe", "angle", "point"],
      absentSymbols: ["adsk", "json", "_CAD_KINDS"],
      wrapper: [
        "assert _CadQueryContext.length",
        'def _cad_context_interface_probe(ctx: "CadContextInterface", expression: object) -> float:',
        "    return ctx.length(expression)",
        "",
      ].join("\n"),
    },
    {
      requested: ["point"],
      runtime: [
        "_expression_text",
        "_expression_require_explicit_units",
        "_expression_dimensional",
        "length",
        "point",
      ],
      typeOnly: ["length", "point"],
      absent: ["describe", "angle"],
      absentSymbols: ["json", "_CAD_KINDS"],
      wrapper: [
        "assert _CadQueryContext.point",
        'def _cad_context_interface_probe(ctx: "CadContextInterface", coordinates: object):',
        "    return ctx.point(coordinates)",
        "",
      ].join("\n"),
    },
  ] as const;

  for (const item of cases) {
    const prepared = prepareRuntimeProjection(item.requested, [], item.wrapper);
    assert.deepEqual(classMethods(prepared.request.code), [
      "__init__",
      "assert_identity",
    ]);
    assert.deepEqual(
      classMethods(prepared.request.code, "_CadQueryContext"),
      item.runtime
    );
    for (const method of item.absent)
      assert.doesNotMatch(
        prepared.request.code,
        new RegExp(`def ${method}\\(`)
      );
    const symbols = moduleSymbols(prepared.request.code);
    for (const symbol of item.absentSymbols)
      assert.equal(symbols.includes(symbol), false, symbol);
    assert.ok(symbols.includes("_cad_cast"));
    assert.ok(symbols.includes("re"));
    assert.ok(symbols.includes("math"));
    assert.ok(symbols.includes("_CAD_UNITLESS"));
    if (item.requested[0] === "point") {
      assert.ok(symbols.includes("adsk"));
      assert.match(prepared.request.code, /^import adsk\.core$/m);
      assert.doesNotMatch(prepared.request.code, /^import adsk\.fusion$/m);
      assert.ok(prepared.typeCheckPrelude);
      assert.deepEqual(
        classMethods(prepared.typeCheckPrelude, "CadContextInterface"),
        ["length", "point", "__init__", "assert_identity"]
      );
    } else {
      assert.equal(symbols.includes("adsk"), false);
      assert.doesNotMatch(prepared.request.code, /^import adsk\./m);
      if (item.typeOnly.length) {
        assert.ok(prepared.typeCheckPrelude);
        assert.deepEqual(
          classMethods(prepared.typeCheckPrelude, "CadContextInterface"),
          ["length", "__init__", "assert_identity"]
        );
      }
    }
    await checkStrictAdmission(prepared);
  }
});

test("compiler-projected expression, length, and point methods pass the historical offline oracle", () => {
  const prepared = prepareRuntimeProjection(["point", "_expression"]);
  const result = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      join(
        sourceRoot,
        "tests/fixtures/entity-context-runtime-projection-test.py"
      ),
    ],
    { encoding: "utf8", input: prepared.request.code }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /Ran 8 tests/);
});

test("rejects a missing required canonical method", () => {
  const mutated = contextSource.replace(
    "    def assert_identity(self) -> None:",
    "    def removed_assert_identity(self) -> None:"
  );
  assert.notEqual(mutated, contextSource);
  const root = createMutatedSourceRoot(mutated);

  try {
    assert.throws(() => prepare(root), /Missing or ambiguous class member/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("rejects unknown class-level initialization instead of dropping it", () => {
  const mutated = contextSource.replace(
    "class CadContext:\n",
    "class CadContext:\n    _side_effect = run_unplanned_initialization()\n"
  );
  assert.notEqual(mutated, contextSource);
  const root = createMutatedSourceRoot(mutated);

  try {
    assert.throws(
      () => prepare(root),
      /Class initialization needs an explicit source plan/
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("refuses resolver binding projection when its canonical assignment changes", () => {
  const mutated = contextSource.replace(
    "        self._basic_reference_resolver = basic_reference_resolver\n",
    ""
  );
  assert.notEqual(mutated, contextSource);
  const root = createMutatedSourceRoot(mutated);

  try {
    const projection = cadEntityContextMethodProjection(["ref", "length"]);
    assert.throws(
      () =>
        createCadRuntime({
          sourceRoot: root,
          methods: [
            {
              operation: "test.cad-context-resolver-projection-source-drift",
              ...projection,
              buildWrapper: () =>
                [
                  "def _cad_resolver_projection_probe():",
                  "    return CadContext",
                  "",
                ].join("\n"),
            },
          ],
        }).prepare({
          operation: "test.cad-context-resolver-projection-source-drift",
          data: {},
          document: {
            name: "Resolver projection source drift",
            creationId: "resolver-projection-source-drift",
          },
        }),
      /CadContext resolver assignment needs an explicit source plan/
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("rejects methods outside the declared canonical source plan", () => {
  assert.throws(
    () => cadEntityContextMethodProjection(["not_a_cad_context_method"]),
    /Unknown CadContext method/
  );
  assert.throws(
    () =>
      cadEntityContextMethodProjection(["assert_identity"], {}, [
        "not_a_type_method",
      ]),
    /Unknown type-only CadContext method/
  );
});
