/** The host must replace compiler/catalog builds through this same fence. */
export interface CadObservedBuildFence {
  currentBuildId(): string;
  withBuild<T>(expected: string, admit: () => Promise<T>): Promise<T>;
  replaceBuild(next: string): Promise<void>;
}

/**
 * Serialize build replacement with the complete asynchronous broker admission,
 * not just the synchronous check preceding it. Existing admitted jobs retain
 * their immutable source; subsequent advances must bind the new build.
 */
export const createCadObservedBuildFence = (
  initial: string
): CadObservedBuildFence => {
  const checkId = (value: string): void => {
    if (!value.trim() || value.length > 256)
      throw new Error(
        "Observed build identity must be a nonempty bounded string."
      );
  };
  checkId(initial);
  let current = initial;
  let tail = Promise.resolve();
  const exclusively = async <T>(work: () => Promise<T>): Promise<T> => {
    const previous = tail;
    let release!: () => void;
    tail = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      return await work();
    } finally {
      release();
    }
  };
  return {
    currentBuildId: () => current,
    withBuild: (expected, admit) =>
      exclusively(async () => {
        if (current !== expected)
          throw Object.assign(
            new Error(
              "Observed execution differs from the current host compiler build."
            ),
            { code: "CAD_OBSERVATION_CONFLICT" }
          );
        return admit();
      }),
    replaceBuild: async (next) => {
      checkId(next);
      await exclusively(async () => {
        current = next;
      });
    },
  };
};
