type JobContext = { readonly job: { readonly id: string } };
type TurnIdentity = Readonly<{ jobId: string }>;
type Publish = () => void;

export const createTurnIdentity = (jobId: string): TurnIdentity => {
  return Object.freeze({ jobId });
};

export type BrokerGrant<Context> = Readonly<{
  context: Context;
  turn: TurnIdentity;
  jobId: string;
  generation: number;
}>;

export type BrokerHold<Context> = Readonly<{
  context: Context | null;
  jobId: string | null;
  reason: string;
  generation: number;
}>;

const deny = (code: string, message: string): never => {
  throw Object.assign(new Error(message), { code });
};

/** Owns one physical SDK turn. It does not decide whether evidence is trusted. */
export const createBrokerSession = <Context extends JobContext>() => {
  type Grant = BrokerGrant<Context>;
  type Hold = BrokerHold<Context>;
  let active: Grant | null = null;
  let held: Hold | null = null;
  let generation = 0;
  let publishing = false;
  const admitted = new WeakSet<TurnIdentity>();

  const assertNotPublishing = () => {
    if (publishing)
      deny("BROKER_SESSION_BUSY", "A physical slot transition is publishing");
  };

  const publish = (commit: Publish | undefined) => {
    publishing = true;
    try {
      commit?.();
    } finally {
      publishing = false;
    }
  };

  const assertCurrentGrant = (grant: unknown): undefined => {
    assertNotPublishing();
    if (
      active === null ||
      grant !== active ||
      active.context.job.id !== active.jobId ||
      active.turn.jobId !== active.jobId
    )
      deny("RECONCILIATION_REQUIRED", "Original SDK ownership changed");
    return undefined;
  };

  return Object.freeze({
    snapshot() {
      return Object.freeze({
        active:
          active &&
          Object.freeze({
            jobId: active.jobId,
            generation: active.generation,
          }),
        held:
          held &&
          Object.freeze({
            jobId: held.jobId,
            reason: held.reason,
            generation: held.generation,
          }),
        generation,
      });
    },

    acquire(context: Context, turn: TurnIdentity, scope?: Hold): Grant {
      assertNotPublishing();
      if (active || (scope ?? null) !== held)
        deny("BROKER_SESSION_BUSY", "The physical slot is already owned");
      const jobId = turn.jobId;
      if (jobId !== context.job.id || admitted.has(turn))
        deny(
          "PREPARED_RPC_UNAVAILABLE",
          "Invalid or already admitted logical turn",
        );
      admitted.add(turn);
      active = Object.freeze({
        context,
        turn,
        jobId,
        generation: ++generation,
      });
      return active;
    },

    assertCurrentGrant,

    hold(
      owner: Grant | Hold | null,
      reason: string,
      commit?: Publish,
    ): Hold {
      assertNotPublishing();
      if (owner !== (active ?? held))
        deny(
          "RECONCILIATION_REQUIRED",
          "Physical slot owner changed before hold",
        );
      const previous = active ?? held;
      active = null;
      held = Object.freeze({
        context: previous?.context ?? null,
        jobId: previous?.jobId ?? null,
        reason,
        generation: ++generation,
      });
      publish(commit);
      return held;
    },

    settle(owner: Grant | Hold, commit: Publish): void {
      assertNotPublishing();
      if (active ? owner !== active : !held || owner !== held)
        deny(
          "RECONCILIATION_REQUIRED",
          "Physical slot owner changed before settlement",
        );
      if (active) assertCurrentGrant(owner);
      publish(commit);
      if (active) active = null;
      else held = null;
      generation++;
    },
  });
};
