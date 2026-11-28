import path from "node:path";
import madge from "madge";

export const readMadgeGraph = async (sourceDir, projectRoot) => {
  const result = await madge(sourceDir, {
    baseDir: sourceDir,
    fileExtensions: ["ts"],
    tsConfig: path.join(projectRoot, "tsconfig.json"),
  });

  return {
    dependencies: result.obj(),
    cycles: result.circular(),
    warnings: result.warnings(),
  };
};
