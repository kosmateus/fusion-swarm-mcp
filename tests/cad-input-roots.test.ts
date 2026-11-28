import assert from "node:assert/strict";
import test from "node:test";
import {
  createCadRuntime,
  type CadMethodBuildInput,
  type CadMethodModule,
} from "../src/cad";

const descriptor = (
  roots: CadMethodModule["roots"],
  buildWrapper: CadMethodModule["buildWrapper"]
): CadMethodModule => ({
  operation: "fixture.roots",
  roots,
  conditions: {},
  definitions: [
    {
      symbol: "_conditional_base",
      sourceId: "roots.base",
      dependencies: [],
    },
    {
      symbol: "_conditional_query",
      sourceId: "roots.query",
      dependencies: [],
    },
  ],
  sources: [
    {
      id: "roots.base",
      filename: "tests/fixtures/cad-conditions.py",
      symbol: "_conditional_base",
    },
    {
      id: "roots.query",
      filename: "tests/fixtures/cad-conditions.py",
      symbol: "_conditional_query",
    },
  ],
  buildWrapper,
});

const document = { name: "Root selection", creationId: "offline-owned" };

test("input roots select exact fragments once without a dummy runtime anchor", () => {
  const observed: CadMethodBuildInput[] = [];
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      descriptor(
        (input) => {
          observed.push(input);
          return [
            input.data === "query" ? "_conditional_query" : "_conditional_base",
          ];
        },
        (input) => {
          assert.equal(input, observed.at(-1));
          return `print(_conditional_${input.data === "query" ? "query" : "base"}())\n`;
        }
      ),
    ],
  });
  const prepared = ["basic", "query", "basic"].map((data) =>
    runtime.prepare({ operation: "fixture.roots", data, document })
  );
  assert.equal(observed.length, 3);
  for (const [index, item] of prepared.entries()) {
    assert.equal(
      item.request.code.includes("def _conditional_query"),
      index === 1
    );
    assert.equal(
      item.request.code.includes("def _conditional_base"),
      index !== 1
    );
  }
  assert.equal(prepared[0]!.sourceHash, prepared[2]!.sourceHash);
});

test("root selections are copied before wrapper construction can mutate a reused array", () => {
  const shared = ["_conditional_base"];
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      descriptor(
        () => shared,
        () => {
          shared.push("_conditional_query");
          return "print(_conditional_base())\n";
        }
      ),
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.roots",
    data: {},
    document,
  });
  assert.doesNotMatch(prepared.request.code, /def _conditional_query/);
});

test("a failing root selector rejects before wrapper or source fallback", () => {
  let wrapperCalled = false;
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      descriptor(
        () => {
          throw new Error("invalid input capabilities");
        },
        () => {
          wrapperCalled = true;
          return "print('must not run')\n";
        }
      ),
    ],
  });
  assert.throws(
    () => runtime.prepare({ operation: "fixture.roots", data: {}, document }),
    /invalid input capabilities/
  );
  assert.equal(wrapperCalled, false);
});

test("unknown selected roots fail closed and static roots remain compatible", () => {
  const prepare = (roots: CadMethodModule["roots"]) =>
    createCadRuntime({
      sourceRoot: process.cwd(),
      methods: [descriptor(roots, () => "print(_conditional_base())\n")],
    }).prepare({ operation: "fixture.roots", data: {}, document });
  assert.throws(
    () => prepare(() => ["unregistered"]),
    /Missing payload definition: unregistered/
  );
  assert.match(
    prepare(["_conditional_base"]).request.code,
    /def _conditional_base/
  );
  assert.equal(
    prepare(["_conditional_base"]).sourceHash,
    prepare(() => ["_conditional_base"]).sourceHash
  );
});
