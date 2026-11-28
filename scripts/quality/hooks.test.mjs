import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);

const logTask = (name) =>
  `node -e "require('node:fs').appendFileSync('quality.log', '${name}\\\\n')"`;

test("Husky hooks run in an isolated repository without changing shared Git config", (context) => {
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), "fmcad-quality-hooks-"));
  context.after(() => rmSync(tempRoot, { recursive: true, force: true }));

  const repository = path.join(tempRoot, "repository");
  const remote = path.join(tempRoot, "remote.git");
  mkdirSync(repository);

  const git = (args) =>
    execFileSync("git", args, {
      cwd: repository,
      encoding: "utf8",
      env: { ...process.env, HUSKY: "1" },
      stdio: "pipe",
    });
  const projectHooksPath = (() => {
    try {
      return execFileSync(
        "git",
        ["config", "--show-origin", "--get", "core.hooksPath"],
        { cwd: projectRoot, encoding: "utf8" }
      );
    } catch {
      return null;
    }
  })();

  git(["init", "--initial-branch=main"]);
  git(["config", "user.name", "Quality Hooks Test"]);
  git(["config", "user.email", "quality-hooks@example.invalid"]);

  const tempPackage = {
    name: "quality-hooks-fixture",
    version: "0.1.0",
    private: true,
    devDependencies: {
      "lint-staged": "17.6.3",
    },
    scripts: {
      "bootstrap:python": logTask("bootstrap:python"),
      lint: logTask("lint"),
      "format:check": logTask("format:check"),
      typecheck: logTask("typecheck"),
      test: logTask("test"),
      "test:quality": logTask("test:quality"),
      "test:architecture": logTask("test:architecture"),
      quality:
        "npm run lint && npm run format:check && npm run typecheck && npm test && npm run test:quality && npm run test:architecture",
    },
  };
  writeFileSync(
    path.join(repository, "package.json"),
    `${JSON.stringify(tempPackage, null, 2)}\n`
  );
  cpSync(
    path.join(projectRoot, ".lintstagedrc.json"),
    path.join(repository, ".lintstagedrc.json")
  );
  cpSync(
    path.join(projectRoot, ".prettierrc.json"),
    path.join(repository, ".prettierrc.json")
  );
  cpSync(
    path.join(projectRoot, "eslint.config.mjs"),
    path.join(repository, "eslint.config.mjs")
  );
  cpSync(path.join(projectRoot, ".husky"), path.join(repository, ".husky"), {
    recursive: true,
  });
  mkdirSync(path.join(repository, "scripts/quality"), {
    recursive: true,
  });
  cpSync(
    path.join(projectRoot, "scripts/quality/rules"),
    path.join(repository, "scripts/quality/rules"),
    { recursive: true }
  );
  symlinkSync(
    path.join(projectRoot, "node_modules"),
    path.join(repository, "node_modules"),
    "dir"
  );

  execFileSync(path.join(projectRoot, "node_modules/.bin/husky"), [], {
    cwd: repository,
    env: { ...process.env, HUSKY: "1" },
    stdio: "pipe",
  });

  mkdirSync(path.join(repository, "src"));
  writeFileSync(
    path.join(repository, "src/answer.ts"),
    "export function answer(value:number){return value+1}\n"
  );
  git(["add", "package.json", ".lintstagedrc.json", ".prettierrc.json"]);
  git(["add", "src/answer.ts"]);
  git(["commit", "-m", "verify pre-commit hook"]);

  const formattedSource = readFileSync(
    path.join(repository, "src/answer.ts"),
    "utf8"
  );
  assert.match(formattedSource, /=>/);
  assert.doesNotMatch(formattedSource, /function answer/);

  execFileSync("git", ["init", "--bare", remote], {
    encoding: "utf8",
    stdio: "pipe",
  });
  git(["remote", "add", "origin", remote]);
  git(["push", "--set-upstream", "origin", "main"]);

  assert.equal(
    readFileSync(path.join(repository, "quality.log"), "utf8"),
    "bootstrap:python\nlint\nformat:check\ntypecheck\ntest\ntest:quality\ntest:architecture\n"
  );
  assert.equal(
    projectHooksPath,
    (() => {
      try {
        return execFileSync(
          "git",
          ["config", "--show-origin", "--get", "core.hooksPath"],
          { cwd: projectRoot, encoding: "utf8" }
        );
      } catch {
        return null;
      }
    })()
  );
});
