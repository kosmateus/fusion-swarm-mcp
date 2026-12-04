import type { CadSourceDefinition, CadSourceReference } from "../../types";
import {
  cadFastenerContractDefinitions,
  cadFastenerContractSources,
  cadFastenerContractTypingSources,
} from "./fastener-contract";

const filename = "src/cad/methods/shared/fastener-stack.py";
const receptacleFilename =
  "src/cad/methods/shared/fastener-stack-receptacle.py";
const legacyEntryFilename = "src/cad/methods/shared/fastener-stack-legacy.py";
const baseEntryFilename = "src/cad/methods/shared/fastener-stack-base.py";

const stackCoreDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_fastener_cast",
    sourceId: "shared.fastener.stack.cast",
    dependencies: [],
  },
  {
    symbol: "_fastener_mm",
    sourceId: "shared.fastener.stack.mm",
    dependencies: [],
  },
  {
    symbol: "_fastener_fields",
    sourceId: "shared.fastener.stack.fields",
    dependencies: [{ symbol: "_fastener_cast" }],
  },
  {
    symbol: "_fastener_stack_core",
    sourceId: "shared.fastener.stack.core",
    dependencies: [{ symbol: "_fastener_fields" }, { symbol: "_fastener_mm" }],
  },
];

const stackOptionalDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_fastener_stack_receptacle_thread",
    sourceId: "shared.fastener.stack.receptacle-thread",
    dependencies: [{ symbol: "_fastener_mm" }],
  },
  {
    symbol: "_fastener_stack_bottoming",
    sourceId: "shared.fastener.stack.bottoming",
    dependencies: [{ symbol: "_fastener_mm" }],
  },
  {
    symbol: "_fastener_stack_tool_plain",
    sourceId: "shared.fastener.stack.tool-plain",
    dependencies: [{ symbol: "_fastener_mm" }],
  },
  {
    symbol: "_fastener_stack_tool_recess",
    sourceId: "shared.fastener.stack.tool-recess",
    dependencies: [{ symbol: "_fastener_mm" }],
  },
  {
    symbol: "_fastener_stack_receptacle_nut",
    sourceId: "shared.fastener.stack.receptacle-nut",
    dependencies: [
      { symbol: "_fastener_fields" },
      { symbol: "_fastener_cast" },
    ],
  },
  {
    symbol: "_fastener_stack_receptacle_tapped",
    sourceId: "shared.fastener.stack.receptacle-tapped",
    dependencies: [
      { symbol: "_fastener_fields" },
      { symbol: "_fastener_cast" },
    ],
  },
  {
    symbol: "_fastener_stack_receptacle_insert",
    sourceId: "shared.fastener.stack.receptacle-insert",
    dependencies: [
      { symbol: "_fastener_fields" },
      { symbol: "_fastener_cast" },
    ],
  },
];

const stackCoreSources: readonly CadSourceReference[] = [
  {
    id: "shared.fastener.stack.cast",
    filename,
    symbol: "_fastener_cast",
    importName: "typing.cast",
  },
  {
    id: "shared.fastener.stack.mm",
    filename,
    symbol: "_fastener_mm",
  },
  {
    id: "shared.fastener.stack.fields",
    filename,
    symbol: "_fastener_fields",
  },
  {
    id: "shared.fastener.stack.core",
    filename,
    symbol: "_fastener_stack_core",
  },
];

const stackOptionalSources: readonly CadSourceReference[] = [
  {
    id: "shared.fastener.stack.receptacle-thread",
    filename,
    symbol: "_fastener_stack_receptacle_thread",
  },
  {
    id: "shared.fastener.stack.bottoming",
    filename,
    symbol: "_fastener_stack_bottoming",
  },
  {
    id: "shared.fastener.stack.tool-plain",
    filename,
    symbol: "_fastener_stack_tool_plain",
  },
  {
    id: "shared.fastener.stack.tool-recess",
    filename,
    symbol: "_fastener_stack_tool_recess",
  },
];

const stackReceptacleSources: readonly CadSourceReference[] = [
  {
    id: "shared.fastener.stack.receptacle-nut",
    filename: receptacleFilename,
    symbol: "_fastener_stack_receptacle_nut",
  },
  {
    id: "shared.fastener.stack.receptacle-tapped",
    filename: receptacleFilename,
    symbol: "_fastener_stack_receptacle_tapped",
  },
  {
    id: "shared.fastener.stack.receptacle-insert",
    filename: receptacleFilename,
    symbol: "_fastener_stack_receptacle_insert",
  },
];

const baseEntryDefinition: CadSourceDefinition = {
  symbol: "_fastener_stack",
  sourceId: "shared.fastener.stack.base-entry",
  dependencies: [
    { symbol: "_fastener_stack_core" },
    { symbol: "_fastener_contract" },
  ],
};

const legacyEntryDefinition: CadSourceDefinition = {
  symbol: "_fastener_stack",
  sourceId: "shared.fastener.stack.legacy-entry",
  dependencies: [
    { symbol: "_fastener_stack_core" },
    { symbol: "_fastener_contract" },
    { symbol: "_fastener_stack_receptacle_thread" },
    { symbol: "_fastener_stack_bottoming" },
    { symbol: "_fastener_stack_tool_plain" },
    { symbol: "_fastener_stack_tool_recess" },
  ],
};

const baseEntrySource: CadSourceReference = {
  id: "shared.fastener.stack.base-entry",
  filename: baseEntryFilename,
  symbol: "_fastener_stack",
};

const legacyEntrySource: CadSourceReference = {
  id: "shared.fastener.stack.legacy-entry",
  filename: legacyEntryFilename,
  symbol: "_fastener_stack",
};

export const cadFastenerStackCoreDefinitions: readonly CadSourceDefinition[] = [
  ...cadFastenerContractDefinitions,
  ...stackCoreDefinitions,
];

export const cadFastenerStackCoreSources: readonly CadSourceReference[] = [
  ...cadFastenerContractSources,
  ...stackCoreSources,
];

export const cadFastenerStackTypingSources: readonly CadSourceReference[] = [
  ...cadFastenerContractTypingSources,
  {
    id: "shared.fastener.stack.typing._FastenerStackContext",
    filename,
    symbol: "_FastenerStackContext",
    typeOnly: true,
    members: [],
    typingMembers: ["length"],
    typeOnlyClassName: "_FastenerStackContext",
    typeOnlyProtocol: true,
  },
];

/** Minimal stack entry for callers whose declared contract has no receptacle/tool input. */
export const cadFastenerStackDefinitions: readonly CadSourceDefinition[] = [
  ...cadFastenerStackCoreDefinitions,
  baseEntryDefinition,
];

export const cadFastenerStackSources: readonly CadSourceReference[] = [
  ...cadFastenerStackCoreSources,
  baseEntrySource,
];

/** Full legacy entry retained for declaredEvidence callers with optional inputs. */
export const cadFastenerStackLegacyDefinitions: readonly CadSourceDefinition[] =
  [
    ...cadFastenerStackCoreDefinitions,
    ...stackOptionalDefinitions,
    legacyEntryDefinition,
  ];

export const cadFastenerStackLegacySources: readonly CadSourceReference[] = [
  ...cadFastenerStackCoreSources,
  ...stackOptionalSources,
  legacyEntrySource,
];

export const cadFastenerStackOptionalSources: readonly CadSourceReference[] = [
  ...stackOptionalSources,
];

export const cadFastenerStackReceptacleDefinitions: readonly CadSourceDefinition[] =
  stackOptionalDefinitions.filter(({ symbol }) =>
    symbol.startsWith("_fastener_stack_receptacle_")
  );

export const cadFastenerStackReceptacleSources: readonly CadSourceReference[] =
  [...stackReceptacleSources];

export const cadFastenerStackBottomingDefinitions: readonly CadSourceDefinition[] =
  stackOptionalDefinitions.filter(
    ({ symbol }) => symbol === "_fastener_stack_bottoming"
  );

export const cadFastenerStackBottomingSources: readonly CadSourceReference[] =
  stackOptionalSources.filter(
    ({ symbol }) => symbol === "_fastener_stack_bottoming"
  );

export const cadFastenerStackToolDefinitions: readonly CadSourceDefinition[] =
  stackOptionalDefinitions.filter(({ symbol }) =>
    ["_fastener_stack_tool_plain", "_fastener_stack_tool_recess"].includes(
      symbol
    )
  );

export const cadFastenerStackToolSources: readonly CadSourceReference[] =
  stackOptionalSources.filter(({ symbol }) =>
    ["_fastener_stack_tool_plain", "_fastener_stack_tool_recess"].includes(
      symbol
    )
  );
