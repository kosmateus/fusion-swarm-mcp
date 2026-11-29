import { inspectCapabilities } from "./capabilities";
import { capabilityInventory } from "./inventory";

const metadataKeys = [
  "doc",
  "docId",
  "docFileId",
  "component",
  "projectId",
] as const;

/** The optional invocation metadata is validated, but never selects an SDK path. */
export const executeCapabilityInspection = (value: unknown) => {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("Capability invocation must be an object");
  const input = value as Record<string, unknown>;
  const allowed = ["data", ...metadataKeys, "purpose", "preview"];
  if (Object.keys(input).some((key) => !allowed.includes(key)))
    throw new Error("Unknown capability invocation fields");
  if (!Object.hasOwn(input, "data"))
    throw new Error("Capability invocation requires data");
  for (const key of metadataKeys) {
    const text = input[key];
    if (
      Object.hasOwn(input, key) &&
      (typeof text !== "string" || !text.trim() || text.startsWith("--"))
    )
      throw new Error(key + " must be a nonempty string");
  }
  for (const key of ["docId", "docFileId"]) {
    const text = input[key];
    if (typeof text === "string" && (/\s/.test(text) || text.startsWith("-")))
      throw new Error(key + " must be an identity without whitespace");
  }
  if (
    (Object.hasOwn(input, "docId") || Object.hasOwn(input, "docFileId")) &&
    !input["doc"]
  )
    throw new Error("Document pins require doc");
  if (Object.hasOwn(input, "preview") && typeof input["preview"] !== "boolean")
    throw new Error("preview must be boolean");
  const purpose = input["purpose"];
  if (
    Object.hasOwn(input, "purpose") &&
    (typeof purpose !== "string" ||
      Array.from(purpose).length > 1000 ||
      // eslint-disable-next-line no-control-regex -- Invocation purpose excludes control characters.
      /[\x00-\x1f\x7f-\x9f\u2028\u2029]/u.test(purpose))
  )
    throw new Error(
      "purpose requires at most 1000 Unicode characters without control characters"
    );
  return inspectCapabilities(capabilityInventory, input["data"]);
};
