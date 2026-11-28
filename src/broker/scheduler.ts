interface SchedulerPorts<Selection> {
  maintain(): void;
  canSelect(): boolean;
  select(): Selection | null;
  start(selection: Selection): Promise<void>;
  defer(wake: () => void): void;
  onFailure(error: unknown, selection: Selection | null): void;
}

/** Selects at most one physical turn while maintenance remains independent. */
export const createBrokerScheduler = <Selection>(
  ports: SchedulerPorts<Selection>,
) => {
  let deferred = false;
  let selecting = false;

  const wakeup = () => {
    if (deferred) return;
    deferred = true;
    ports.defer(() => {
      deferred = false;
      void tick();
    });
  };

  const tick = async () => {
    if (selecting) return;
    let selection: Selection | null = null;
    let execution: Promise<void> | undefined;
    selecting = true;
    try {
      ports.maintain();
      if (ports.canSelect()) {
        selection = ports.select();
        if (selection !== null) execution = ports.start(selection);
      }
    } catch (error) {
      ports.onFailure(error, selection);
    } finally {
      selecting = false;
    }
    if (!execution) return;
    try {
      await execution;
    } catch (error) {
      ports.onFailure(error, selection);
    } finally {
      wakeup();
    }
  };

  return Object.freeze({ tick, wakeup });
};
