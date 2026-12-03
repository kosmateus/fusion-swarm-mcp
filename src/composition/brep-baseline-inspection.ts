import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { JsonValue } from "../contracts";
import type {
  BrepBaselineInspectionPort,
  BrepBaselineReference,
} from "../coordinators/brep-baseline-inspect";

const FORMAT = "fusion-temporary-brep-smt-v1";
const MAX_BYTES = 128 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 1024 * 1024;

type JsonRecord = Record<string, unknown>;

const digest = (bytes: string | Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex");
const sha = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const nonempty = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;

const failure = (code: string, message: string): never => {
  throw Object.assign(new Error(message), { code });
};

const projectDirectory = (cwd: string): string => {
  const original = fs.realpathSync(cwd);
  let current = original;
  while (true) {
    try {
      const stat = fs.lstatSync(path.join(current, ".cad"));
      if (stat.isSymbolicLink() || !stat.isDirectory())
        failure("INVALID_ARTIFACT", "Project .cad must be a regular directory");
      return current;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const parent = path.dirname(current);
    if (parent === current) return original;
    current = parent;
  }
};

const regularDirectory = (root: string, components: string[]): string => {
  let current = fs.realpathSync(root);
  for (const component of components) {
    if (!/^[a-zA-Z0-9_-]+$/.test(component) && component !== ".cad")
      failure("INVALID_ARTIFACT", "Invalid artifact directory");
    current = path.join(current, component);
    const stat = fs.lstatSync(current);
    if (!stat.isDirectory() || stat.isSymbolicLink())
      failure(
        "INVALID_ARTIFACT",
        "Artifact directories must be regular directories, not symlinks"
      );
  }
  return current;
};

const readBytes = (
  file: string,
  maxBytes: number,
  expectedPath: string
): Buffer => {
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0)
    failure("INVALID_LIMIT", "Read limit must be a positive safe integer");
  const fd = fs.openSync(
    file,
    fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK
  );
  try {
    if (process.platform === "linux") {
      let openedPath: string;
      try {
        openedPath = fs.realpathSync(`/proc/self/fd/${fd}`);
      } catch (cause) {
        throw Object.assign(
          new Error("Cannot verify opened artifact path", { cause }),
          { code: "STORAGE_UNAVAILABLE" }
        );
      }
      if (openedPath !== expectedPath)
        failure(
          "INVALID_ARTIFACT",
          "Opened artifact escaped its verified directory"
        );
    }
    const stat = fs.fstatSync(fd);
    if (!stat.isFile())
      failure("CORRUPT_STATE", "Record must be a regular file");
    if (stat.size > maxBytes)
      failure("CORRUPT_STATE", "Record exceeds supported read limit");
    const bytes = Buffer.alloc(Math.min(stat.size + 1, maxBytes + 1));
    let length = 0;
    while (length < bytes.length) {
      const count = fs.readSync(fd, bytes, length, bytes.length - length, null);
      if (!count) break;
      length += count;
    }
    if (length > maxBytes || length !== stat.size)
      failure("CORRUPT_STATE", "Record changed while reading");
    return bytes.subarray(0, length);
  } finally {
    fs.closeSync(fd);
  }
};

const validateManifest = (manifest: unknown): void => {
  const value = manifest as JsonRecord;
  const frame = value?.["frame"] as JsonRecord | null | undefined;
  const bodies = value?.["bodies"] as JsonRecord[] | undefined;
  if (
    !value ||
    value["version"] !== 1 ||
    value["scope"] !== "durable" ||
    !nonempty((value["source"] as JsonRecord | undefined)?.["document"]) ||
    !nonempty((value["source"] as JsonRecord | undefined)?.["version"]) ||
    !(typeof value["frame"] === "string"
      ? nonempty(value["frame"])
      : frame &&
        nonempty(frame["space"]) &&
        (nonempty(frame["component"]) ||
          (typeof frame["component"] === "object" &&
            frame["component"] !== null &&
            !Array.isArray(frame["component"])))) ||
    !Array.isArray(bodies) ||
    bodies.length < 1 ||
    bodies.length > 1000 ||
    new Set(bodies.map((body) => body["role"])).size !== bodies.length ||
    bodies.some(
      (body) =>
        !nonempty(body["role"]) ||
        !nonempty(body["body"]) ||
        !nonempty(body["instance"]) ||
        !Array.isArray(body["pose"]) ||
        body["pose"].length !== 16 ||
        !body["pose"].every(
          (number) => typeof number === "number" && Number.isFinite(number)
        )
    )
  )
    failure("INVALID_BASELINE", "Invalid exact baseline manifest");
};

const validReference = (
  reference: BrepBaselineReference,
  owner: string
): boolean =>
  !!reference &&
  Object.keys(reference).sort().join(",") === "id,owner,scope,sha256,version" &&
  reference.version === 1 &&
  reference.scope === "durable" &&
  reference.owner === owner &&
  /^[a-zA-Z0-9_-]+$/.test(reference.id) &&
  sha(reference.sha256);

export const createBrepBaselineInspectionPort = (
  cwd = process.cwd()
): BrepBaselineInspectionPort => {
  const project = projectDirectory(cwd);
  const owner = digest(project);
  return {
    read: (reference) => {
      if (!validReference(reference, owner))
        failure("INVALID_BASELINE", "Baseline ownership/reference mismatch");
      try {
        const directory = regularDirectory(project, [
          ".cad",
          "baselines",
          reference.id,
        ]);
        const manifestFile = path.join(directory, "manifest.json");
        const bytes = readBytes(manifestFile, MAX_MANIFEST_BYTES, manifestFile);
        if (digest(bytes) !== reference.sha256)
          failure("INVALID_BASELINE", "Baseline manifest checksum mismatch");
        const record = JSON.parse(bytes.toString("utf8")) as {
          format: string;
          owner: string;
          manifest: unknown;
          payloads: Array<{ name: string; bytes: number; sha256: string }>;
        };
        validateManifest(record.manifest);
        const manifest = record.manifest as JsonValue;
        const manifestBodies = (manifest as JsonRecord)[
          "bodies"
        ] as JsonRecord[];
        if (
          record.format !== FORMAT ||
          record.owner !== owner ||
          !Array.isArray(record.payloads) ||
          record.payloads.length !== manifestBodies.length
        )
          failure("INVALID_BASELINE", "Unsupported exact baseline artifact");
        let remaining = MAX_BYTES;
        const bodyPayloads = record.payloads.map((payload, index) => {
          if (
            payload.name !== `${index}.smt` ||
            !Number.isSafeInteger(payload.bytes) ||
            payload.bytes < 1 ||
            payload.bytes > remaining ||
            !sha(payload.sha256)
          )
            failure(
              "INVALID_BASELINE",
              "Invalid exact payload inventory/budget"
            );
          const file = path.join(directory, payload.name);
          const body = readBytes(file, payload.bytes, file);
          if (body.length !== payload.bytes || digest(body) !== payload.sha256)
            failure("INVALID_BASELINE", "Exact payload checksum mismatch");
          remaining -= body.length;
          return {
            role: manifestBodies[index]!["role"] as string,
            bytes: payload.bytes,
            sha256: payload.sha256,
          };
        });
        return { manifest, bodyPayloads };
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
  };
};
