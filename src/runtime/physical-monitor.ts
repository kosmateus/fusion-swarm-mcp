/** Passive release observation. A released SDK turn unblocks independent work;
 * it never settles or retransmits the original UNKNOWN request. */
export const monitorPhysicalTurn = (options: {
  pending(): boolean;
  refresh(): Promise<unknown>;
  intervalMs?: number;
}) => {
  let task: Promise<unknown> | undefined;
  let closing = false;
  const timer = setInterval(() => {
    if (closing || task || !options.pending()) return;
    task = Promise.resolve()
      .then(options.refresh)
      .catch(() => {
        // Lack of a release proof keeps the physical hold; it is not success.
      })
      .finally(() => {
        task = undefined;
      });
  }, options.intervalMs ?? 1000);
  timer.unref();
  return {
    close: async () => {
      closing = true;
      clearInterval(timer);
      await task;
    },
  };
};
