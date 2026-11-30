import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const workflow = readFileSync(
  join(process.cwd(), ".github/workflows/ci.yml"),
  "utf8"
);

test("CI grants read-only contents and scopes the GitHub token to SDK bootstrap", () => {
  assert.match(workflow, /permissions:\s*\n\s+contents:\s*read\b/);
  assert.match(
    workflow,
    /- uses: actions\/checkout@v4\s*\n\s+with:\s*\n\s+persist-credentials:\s*false\b/
  );
  assert.match(
    workflow,
    /- run: npm run bootstrap:python\s*\n\s+env:\s*\n\s+GITHUB_TOKEN:\s*\$\{\{\s*github\.token\s*\}\}/
  );
  assert.doesNotMatch(
    workflow.replace(
      /- run: npm run bootstrap:python\s*\n\s+env:\s*\n\s+GITHUB_TOKEN:\s*\$\{\{\s*github\.token\s*\}\}/,
      ""
    ),
    /GITHUB_TOKEN|github\.token/
  );
});
