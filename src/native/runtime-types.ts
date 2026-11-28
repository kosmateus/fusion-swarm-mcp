import type { NativePhysicalGenerationProvisionOptions } from "./physical-generation-provision";
import type { PhysicalGenerationDescriptor } from "./physical-generation";

/** Output of checked native discovery, not a public configuration DTO. */
export interface NativeRuntimeProfile {
  readonly clientId: string;
  readonly transport: "node" | "windows-curl";
  readonly runtime: Readonly<Omit<PhysicalGenerationDescriptor, "brokerOwner">>;
  readonly nativeProvision: Omit<
    NativePhysicalGenerationProvisionOptions,
    "getVerifiedActivation" | "assertBrokerOwner"
  >;
}
