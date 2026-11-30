import type { Readable, Writable } from "node:stream";
import type { CoordinatorPort, OperationPort } from "../contracts";
import type {
  BrokerSdkProbePort,
  CapabilityProbeInvocation,
} from "../catalog/capability-probe";

export interface McpStdioOptions {
  input?: Readable;
  output?: Writable;
  stderr?: Pick<Writable, "write">;
  createCoordinatorPort: (clientId: string) => CoordinatorPort;
  operations?: OperationPort;
  createCapabilityProbePort?: (
    clientId: string,
    invocation: CapabilityProbeInvocation
  ) => BrokerSdkProbePort;
}

export interface McpStdioSession {
  /** Resolves after input closes and all already-dispatched broker calls settle. */
  readonly closed: Promise<void>;
  /** Stops accepting input; it never cancels broker work already dispatched. */
  close(): void;
}
