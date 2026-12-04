import assert from "node:assert/strict";
import test from "node:test";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import type { BrokerPort, JobView } from "../src/contracts";
import {
  advanceObservedCad,
  createCadObservedBuildFence,
  type CadObservedPlanner,
  type CadObservedRoot,
} from "../src/cad";
import { cadObservedChildRequestId } from "../src/cad/observed-advance";
import { createCadObservationJournal } from "../src/cad/observed-journal";

const root: CadObservedRoot = {
  clientId: "host-client",
  requestId: "root",
  buildId: "immutable-build",
  input: {
    operation: "fixture.alias",
    data: { name: "owned-alias" },
    document: { name: "Owned", creationId: "owned-id" },
  },
};

const build = createCadObservedBuildFence(root.buildId);
const planner: CadObservedPlanner = {
  currentBuildId: () => root.buildId,
  withBuild: build.withBuild,
  next: (bound, observations) => {
    const code = observations.length ? "print('final')" : "print('observe')";
    return {
      kind: observations.length ? "execute" : "observe",
      prepared: {
        request: {
          requestId: cadObservedChildRequestId(bound, observations.length),
          document: bound.input.document,
          code,
        },
        sourceHash: createHash("sha256").update(code).digest("hex"),
      },
    };
  },
};

const fixture = () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cad-observed-"));
  const jobs = new Map<string, JobView>();
  let submits = 0;
  const broker: BrokerPort = {
    submit: async (_client, request) => {
      submits += 1;
      const job: JobView = {
        id: `job-${submits}`,
        requestId: request.requestId,
        state: "succeeded",
        sourceHash: createHash("sha256").update(request.code).digest("hex"),
        result: { aliasRaw: null },
      };
      jobs.set(request.requestId, job);
      return job;
    },
    get: async (_client, requestId) => {
      const job = jobs.get(requestId);
      if (!job) throw new Error("NOT_FOUND");
      return job;
    },
    cancel: async () => {
      throw new Error("Unexpected cancel");
    },
    status: async () => {
      throw new Error("Unexpected status");
    },
    control: async () => {
      throw new Error("Unexpected control");
    },
  };
  return {
    directory,
    broker,
    jobs,
    submits: () => submits,
    journal: () => createCadObservationJournal(directory),
    cleanup: () => fs.rmSync(directory, { recursive: true }),
  };
};

test("queued stale admission is refused and failed admission releases the build fence", async () => {
  const fence = createCadObservedBuildFence(root.buildId);
  let enter!: () => void;
  let release!: () => void;
  const entered = new Promise<void>((resolve) => {
    enter = resolve;
  });
  const paused = new Promise<void>((resolve) => {
    release = resolve;
  });
  const first = fence.withBuild(root.buildId, async () => {
    enter();
    await paused;
    throw new Error("Lost submit reply");
  });
  await entered;
  const replaced = fence.replaceBuild("new-build");
  let submitted = false;
  const stale = fence.withBuild(root.buildId, async () => {
    submitted = true;
  });
  const rejected = assert.rejects(first, /Lost submit reply/);
  const staleRejected = assert.rejects(stale, /current host compiler build/);
  release();
  await rejected;
  await replaced;
  await staleRejected;
  assert.equal(submitted, false);
  assert.equal(
    await fence.withBuild("new-build", async () => "accepted"),
    "accepted"
  );
});

test("build replacement cannot cross an in-flight child admission", async () => {
  const f = fixture();
  const fence = createCadObservedBuildFence(root.buildId);
  let enter!: () => void;
  let release!: () => void;
  const entered = new Promise<void>((resolve) => {
    enter = resolve;
  });
  const paused = new Promise<void>((resolve) => {
    release = resolve;
  });
  const advancing = advanceObservedCad(
    f.journal(),
    {
      ...f.broker,
      submit: async (client, request) => {
        enter();
        await paused;
        assert.equal(fence.currentBuildId(), root.buildId);
        return f.broker.submit(client, request);
      },
    },
    {
      ...planner,
      currentBuildId: fence.currentBuildId,
      withBuild: fence.withBuild,
    },
    root
  );
  try {
    await entered;
    const replacing = fence.replaceBuild("replacement-build");
    await Promise.resolve();
    assert.equal(fence.currentBuildId(), root.buildId);
    assert.equal(f.submits(), 0);
    release();
    assert.equal((await advancing).state, "pending");
    await replacing;
    assert.equal(fence.currentBuildId(), "replacement-build");
    assert.equal(f.submits(), 1);
    await assert.rejects(
      advanceObservedCad(
        f.journal(),
        f.broker,
        {
          ...planner,
          currentBuildId: fence.currentBuildId,
          withBuild: fence.withBuild,
        },
        root
      ),
      /current host compiler build/
    );
  } finally {
    release();
    await advancing.catch(() => undefined);
    f.cleanup();
  }
});

test("explicit advances durably observe before submitting one final child", async () => {
  const f = fixture();
  try {
    assert.equal(
      (await advanceObservedCad(f.journal(), f.broker, planner, root)).state,
      "pending"
    );
    assert.equal(f.submits(), 1);
    assert.equal(
      (await advanceObservedCad(f.journal(), f.broker, planner, root)).state,
      "observed"
    );
    assert.equal(f.submits(), 1);
    assert.equal(
      (await advanceObservedCad(f.journal(), f.broker, planner, root)).state,
      "pending"
    );
    assert.equal(f.submits(), 2);
    assert.equal(
      (await advanceObservedCad(f.journal(), f.broker, planner, root)).state,
      "finished"
    );
    assert.equal(f.submits(), 2);
  } finally {
    f.cleanup();
  }
});

test("concurrent advances and lost submit replies never replay an intent", async () => {
  const f = fixture();
  try {
    const lost: BrokerPort = {
      ...f.broker,
      submit: async (client, request) => {
        await f.broker.submit(client, request);
        throw new Error("Reply lost after dispatch");
      },
    };
    const results = await Promise.all([
      advanceObservedCad(f.journal(), lost, planner, root),
      advanceObservedCad(f.journal(), lost, planner, root),
    ]);
    assert.equal(f.submits(), 1);
    assert.ok(results.every((r) => r.state === "needs_reconciliation"));
    assert.equal(
      (await advanceObservedCad(f.journal(), f.broker, planner, root)).state,
      "needs_reconciliation"
    );
    assert.equal(f.submits(), 1);
  } finally {
    f.cleanup();
  }
});

test("bound input changes and get failures cannot admit new work", async () => {
  const f = fixture();
  try {
    await advanceObservedCad(f.journal(), f.broker, planner, root);
    for (const changed of [
      { ...root, buildId: "other" },
      { ...root, input: { ...root.input, data: null } },
      {
        ...root,
        input: {
          ...root.input,
          document: { name: "Foreign", creationId: "x" },
        },
      },
    ])
      await assert.rejects(
        advanceObservedCad(f.journal(), f.broker, planner, changed),
        /another binding|current host compiler build/
      );
    f.jobs.clear();
    await assert.rejects(
      advanceObservedCad(f.journal(), f.broker, planner, root),
      /NOT_FOUND/
    );
    assert.equal(f.submits(), 1);
  } finally {
    f.cleanup();
  }
});

test("UNKNOWN observation and changed broker identity block final execution", async () => {
  const f = fixture();
  try {
    await advanceObservedCad(f.journal(), f.broker, planner, root);
    const job = f.jobs.get(cadObservedChildRequestId(root, 0));
    assert.ok(job);
    f.jobs.set(job.requestId, { ...job, state: "needs_reconciliation" });
    assert.equal(
      (await advanceObservedCad(f.journal(), f.broker, planner, root)).state,
      "needs_reconciliation"
    );
    f.jobs.set(job.requestId, { ...job, id: "foreign-job" });
    await assert.rejects(
      advanceObservedCad(f.journal(), f.broker, planner, root),
      /identity or source/
    );
    assert.equal(f.submits(), 1);
  } finally {
    f.cleanup();
  }
});

test("crash after durable intent but before submit never dispatches on restart", async () => {
  const f = fixture();
  try {
    const journal = f.journal();
    await assert.rejects(
      advanceObservedCad(
        {
          read: journal.read,
          create: async (key, value) => {
            const created = await journal.create(key, value);
            if (key.endsWith("/intent")) throw new Error("Simulated crash");
            return created;
          },
        },
        f.broker,
        planner,
        root
      ),
      /Simulated crash/
    );
    assert.equal(f.submits(), 0);
    assert.equal(
      (await advanceObservedCad(f.journal(), f.broker, planner, root)).state,
      "needs_reconciliation"
    );
    assert.equal(f.submits(), 0);
  } finally {
    f.cleanup();
  }
});

test("accepted observations and deterministic child sources cannot change", async () => {
  const f = fixture();
  try {
    await advanceObservedCad(f.journal(), f.broker, planner, root);
    await advanceObservedCad(f.journal(), f.broker, planner, root);
    const job = f.jobs.get(cadObservedChildRequestId(root, 0));
    assert.ok(job);
    f.jobs.set(job.requestId, { ...job, result: { aliasRaw: "changed" } });
    await assert.rejects(
      advanceObservedCad(f.journal(), f.broker, planner, root),
      /Accepted observation differs/
    );
    f.jobs.set(job.requestId, job);
    const changed: CadObservedPlanner = {
      currentBuildId: planner.currentBuildId,
      withBuild: planner.withBuild,
      next: (bound, observations) => {
        const step = planner.next(bound, observations);
        return {
          ...step,
          prepared: { ...step.prepared, sourceHash: "different" },
        };
      },
    };
    await assert.rejects(
      advanceObservedCad(f.journal(), f.broker, changed, root),
      /source hash/
    );
    assert.equal(f.submits(), 1);
  } finally {
    f.cleanup();
  }
});

test("a mismatched prepared hash is refused before any SDK child submission", async () => {
  const f = fixture();
  try {
    const changed: CadObservedPlanner = {
      currentBuildId: planner.currentBuildId,
      withBuild: planner.withBuild,
      next: (bound, observations) => {
        const step = planner.next(bound, observations);
        return {
          ...step,
          prepared: { ...step.prepared, sourceHash: "invalid" },
        };
      },
    };
    await assert.rejects(
      advanceObservedCad(f.journal(), f.broker, changed, root),
      /source hash/
    );
    assert.equal(f.submits(), 0);
  } finally {
    f.cleanup();
  }
});

test("bounded child identities preserve maximum-length roots and client isolation", async () => {
  const f = fixture();
  try {
    const longRoot = { ...root, requestId: "x".repeat(256) };
    const childId = cadObservedChildRequestId(longRoot, 0);
    assert.ok(childId.length <= 256);
    assert.notEqual(
      childId,
      cadObservedChildRequestId({ ...longRoot, clientId: "other-host" }, 0)
    );
    assert.notEqual(childId, cadObservedChildRequestId(longRoot, 1));
    assert.equal(
      (await advanceObservedCad(f.journal(), f.broker, planner, longRoot))
        .state,
      "pending"
    );
    assert.ok(f.jobs.has(childId));
    await assert.rejects(
      advanceObservedCad(f.journal(), f.broker, planner, {
        ...root,
        requestId: "x".repeat(257),
      }),
      /requires host client/
    );
    assert.equal(f.submits(), 1);
  } finally {
    f.cleanup();
  }
});

test("a changed host build during intent persistence cannot dispatch or replay", async () => {
  const f = fixture();
  try {
    let currentBuild = root.buildId;
    const boundPlanner: CadObservedPlanner = {
      ...planner,
      currentBuildId: () => currentBuild,
    };
    const journal = f.journal();
    await assert.rejects(
      advanceObservedCad(
        {
          read: journal.read,
          create: async (key, value) => {
            const created = await journal.create(key, value);
            if (key.endsWith("/intent")) currentBuild = "changed-build";
            return created;
          },
        },
        f.broker,
        boundPlanner,
        root
      ),
      /current host compiler build/
    );
    assert.equal(f.submits(), 0);
    currentBuild = root.buildId;
    assert.equal(
      (await advanceObservedCad(f.journal(), f.broker, boundPlanner, root))
        .state,
      "needs_reconciliation"
    );
    assert.equal(f.submits(), 0);
  } finally {
    f.cleanup();
  }
});

test("planner-held request mutation during journal I/O cannot change admitted bytes", async () => {
  const f = fixture();
  try {
    const original = planner.next(root, []);
    const held = {
      ...original,
      prepared: {
        ...original.prepared,
        request: {
          ...original.prepared.request,
          document: { ...root.input.document },
        },
      },
    };
    const journal = f.journal();
    const mutatingJournal = {
      ...journal,
      read: async (key: string) => {
        if (key.endsWith("/intent")) {
          held.prepared.request.code = "print('foreign')";
          held.prepared.request.document.creationId = "foreign-id";
          held.prepared.request.resultMode = "none";
        }
        return journal.read(key);
      },
    };
    const guardedBroker: BrokerPort = {
      ...f.broker,
      submit: async (client, request) => {
        assert.equal(request.code, original.prepared.request.code);
        assert.deepEqual(request.document, root.input.document);
        assert.equal(request.resultMode, original.prepared.request.resultMode);
        assert.ok(Object.isFrozen(request));
        assert.ok(Object.isFrozen(request.document));
        return f.broker.submit(client, request);
      },
    };
    await advanceObservedCad(
      mutatingJournal,
      guardedBroker,
      {
        currentBuildId: planner.currentBuildId,
        withBuild: planner.withBuild,
        next: (bound, observations) => {
          assert.ok(Object.isFrozen(bound.input.document));
          assert.ok(Object.isFrozen(observations));
          return held;
        },
      },
      root
    );
    assert.equal(f.submits(), 1);
  } finally {
    f.cleanup();
  }
});

test("a fresh host process sees an interrupted intent without resubmitting", async () => {
  const f = fixture();
  try {
    const journal = f.journal();
    await assert.rejects(
      advanceObservedCad(
        {
          read: journal.read,
          create: async (key, value) => {
            const created = await journal.create(key, value);
            if (key.endsWith("/intent")) throw new Error("Host exited");
            return created;
          },
        },
        f.broker,
        planner,
        root
      )
    );
    const child = spawnSync(
      process.execPath,
      [
        "-e",
        `
const { advanceObservedCad, cadObservedChildRequestId } = require('./.test-build/src/cad/observed-advance');
const { createCadObservationJournal } = require('./.test-build/src/cad/observed-journal');
const { createCadObservedBuildFence } = require('./.test-build/src/cad/observed-build');
const { createHash } = require('node:crypto');
const root = JSON.parse(process.argv[2]);
const planner = {
  withBuild: createCadObservedBuildFence(root.buildId).withBuild,
  currentBuildId: () => root.buildId,
  next: (bound) => ({
    kind: 'observe',
    prepared: {
      request: {
        requestId: cadObservedChildRequestId(bound, 0),
        document: bound.input.document,
        code: "print('observe')"
      },
      sourceHash: createHash('sha256').update("print('observe')").digest('hex')
    }
  })
};
const broker = {
  submit: async () => { process.exit(3); },
  get: async () => { process.exit(4); }
};
advanceObservedCad(createCadObservationJournal(process.argv[1]), broker, planner, root)
  .then(value => {
    if (value.state !== 'needs_reconciliation') process.exitCode = 2;
    process.stdout.write(JSON.stringify(value));
  })
  .catch(error => { console.error(error); process.exitCode = 1; });
`,
        f.directory,
        JSON.stringify(root),
      ],
      { encoding: "utf8" }
    );
    assert.equal(child.status, 0, child.stderr);
    assert.deepEqual(JSON.parse(child.stdout), {
      state: "needs_reconciliation",
      requestId: cadObservedChildRequestId(root, 0),
      sourceHash: createHash("sha256").update("print('observe')").digest("hex"),
    });
    assert.equal(f.submits(), 0);
  } finally {
    f.cleanup();
  }
});
