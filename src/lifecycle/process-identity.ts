import * as fs from "node:fs";

type CodedError = Error & { code?: string };

const failure = (code: string, message: string): CodedError =>
  Object.assign(new Error(message), { code });

/** Linux boot ID plus /proc start ticks distinguish a reused PID from its owner. */
export const processBirth = (pid = process.pid): string => {
  if (process.platform !== "linux")
    throw failure(
      "UNSUPPORTED_HOST",
      "Broker lifecycle ownership currently requires Linux process identity"
    );
  if (!Number.isSafeInteger(pid) || pid < 1)
    throw failure(
      "INVALID_PROCESS_IDENTITY",
      "Process ID must be a positive integer"
    );

  const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
  const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  if (fields[0] === "Z" || fields[0] === "X")
    throw failure("ESRCH", "Process has exited");
  const startTicks = fields[19];
  if (!startTicks || !/^\d+$/.test(startTicks))
    throw failure(
      "INVALID_PROCESS_IDENTITY",
      "Process birth ticks are unavailable"
    );
  const bootId = fs
    .readFileSync("/proc/sys/kernel/random/boot_id", "utf8")
    .trim();
  if (!/^[a-f0-9-]{36}$/i.test(bootId))
    throw failure(
      "INVALID_PROCESS_IDENTITY",
      "Kernel boot identity is unavailable"
    );
  return `${bootId}:${startTicks}`;
};

/** null means process state could not be proven; never infer death from PID alone. */
export const isProcessAlive = (pid: number, birth: string): boolean | null => {
  try {
    return processBirth(pid) === birth;
  } catch (cause) {
    const code = (cause as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ESRCH") return false;
    return null;
  }
};
