import * as fs from "node:fs";
import * as path from "node:path";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { isProcessAlive, processBirth } from "./process-identity";

export interface BrokerOwner {
  readonly pid: number;
  readonly birth: string;
  readonly nonce: string;
  readonly protocol: 2;
}

/**
 * Adapter over the shared atomic broker store. Implementations must use an
 * exclusive atomic create, bounded no-follow JSON reads and directory fsync.
 */
export interface BrokerLifetimeStore {
  durable(file: string, value: object, exclusive: true): void;
  readJson(file: string, maxBytes: number): unknown;
  syncDirectory(directory: string): void;
}

export interface BrokerLifetime {
  readonly owner: BrokerOwner;
  readonly lock: string;
  assertOwned(): void;
  release(): void;
}

type CodedError = Error & { code?: string };
type FileIdentity = Pick<fs.Stats, "dev" | "ino">;
const MAX_OWNER_BYTES = 4_096;

const failure = (code: string, message: string): CodedError =>
  Object.assign(new Error(message), { code });

const sameFile = (file: string, identity: FileIdentity): boolean => {
  try {
    const current = fs.lstatSync(file);
    return (
      current.isFile() &&
      !current.isSymbolicLink() &&
      current.dev === identity.dev &&
      current.ino === identity.ino
    );
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw cause;
  }
};

const identityOf = (file: string): fs.Stats => {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_OWNER_BYTES)
    throw failure(
      "INVALID_LOCK",
      "Broker owner marker has an invalid file type or size"
    );
  return stat;
};

const validOwner = (value: unknown): value is BrokerOwner => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const owner = value as Record<string, unknown>;
  return (
    Object.keys(owner).length === 4 &&
    Number.isSafeInteger(owner["pid"]) &&
    Number(owner["pid"]) > 0 &&
    typeof owner["birth"] === "string" &&
    owner["birth"].length <= 128 &&
    /^[a-f0-9-]{36}:\d+$/i.test(owner["birth"]) &&
    typeof owner["nonce"] === "string" &&
    /^[a-f0-9-]{36}$/i.test(owner["nonce"]) &&
    owner["protocol"] === 2
  );
};

const readFencedOwner = (
  file: string,
  store: BrokerLifetimeStore,
  expected?: FileIdentity
): { readonly owner: BrokerOwner; readonly identity: fs.Stats } => {
  const before = identityOf(file);
  if (expected && (before.dev !== expected.dev || before.ino !== expected.ino))
    throw failure("LOCK_CHANGED", "Broker owner marker changed");
  const value: unknown = store.readJson(file, MAX_OWNER_BYTES);
  const after = identityOf(file);
  if (before.dev !== after.dev || before.ino !== after.ino)
    throw failure("LOCK_CHANGED", "Broker owner marker changed while reading");
  if (!validOwner(value))
    throw failure("INVALID_LOCK", "Broker owner marker is invalid");
  return { owner: Object.freeze({ ...value }), identity: after };
};

const ensurePrivateDirectory = (directory: string): string => {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const absolute = path.resolve(directory);
  const stat = fs.lstatSync(absolute);
  if (
    !stat.isDirectory() ||
    stat.isSymbolicLink() ||
    (stat.mode & 0o077) !== 0 ||
    (process.getuid && stat.uid !== process.getuid())
  )
    throw failure(
      "UNSAFE_DIRECTORY",
      "Broker runtime directory is not private and owned"
    );
  return fs.realpathSync(absolute);
};

const exactDead = (owner: BrokerOwner): boolean => {
  const alive = isProcessAlive(owner.pid, owner.birth);
  if (alive === null)
    throw failure(
      "OWNER_STATE_UNKNOWN",
      "Cannot prove whether the previous broker process is alive"
    );
  return !alive;
};

const recoveryMarker = (directory: string, nonce: string): string =>
  path.join(directory, `broker-recovery-${nonce}.lock`);

/**
 * Claims a private local-process lock. It does not infer remote SDK settlement,
 * perform recovery, or authorize replay of work from a previous owner.
 */
export const claimBrokerLifetime = (options: {
  readonly dir: string;
  readonly store: BrokerLifetimeStore;
}): BrokerLifetime => {
  const directory = ensurePrivateDirectory(options.dir);
  const lock = path.join(directory, "broker.lock");
  const owner: BrokerOwner = Object.freeze({
    pid: process.pid,
    birth: processBirth(),
    nonce: randomUUID(),
    protocol: 2,
  });

  const createOwnerLock = (): fs.Stats => {
    options.store.durable(lock, owner, true);
    return identityOf(lock);
  };

  let lockIdentity: fs.Stats;
  try {
    lockIdentity = createOwnerLock();
  } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "EEXIST") throw cause;
    const previous = readFencedOwner(lock, options.store);
    if (!exactDead(previous.owner))
      throw failure(
        "BROKER_ALREADY_RUNNING",
        "The previous broker owner is still alive"
      );

    const assertPreviousDead = () => {
      const current = readFencedOwner(lock, options.store, previous.identity);
      if (
        !isDeepStrictEqual(current.owner, previous.owner) ||
        !exactDead(current.owner)
      )
        throw failure("LOCK_CHANGED", "Previous broker owner changed");
    };
    const recoveryOwner: BrokerOwner = Object.freeze({
      ...owner,
      nonce: randomUUID(),
    });
    const seen = new Set([previous.owner.nonce]);
    let recoveryFile = recoveryMarker(directory, previous.owner.nonce);
    let recoveryIdentity: fs.Stats;
    for (;;) {
      assertPreviousDead();
      try {
        options.store.durable(recoveryFile, recoveryOwner, true);
        recoveryIdentity = identityOf(recoveryFile);
        break;
      } catch (recoveryCause) {
        if ((recoveryCause as NodeJS.ErrnoException).code !== "EEXIST")
          throw recoveryCause;
        const current = readFencedOwner(recoveryFile, options.store);
        assertPreviousDead();
        if (!exactDead(current.owner))
          throw failure(
            "BROKER_RECOVERY_IN_PROGRESS",
            "Another broker is reclaiming its lock"
          );
        if (seen.has(current.owner.nonce))
          throw failure(
            "INVALID_LOCK",
            "Broker recovery marker chain is cyclic"
          );
        seen.add(current.owner.nonce);
        recoveryFile = recoveryMarker(directory, current.owner.nonce);
      }
    }

    const assertRecovery = () => {
      const current = readFencedOwner(
        recoveryFile,
        options.store,
        recoveryIdentity
      );
      if (!isDeepStrictEqual(current.owner, recoveryOwner))
        throw failure("LOCK_CHANGED", "Broker recovery marker changed");
    };
    let claimed = false;
    let claimFailure: { cause: unknown } | undefined;
    try {
      assertRecovery();
      assertPreviousDead();
      assertRecovery();
      if (!sameFile(lock, previous.identity))
        throw failure("LOCK_CHANGED", "Previous broker lock changed");
      fs.unlinkSync(lock);
      options.store.syncDirectory(directory);
      assertRecovery();
      try {
        lockIdentity = createOwnerLock();
      } catch (ownerCause) {
        if ((ownerCause as NodeJS.ErrnoException).code !== "EEXIST")
          throw ownerCause;
        const current = readFencedOwner(lock, options.store);
        if (!exactDead(current.owner))
          throw failure(
            "BROKER_ALREADY_RUNNING",
            "Another broker claimed the recovered lock"
          );
        throw failure(
          "BROKER_RECOVERY_IN_PROGRESS",
          "Another broker interrupted lock recovery"
        );
      }
      claimed = true;
    } catch (cause) {
      claimFailure = { cause };
    }
    try {
      assertRecovery();
      if (!sameFile(recoveryFile, recoveryIdentity))
        throw failure("LOCK_CHANGED", "Broker recovery marker changed");
      fs.unlinkSync(recoveryFile);
      options.store.syncDirectory(directory);
    } catch (recoveryCause) {
      // A marker left by a crash is superseded through the nonce chain.
      // Once the owner lock exists, that older marker cannot block a restart.
      if (!claimed) throw recoveryCause;
    }
    if (claimFailure) throw claimFailure.cause;
  }

  let released = false;
  const assertOwned = () => {
    if (released)
      throw failure("LOCK_RELEASED", "Broker ownership was released");
    if (!sameFile(lock, lockIdentity))
      throw failure("LOCK_CHANGED", "Broker owner marker changed");
    const current = readFencedOwner(lock, options.store, lockIdentity);
    if (!isDeepStrictEqual(current.owner, owner))
      throw failure("LOCK_CHANGED", "Broker owner marker changed");
  };
  assertOwned();
  return Object.freeze({
    owner,
    lock,
    assertOwned,
    release: () => {
      if (released) return;
      assertOwned();
      if (!sameFile(lock, lockIdentity))
        throw failure("LOCK_CHANGED", "Broker owner marker changed");
      fs.unlinkSync(lock);
      options.store.syncDirectory(directory);
      released = true;
    },
  });
};
