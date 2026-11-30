import { spawn } from "node:child_process";
import { discoverNormalNativeRuntime } from "../native/normal-native-runtime";
import type {
  UiProcessPin,
  UiProcessPinPort,
  UiProcessPinResult,
} from "../coordinators/ui-process-pin";

export type {
  UiProcessPin,
  UiProcessPinPort,
  UiProcessPinResult,
} from "../coordinators/ui-process-pin";

const MAX_OUTPUT_BYTES = 16_384;
const DEFAULT_TIMEOUT_MS = 5_000;
const FILETIME_TO_DOTNET_TICKS = 504_911_232_000_000_000n;
const MAX_FILETIME = 18_446_744_073_709_551_615n;
const MAX_DOTNET_TICKS = 9_223_372_036_854_775_807n;
const MAX_WINDOW_HANDLE = 9_223_372_036_854_775_807n;
const POWERSHELL =
  "/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe";

interface VerifiedRuntimeProfile {
  readonly runtime: {
    readonly physicalRuntime: {
      readonly pid: number;
      readonly birth: string;
    };
  };
}

type HostProcessPin =
  | ({ readonly status: "ready" } & UiProcessPin)
  | Exclude<UiProcessPinResult, { readonly status: "ready" }>;

type DiscoverRuntime = () => Promise<VerifiedRuntimeProfile | undefined>;
type ReadHost = (input: string, timeoutMs: number) => Promise<string>;

export const uiProcessPinScript = `
$ErrorActionPreference = 'Stop'
$OutputEncoding = [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$request = [Console]::In.ReadToEnd() | ConvertFrom-Json
function Write-PinFailure($status, $evidence) {
    @{
        status=$status
        unavailableEvidence=@($evidence)
    } | ConvertTo-Json -Compress
    exit 0
}
try {
    $process = Get-Process -Id ([int]$request.processId) -ErrorAction SilentlyContinue
    if ($null -eq $process) {
        Write-PinFailure 'unavailable' 'Fusion process is unavailable'
    }
    if ($process.ProcessName -cne 'Fusion360') {
        Write-PinFailure 'blocked' 'Fusion process name does not match verified runtime'
    }
    $startTicks = [string]$process.StartTime.ToUniversalTime().Ticks
    if ($startTicks -cne [string]$request.expectedStartTicks) {
        Write-PinFailure 'blocked' 'Fresh Fusion process birth does not match verified Native runtime'
    }
    $mainWindowHandle = [string]$process.MainWindowHandle.ToInt64()
    if ($mainWindowHandle -ceq '0') {
        Write-PinFailure 'unavailable' 'Fusion main window is unavailable'
    }
    $current = Get-Process -Id ([int]$request.processId) -ErrorAction SilentlyContinue
    if ($null -eq $current) {
        Write-PinFailure 'blocked' 'Fusion process identity changed while pinning its main window'
    }
    if ($current.ProcessName -cne 'Fusion360' -or
        [string]$current.StartTime.ToUniversalTime().Ticks -cne $startTicks -or
        [string]$current.MainWindowHandle.ToInt64() -cne $mainWindowHandle) {
        Write-PinFailure 'blocked' 'Fusion process identity changed while pinning its main window'
    }
    @{
        status='ready'
        processId=[int]$current.Id
        processStartTicks=$startTicks
        mainWindowHandle=$mainWindowHandle
    } | ConvertTo-Json -Compress
} catch {
    Write-PinFailure 'unknown' 'Windows Fusion process pin failed'
}
`;

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const canonicalDecimal = (value: unknown): value is string =>
  typeof value === "string" && /^(0|[1-9][0-9]*)$/.test(value);

/** Converts Windows FILETIME to .NET ticks without passing through Number. */
export const dotNetStartTicksFromFileTime = (birth: string): string => {
  if (!canonicalDecimal(birth))
    throw new TypeError(
      "Verified Fusion process birth is not decimal FILETIME"
    );
  const fileTime = BigInt(birth);
  if (fileTime === 0n || fileTime > MAX_FILETIME)
    throw new TypeError(
      "Verified Fusion process birth is outside FILETIME range"
    );
  const ticks = fileTime + FILETIME_TO_DOTNET_TICKS;
  if (ticks > MAX_DOTNET_TICKS)
    throw new TypeError(
      "Verified Fusion process birth is outside .NET tick range"
    );
  return ticks.toString();
};

const decodeHostPin = (text: string): HostProcessPin => {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new TypeError("Host process pin is not JSON");
  }
  if (!object(value) || typeof value["status"] !== "string")
    throw new TypeError("Host process pin has an invalid shape");
  if (value["status"] !== "ready") {
    const evidence = value["unavailableEvidence"];
    const allowedEvidence = new Set([
      "Fusion process is unavailable",
      "Fusion process name does not match verified runtime",
      "Fresh Fusion process birth does not match verified Native runtime",
      "Fusion main window is unavailable",
      "Fusion process identity changed while pinning its main window",
      "Windows Fusion process pin failed",
    ]);
    if (
      !["unavailable", "blocked", "unknown"].includes(value["status"]) ||
      Object.keys(value).length !== 2 ||
      Object.keys(value).some(
        (key) => !["status", "unavailableEvidence"].includes(key)
      ) ||
      !Array.isArray(evidence) ||
      evidence.length !== 1 ||
      typeof evidence[0] !== "string" ||
      !allowedEvidence.has(evidence[0])
    )
      throw new TypeError("Host process pin failure has an invalid shape");
    return {
      status: value["status"] as "unavailable" | "blocked" | "unknown",
      unavailableEvidence: evidence as string[],
    };
  }
  if (
    Object.keys(value).length !== 4 ||
    Object.keys(value).some(
      (key) =>
        ![
          "status",
          "processId",
          "processStartTicks",
          "mainWindowHandle",
        ].includes(key)
    ) ||
    !Number.isSafeInteger(value["processId"]) ||
    (value["processId"] as number) <= 0 ||
    !canonicalDecimal(value["processStartTicks"]) ||
    !canonicalDecimal(value["mainWindowHandle"])
  )
    throw new TypeError("Host process pin has an invalid shape");
  const handle = BigInt(value["mainWindowHandle"] as string);
  if (handle === 0n || handle > MAX_WINDOW_HANDLE)
    throw new TypeError("Host main window handle is outside IntPtr range");
  return {
    status: "ready",
    processId: value["processId"] as number,
    processStartTicks: value["processStartTicks"] as string,
    mainWindowHandle: value["mainWindowHandle"] as string,
  };
};

const runHost: ReadHost = (input, timeoutMs) =>
  new Promise((resolve, reject) => {
    const child = spawn(
      POWERSHELL,
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-EncodedCommand",
        Buffer.from(uiProcessPinScript, "utf16le").toString("base64"),
      ],
      { stdio: ["pipe", "pipe", "pipe"], windowsHide: true }
    );
    const chunks: Buffer[] = [];
    let bytes = 0;
    let settled = false;
    const finish = (error?: Error, output?: string) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) {
        child.kill();
        reject(error);
      } else {
        resolve(output ?? "");
      }
    };
    const timer = setTimeout(
      () => finish(new Error("Host process pin timed out")),
      timeoutMs
    );
    child.stdout.on("data", (chunk: Buffer) => {
      bytes += chunk.length;
      if (bytes > MAX_OUTPUT_BYTES) {
        finish(new Error("Host process pin output exceeded its bound"));
        return;
      }
      chunks.push(chunk);
    });
    child.stderr.on("data", () => undefined);
    child.on("error", () =>
      finish(new Error("Host process pin could not start"))
    );
    child.on("close", (code) => {
      if (code !== 0) {
        finish(new Error("Host process pin did not complete"));
        return;
      }
      finish(undefined, Buffer.concat(chunks).toString("utf8"));
    });
    child.stdin.on("error", () =>
      finish(new Error("Host process pin request could not be sent"))
    );
    child.stdin.end(input);
  });

const failed = (
  status: "unavailable" | "blocked" | "unknown",
  evidence: string
): UiProcessPinResult => ({
  status,
  unavailableEvidence: [evidence],
});

/** Composition-only pin: SDK PID must match verified runtime identity and a
 * fresh Windows process birth before its main HWND is returned. */
export const createUiProcessPinPort = (
  options: { readonly directory: string; readonly timeoutMs?: number },
  dependencies: {
    readonly discover?: DiscoverRuntime;
    readonly readHost?: ReadHost;
  } = {}
): UiProcessPinPort => {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 10_000)
    throw new RangeError("UI process pin timeout must be in 100..10000 ms");
  const discover =
    dependencies.discover ??
    (() => discoverNormalNativeRuntime(options.directory));
  const readHost = dependencies.readHost ?? runHost;

  return Object.freeze({
    pin: async (sdkProcessId: number): Promise<UiProcessPinResult> => {
      if (!Number.isSafeInteger(sdkProcessId) || sdkProcessId <= 0)
        return failed("unavailable", "SDK Fusion process ID is unavailable");

      let profile: VerifiedRuntimeProfile | undefined;
      try {
        profile = await discover();
      } catch {
        return failed(
          "unknown",
          "Verified Native Fusion process identity could not be read"
        );
      }
      if (!profile)
        return failed(
          "unavailable",
          "Verified Native Fusion process identity is unavailable"
        );

      const expected = profile.runtime.physicalRuntime;
      if (!Number.isSafeInteger(expected.pid) || expected.pid <= 0)
        return failed(
          "unavailable",
          "Verified Native Fusion process ID is invalid"
        );
      if (sdkProcessId !== expected.pid)
        return failed(
          "blocked",
          "SDK Fusion process ID does not match verified Native runtime"
        );

      let expectedStartTicks: string;
      try {
        expectedStartTicks = dotNetStartTicksFromFileTime(expected.birth);
      } catch {
        return failed(
          "unavailable",
          "Verified Native Fusion process birth is invalid"
        );
      }

      let hostPin: HostProcessPin;
      try {
        const output = await readHost(
          JSON.stringify({ processId: sdkProcessId, expectedStartTicks }) +
            "\n",
          timeoutMs
        );
        hostPin = decodeHostPin(output);
      } catch {
        return failed(
          "unknown",
          "Fresh Windows Fusion process identity could not be verified"
        );
      }
      if (hostPin.status !== "ready") return hostPin;
      if (
        hostPin.processId !== expected.pid ||
        hostPin.processStartTicks !== expectedStartTicks
      )
        return failed(
          "blocked",
          "Fresh Windows Fusion process birth does not match verified Native runtime"
        );

      return Object.freeze({
        status: "ready",
        processId: hostPin.processId,
        processStartTicks: hostPin.processStartTicks,
        mainWindowHandle: hostPin.mainWindowHandle,
      });
    },
  });
};
