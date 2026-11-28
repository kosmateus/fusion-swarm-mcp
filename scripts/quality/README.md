# Quality checks

`check-cycles.mjs` and `check-boundaries.mjs` use Madge to inspect TypeScript
imports and re-exports transitively. Both accept `--src <directory>` so their
negative fixtures can run through the same checker as the product source.
Madge and its supported TypeScript 5 parser are isolated under
`dependency-graph`; the application and its type checks continue to use the
root TypeScript 6 dependency.

Boundaries follow logical path segments rather than individual filenames:

- `contracts` and `ports` cannot depend on adapters.
- `broker` and `core` cannot depend on adapters.
- MCP may depend on ports and its own modules, not broker implementations or
  other adapters.
- An adapter may depend on ports and its own adapter family, not another
  adapter or broker implementations.
- Only `runtime` and `composition` may wire concrete modules.
- Other modules are shared code and cannot depend on concrete modules.

Storage adapters may live in a persistence/storage namespace or be identified
by a store-oriented module name inside the broker tree. Core files are also
linted for direct `fs`/`path` imports and the concrete snapshot/evidence store
factories, so those dependencies cannot bypass the graph check.

`npm run test:architecture` checks the full `src` graph (including cycles,
unresolved imports, and transitive boundaries) and runs both check scripts.
Fixtures verify that Madge follows type-only imports, re-exports, and literal
dynamic imports. Non-literal dynamic imports and all `require()` calls in
`src` or `runtime` fail ESLint because Madge cannot resolve them safely.

The arrow rule is AST-based. It reports only conversions its guards consider
semantically safe; `this`, constructors, generators, and overloads are covered
by the fixtures in this directory.
