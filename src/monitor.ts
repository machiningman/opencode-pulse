import { setTimeout as delay } from "node:timers/promises";
import {
  OpenCode,
  type OpenCodeClient,
  type SessionInfo,
  type SessionMessageInfo,
} from "@opencode/client";
import { Service } from "@opencode/client/service";
import { Tracker, type Pending, type Sample } from "./tracker.ts";
import type { Snapshot } from "./types.ts";

const types = [
  "project.updated",
  "session.created",
  "session.moved",
  "session.renamed",
  "session.deleted",
  "session.agent.selected",
  "session.model.selected",
  "session.execution.started",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.interrupted",
  "session.status",
  "session.idle",
  "session.step.started",
  "session.step.ended",
  "session.step.failed",
  "session.reasoning.started",
  "session.text.started",
  "session.tool.input.started",
  "session.tool.called",
  "session.tool.success",
  "session.tool.failed",
  "session.shell.started",
  "session.shell.ended",
  "session.retry.scheduled",
  "session.compaction.started",
  "session.compaction.ended",
  "session.compaction.failed",
  "experimental.job.updated",
  "permission.asked",
  "permission.replied",
  "form.created",
  "form.replied",
  "form.cancelled",
] as const;

const pollInterval = 12_000;
const requestDeadline = 5_000;
const quietDeadline = 60_000;
const parallelism = 8;

async function optional<T>(request: Promise<T>): Promise<T | undefined> {
  try {
    return await request;
  } catch {
    return undefined;
  }
}

async function each<T>(items: readonly T[], work: (item: T) => Promise<void>) {
  let index = 0;
  await Promise.all(
    Array.from({ length: Math.min(parallelism, items.length) }, async () => {
      while (index < items.length) await work(items[index++]);
    }),
  );
}

function options(signal: AbortSignal) {
  return {
    signal: AbortSignal.any([signal, AbortSignal.timeout(requestDeadline)]),
  };
}

async function sample(
  client: OpenCodeClient,
  watched: string[],
  signal: AbortSignal,
  includeProjects: boolean,
  pendingJobs: ReturnType<Tracker["pendingJobs"]>,
): Promise<Sample> {
  const [activeData, jobs, projects] = await Promise.all([
    client.session.active(options(signal)),
    optional(
      client.experimental.job.list(
        { kind: "subagent", status: "running" },
        options(signal),
      ),
    ),
    includeProjects
      ? optional(client.project.list(undefined, options(signal)))
      : undefined,
  ]);
  const active = new Set(Object.keys(activeData));
  if (jobs) {
    // Recover only the known dispatches missing from the running set. A worker can
    // be held across idle turns; the stored turn result cannot establish job success.
    const missing = pendingJobs.filter(
      (p) => !jobs.some((j) => j.id === p.id && j.time.started === p.start),
    );
    await each(
      [...new Set(missing.map((p) => p.parent))],
      async (sessionID) => {
        const retained = await optional(
          client.experimental.job.list(
            { kind: "subagent", sessionID },
            options(signal),
          ),
        );
        for (const job of retained ?? []) {
          if (
            job.status !== "running" &&
            missing.some((p) => p.id === job.id && p.start === job.time.started)
          )
            jobs.push(job);
        }
      },
    );
  }
  const jobSessions = (jobs ?? []).flatMap((job) =>
    job.kind === "subagent" ? [job.sessionID, job.childSessionID] : [],
  );
  const sessions = new Map<string, SessionInfo>();
  const attempted = new Set<string>();
  let batch = [...new Set([...active, ...jobSessions, ...watched])];
  // Follow only ancestors of sessions with relevant work. Never scan the session catalog.
  while (batch.length && !signal.aborted) {
    const parents = new Set<string>();
    await each(batch, async (sessionID) => {
      if (attempted.has(sessionID) || signal.aborted) return;
      attempted.add(sessionID);
      const info = await optional(
        client.session.get({ sessionID }, options(signal)),
      );
      if (!info) return;
      sessions.set(sessionID, info);
      if (info.parentID) parents.add(info.parentID);
    });
    batch = [...parents].filter((id) => !attempted.has(id));
  }
  const pending = new Map<string, Pending>();
  const messages = new Map<string, SessionMessageInfo | undefined>();
  const lookup = new Set([
    ...active,
    ...jobSessions,
    ...watched,
    ...sessions.keys(),
  ]);
  await each([...lookup], async (sessionID) => {
    if (signal.aborted) return;
    const input = { sessionID };
    const [forms, permissions, latest] = await Promise.all([
      optional(client.session.form.list(input, options(signal))),
      optional(client.permission.list(input, options(signal))),
      active.has(sessionID)
        ? optional(
            client.message.list(
              { ...input, limit: 1, order: "desc" },
              options(signal),
            ),
          )
        : undefined,
    ]);
    pending.set(sessionID, {
      forms: forms?.map(({ id }) => id),
      permissions: permissions?.map(({ id }) => id),
    });
    if (latest) messages.set(sessionID, latest.data[0]);
  });
  return {
    active,
    sessions: [...sessions.values()],
    jobs,
    pending,
    messages,
    projects:
      projects && new Map(projects.map(({ id, canonical }) => [id, canonical])),
  };
}

/** Observe the local service without starting it, writing to it, or exposing connection details. */
export function monitor(emit: (value: Snapshot) => void): () => void {
  const lifetime = new AbortController();
  const tracker = new Tracker();
  let connected = false;
  let last = "";
  let emission: ReturnType<typeof setTimeout> | undefined;

  function publish() {
    if (lifetime.signal.aborted) return;
    const next = tracker.snapshot(connected, Date.now());
    const key = JSON.stringify(next);
    if (key !== last) {
      last = key;
      emit(next);
    }
  }

  function changed() {
    if (lifetime.signal.aborted) return;
    emission ??= setTimeout(() => {
      emission = undefined;
      publish();
    }, 50);
  }

  async function observe() {
    let retry = 750;
    while (!lifetime.signal.aborted) {
      const connection = new AbortController();
      const signal = AbortSignal.any([lifetime.signal, connection.signal]);
      let poll: ReturnType<typeof setTimeout> | undefined;
      let watchdog: ReturnType<typeof setInterval> | undefined;
      try {
        const endpoint = await Service.discover();
        if (signal.aborted) return;
        if (endpoint) {
          const client = OpenCode.make({
            baseUrl: endpoint.url,
            headers: Service.headers(endpoint),
          });
          let lastActivity = performance.now();
          let pollAt = Infinity;
          let ready = false;
          let inFlight = false;
          let rerun = false;
          let initial = true;

          function schedule(ms: number) {
            if (!ready || signal.aborted) return;
            if (inFlight) {
              rerun = true;
              return;
            }
            const at = performance.now() + ms;
            if (at >= pollAt) return;
            if (poll) clearTimeout(poll);
            pollAt = at;
            poll = setTimeout(() => {
              poll = undefined;
              pollAt = Infinity;
              void reconcile();
            }, ms);
          }

          async function reconcile() {
            if (signal.aborted) return;
            inFlight = true;
            const checkpoint = tracker.checkpoint();
            try {
              const state = await sample(
                client,
                tracker.watched(Date.now()),
                signal,
                initial,
                tracker.pendingJobs(),
              );
              if (signal.aborted) return;
              tracker.reconcile(state, checkpoint, Date.now());
              initial = false;
              connected = true;
              retry = 750;
              changed();
            } catch {
              // Do not infer completion from failed reads or report raw SDK errors.
              connection.abort();
            } finally {
              inFlight = false;
              const next = rerun ? 100 : pollInterval;
              rerun = false;
              schedule(next);
            }
          }

          watchdog = setInterval(() => {
            if (performance.now() - lastActivity > quietDeadline)
              connection.abort();
          }, 5_000);
          for await (const event of client.event.subscribe({
            types,
            signal,
            onActivity: () => {
              lastActivity = performance.now();
            },
          })) {
            if (signal.aborted) break;
            if (event.type === "server.connected") {
              if (!ready) {
                tracker.resetObservations();
                ready = true;
                schedule(0);
              }
            } else {
              tracker.event(event);
              if (
                event.type === "session.execution.started" ||
                event.type === "form.created" ||
                event.type === "permission.asked" ||
                event.type === "experimental.job.updated" ||
                event.type === "session.moved"
              )
                schedule(150);
              changed();
            }
          }
        }
      } catch {
        // Discover/open/read failures take the same read-only retry path.
      } finally {
        connection.abort();
        if (poll) clearTimeout(poll);
        if (watchdog) clearInterval(watchdog);
        connected = false;
        changed();
      }
      if (lifetime.signal.aborted) return;
      await optional(delay(retry, undefined, { signal: lifetime.signal }));
      retry = Math.min(retry * 2, 12_000);
    }
  }

  changed();
  const expiry = setInterval(publish, 1_000);
  void observe();
  return () => {
    lifetime.abort();
    clearInterval(expiry);
    if (emission) clearTimeout(emission);
  };
}
