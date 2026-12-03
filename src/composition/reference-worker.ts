import path from "node:path";
import { createLocalWorker } from "../runtime/local-reference-worker";
import { resolveReferencePython } from "../runtime/reference-python";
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
