/** Private host/runtime bindings. Never accepted from public request DTOs. */
export interface PhysicalGenerationDescriptor {
  kind: "fmcad-physical-grant";
  version: 1;
  handoffId: string;
  generation: { instance: string; epoch: string };
  brokerOwner: {
    pid: number;
    birth: string;
    nonce: string;
    clientId: string;
    queueDirectory: string;
  };
  endpointURL: string;
  physicalRuntime: {
    pid: number;
    birth: string;
    version: string;
    source: string;
    build: string;
  };
}

export interface PhysicalTurnBinding {
  version: 1;
  grantDigest: string;
  generation: PhysicalGenerationDescriptor["generation"];
  physicalRuntime: PhysicalGenerationDescriptor["physicalRuntime"];
  turnId: string;
  target: string;
}

export type PhysicalTurnQuiescence =
  | { state: "unknown" | "active"; binding: PhysicalTurnBinding }
  | {
      state: "released";
      binding: PhysicalTurnBinding;
      physicalEvidenceReference: string;
      evidenceDigest: string;
    };
