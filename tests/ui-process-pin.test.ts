import assert from "node:assert/strict";
import test from "node:test";
import {
  createUiProcessPinPort,
  dotNetStartTicksFromFileTime,
  uiProcessPinScript,
} from "../src/composition/ui-process-pin";

const birth = "133801000000000000";
const startTicks = dotNetStartTicksFromFileTime(birth);
const profile = (pid = 4321, processBirth = birth) => ({
  runtime: { physicalRuntime: { pid, birth: processBirth } },
});

test("FILETIME birth is converted to .NET ticks with exact BigInt arithmetic", () => {
  assert.equal(
    dotNetStartTicksFromFileTime("9007199254740993"),
    "513918431254740993"
  );
  assert.throws(() => dotNetStartTicksFromFileTime("9007199254740993.0"));
  assert.throws(() => dotNetStartTicksFromFileTime("18446744073709551616"));
});

test("process pin returns only a fresh host pin bound to verified PID and birth", async () => {
  let sent: Record<string, unknown> | undefined;
  const port = createUiProcessPinPort(
    { directory: "/private/broker" },
    {
      discover: async () => profile(),
      readHost: async (input) => {
        sent = JSON.parse(input) as Record<string, unknown>;
        return JSON.stringify({
          status: "ready",
          processId: 4321,
          processStartTicks: startTicks,
          mainWindowHandle: "140737488355328",
        });
      },
    }
  );

  const result = await port.pin(4321);
  assert.deepEqual(sent, {
    processId: 4321,
    expectedStartTicks: startTicks,
  });
  assert.deepEqual(result, {
    status: "ready",
    processId: 4321,
    processStartTicks: startTicks,
    mainWindowHandle: "140737488355328",
  });
  assert.equal("birth" in result, false);
});

test("SDK PID reuse mismatch blocks before consulting the host", async () => {
  let hostCalls = 0;
  const port = createUiProcessPinPort(
    { directory: "/private/broker" },
    {
      discover: async () => profile(4321),
      readHost: async () => {
        hostCalls += 1;
        return "";
      },
    }
  );

  assert.deepEqual(await port.pin(9876), {
    status: "blocked",
    unavailableEvidence: [
      "SDK Fusion process ID does not match verified Native runtime",
    ],
  });
  assert.equal(hostCalls, 0);
});

test("fresh host birth mismatch blocks a reused PID instead of accepting its HWND", async () => {
  const port = createUiProcessPinPort(
    { directory: "/private/broker" },
    {
      discover: async () => profile(),
      readHost: async () =>
        JSON.stringify({
          processId: 4321,
          status: "ready",
          processStartTicks: (BigInt(startTicks) + 1n).toString(),
          mainWindowHandle: "140737488355328",
        }),
    }
  );

  assert.deepEqual(await port.pin(4321), {
    status: "blocked",
    unavailableEvidence: [
      "Fresh Windows Fusion process birth does not match verified Native runtime",
    ],
  });
});

test("missing verified identity is unavailable and never falls back to SDK PID", async () => {
  let hostCalls = 0;
  const port = createUiProcessPinPort(
    { directory: "/private/broker" },
    {
      discover: async () => undefined,
      readHost: async () => {
        hostCalls += 1;
        return JSON.stringify({
          processId: 4321,
          processStartTicks: startTicks,
          mainWindowHandle: "1",
        });
      },
    }
  );

  assert.equal((await port.pin(4321)).status, "unavailable");
  assert.equal(hostCalls, 0);
});

test("malformed host evidence and discovery failures remain unknown", async () => {
  const malformedHost = createUiProcessPinPort(
    { directory: "/private/broker" },
    {
      discover: async () => profile(),
      readHost: async () =>
        JSON.stringify({
          status: "ready",
          processId: 4321,
          processStartTicks: startTicks,
          mainWindowHandle: "0",
          extra: "not allowed",
        }),
    }
  );
  assert.equal((await malformedHost.pin(4321)).status, "unknown");

  const failedDiscovery = createUiProcessPinPort(
    { directory: "/private/broker" },
    {
      discover: async () => {
        throw new Error("native discovery failed");
      },
      readHost: async () => {
        throw new Error("must not reach host");
      },
    }
  );
  assert.equal((await failedDiscovery.pin(4321)).status, "unknown");
});

test("a host-reported process birth mismatch is blocked, not flattened to UNKNOWN", async () => {
  const port = createUiProcessPinPort(
    { directory: "/private/broker" },
    {
      discover: async () => profile(),
      readHost: async () =>
        JSON.stringify({
          status: "blocked",
          unavailableEvidence: [
            "Fresh Fusion process birth does not match verified Native runtime",
          ],
        }),
    }
  );

  assert.deepEqual(await port.pin(4321), {
    status: "blocked",
    unavailableEvidence: [
      "Fresh Fusion process birth does not match verified Native runtime",
    ],
  });
});

test("host pin script checks the verified birth before and after reading the HWND", () => {
  const birthGuard = uiProcessPinScript.indexOf(
    "$startTicks -cne [string]$request.expectedStartTicks"
  );
  const readWindow = uiProcessPinScript.indexOf(
    "$process.MainWindowHandle.ToInt64()"
  );
  const processRecheck = uiProcessPinScript.indexOf(
    "$current.StartTime.ToUniversalTime().Ticks"
  );

  assert.match(uiProcessPinScript, /ProcessName -cne 'Fusion360'/);
  assert.ok(birthGuard >= 0);
  assert.ok(readWindow > birthGuard);
  assert.ok(processRecheck > readWindow);
  assert.match(
    uiProcessPinScript,
    /Write-PinFailure 'blocked' 'Fresh Fusion process birth does not match verified Native runtime'/
  );
  assert.match(uiProcessPinScript, /\$current\.MainWindowHandle\.ToInt64\(\)/);
});
