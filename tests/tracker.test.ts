import { deepEqual, equal } from "node:assert/strict";
import { test } from "node:test";
import type {
  OpenCodeEvent,
  SessionInfo,
  SessionMessageInfo,
} from "@opencode/client";
import { Tracker } from "../src/tracker.ts";

function event(
  type: string,
  created: number,
  data: Record<string, unknown>,
): OpenCodeEvent {
  return { type, created, data } as OpenCodeEvent;
}

function setup() {
  const tracker = new Tracker();
  const send = (type: string, created: number, data: Record<string, unknown>) =>
    tracker.event(event(type, created, data));
  const create = (sessionID: string, created: number, parentID?: string) =>
    send("session.created", created, {
      sessionID,
      parentID,
      title: `Task ${sessionID}`,
      location: { directory: "C:\\work\\project" },
    });
  const job = (
    childSessionID: string,
    started: number,
    status: string,
    description: string,
    completed?: number,
  ) =>
    send("experimental.job.updated", completed ?? started, {
      info: {
        id: childSessionID,
        kind: "subagent",
        sessionID: "root",
        childSessionID,
        status,
        time: { started, completed },
        description,
        agent: "programmer",
      },
    });
  return {
    tracker,
    send,
    create,
    job,
    roots: (now = 100, connected = true) =>
      tracker.snapshot(connected, now).roots,
  };
}

test("shutdown leaves the current turn unresolved until restart", () => {
  const { send, roots } = setup();
  send("session.execution.started", 10, { sessionID: "root" });
  send("session.execution.interrupted", 20, {
    sessionID: "root",
    reason: "shutdown",
  });
  equal(roots()[0].status, "unknown");
  equal(roots()[0].end, undefined);
});

test("startup activity does not suppress an assignment from the job snapshot", () => {
  const { send, roots, tracker } = setup();
  const checkpoint = tracker.checkpoint();
  send("session.tool.input.started", 20, {
    sessionID: "child",
    name: "read",
    id: "1",
    assistantMessageID: "msg",
  });
  tracker.reconcile(
    {
      sessions: [],
      active: new Set(["child"]),
      jobs: [
        {
          kind: "subagent",
          id: "child",
          childSessionID: "child",
          sessionID: "root",
          agent: "reviewer",
          description: "Verify tests",
          time: { started: 10 },
          status: "running",
        },
      ],
    },
    checkpoint,
    21,
  );
  equal(roots()[0].children[0].task, "Verify tests");
  equal(roots()[0].children[0].activity, "Reading files");
});

test("a successful idle turn is not proof that a missing held job succeeded", () => {
  const { job, send, tracker, roots } = setup();
  job("child", 10, "running", "Verify tests");
  send("session.execution.succeeded", 15, { sessionID: "child" });
  send("session.execution.succeeded", 18, { sessionID: "root" });
  tracker.reconcile(
    {
      active: new Set(),
      sessions: [info("child", { busy: 10, idle: 15 }, "succeeded", "root")],
      jobs: [],
    },
    tracker.checkpoint(),
    30,
  );
  equal(roots()[0].children[0].status, "unknown");
  equal(roots()[0].status, "delegating");
  tracker.reconcile(
    {
      active: new Set(),
      sessions: [],
      jobs: [
        {
          kind: "subagent",
          id: "child",
          childSessionID: "child",
          sessionID: "root",
          agent: "reviewer",
          description: "Verify tests",
          time: { started: 10, completed: 40 },
          status: "cancelled",
        },
      ],
    },
    tracker.checkpoint(),
    50,
  );
  equal(roots()[0].children[0].status, "interrupted");
  equal(roots()[0].end, 40);
});

test("shows only observed work and sorts children by dispatch, retaining the latest assignment on resume", () => {
  const { send, create, job, roots } = setup();
  create("root", 1);
  create("idle", 1);
  create("first", 2, "root");
  create("second", 3, "root");
  job("second", 20, "running", "Second assignment");
  job("first", 10, "running", "First assignment");
  send("session.execution.started", 22, { sessionID: "other" });
  create("other", 4);
  job("first", 10, "completed", "First assignment", 25);
  job("first", 30, "running", "New assignment");
  job("first", 10, "completed", "Old assignment", 31);
  const visible = roots();
  deepEqual(
    visible.map(({ id }) => id),
    ["root", "other"],
  );
  const [root] = visible;
  equal(root.name, "project");
  equal(root.task, "Task root");
  equal(root.status, "delegating");
  deepEqual(
    root.children.map((row) => [row.id, row.name, row.task, row.start]),
    [
      ["first", "programmer", "New assignment", 30],
      ["second", "programmer", "Second assignment", 20],
    ],
  );
});

test("tracks observable activity separately without surfacing tool input, answer or permission content", () => {
  const { send, create, job, roots } = setup();
  create("root", 1);
  create("child", 2, "root");
  job("child", 5, "running", "Fix the solver");
  const call = { sessionID: "child", id: "tool", assistantMessageID: "msg" };
  send("session.tool.input.started", 9, { ...call, name: "edit" });
  send("session.tool.called", 10, {
    ...call,
    input: { filePath: "C:\\private\\solver.py", content: "hidden" },
  });
  const child = () => roots()[0].children[0];
  equal(child().task, "Fix the solver");
  equal(child().activity, "Editing solver.py");
  send("permission.asked", 12, {
    sessionID: "child",
    id: "permit",
    message: "hidden",
  });
  send("form.created", 13, {
    form: { sessionID: "child", id: "question", title: "hidden" },
  });
  equal(child().status, "input");
  equal(child().activity, "Waiting for answer and permission");
  send("form.replied", 14, {
    sessionID: "child",
    id: "question",
    answer: "hidden",
  });
  equal(child().activity, "Waiting for permission");
  send("permission.replied", 15, {
    sessionID: "child",
    requestID: "permit",
    reply: "once",
  });
  equal(child().activity, "Editing solver.py");
  send("session.tool.success", 16, call);
  send("session.status", 17, {
    sessionID: "child",
    status: { type: "retry", attempt: 2, message: "hidden" },
  });
  equal(child().status, "retrying");
  send("session.status", 18, { sessionID: "child", status: { type: "busy" } });
  equal(child().status, "working");
  send("session.step.started", 18, { sessionID: "child", agent: "programmer" });
  send("session.compaction.started", 19, { sessionID: "child" });
  equal(child().status, "compacting");
  send("session.compaction.ended", 20, { sessionID: "child" });
  equal(child().status, "working");
});

test("defers parent completion through active grandchildren and starts retention when they settle", () => {
  const { tracker, send, create, job, roots } = setup();
  create("root", 1);
  create("child", 2, "root");
  create("grandchild", 3, "child");
  send("session.execution.started", 5, { sessionID: "root" });
  job("child", 7, "running", "Working");
  send("session.execution.started", 9, { sessionID: "grandchild" });
  send("session.execution.succeeded", 10, { sessionID: "root" });
  job("child", 7, "completed", "Working", 11);
  equal(roots(12)[0].children[0].status, "delegating");
  equal(roots(500_000, false)[0].status, "unknown");
  equal(roots(500_000, false)[0].end, undefined);
  send("session.execution.succeeded", 500_010, { sessionID: "grandchild" });
  equal(roots(500_011, false)[0].end, undefined);
  equal(roots(500_012)[0].status, "finished");
  equal(roots(500_012)[0].end, 500_010);
  equal(roots(515_009)[0].children.length, 1);
  equal(roots(515_010)[0].children.length, 0);
  equal(roots(620_010).length, 0);
  equal(tracker.snapshot(true, 620_011).roots.length, 0);
});

test("retains failure and interruption separately and never mistakes idle for success", () => {
  const { send, create, roots } = setup();
  create("root", 1);
  create("failed", 2, "root");
  create("interrupted", 3, "root");
  send("session.execution.started", 10, { sessionID: "root" });
  send("session.idle", 20, { sessionID: "root" });
  equal(roots(20)[0].status, "unknown");
  send("session.execution.failed", 21, {
    sessionID: "failed",
    error: { message: "hidden" },
  });
  send("session.execution.interrupted", 22, {
    sessionID: "interrupted",
    reason: "user",
  });
  send("session.execution.succeeded", 23, { sessionID: "root" });
  const [root] = roots(500_000);
  equal(root.status, "finished");
  deepEqual(
    root.children.map(({ status, activity }) => [status, activity]),
    [
      ["failed", "Failed"],
      ["interrupted", "Interrupted"],
    ],
  );
  send("session.execution.started", 500_001, { sessionID: "failed" });
  equal(roots(500_002)[0].status, "delegating");
  equal(roots(500_002)[0].children[0].start, 500_001);
});

function info(
  id: string,
  time: Partial<SessionInfo["time"]>,
  outcome?: SessionInfo["outcome"],
  parentID?: string,
) {
  return {
    id,
    title: `Task ${id}`,
    parentID,
    agent: "researcher",
    projectID: "project-id",
    location: { directory: "C:\\work\\worktree" },
    outcome,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 100, ...time },
  } satisfies SessionInfo;
}

test("reconciles active sessions across projects, bounded message evidence and pending request IDs", () => {
  const { tracker, roots } = setup();
  const runningTool = {
    id: "assistant",
    type: "assistant",
    time: { created: 50 },
    agent: "programmer",
    model: { id: "model", providerID: "test" },
    content: [
      {
        type: "tool",
        id: "edit",
        name: "patch",
        time: { created: 55 },
        state: {
          status: "running",
          metadata: {},
          input: { patchText: "*** Update File: src/solver.py\nsecret" },
        },
      },
    ],
  } satisfies SessionMessageInfo;
  tracker.reconcile(
    {
      active: new Set(["root-a", "root-b"]),
      sessions: [
        info("root-a", { busy: 50, idle: 30 }, "succeeded"),
        { ...info("root-b", { busy: 70 }), projectID: "second-id" },
      ],
      pending: new Map([["root-b", { permissions: ["permit"] }]]),
      messages: new Map([["root-a", runningTool]]),
      projects: new Map([
        ["project-id", "C:\\work\\canonical"],
        ["second-id", "D:\\folder\\second"],
      ]),
    },
    tracker.checkpoint(),
    100,
  );
  deepEqual(
    roots().map(({ name, status, start, activity }) => [
      name,
      status,
      start,
      activity,
    ]),
    [
      ["canonical", "working", 50, "Editing solver.py"],
      ["second", "input", 70, "Waiting for permission"],
    ],
  );
});

test("live events win over a stale in-flight snapshot and an absent active entry is not an outcome", () => {
  const { tracker, create, send, roots } = setup();
  create("root", 1);
  send("session.execution.started", 50, { sessionID: "root" });
  const checkpoint = tracker.checkpoint();
  send("session.execution.interrupted", 60, { sessionID: "root" });
  tracker.reconcile(
    {
      active: new Set(["root"]),
      sessions: [info("root", { busy: 50 })],
    },
    checkpoint,
    80,
  );
  equal(roots()[0].status, "interrupted");
  tracker.reconcile(
    {
      active: new Set(["root"]),
      sessions: [info("root", { busy: 50 })],
    },
    tracker.checkpoint(),
    90,
  );
  equal(roots()[0].status, "interrupted");
  send("session.execution.started", 90, { sessionID: "root" });
  tracker.reconcile(
    {
      active: new Set(),
      sessions: [info("root", { busy: 90, idle: 60 }, "interrupted")],
    },
    tracker.checkpoint(),
    100,
  );
  equal(roots()[0].status, "unknown");
  equal(roots()[0].end, undefined);
  tracker.reconcile(
    {
      active: new Set(),
      sessions: [info("root", { busy: 90, idle: 110 }, "failed")],
    },
    tracker.checkpoint(),
    120,
  );
  equal(roots(120)[0].status, "failed");
  equal(roots(120)[0].end, 110);
});

test("resync ends a disappeared job only on persisted outcome and preserves its assigned task", () => {
  const { tracker, create, send, job, roots } = setup();
  create("root", 1);
  create("child", 2, "root");
  send("session.execution.started", 8, { sessionID: "root" });
  job("child", 10, "running", "Assigned task");
  send("session.execution.succeeded", 20, { sessionID: "root" });
  tracker.reconcile(
    {
      active: new Set(),
      jobs: [],
      sessions: [
        info("root", { busy: 8, idle: 20 }, "succeeded"),
        info("child", { busy: 10 }, undefined, "root"),
      ],
    },
    tracker.checkpoint(),
    100,
  );
  equal(roots()[0].status, "delegating");
  equal(roots()[0].children[0].task, "Assigned task");
  tracker.reconcile(
    {
      active: new Set(),
      jobs: [],
      sessions: [
        info("root", { busy: 8, idle: 20 }, "succeeded"),
        info("child", { busy: 10, idle: 40 }, "interrupted", "root"),
      ],
    },
    tracker.checkpoint(),
    100,
  );
  equal(roots()[0].status, "finished");
  equal(roots()[0].end, 40);
  equal(roots()[0].children[0].status, "interrupted");
});
test("model follows the worker at startup and during model changes", () => {
  const { tracker, roots, send, job } = setup();
  job("child", 10, "running", "Verify tests");
  const worker = () => roots()[0].children[0];
  equal(worker().model, undefined);
  const sample = {
    active: new Set(["child"]),
    sessions: [
      {
        ...info("child", { busy: 10 }, undefined, "root"),
        model: { providerID: "openai", id: "gpt-6-luna", variant: "xhigh" },
      },
    ],
  };
  tracker.reconcile(sample, tracker.checkpoint(), 11);
  equal(worker().model, "gpt-6-luna · xhigh");
  const checkpoint = tracker.checkpoint();
  send("session.model.selected", 12, {
    sessionID: "child",
    model: { providerID: "test", id: "alternate" },
  });
  tracker.reconcile(sample, checkpoint, 13);
  equal(worker().model, "alternate");
  send("session.step.started", 14, {
    sessionID: "child",
    model: { providerID: "test", id: "actual", variant: "medium" },
  });
  equal(worker().model, "actual · medium");
});
