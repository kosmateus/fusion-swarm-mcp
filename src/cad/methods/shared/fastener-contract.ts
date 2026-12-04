import type { CadSourceDefinition, CadSourceReference } from "../../types";

const filename = "src/cad/methods/shared/fastener-contract.py";

export const cadFastenerContractDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_fastener_contract",
    sourceId: "shared.fastener.contract",
    dependencies: [],
  },
];

export const cadFastenerContractSources: readonly CadSourceReference[] = [
  {
    id: "shared.fastener.contract",
    filename,
    symbol: "_fastener_contract",
  },
];

export const cadFastenerContractTypingSources: readonly CadSourceReference[] = [
  {
    id: "shared.fastener.contract.typing.Protocol",
    filename,
    symbol: "Protocol",
    importName: "typing.Protocol",
  },
  {
    id: "shared.fastener.contract.typing.adsk.core",
    filename,
    symbol: "adsk",
    importName: "adsk.core",
  },
  {
    id: "shared.fastener.contract.typing._FastenerContractContext",
    filename,
    symbol: "_FastenerContractContext",
    typeOnly: true,
    members: ["doc", "root"],
    typingMembers: ["ref"],
    typeOnlyClassName: "_FastenerContractContext",
    typeOnlyProtocol: true,
  },
];
