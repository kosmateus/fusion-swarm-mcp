import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import {
  createCadApplicationRuntime,
  createCadRuntime,
  isCadApplicationMethodModule,
  loadCadMethodModules,
  loadRegisteredCadMethodModules,
  prepareCadMethod,
  type CadApplicationMethodBuildInput,
  type CadMethodModule,
} from "../src/cad";
import type { BrokerPort, DocumentPin, ExecuteRequest } from "../src/contracts";

const sourceRoot = resolve(__dirname, "../..");

const createIsolatedSourceRoot = (
  sources: Readonly<Record<string, string>> = {}
): string => {
  const root = mkdtempSync(join(tmpdir(), "cad-compiler-source-"));
  const extractor = join(root, "src/cad/payload_definitions.py");
  mkdirSync(dirname(extractor), { recursive: true });
  copyFileSync(join(sourceRoot, "src/cad/payload_definitions.py"), extractor);
  for (const [filename, source] of Object.entries(sources)) {
    const target = join(root, filename);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, source);
  }
  return root;
};

const runtime = createCadRuntime({
  sourceRoot,
  methods: loadCadMethodModules(resolve(__dirname, "fixtures/cad-methods")),
});

const pin: DocumentPin = Object.freeze({
  name: "Exact target",
  creationId: "fixture-creation",
  fileId: "fixture-file",
  version: 4,
});

const input = {
  operation: "fixture.read",
  data: { value: "fixture" },
  document: pin,
  requestId: "fixture-request",
};

test("discovers and prepares application-target builders through the shared method registry", () => {
  const methods = loadRegisteredCadMethodModules(
    resolve(__dirname, "fixtures/cad-methods")
  );
  const method = methods.find(isCadApplicationMethodModule);
  assert.ok(method);
  assert.equal(method.operation, "fixture.application");
  assert.ok(
    loadCadMethodModules(resolve(__dirname, "fixtures/cad-methods")).every(
      (registered) => registered.operation !== method.operation
    )
  );

  const appInput: CadApplicationMethodBuildInput = {
    data: { value: "application fixture" },
    target: { kind: "application" },
  };
  assert.equal("document" in appInput, false);

  const forgedVariable = { ...appInput, document: pin };
  // @ts-expect-error Application targets cannot carry a document pin through a variable.
  const assignedForgedInput: CadApplicationMethodBuildInput = forgedVariable;
  assert.equal("document" in assignedForgedInput, true);

  const forgedInput: CadApplicationMethodBuildInput = {
    data: appInput.data,
    target: appInput.target,
    // @ts-expect-error Application targets have no DocumentPin.
    document: pin,
  };
  assert.equal("document" in forgedInput, true);
  assert.throws(
    () =>
      Reflect.apply(prepareCadMethod, undefined, [
        {
          sourceRoot,
          method,
          input: forgedInput,
        },
      ]),
    /cannot include a document pin/
  );

  const prepared = prepareCadMethod({
    sourceRoot,
    method,
    input: appInput,
  });
  assert.equal(prepared.operation, "fixture.application");
  assert.match(prepared.artifact.script, /def _cad_helper/);
  assert.doesNotMatch(
    prepared.artifact.script,
    /creationId|DocumentPin|_cad_root/
  );
  const execution = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", prepared.artifact.script],
    { encoding: "utf8" }
  );
  assert.equal(execution.status, 0, execution.stderr);
  assert.equal(execution.stdout.trim(), "application fixture");
});

test("rejects unknown target kinds during registry discovery", () => {
  const directory = mkdtempSync(join(tmpdir(), "cad-method-target-"));
  try {
    writeFileSync(
      join(directory, "invalid.js"),
      'exports.cadMethod = { operation: "fixture.invalid-target", target: { kind: "applicaton" } };\n'
    );
    assert.throws(
      () => loadRegisteredCadMethodModules(directory),
      /Unsupported CAD method target/
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("rejects unknown targets during direct document runtime registration", () => {
  const documentMethod = loadCadMethodModules(
    resolve(__dirname, "fixtures/cad-methods")
  ).find((method) => method.operation === "fixture.read");
  assert.ok(documentMethod);
  const malformedMethod = {
    ...documentMethod,
    target: { kind: "applicaton" },
  } as unknown as CadMethodModule;
  assert.throws(
    () => createCadRuntime({ sourceRoot, methods: [malformedMethod] }),
    /Unsupported CAD method target/
  );
});

test("application-target methods cannot enter the document runtime or use a document build input", () => {
  const methods = loadRegisteredCadMethodModules(
    resolve(__dirname, "fixtures/cad-methods")
  );
  const method = methods.find(isCadApplicationMethodModule);
  assert.ok(method);

  assert.throws(
    () =>
      Reflect.apply(createCadRuntime, undefined, [
        {
          sourceRoot,
          methods: [method],
        },
      ]),
    /Application-target CAD method/
  );
  assert.throws(
    () =>
      Reflect.apply(prepareCadMethod, undefined, [
        {
          sourceRoot,
          method,
          input: {
            data: input.data,
            document: pin,
            target: { kind: "document" },
          },
        },
      ]),
    /target does not match/
  );
});

test("application runtime selects the registered target and compiles without a document pin", () => {
  const methods = loadRegisteredCadMethodModules(
    resolve(__dirname, "fixtures/cad-methods")
  );
  const applicationMethod = methods.find(isCadApplicationMethodModule);
  assert.ok(applicationMethod);
  const applicationRuntime = createCadApplicationRuntime({
    sourceRoot,
    methods: [applicationMethod],
    detachTypeCheckSources: true,
  });
  const prepared = applicationRuntime.prepare({
    operation: applicationMethod.operation,
    data: { value: "application fixture" },
  });
  assert.equal(prepared.operation, applicationMethod.operation);
  assert.match(prepared.artifact.script, /print\(_cad_helper\(data\)\)/);
  assert.match(prepared.artifact.script, /application fixture/);
  assert.equal(prepared.typeCheckPrelude, undefined);
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(prepared.artifact.script).digest("hex")
  );
  assert.doesNotMatch(
    prepared.artifact.script,
    /DocumentPin|creationId|_swarm_document/
  );
  assert.throws(
    () =>
      applicationRuntime.prepare({
        operation: "fixture.read",
        data: {},
      }),
    /Unknown CAD operation/
  );
});

test("prepares only the registered source and transitive type closure deterministically", () => {
  const first = runtime.prepare(input);
  const second = runtime.prepare(input);

  assert.equal(first.request.code, second.request.code);
  assert.equal(first.artifact.sha256, second.artifact.sha256);
  assert.equal(
    first.artifact.sha256,
    createHash("sha256").update(first.request.code).digest("hex")
  );
  assert.equal(
    first.artifact.sha256,
    "bc7024b1168db11372876eb7d611f5d23db2383d99e64831dffc8da260eb0df9"
  );
  assert.deepEqual(first.request.document, pin);
  assert.match(first.request.code, /def _cad_helper/);
  assert.match(first.request.code, /class _FixtureContext/);
  assert.match(first.request.code, /def read\(self\)/);
  assert.doesNotMatch(first.request.code, /def unused\(self\)/);
  assert.match(first.request.code, /class _FixtureNeeded/);
  assert.match(first.request.code, /class _FixtureNested/);
  assert.doesNotMatch(first.request.code, /class _FixtureUnused/);
  const execution = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", first.request.code],
    { encoding: "utf8" }
  );
  assert.equal(execution.status, 0, execution.stderr);
  assert.equal(execution.stdout.trim(), "fixture:fixture-creation");
});

test("submits the exact compiled code and document pin through BrokerPort", async () => {
  const submitted: ExecuteRequest[] = [];
  const broker: BrokerPort = {
    submit: async (_clientId, request) => {
      submitted.push(request);
      return {
        id: "job-1",
        requestId: request.requestId,
        state: "queued",
        sourceHash: createHash("sha256").update(request.code).digest("hex"),
      };
    },
    get: async () => {
      throw new Error("unexpected get");
    },
    cancel: async () => {
      throw new Error("unexpected cancel");
    },
    status: async () => {
      throw new Error("unexpected status");
    },
    control: async () => {
      throw new Error("unexpected control");
    },
  };

  const result = await runtime.execute(broker, "fixture-client", input);
  assert.equal(result.request.requestId, input.requestId);
  assert.equal(submitted.length, 1);
  assert.deepEqual(submitted[0]?.document, pin);
  assert.equal(submitted[0]?.code, runtime.prepare(input).request.code);
});

test("unknown methods and unresolved dependency graphs fail before broker submission", async () => {
  let submissions = 0;
  const broker: BrokerPort = {
    submit: async () => {
      submissions += 1;
      throw new Error("must not submit");
    },
    get: async () => {
      throw new Error("unexpected get");
    },
    cancel: async () => {
      throw new Error("unexpected cancel");
    },
    status: async () => {
      throw new Error("unexpected status");
    },
    control: async () => {
      throw new Error("unexpected control");
    },
  };

  await assert.rejects(
    runtime.execute(broker, "fixture-client", {
      ...input,
      operation: "missing",
    }),
    /Unknown CAD operation/
  );

  const badMethod: CadMethodModule = {
    ...loadCadMethodModules(resolve(__dirname, "fixtures/cad-methods"))[0]!,
    operation: "fixture.bad",
    roots: ["_missing_root"],
  };
  const badRuntime = createCadRuntime({ sourceRoot, methods: [badMethod] });
  await assert.rejects(
    badRuntime.execute(broker, "fixture-client", {
      ...input,
      operation: "fixture.bad",
    }),
    /Missing payload definition/
  );

  const missingSource: CadMethodModule = {
    ...loadCadMethodModules(resolve(__dirname, "fixtures/cad-methods"))[0]!,
    operation: "fixture.missing-source",
    roots: ["_cad_root"],
    definitions: [
      {
        symbol: "_cad_root",
        sourceId: "fixture.not-registered",
        dependencies: [],
      },
    ],
    sources: [],
  };
  const missingSourceRuntime = createCadRuntime({
    sourceRoot,
    methods: [missingSource],
  });
  await assert.rejects(
    missingSourceRuntime.execute(broker, "fixture-client", {
      ...input,
      operation: "fixture.missing-source",
    }),
    /Missing canonical source reference/
  );

  const duplicateSourceIdMethod: CadMethodModule = {
    ...loadCadMethodModules(resolve(__dirname, "fixtures/cad-methods"))[0]!,
    operation: "fixture.duplicate-source-id",
    roots: ["_cad_root"],
    definitions: [
      {
        symbol: "_cad_root",
        sourceId: "fixture.shared",
        dependencies: [{ symbol: "_cad_helper" }],
      },
      {
        symbol: "_cad_helper",
        sourceId: "fixture.shared",
        dependencies: [],
      },
    ],
    sources: [
      {
        id: "fixture.shared",
        filename: "tests/fixtures/cad-source.py",
        symbol: "_cad_helper",
      },
    ],
  };
  const duplicateSourceIdRuntime = createCadRuntime({
    sourceRoot,
    methods: [duplicateSourceIdMethod],
  });
  await assert.rejects(
    duplicateSourceIdRuntime.execute(broker, "fixture-client", {
      ...input,
      operation: "fixture.duplicate-source-id",
    }),
    /Mismatched canonical source symbol/
  );
  assert.equal(submissions, 0);
});

test("ambiguous definitions and unresolved conditions are rejected", () => {
  const base = loadCadMethodModules(
    resolve(__dirname, "fixtures/cad-methods")
  )[0]!;
  assert.throws(
    () =>
      createCadRuntime({
        sourceRoot,
        methods: [
          {
            ...base,
            operation: "fixture.duplicate",
            definitions: [
              ...base.definitions,
              {
                symbol: "_cad_helper",
                sourceId: "fixture.other",
                dependencies: [],
              },
            ],
          },
        ],
      }).prepare({ ...input, operation: "fixture.duplicate" }),
    /Duplicate or empty payload symbol/
  );
  assert.throws(
    () =>
      createCadRuntime({
        sourceRoot,
        methods: [
          {
            ...base,
            operation: "fixture.unresolved-condition",
            definitions: [
              {
                symbol: "_cad_root",
                sourceId: "fixture.root",
                dependencies: [{ symbol: "_cad_helper", when: "useHelper" }],
              },
              ...base.definitions.filter(
                (definition) => definition.symbol === "_cad_helper"
              ),
            ],
            roots: ["_cad_root"],
            sources: base.sources.filter(
              (reference) =>
                reference.id === "fixture.root" ||
                reference.id === "fixture.helper"
            ),
          },
        ],
      }).prepare({
        ...input,
        operation: "fixture.unresolved-condition",
      }),
    /Unresolved payload condition/
  );
});

test("mutually recursive helpers and type references compile once and execute", () => {
  const method: CadMethodModule = {
    operation: "fixture.mutual-recursion",
    roots: ["_cad_recursive_even"],
    conditions: {},
    definitions: [
      {
        symbol: "_cad_recursive_even",
        sourceId: "fixture.recursive.even",
        dependencies: [{ symbol: "_cad_recursive_odd" }],
      },
      {
        symbol: "_cad_recursive_odd",
        sourceId: "fixture.recursive.odd",
        dependencies: [{ symbol: "_cad_recursive_even" }],
      },
    ],
    sources: [
      {
        id: "fixture.recursive.even",
        filename: "tests/fixtures/cad-source.py",
        symbol: "_cad_recursive_even",
      },
      {
        id: "fixture.recursive.odd",
        filename: "tests/fixtures/cad-source.py",
        symbol: "_cad_recursive_odd",
      },
    ],
    typingSources: [
      {
        id: "fixture.type.node",
        filename: "tests/fixtures/cad-source.py",
        symbol: "_FixtureNode",
        guard: "TYPE_CHECKING",
        typeOnly: true,
      },
      {
        id: "fixture.type.edge",
        filename: "tests/fixtures/cad-source.py",
        symbol: "_FixtureEdge",
        guard: "TYPE_CHECKING",
        typeOnly: true,
      },
    ],
    buildWrapper: () => "print(_cad_recursive_even(None, 6))\n",
  };
  const recursiveRuntime = createCadRuntime({
    sourceRoot,
    methods: [method],
  });
  const prepared = recursiveRuntime.prepare({
    ...input,
    operation: "fixture.mutual-recursion",
  });
  const execution = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", prepared.request.code],
    { encoding: "utf8" }
  );

  assert.equal(
    (prepared.request.code.match(/def _cad_recursive_even\(/g) ?? []).length,
    1
  );
  assert.equal(
    (prepared.request.code.match(/def _cad_recursive_odd\(/g) ?? []).length,
    1
  );
  assert.match(prepared.request.code, /class _FixtureNode/);
  assert.match(prepared.request.code, /class _FixtureEdge/);
  assert.match(prepared.request.code, /_cad_recursive_odd\(node, depth - 1\)/);
  assert.match(prepared.request.code, /_cad_recursive_even\(node, depth - 1\)/);
  assert.equal(execution.status, 0, execution.stderr);
  assert.equal(execution.stdout.trim(), "True");
});

test("source files reached through symlinks cannot escape the source root", () => {
  const isolatedRoot = createIsolatedSourceRoot();
  const outsideRoot = mkdtempSync(join(tmpdir(), "cad-outside-source-"));
  try {
    writeFileSync(
      join(outsideRoot, "source.py"),
      "def _cad_outside():\n    return 'outside'\n"
    );
    symlinkSync(outsideRoot, join(isolatedRoot, "external"), "junction");
    const method: CadMethodModule = {
      operation: "fixture.symlink-escape",
      roots: ["_cad_outside"],
      conditions: {},
      definitions: [
        {
          symbol: "_cad_outside",
          sourceId: "fixture.outside",
          dependencies: [],
        },
      ],
      sources: [
        {
          id: "fixture.outside",
          filename: "external/source.py",
          symbol: "_cad_outside",
        },
      ],
      buildWrapper: () => "pass\n",
    };
    const isolatedRuntime = createCadRuntime({
      sourceRoot: isolatedRoot,
      methods: [method],
    });

    assert.throws(
      () =>
        isolatedRuntime.prepare({
          ...input,
          operation: "fixture.symlink-escape",
        }),
      /CAD source filename escapes the repository/
    );
  } finally {
    rmSync(isolatedRoot, { recursive: true, force: true });
    rmSync(outsideRoot, { recursive: true, force: true });
  }
});

test("semicolon-separated unregistered statements are excluded from extracted symbols", () => {
  const isolatedRoot = createIsolatedSourceRoot({
    "tests/fixtures/semicolon.py":
      "raise RuntimeError('unregistered side effect'); VALUE = 3\n",
  });
  try {
    const method: CadMethodModule = {
      operation: "fixture.semicolon",
      roots: ["VALUE"],
      conditions: {},
      definitions: [
        {
          symbol: "VALUE",
          sourceId: "fixture.value",
          dependencies: [],
        },
      ],
      sources: [
        {
          id: "fixture.value",
          filename: "tests/fixtures/semicolon.py",
          symbol: "VALUE",
        },
      ],
      buildWrapper: () => "print(VALUE)\n",
    };
    const isolatedRuntime = createCadRuntime({
      sourceRoot: isolatedRoot,
      methods: [method],
    });
    const prepared = isolatedRuntime.prepare({
      ...input,
      operation: "fixture.semicolon",
    });
    const execution = spawnSync(
      "python3",
      ["-I", "-S", "-B", "-c", prepared.request.code],
      { encoding: "utf8" }
    );

    assert.doesNotMatch(
      prepared.request.code,
      /raise RuntimeError\('unregistered side effect'\)/
    );
    assert.match(prepared.request.code, /VALUE = 3/);
    assert.equal(execution.status, 0, execution.stderr);
    assert.equal(execution.stdout.trim(), "3");
  } finally {
    rmSync(isolatedRoot, { recursive: true, force: true });
  }
});

test("guarded decorated types preserve indentation and exclude semicolon siblings", () => {
  const isolatedRoot = createIsolatedSourceRoot({
    "tests/fixtures/guarded-semicolon.py":
      "if TYPE_CHECKING:\n" +
      "    @_cad_decorator\n" +
      "    class _CadRuntimeType:\n" +
      "        value: int\n" +
      "    @_cad_decorator\n" +
      "    class _CadTypingType:\n" +
      "        value: int\n" +
      "VALUE = 3; raise RuntimeError('unregistered side effect')\n",
  });
  try {
    const method: CadMethodModule = {
      operation: "fixture.guarded-decorator-semicolon",
      roots: ["VALUE", "_CadRuntimeType"],
      conditions: {},
      definitions: [
        {
          symbol: "VALUE",
          sourceId: "fixture.guarded.value",
          dependencies: [],
        },
        {
          symbol: "_CadRuntimeType",
          sourceId: "fixture.guarded.runtime-type",
          dependencies: [],
        },
      ],
      sources: [
        {
          id: "fixture.guarded.value",
          filename: "tests/fixtures/guarded-semicolon.py",
          symbol: "VALUE",
        },
        {
          id: "fixture.guarded.runtime-type",
          filename: "tests/fixtures/guarded-semicolon.py",
          symbol: "_CadRuntimeType",
          guard: "TYPE_CHECKING",
        },
      ],
      typingSources: [
        {
          id: "fixture.guarded.typing-type",
          filename: "tests/fixtures/guarded-semicolon.py",
          symbol: "_CadTypingType",
          guard: "TYPE_CHECKING",
          typeOnly: true,
        },
      ],
      buildWrapper: () =>
        "def _cad_type(value: '_CadTypingType'):\n" +
        "    return value\n" +
        "print(VALUE)\n",
    };
    const isolatedRuntime = createCadRuntime({
      sourceRoot: isolatedRoot,
      methods: [method],
    });
    const prepared = isolatedRuntime.prepare({
      ...input,
      operation: "fixture.guarded-decorator-semicolon",
    });
    const execution = spawnSync(
      "python3",
      ["-I", "-S", "-B", "-c", prepared.request.code],
      { encoding: "utf8" }
    );

    assert.match(
      prepared.request.code,
      /if TYPE_CHECKING:\n {4}@_cad_decorator\n {4}class _CadRuntimeType:\n {8}value: int/
    );
    assert.match(
      prepared.request.code,
      /if TYPE_CHECKING:\n {4}@_cad_decorator\n {4}class _CadTypingType:\n {8}value: int/
    );
    assert.doesNotMatch(
      prepared.request.code,
      /raise RuntimeError\('unregistered side effect'\)/
    );
    assert.equal(execution.status, 0, execution.stderr);
    assert.equal(execution.stdout.trim(), "3");
  } finally {
    rmSync(isolatedRoot, { recursive: true, force: true });
  }
});

test("guarded imports retain runtime indentation and keep type-only imports unguarded", () => {
  const isolatedRoot = createIsolatedSourceRoot({
    "tests/fixtures/guarded-imports.py":
      "if TYPE_CHECKING:\n" +
      "    import math as _cad_guarded_runtime_import\n" +
      "    import typing as _CadTypingAlias\n",
  });
  try {
    const method: CadMethodModule = {
      operation: "fixture.guarded-imports",
      roots: ["_cad_guarded_runtime_import"],
      conditions: {},
      definitions: [
        {
          symbol: "_cad_guarded_runtime_import",
          sourceId: "fixture.guarded.runtime-import",
          dependencies: [],
        },
      ],
      sources: [
        {
          id: "fixture.guarded.runtime-import",
          filename: "tests/fixtures/guarded-imports.py",
          symbol: "_cad_guarded_runtime_import",
          importName: "math",
          guard: "TYPE_CHECKING",
        },
      ],
      typingSources: [
        {
          id: "fixture.guarded.typing-import",
          filename: "tests/fixtures/guarded-imports.py",
          symbol: "_CadTypingAlias",
          importName: "typing",
          guard: "TYPE_CHECKING",
          typeOnly: true,
        },
      ],
      buildWrapper: () =>
        "def _cad_type(value: '_CadTypingAlias.Any'):\n" +
        "    return value\n" +
        "print('ready')\n",
    };
    const isolatedRuntime = createCadRuntime({
      sourceRoot: isolatedRoot,
      methods: [method],
    });
    const prepared = isolatedRuntime.prepare({
      ...input,
      operation: "fixture.guarded-imports",
    });
    const execution = spawnSync(
      "python3",
      ["-I", "-S", "-B", "-c", prepared.request.code],
      { encoding: "utf8" }
    );

    assert.match(
      prepared.request.code,
      /if TYPE_CHECKING:\n {4}import math as _cad_guarded_runtime_import/
    );
    assert.match(
      prepared.request.code,
      /if TYPE_CHECKING:\n {4}import typing as _CadTypingAlias/
    );
    assert.doesNotMatch(
      prepared.request.code,
      /if TYPE_CHECKING:\n {4}if TYPE_CHECKING:/
    );
    assert.equal(execution.status, 0, execution.stderr);
    assert.equal(execution.stdout.trim(), "ready");
  } finally {
    rmSync(isolatedRoot, { recursive: true, force: true });
  }
});
