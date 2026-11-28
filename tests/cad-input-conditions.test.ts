import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import {
  createCadRuntime,
  type CadMethodBuildInput,
  type CadMethodModule,
} from "../src/cad";

const document = { name: "Conditions", creationId: "owned-conditions" };
const method = (
  conditions: CadMethodModule["conditions"],
  buildWrapper: CadMethodModule["buildWrapper"]
): CadMethodModule => ({
  operation: "fixture.conditions",
  roots: ["_conditional_base"],
  conditions,
  definitions: [
    {
      symbol: "_conditional_base",
      sourceId: "conditions.base",
      dependencies: [{ symbol: "_conditional_query", when: "query" }],
    },
    {
      symbol: "_conditional_query",
      sourceId: "conditions.query",
      dependencies: [],
    },
  ],
  sources: [
    {
      id: "conditions.base",
      filename: "tests/fixtures/cad-conditions.py",
      symbol: "_conditional_base",
    },
    {
      id: "conditions.query",
      filename: "tests/fixtures/cad-conditions.py",
      symbol: "_conditional_query",
    },
  ],
  buildWrapper,
});

test("request conditions run once with the wrapper input and do not leak between preparations", () => {
  const observed: CadMethodBuildInput[] = [];
  const descriptor = method(
    (input) => {
      observed.push(input);
      return { query: input.data === "query" };
    },
    (input) => {
      assert.equal(input, observed.at(-1));
      assert.equal(input.document, document);
      return `print(_conditional_${input.data === "query" ? "query" : "base"}())\n`;
    }
  );
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [descriptor],
  });
  const prepared = ["basic", "query", "basic"].map((data) =>
    runtime.prepare({ operation: "fixture.conditions", data, document })
  );
  assert.equal(observed.length, 3);
  assert.equal(typeof descriptor.conditions, "function");
  for (const [index, item] of prepared.entries()) {
    assert.equal(
      item.request.code.includes("def _conditional_query"),
      index === 1
    );
    assert.deepEqual(item.request.document, document);
    const execution = spawnSync(
      "python3",
      ["-I", "-S", "-B", "-c", item.request.code],
      {
        encoding: "utf8",
      }
    );
    assert.equal(execution.status, 0, execution.stderr);
    assert.equal(execution.stdout.trim(), index === 1 ? "query" : "basic");
  }
  assert.equal(prepared[0]!.sourceHash, prepared[2]!.sourceHash);
  assert.notEqual(prepared[0]!.sourceHash, prepared[1]!.sourceHash);
});

test("static source conditions remain compatible", () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [method({ query: false }, () => "print(_conditional_base())\n")],
  });
  const prepared = runtime.prepare({
    operation: "fixture.conditions",
    data: {},
    document,
  });
  assert.equal(prepared.request.code.includes("def _conditional_query"), false);
});

test("a failing condition callback rejects preparation without building a fallback wrapper", () => {
  let wrapperCalled = false;
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      method(
        () => {
          throw new Error("Condition input rejected");
        },
        () => {
          wrapperCalled = true;
          return "print('must not run')\n";
        }
      ),
    ],
  });
  assert.throws(
    () =>
      runtime.prepare({ operation: "fixture.conditions", data: {}, document }),
    /Condition input rejected/
  );
  assert.equal(wrapperCalled, false);
});

test("computed source conditions still fail closed when a required flag is missing", () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      method(
        () => ({}),
        () => "print(_conditional_base())\n"
      ),
    ],
  });
  assert.throws(
    () =>
      runtime.prepare({ operation: "fixture.conditions", data: {}, document }),
    /Unresolved payload condition: query/
  );
});
