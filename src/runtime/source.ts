import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** Hash executable resources, never queue history, caches or the whole repository. */
const fingerprint = (root: string): string => {
  if (fs.realpathSync(root) !== root)
    throw new Error("Runtime root must be a canonical path");
  const hash = createHash("sha256");
  let files = 0;
  let bytes = 0;
  const visit = (file: string) => {
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink())
      throw new Error("Runtime resources must not be symlinks");
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(file).sort())
        visit(path.join(file, name));
      return;
    }
    if (!stat.isFile())
      throw new Error("Runtime resource must be a regular file");
    if (file.endsWith(".d.ts") || file.endsWith(".map")) return;
    if (++files > 4096 || (bytes += stat.size) > 32 * 1024 * 1024)
      throw new Error("Executable resource inventory exceeds its bounds");
    hash.update(JSON.stringify(path.relative(root, file)));
    hash.update(createHash("sha256").update(fs.readFileSync(file)).digest());
  };
  visit(path.join(root, "package.json"));
  visit(path.join(root, "package-lock.json"));
  visit(path.join(root, "dist"));
  const runtime = path.join(root, "runtime");
  if (fs.existsSync(runtime)) visit(runtime);
  return hash.digest("hex");
};

export const createSourceFence = (root: string) => {
  const expected = fingerprint(root);
  return Object.freeze({
    hash: expected,
    assert: () => {
      let actual: string;
      try {
        actual = fingerprint(root);
      } catch {
        throw Object.assign(new Error("Executable runtime resources changed"), {
          code: "BUILD_CHANGED",
        });
      }
      if (actual !== expected)
        throw Object.assign(new Error("Executable runtime resources changed"), {
          code: "BUILD_CHANGED",
        });
    },
  });
};
