import { discoverNormalNativeRuntime } from "./normal-native-runtime";
import {
  prepareBrokerPhysicalGeneration,
  type PhysicalGenerationClaim,
} from "./physical-generation-broker";
import { createNativePhysicalGenerationProvision } from "./physical-generation-provision";

/** Private startup composition. Invocation DTOs cannot supply discovery or issuance. */
export const prepareNativeRuntime = async (
  claim: PhysicalGenerationClaim,
  ports: {
    discover?: typeof discoverNormalNativeRuntime;
    createProvision?: typeof createNativePhysicalGenerationProvision;
  } = {}
) => {
  claim.assertBrokerOwner();
  const profile = await (ports.discover ?? discoverNormalNativeRuntime)(
    claim.directory
  );
  claim.assertBrokerOwner();
  if (!profile)
    throw Object.assign(
      new Error("The supported Fusion ADDIN runtime is unavailable"),
      {
        code: "NATIVE_RUNTIME_UNAVAILABLE",
        notStarted: true,
      }
    );
  const runtime = structuredClone(profile.runtime);
  const clientId = profile.clientId;
  const transport = profile.transport;
  const issuer = (
    ports.createProvision ?? createNativePhysicalGenerationProvision
  )({
    ...profile.nativeProvision,
    assertBrokerOwner: claim.assertBrokerOwner,
  });
  const physical = prepareBrokerPhysicalGeneration({
    runtime,
    clientId,
    transport,
    provision: (descriptor) => issuer.provision(descriptor),
  });
  await physical.preparePhysicalGeneration(claim);
  claim.assertBrokerOwner();
  return Object.freeze({
    /** Diagnostics are copies, not authority or mutable transport configuration. */
    info: () => structuredClone(runtime),
    transport,
    physical,
  });
};
