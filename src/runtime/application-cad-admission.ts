import { decodeOperationRequest, hostOperationRequestId } from "../contracts";
import type {
  ApplicationOperationPort,
  PreparedApplicationOperation,
} from "../broker/contracts/application-operation";
import type { CadApplicationRuntime } from "../cad/types";

/** Source-free application requests are compiled only after registry selection. */
export const createApplicationCadAdmission = (options: {
  readonly buildId: string;
  readonly runtime: CadApplicationRuntime;
  readonly broker: Pick<ApplicationOperationPort, "submitApplication">;
  readonly assertOwner: () => void;
}) => ({
  submitOperation: async (clientId: string, value: unknown) => {
    options.assertOwner();
    if (!clientId.trim() || clientId.length > 256)
      throw Object.assign(
        new Error("Application execution requires a host client identity"),
        { code: "INVALID_CLIENT" }
      );
    const input = decodeOperationRequest(value);
    if (input.document !== undefined)
      throw Object.assign(
        new Error(
          "Application-target CAD operations cannot include a document pin"
        ),
        { code: "INVALID_APPLICATION_TARGET" }
      );
    const prepared = options.runtime.prepare({
      operation: input.operation,
      data: input.data,
    });
    const request = decodeOperationRequest({
      requestId: hostOperationRequestId(clientId, input.requestId),
      operation: input.operation,
      data: input.data,
      ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
    });
    if (request.document !== undefined)
      throw new Error(
        "Application-target CAD input unexpectedly has a document"
      );
    const applicationRequest: PreparedApplicationOperation = {
      buildId: options.buildId,
      request,
      code: prepared.artifact.script,
      sourceHash: prepared.sourceHash,
      ...(prepared.typeCheckPrelude === undefined
        ? {}
        : { typeCheckPrelude: prepared.typeCheckPrelude }),
    };
    options.assertOwner();
    return await options.broker.submitApplication(clientId, applicationRequest);
  },
});
