import assert from "node:assert/strict";
import test from "node:test";
import { entityAttributeGetReferencePlan as plan } from "../src/cad/routing/entity-attribute-get-reference-plan";

test("reserved-root references use the root-only plan", () => {
  for (const reference of [
    "root",
    { name: "root" },
    { kind: "component", name: "root" },
  ]) {
    assert.equal(plan(reference), "root", JSON.stringify(reference));
  }
});

test("origins and root-only scopes use the basic plan", () => {
  for (const reference of [
    "origin",
    { kind: "plane", name: "XY" },
    { kind: "body", token: "body-token", component: "root" },
    {
      kind: "body",
      token: "body-token",
      name: "stale alias",
      component: { kind: "component", name: "root" },
    },
  ]) {
    assert.equal(plan(reference), "basic", JSON.stringify(reference));
  }
});

test("unobserved non-root names remain query-capable for saved aliases", () => {
  for (const reference of [
    "Part",
    { name: "Part" },
    { kind: "component", name: "Part" },
    { kind: "occurrence", name: "Part:1" },
    { kind: "profile", sketch: "Section", index: 0 },
    { kind: "body", token: "body-token", component: "Part" },
  ]) {
    assert.equal(plan(reference), "query", JSON.stringify(reference));
  }
});

test("direct and malformed query references use the query plan", () => {
  for (const reference of [
    { query: { kind: "component", scope: { component: "root" } } },
    { query: null },
    { query: "malformed" },
    { query: 3 },
  ]) {
    assert.equal(plan(reference), "query", JSON.stringify(reference));
  }
});

test("nested component, occurrence, and profile sketch queries use query plan", () => {
  for (const reference of [
    { component: { query: null } },
    { occurrence: { query: false } },
    { kind: "profile", sketch: { query: "malformed" } },
    { query: { scope: { component: { query: null } } } },
    { query: { frame: { sketch: { query: null } } } },
    {
      query: {
        filters: { adjacency: { refs: [{ query: null }] } },
      },
    },
  ]) {
    assert.equal(plan(reference), "query", JSON.stringify(reference));
  }
});

test("a token suppresses stale-name alias routing but not selected references", () => {
  assert.equal(plan({ token: "body-token", name: "stale alias" }), "basic");
  assert.equal(
    plan({
      token: "profile-token",
      name: "stale alias",
      kind: "profile",
      sketch: { query: "malformed" },
    }),
    "query"
  );
  assert.equal(
    plan({
      token: "body-token",
      name: "stale alias",
      kind: "body",
      occurrence: "Part:1",
    }),
    "query"
  );
});

test("routing inspects reference slots, not arbitrary metadata or operation data", () => {
  assert.equal(
    plan({
      kind: "component",
      name: "root",
      metadata: { query: { kind: "face" } },
      group: "coverage",
      value: { query: { kind: "body" } },
    }),
    "basic"
  );
});
