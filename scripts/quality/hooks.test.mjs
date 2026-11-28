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
  `node -e "require('node:fs').appendFileSync('quality.log', '${name}' + String.fromCharCode(10))"`;

const failWhenPresent = (filename) =>
  `node -e "if (require('node:fs').existsSync('${filename}')) process.exit(1)"`;

const lintTask = `${logTask("lint")} && node -e "if (!require('node:fs').readFileSync('src/answer.ts', 'utf8').includes('=>')) process.exit(1)"`;

const isolatedGitEnv = () => {
  const env = { ...process.env, HUSKY: "1" };
  for (const key of Object.keys(env)) {
    if (key.startsWith("GIT_")) delete env[key];
  }
  return env;
};

test("Husky commit and push hooks gate tools in an isolated repository", (context) => {
  const tempRoot = mkdtempSync(path.join(os.tmpdir(), "fmcad-quality-hooks-"));
  context.after(() => rmSync(tempRoot, { recursive: true, force: true }));

  const repository = path.join(tempRoot, "repository");
  const remote = path.join(tempRoot, "remote.git");
  mkdirSync(repository);

  const git = (args) =>
    execFileSync("git", args, {
      cwd: repository,
      encoding: "utf8",
      env: isolatedGitEnv(),
      stdio: "pipe",
    });
  const projectHooksPath = (() => {
    try {
      return execFileSync(
        "git",
        ["config", "--show-origin", "--get", "core.hooksPath"],
        { cwd: projectRoot, encoding: "utf8", env: isolatedGitEnv() }
      );
    } catch {
      return null;
    }
  })();

  git(["init", "--initial-branch=main"]);
  git(["config", "user.name", "Quality Hooks Test"]);
  git(["config", "user.email", "quality-hooks@example.invalid"]);

  const projectPackage = JSON.parse(
    readFileSync(path.join(projectRoot, "package.json"), "utf8")
  );
  const tempPackage = {
    name: "quality-hooks-fixture",
    version: "0.1.0",
    private: true,
    devDependencies: {
      "lint-staged": projectPackage.devDependencies["lint-staged"],
    },
    scripts: {
      ...projectPackage.scripts,
      "bootstrap:python": logTask("bootstrap:python"),
      lint: lintTask,
      "format:check": `${logTask("format:check")} && ${failWhenPresent("fail-format")}`,
      "check:cycles": `${logTask("check:cycles")} && node ${JSON.stringify(path.join(projectRoot, "scripts/quality/check-cycles.mjs"))} --src src`,
      "check:boundaries": logTask("check:boundaries"),
      typecheck: logTask("typecheck"),
      test: `${logTask("test")} && ${failWhenPresent("fail-test")}`,
      "test:quality": logTask("test:quality"),
      "test:architecture": `${logTask("test:architecture")} && npm run check:cycles && npm run check:boundaries`,
    },
  };
  writeFileSync(
    path.join(repository, "package.json"),
    `${JSON.stringify(tempPackage, null, 2)}\n`
  );
  const lintStagedConfig = JSON.parse(
    readFileSync(path.join(projectRoot, ".lintstagedrc.json"), "utf8")
  );
  lintStagedConfig["**/*.{js,cjs,mjs,ts,tsx}"].push(logTask("lint-staged"));
  writeFileSync(
    path.join(repository, ".lintstagedrc.json"),
    `${JSON.stringify(lintStagedConfig, null, 2)}\n`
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
  cpSync(
    path.join(projectRoot, "tsconfig.json"),
    path.join(repository, "tsconfig.json")
  );
  symlinkSync(
    path.join(projectRoot, "node_modules"),
    path.join(repository, "node_modules"),
    "dir"
  );

  execFileSync(path.join(projectRoot, "node_modules/.bin/husky"), [], {
    cwd: repository,
    env: isolatedGitEnv(),
    stdio: "pipe",
  });

  mkdirSync(path.join(repository, "src"));
  writeFileSync(
    path.join(repository, "src/answer.ts"),
    "export function answer(value:number){return value+1}\n"
  );
  git(["add", "package.json", ".lintstagedrc.json", ".prettierrc.json"]);
  git(["add", "src/answer.ts"]);

  writeFileSync(
    path.join(repository, "src/a.ts"),
    'import "./b";\nexport const a = 1;\n'
  );
  writeFileSync(
    path.join(repository, "src/b.ts"),
    'import "./a";\nexport const b = 2;\n'
  );
  git(["add", "src/a.ts", "src/b.ts"]);
  let failedGraphCommit;
  try {
    git(["commit", "-m", "reject graph failure"]);
  } catch (error) {
    failedGraphCommit = error;
  }
  assert.ok(
    failedGraphCommit,
    "the pre-commit hook must reject the cyclic graph"
  );
  assert.match(
    failedGraphCommit.stderr.toString(),
    /Circular dependencies found/
  );
  assert.throws(() => git(["rev-parse", "--verify", "HEAD"]));
  assert.equal(
    readFileSync(path.join(repository, "quality.log"), "utf8"),
    "lint-staged\nlint\nformat:check\ncheck:cycles\n"
  );
  rmSync(path.join(repository, "src/a.ts"));
  rmSync(path.join(repository, "src/b.ts"));
  git(["add", "-A"]);

  git(["commit", "-m", "verify pre-commit hook"]);

  const formattedSource = readFileSync(
    path.join(repository, "src/answer.ts"),
    "utf8"
  );
  assert.match(formattedSource, /=>/);
  assert.doesNotMatch(formattedSource, /function answer/);

  execFileSync("git", ["init", "--bare", remote], {
    env: isolatedGitEnv(),
    encoding: "utf8",
    stdio: "pipe",
  });
  git(["remote", "add", "origin", remote]);
  writeFileSync(path.join(repository, "fail-format"), "");
  assert.throws(() => git(["push", "--set-upstream", "origin", "main"]));
  assert.throws(() =>
    execFileSync(
      "git",
      ["--git-dir", remote, "show-ref", "--verify", "refs/heads/main"],
      {
        env: isolatedGitEnv(),
        stdio: "pipe",
      }
    )
  );
  rmSync(path.join(repository, "fail-format"));
  git(["push", "--set-upstream", "origin", "main"]);

  assert.equal(
    readFileSync(path.join(repository, "quality.log"), "utf8"),
    [
      "lint-staged",
      "lint",
      "format:check",
      "check:cycles",
      "lint-staged",
      "lint",
      "format:check",
      "check:cycles",
      "check:boundaries",
      "bootstrap:python",
      "lint",
      "format:check",
      "bootstrap:python",
      "lint",
      "format:check",
      "typecheck",
      "test",
      "test:quality",
      "test:architecture",
      "check:cycles",
      "check:boundaries",
    ].join("\n") + "\n"
  );
  assert.equal(
    projectHooksPath,
    (() => {
      try {
        return execFileSync(
          "git",
          ["config", "--show-origin", "--get", "core.hooksPath"],
          { cwd: projectRoot, encoding: "utf8", env: isolatedGitEnv() }
        );
      } catch {
        return null;
      }
    })()
  );
});
