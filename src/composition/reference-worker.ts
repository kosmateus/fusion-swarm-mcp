import path from "node:path";
import { createLocalWorker } from "../python/reference/local-worker";
import { resolveReferencePython } from "../python/reference/interpreter";
import type { LocalWorkerPort } from "../coordinators/reference-worker";
import { redactReferenceDiagnostic } from "../coordinators/reference-worker/diagnostic";

/** Lazy local-only composition; constructing the port starts no process. */
export const createReferenceWorker = (
  root = path.resolve(__dirname, "../..")
): LocalWorkerPort =>
  createLocalWorker({
    resolveWorker: () =>
      path.join(root, "runtime/reference/reference_images.py"),
    resolvePython: (plan) => resolveReferencePython(plan.python),
    redactDiagnostic: redactReferenceDiagnostic,
  });
