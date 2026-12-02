import { spawn } from "node:child_process";
import type {
  UiControlSnapshot,
  UiSnapshot,
  UiSnapshotPort,
  UiSnapshotRequest,
} from "../coordinators/ui-snapshot";
import { uiSnapshotScript } from "./ui-snapshot-script";

const maxOutputBytes = 1_048_576;
const powershell =
  "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe";

type HostRead = (input: string, timeoutMs: number) => Promise<string>;

const runHost: HostRead = (input, timeoutMs) =>
  new Promise((resolve, reject) => {
    const child = spawn(
      powershell,
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(uiSnapshotScript, "utf16le").toString("base64"),
      ],
      { stdio: ["pipe", "pipe", "pipe"], windowsHide: true }
    );
    const chunks: Buffer[] = [];
    let bytes = 0;
    let failure: Error | undefined;
    const fail = (error: Error) => {
      failure ??= error;
      clearTimeout(timer);
      child.kill();
      reject(failure);
    };
    const timer = setTimeout(
      () => fail(new Error("UI snapshot deadline exceeded")),
      timeoutMs
    );
    child.stdout.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > maxOutputBytes)
        fail(new Error("UI snapshot output bound exceeded"));
      else chunks.push(chunk);
    });
    // Bound stderr too, without exposing host diagnostics or retaining them.
    child.stderr.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > maxOutputBytes)
        fail(new Error("UI snapshot output bound exceeded"));
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.stdin.on("error", fail);
    child.on("close", (code) => {
      clearTimeout(timer);
      if (failure) reject(failure);
      else if (code !== 0) reject(new Error("UI snapshot host read failed"));
      else resolve(Buffer.concat(chunks).toString("utf8"));
    });
    child.stdin.end(input);
  });

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const boundedInteger = (value: number, min: number, max: number): boolean =>
  Number.isSafeInteger(value) && value >= min && value <= max;

const validate = (request: UiSnapshotRequest): void => {
  if (
    typeof request.requestId !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(request.requestId) ||
    typeof request.documentCreationId !== "string" ||
    !request.documentCreationId.trim() ||
    request.documentCreationId.length > 256 ||
    !boundedInteger(request.processId, 1, 2_147_483_647) ||
    typeof request.processStartTicks !== "string" ||
    !/^[1-9][0-9]{0,18}$/.test(request.processStartTicks) ||
    typeof request.mainWindowHandle !== "string" ||
    !/^[1-9][0-9]{0,18}$/.test(request.mainWindowHandle) ||
    !boundedInteger(request.maxControls, 1, 512) ||
    !boundedInteger(request.maxDepth, 0, 32) ||
    !boundedInteger(request.timeoutMs, 1, 10_000)
  )
    throw new TypeError("Invalid pinned UI snapshot request");
};

const text = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 1024;

const decode = (output: string, request: UiSnapshotRequest): UiSnapshot => {
  if (Buffer.byteLength(output, "utf8") > maxOutputBytes)
    throw new Error("UI snapshot output bound exceeded");
  const value: unknown = JSON.parse(output);
  if (
    !object(value) ||
    value["requestId"] !== request.requestId ||
    value["documentCreationId"] !== request.documentCreationId ||
    value["processId"] !== request.processId ||
    value["processStartTicks"] !== request.processStartTicks ||
    value["mainWindowHandle"] !== request.mainWindowHandle ||
    !text(value["osBuild"]) ||
    !text(value["locale"]) ||
    typeof value["truncated"] !== "boolean" ||
    !Array.isArray(value["windows"]) ||
    value["windows"].length < 1 ||
    value["windows"].length > 32 ||
    !Array.isArray(value["controls"]) ||
    value["controls"].length < 1 ||
    value["controls"].length > request.maxControls
  )
    throw new Error("UI snapshot identity or bounds mismatch");
  const windows: UiSnapshot["windows"][number][] = [];
  const roots = new Set<number>();
  const handles = new Set<string>();
  for (const window of value["windows"]) {
    if (
      !object(window) ||
      typeof window["handle"] !== "string" ||
      !/^[1-9][0-9]{0,18}$/.test(window["handle"]) ||
      handles.has(window["handle"]) ||
      typeof window["root"] !== "number" ||
      !boundedInteger(window["root"], 0, value["controls"].length - 1) ||
      roots.has(window["root"]) ||
      typeof window["isMain"] !== "boolean" ||
      window["isMain"] !== (window["handle"] === request.mainWindowHandle) ||
      !text(window["className"]) ||
      !text(window["title"]) ||
      (typeof window["isModal"] !== "boolean" && window["isModal"] !== null) ||
      typeof window["ownerHandle"] !== "string" ||
      !/^(0|[1-9][0-9]{0,18})$/.test(window["ownerHandle"])
    )
      throw new Error("Invalid UI window identity");
    roots.add(window["root"]);
    handles.add(window["handle"]);
    windows.push({
      handle: window["handle"],
      root: window["root"],
      isMain: window["isMain"],
      className: window["className"],
      title: window["title"],
      isModal: window["isModal"],
      ownerHandle: window["ownerHandle"],
    });
  }
  if (
    windows.filter((window) => window.isMain).length !== 1 ||
    !windows.some((window) => window.isMain && window.root === 0)
  )
    throw new Error("Pinned main window missing from UI snapshot");
  const controls: UiControlSnapshot[] = [];
  const depths: number[] = [];
  const runtimeIds = new Set<string>();
  for (const [index, row] of value["controls"].entries()) {
    if (
      !object(row) ||
      (roots.has(index)
        ? row["parent"] !== null
        : typeof row["parent"] !== "number" ||
          !boundedInteger(row["parent"], 0, index - 1)) ||
      !text(row["name"]) ||
      !text(row["automationId"]) ||
      !text(row["className"]) ||
      !text(row["controlType"]) ||
      !Array.isArray(row["runtimeId"]) ||
      row["runtimeId"].length < 1 ||
      row["runtimeId"].length > 32 ||
      !row["runtimeId"].every(
        (part: unknown) =>
          typeof part === "string" && /^-?[0-9]{1,11}$/.test(part)
      ) ||
      typeof row["enabled"] !== "boolean" ||
      typeof row["offscreen"] !== "boolean" ||
      typeof row["invokeAvailable"] !== "boolean" ||
      typeof row["isPassword"] !== "boolean" ||
      (typeof row["isModal"] !== "boolean" && row["isModal"] !== null) ||
      (row["isPassword"] && row["name"] !== "[redacted]")
    )
      throw new Error("Invalid bounded UI control");
    const runtimeId = row["runtimeId"].join(".");
    if (runtimeIds.has(runtimeId))
      throw new Error("Duplicate UI control runtime identity");
    runtimeIds.add(runtimeId);
    const parent = roots.has(index) ? null : (row["parent"] as number);
    const depth = parent === null ? 0 : depths[parent]! + 1;
    if (depth > request.maxDepth)
      throw new Error("UI snapshot depth bound exceeded");
    depths.push(depth);
    controls.push({
      parent,
      runtimeId: [...row["runtimeId"]],
      name: row["name"],
      automationId: row["automationId"],
      className: row["className"],
      controlType: row["controlType"],
      enabled: row["enabled"],
      offscreen: row["offscreen"],
      invokeAvailable: row["invokeAvailable"],
      isPassword: row["isPassword"],
      isModal: row["isModal"],
    });
  }
  for (const window of windows) {
    const root = controls[window.root]!;
    if (
      window.title !== root.name ||
      window.className !== root.className ||
      window.isModal !== root.isModal
    )
      throw new Error("UI window and control observations disagree");
  }
  const modalUnknown =
    windows.some((window) => window.isModal === null) ||
    controls.some(
      (control) =>
        control.controlType === "ControlType.Window" && control.isModal === null
    );
  return {
    status: modalUnknown ? "partial" : "ready",
    unavailableEvidence: modalUnknown
      ? ["UIAutomation does not expose modal-state evidence for a window"]
      : [],
    requestId: request.requestId,
    documentCreationId: request.documentCreationId,
    processId: request.processId,
    processStartTicks: request.processStartTicks,
    mainWindowHandle: request.mainWindowHandle,
    osBuild: value["osBuild"],
    locale: value["locale"],
    windows,
    controls,
    truncated: value["truncated"],
  };
};

/**
 * Internal adapter only. The future coordinator must bind the SDK observation
 * and enforce its request/lease policy before invoking this port.
 */
export const createUiSnapshotPort = (
  read: HostRead = runHost
): UiSnapshotPort => ({
  inspect: async (request) => {
    validate(request);
    // Copy before await: a mutable caller cannot swap pins during the host read.
    const pinned = { ...request };
    return decode(await read(JSON.stringify(pinned), pinned.timeoutMs), pinned);
  },
});
