import {
  decodeCoordinatorJsonValue,
  decodeCoordinatorRequest,
} from "../contracts";
import type { CoordinatorPort, JsonValue } from "../contracts";

export type CoordinatorHandler = (
  input: JsonValue
) => unknown | Promise<unknown>;

export type CoordinatorHandlers = Readonly<Record<string, CoordinatorHandler>>;

/** Dispatches a validated local operation without broker or SDK dependencies. */
export const createCoordinatorDispatcher = (
  handlers: CoordinatorHandlers
): CoordinatorPort => ({
  execute: async (request) => {
    const decoded = decodeCoordinatorRequest(request);
    const handler = handlers[decoded.operationId];
    if (
      !Object.hasOwn(handlers, decoded.operationId) ||
      typeof handler !== "function"
    )
      throw new TypeError(
        "Unknown coordinator operation: " + decoded.operationId
      );
    return decodeCoordinatorJsonValue(await handler(decoded.input));
  },
});
