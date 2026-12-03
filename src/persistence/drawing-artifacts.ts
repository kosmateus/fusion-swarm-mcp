import * as crypto from "node:crypto";
import * as defaultFs from "node:fs";
import * as path from "node:path";
import type { DrawingArtifactsPort } from "../contracts/drawing-artifacts";

type DrawingFileSystem = Pick<
  typeof defaultFs,
  "existsSync" | "readFileSync" | "mkdirSync" | "writeFileSync"
>;

const text = (value: unknown, what: string): string => {
  if (typeof value !== "string" || !value.trim())
    throw new Error("Expected nonempty string for " + what);
  return value;
};

const digest = (data: string | Uint8Array): string =>
  crypto.createHash("sha256").update(data).digest("hex");

export const createDrawingArtifactsPort = (
  io: DrawingFileSystem = defaultFs
): DrawingArtifactsPort => {
  const outputDirectory = (value: unknown): string => {
    const directory = path.resolve(text(value, "out"));
    if (io.existsSync(directory) || !io.existsSync(path.dirname(directory)))
      throw new Error("out must be NEW with existing parent");
    return directory;
  };

  const readPackage: DrawingArtifactsPort["readPackage"] = (
    filename,
    expected
  ) => {
    const resolved = path.resolve(text(filename, "package"));
    const raw = io.readFileSync(resolved);
    const report = JSON.parse(raw.toString()) as ReturnType<
      DrawingArtifactsPort["readPackage"]
    >["report"];
    if (report.schemaVersion !== 1 || report.operation !== expected)
      throw new Error("Wrong drawing report kind/version");
    const sceneRaw = io.readFileSync(report.result.scene.path);
    if (digest(sceneRaw) !== report.result.scene.sha256)
      throw new Error("Stale drawing scene: sha256 mismatch");
    const scene = JSON.parse(sceneRaw.toString()) as ReturnType<
      DrawingArtifactsPort["readPackage"]
    >["scene"];
    return {
      report,
      identity: { path: resolved, sha256: digest(raw) },
      scene,
    };
  };

  const publishDirectory: DrawingArtifactsPort["publishDirectory"] = (
    directory,
    write
  ) => {
    io.mkdirSync(directory, { recursive: false });
    try {
      return write();
    } catch (original) {
      const cleanup = new Error(
        "Atomic cleanup is unavailable; partial output was retained"
      );
      throw new AggregateError(
        [original, cleanup],
        "Drawing publication failed; cleanup deferred",
        { cause: original }
      );
    }
  };

  return {
    digest,
    outputDirectory,
    readPackage,
    joinPath: (...segments) => path.join(...segments),
    publishDirectory,
    writeFileExclusive: (file, contents) => {
      io.writeFileSync(file, contents, { flag: "wx" });
    },
  };
};
