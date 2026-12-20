import type { JsonValue } from "../../contracts";
import type { CadMethodModule } from "../types";

const filename = "src/cad/methods/cam-cycle-check.py";
const supportedFields = [
  "schemaVersion",
  "frame",
  "rise",
  "baseRadius",
  "rollerRadius",
  "followerLine",
  "phase",
  "direction",
  "release",
  "dwell",
  "returnLaw",
  "followerCoupling",
] as const;
const supportedFieldSet: ReadonlySet<string> = new Set(supportedFields);

interface CamCyclePlan {
  readonly hasRise: boolean;
  readonly hasDwell: boolean;
  readonly hasRelease: boolean;
  readonly followerCoupling:
    "spring-return" | "force-closed" | "form-closed" | undefined;
}

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const formatPythonList = (values: readonly string[]): string =>
  `[${values.map((value) => `'${value.replaceAll("'", "\\'")}'`).join(", ")}]`;

const readPlan = (data: JsonValue): CamCyclePlan => {
  if (!isRecord(data)) throw new Error("Command data must be an object");

  const missing = ["schemaVersion", "frame"].filter(
    (key) => !Object.hasOwn(data, key)
  );
  const unsupported = Object.keys(data)
    .filter((key) => !supportedFieldSet.has(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: ${formatPythonList(missing.sort())}; unsupported inputs: ${formatPythonList(unsupported)}`
    );

  if (data["schemaVersion"] !== 1 || data["frame"] !== "component")
    throw new Error(
      "GM14 cam cycle check requires schemaVersion:1 and frame:component"
    );

  let followerCoupling: CamCyclePlan["followerCoupling"];
  if (Object.hasOwn(data, "followerCoupling")) {
    const value = data["followerCoupling"];
    if (
      value !== "spring-return" &&
      value !== "force-closed" &&
      value !== "form-closed"
    )
      throw new Error(
        "followerCoupling must be spring-return, force-closed or form-closed"
      );
    followerCoupling = value;
  }

  return {
    hasRise: Object.hasOwn(data, "rise"),
    hasDwell: Object.hasOwn(data, "dwell"),
    hasRelease:
      Object.hasOwn(data, "release") || Object.hasOwn(data, "returnLaw"),
    followerCoupling,
  };
};

export const cadMethod: CadMethodModule = {
  operation: "cam.cycle-check",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ["_cam_cycle_check_contract"],
  conditions: {},
  definitions: [
    {
      symbol: "_cam_cycle_check_contract",
      sourceId: "cam.cycle-check.contract",
      dependencies: [{ symbol: "_cam_cycle_check_cast" }],
    },
    {
      symbol: "_cam_cycle_check_cast",
      sourceId: "cam.cycle-check.cast",
      dependencies: [],
    },
  ],
  sources: [
    {
      id: "cam.cycle-check.contract",
      filename,
      symbol: "_cam_cycle_check_contract",
    },
    {
      id: "cam.cycle-check.cast",
      filename,
      symbol: "_cam_cycle_check_cast",
      importName: "typing.cast",
    },
  ],
  buildWrapper: ({ data }) => {
    const plan = readPlan(data);
    const lines = [
      "import json",
      'document = _cam_cycle_check_cast(object, globals()["__swarm_document__"])',
      "resolved_intervals: list[str] = []",
      "unresolved_intervals: list[dict[str, str]] = []",
    ];

    if (plan.hasRise) lines.push('resolved_intervals.append("rise")');
    if (plan.hasDwell) {
      lines.push('resolved_intervals.append("dwell")');
    } else {
      lines.push(
        'unresolved_intervals.append({"interval": "dwell", "reason": "not defined"})'
      );
    }
    if (plan.hasRelease) {
      lines.push('resolved_intervals.append("release")');
    } else {
      lines.push(
        'unresolved_intervals.append({"interval": "release", "reason": "rise-only source; no release/return law"})'
      );
    }
    lines.push(
      `follower_coupling: str | None = ${plan.followerCoupling === undefined ? "None" : JSON.stringify(plan.followerCoupling)}`,
      "result = _cam_cycle_check_contract(document, resolved_intervals, unresolved_intervals, follower_coupling)",
      "print(json.dumps(result, allow_nan=False))",
      ""
    );
    return lines.join("\n");
  },
};
