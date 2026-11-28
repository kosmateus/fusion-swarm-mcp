import { isDeepStrictEqual } from "node:util";

export interface AdmittedRequest {
  readonly id: string;
  readonly requestId: string;
  readonly clientId: string;
  readonly request: Record<string, unknown>;
}

export const matchAdmittedRequest = (
  jobs: readonly AdmittedRequest[],
  clientId: string,
  requestId: string,
  expected: Record<string, unknown>,
): string | null => {
  if (expected["requestId"] !== requestId)
    throw Object.assign(
      new Error("Lookup requires the exact submitted request identity"),
      { code: "INVALID_REQUEST" },
    );
  const original = jobs.find(
    (job) => job.requestId === requestId && job.clientId === clientId,
  );
  if (!original) return null;
  if (!isDeepStrictEqual(original.request, expected))
    throw Object.assign(
      new Error("The request ID was already admitted with different input"),
      { code: "REQUEST_CONFLICT" },
    );
  return original.id;
};
