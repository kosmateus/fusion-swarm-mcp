import type { CadSourceDefinition, CadSourceReference } from "../../types";

const filename = "src/cad/methods/shared/joint-motion.py";
const typingFilename = "src/cad/methods/shared/joint-motion.types.py";
const sourceId = (symbol: string) => `shared.joint-motion.${symbol}`;

const dependencies: Readonly<Record<string, readonly string[]>> = {
  _cad_joint_motion_cast: [],
  math: [],
  adsk: [],
  _cad_joint_motion_type_name: ["_cad_joint_motion_cast"],
  _cad_joint_motion_read_target: [
    "_cad_joint_motion_cast",
    "_cad_joint_motion_type_name",
  ],
  _cad_joint_motion_read_rotation: [
    "_cad_joint_motion_cast",
    "_cad_joint_motion_read_target",
    "_cad_joint_motion_type_name",
  ],
  _cad_joint_motion_read_slide: [
    "_cad_joint_motion_cast",
    "_cad_joint_motion_read_target",
    "_cad_joint_motion_type_name",
  ],
  _cad_joint_motion_limit_record: ["_cad_joint_motion_cast"],
  _cad_joint_motion_inspect_rotation: [
    "_cad_joint_motion_cast",
    "_cad_joint_motion_read_target",
    "_cad_joint_motion_type_name",
    "_cad_joint_motion_limit_record",
  ],
  _cad_joint_motion_inspect_slide: [
    "_cad_joint_motion_cast",
    "_cad_joint_motion_read_target",
    "_cad_joint_motion_type_name",
    "_cad_joint_motion_limit_record",
  ],
  _cad_joint_motion_collection_contains: [],
  _cad_joint_motion_mutable_target: [
    "_cad_joint_motion_cast",
    "_cad_joint_motion_read_target",
    "_cad_joint_motion_collection_contains",
  ],
  _cad_joint_motion_drive_motion: [
    "_cad_joint_motion_mutable_target",
    "_cad_joint_motion_type_name",
  ],
  _cad_joint_motion_drive_rotation_value: ["_cad_joint_motion_cast", "math"],
  _cad_joint_motion_drive_slide_value: ["_cad_joint_motion_cast", "math"],
  _cad_joint_motion_capture_ready: ["adsk"],
  _cad_joint_motion_capture: [],
  _cad_joint_motion_drive_transaction: [
    "_cad_joint_motion_capture_ready",
    "_cad_joint_motion_capture",
  ],
  _cad_joint_motion_drive_rotation: [
    "_cad_joint_motion_drive_motion",
    "_cad_joint_motion_drive_rotation_value",
    "_cad_joint_motion_drive_transaction",
  ],
  _cad_joint_motion_drive_slide: [
    "_cad_joint_motion_drive_motion",
    "_cad_joint_motion_drive_slide_value",
    "_cad_joint_motion_drive_transaction",
  ],
  _cad_joint_motion_drive_cylindrical: [
    "_cad_joint_motion_drive_motion",
    "_cad_joint_motion_drive_rotation_value",
    "_cad_joint_motion_drive_slide_value",
    "_cad_joint_motion_drive_transaction",
  ],
};

export const cadJointMotionDefinitions: readonly CadSourceDefinition[] =
  Object.entries(dependencies).map(([symbol, requires]) => ({
    symbol,
    sourceId: sourceId(symbol),
    dependencies: requires.map((symbol) => ({ symbol })),
  }));

export const cadJointMotionSources: readonly CadSourceReference[] = [
  ...Object.keys(dependencies).map((symbol) => ({
    id: sourceId(symbol),
    filename,
    symbol,
    ...(symbol === "_cad_joint_motion_cast"
      ? { importName: "typing.cast" }
      : {}),
    ...(symbol === "math" ? { importName: "math" } : {}),
    ...(symbol === "adsk" ? { importName: "adsk.fusion" } : {}),
  })),
];

const typingSymbols = [
  "Protocol",
  "_CadJointMotionItemCollection",
  "_CadJointMotionSnapshots",
  "_CadJointMotionTimeline",
  "_CadJointMotionDesign",
  "_CadJointMotionOccurrence",
  "_CadJointMotionRoot",
  "_CadJointMotionReadContext",
  "_CadJointMotionDriveContext",
  "_CadJointMotionRotationDriveContext",
  "_CadJointMotionSlideDriveContext",
  "_CadJointMotionCombinedDriveContext",
  "_CadJointMotionReadJoint",
  "_CadJointMotionMutableJoint",
  "_CadJointMotionLimitRead",
  "_CadJointMotionRotationRead",
  "_CadJointMotionSlideRead",
  "_CadJointMotionRotationInspect",
  "_CadJointMotionSlideInspect",
  "_CadJointMotionRotationDriveLimits",
  "_CadJointMotionSlideLimits",
  "_CadJointMotionRotationDrive",
  "_CadJointMotionSlideDrive",
] as const;

export const cadJointMotionTypingSources: readonly CadSourceReference[] =
  typingSymbols.map((symbol) => ({
    id: `${sourceId("typing")}.${symbol}`,
    filename: typingFilename,
    symbol,
    ...(symbol === "Protocol" ? { importName: "typing.Protocol" } : {}),
  }));

export interface CadJointMotionObservation {
  /** Fusion objectType suffix, as returned by historical `_cad_type`. */
  readonly motionType: string;
  readonly rotationValue: boolean;
  readonly slideValue: boolean;
  readonly rotationLimits: boolean;
  readonly slideLimits: boolean;
}

export type CadJointMotionDimension = "rotation" | "slide";

const dimensionsByMotionType: Readonly<
  Record<string, readonly CadJointMotionDimension[]>
> = {
  RevoluteJointMotion: ["rotation"],
  SliderJointMotion: ["slide"],
  CylindricalJointMotion: ["rotation", "slide"],
  RigidJointMotion: [],
};

const observationFlags = [
  "rotationValue",
  "slideValue",
  "rotationLimits",
  "slideLimits",
] as const;

const supportedDimensions = (
  observation: CadJointMotionObservation
): readonly CadJointMotionDimension[] => {
  if (
    typeof observation !== "object" ||
    observation === null ||
    typeof observation.motionType !== "string" ||
    observationFlags.some((flag) => typeof observation[flag] !== "boolean")
  )
    throw new Error("Invalid joint motion observation");
  const supported = Object.hasOwn(
    dimensionsByMotionType,
    observation.motionType
  )
    ? dimensionsByMotionType[observation.motionType]
    : undefined;
  if (!supported)
    throw new Error(
      `Unsupported joint motion observation: ${observation.motionType}`
    );
  for (const dimension of ["rotation", "slide"] as const) {
    if (
      !supported.includes(dimension) &&
      (observation[`${dimension}Value`] || observation[`${dimension}Limits`])
    )
      throw new Error(
        `Inconsistent ${observation.motionType} observation exposes ${dimension}`
      );
  }
  return supported;
};

const requireDimension = (
  observation: CadJointMotionObservation,
  dimension: CadJointMotionDimension,
  requireLimits: boolean
): void => {
  if (!supportedDimensions(observation).includes(dimension))
    throw new Error(`${observation.motionType} does not support ${dimension}`);
  if (!observation[`${dimension}Value`])
    throw new Error(
      `${observation.motionType} does not expose ${dimension} value`
    );
  if (requireLimits && !observation[`${dimension}Limits`])
    throw new Error(
      `${observation.motionType} does not expose ${dimension} limits`
    );
};

const dimensionSymbol = (
  operation: "read" | "inspect" | "drive",
  dimension: CadJointMotionDimension
): string => `_cad_joint_motion_${operation}_${dimension}`;

/** Roots for one observed coordinate read, without limit or mutation code. */
export const cadJointMotionReadRoots = (
  observation: CadJointMotionObservation,
  dimension: CadJointMotionDimension
): readonly string[] => {
  requireDimension(observation, dimension, false);
  return [dimensionSymbol("read", dimension)];
};

/** Roots for observed dimensions whose value and complete limits are requested. */
export const cadJointMotionInspectRoots = (
  observation: CadJointMotionObservation,
  dimensions: readonly CadJointMotionDimension[]
): readonly string[] => {
  supportedDimensions(observation);
  if (new Set(dimensions).size !== dimensions.length)
    throw new Error("Joint motion inspect dimensions must be unique");
  for (const dimension of dimensions) {
    requireDimension(observation, dimension, true);
  }
  return dimensions.map((dimension) => dimensionSymbol("inspect", dimension));
};

/** Roots for one observed dimension drive with its live limit and safety guards. */
export const cadJointMotionDriveRoots = (
  observation: CadJointMotionObservation,
  dimensionOrDimensions:
    CadJointMotionDimension | readonly CadJointMotionDimension[]
): readonly string[] => {
  const dimensions =
    typeof dimensionOrDimensions === "string"
      ? [dimensionOrDimensions]
      : [...dimensionOrDimensions];
  if (dimensions.length === 0)
    throw new Error("Joint motion drive requires at least one dimension");
  if (new Set(dimensions).size !== dimensions.length)
    throw new Error("Joint motion drive dimensions must be unique");
  for (const dimension of dimensions) {
    requireDimension(observation, dimension, true);
  }
  if (dimensions.length === 1)
    return [dimensionSymbol("drive", dimensions[0]!)];
  if (
    dimensions.length === 2 &&
    dimensions.includes("rotation") &&
    dimensions.includes("slide")
  )
    return ["_cad_joint_motion_drive_cylindrical"];
  throw new Error("Unsupported joint motion drive dimensions");
};
