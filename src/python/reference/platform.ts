import { readFileSync } from "node:fs";
import { arch } from "node:os";

export class UnsupportedPlatformError extends Error {
  readonly code = "FMCAD_UNSUPPORTED_PLATFORM";
  constructor(message: string) {
    super(`Unsupported fmcad platform: ${message}`);
    this.name = "UnsupportedPlatformError";
  }
}

export interface ReferencePlatformFacts {
  readonly platform: string;
  readonly architecture: string;
  readonly nodeVersion: string;
  readonly distribution: string;
  readonly distributionVersion: string;
}

const detectReferencePlatform = (): ReferencePlatformFacts => {
  let text = "";
  try {
    text = readFileSync("/etc/os-release", "utf8");
  } catch {
    /* Reported by the capability check, as in canonical detectPlatform. */
  }
  const field = (name: string): string =>
    text.match(new RegExp(`^${name}=["']?([^"'\\n]+)`, "m"))?.[1] ?? "";
  return {
    platform: process.platform,
    architecture: arch(),
    nodeVersion: process.versions.node,
    distribution: field("ID"),
    distributionVersion: field("VERSION_ID"),
  };
};

/** Only the canonical local capability: no Fusion, WSL or Windows path mapping. */
export const assertReferencePlatform = (
  facts: ReferencePlatformFacts = detectReferencePlatform()
): void => {
  const [major, minor] = facts.nodeVersion.split(".").map(Number);
  if (!((major === 22 && minor !== undefined && minor >= 13) || major === 24))
    throw new UnsupportedPlatformError("Node 22.13+ or 24.x is required");
  if (
    facts.platform !== "linux" ||
    facts.architecture !== "x64" ||
    facts.distribution !== "ubuntu" ||
    !["22.04", "24.04"].includes(facts.distributionVersion)
  )
    throw new UnsupportedPlatformError(
      "local operations require Ubuntu 22.04/24.04 x64; native Windows/macOS adapters are not supported"
    );
};
