import { win32 } from "node:path";
import type {
  JobInfo,
  JobShell,
  JobSubagent,
  OpenCodeEvent,
  SessionInfo,
  SessionMessageInfo,
} from "@opencode/client";
import type { Row, Snapshot, Status } from "./types.ts";

type Outcome = "finished" | "failed" | "interrupted";
type RequestKind = "forms" | "permissions";
export type Pending = Partial<
  Record<RequestKind, readonly string[] | undefined>
>;
type Tool = { name: string; activity: string };
type Assignment = Pick<
  JobSubagent,
  "id" | "agent" | "description" | "status"
> & { start: number; listed: boolean };
type Shell = {
  shellID: string;
  start: number;
  durableStart?: number;
  status: JobShell["status"] | "missing";
  revision: number;
  observed: boolean;
  lastRunning: number;
  end?: number;
  recheckAt?: number;
  unresolved?: boolean;
};
interface Session {
  id: string;
  parent?: string;
  directory?: string;
  project?: string;
  title?: string;
  agent?: string;
  model?: SessionInfo["model"];
  created: number;
  seen: boolean;
  start?: number;
  turnStarted?: number;
  viewed?: number;
  archived?: boolean;
  outcome?: { status: Outcome; at: number };
  publishedEnd?: number;
  phase: "idle" | "working" | "retrying" | "compacting";
  activity: string;
  tools: Map<string, Tool>;
  pending: Record<RequestKind, Set<string>>;
  assignment?: Assignment;
  shells: Map<string, Shell>;
  jobRevision?: number;
  firstDispatch?: number;
  changed: number;
  sequence?: number;
}

export interface Sample {
  active: ReadonlySet<string>;
  sessions: readonly SessionInfo[];
  jobs?: readonly JobInfo[];
  shellJobs?: readonly JobShell[];
  deliveries?: Map<string, { jobID: string; shellID: string; at: number }[]>;
  pending?: ReadonlyMap<string, Pending>;
  messages?: ReadonlyMap<string, SessionMessageInfo | undefined>;
  projects?: ReadonlyMap<string, string>;
}

const outcomeFor = {
  succeeded: "finished",
  failed: "failed",
  interrupted: "interrupted",
} as const;
const toolKey = (message: string, id: string) => `${message}/${id}`;
// Terminal updates precede the result notification and possible automatic resume.
const shellQuietPeriod = 1_500;
const shellGeneration = (owner: string, id: string, start: number) =>
  JSON.stringify([owner, id, start]);
const shellOutstanding = (shell: Shell): boolean =>
  shell.observed &&
  (shell.status === "running" ||
    shell.unresolved === true ||
    shell.recheckAt !== undefined);
const label = (text: string | undefined) =>
  text
    ?.trim()
    .replace(/[\x00-\x1f\x7f]+/g, " ")
    .slice(0, 240);
const fileName = (path: unknown) =>
  typeof path === "string" ? label(win32.basename(path)) : undefined;
const terminalActivity = {
  finished: "Finished",
  failed: "Failed",
  interrupted: "Interrupted",
};

function toolActivity(
  name: string,
  input: Record<string, unknown> = {},
): string {
  const file = fileName(
    input.filePath ?? input.file_path ?? input.path ?? input.filename,
  );
  switch (name) {
    case "patch":
    case "apply_patch": {
      const patch = input.patchText ?? input.patch ?? input.text;
      const match =
        typeof patch === "string"
          ? /^\*\*\* (?:Update|Add|Delete) File: ([^\r\n]+)/m.exec(
              patch.slice(0, 8192),
            )
          : null;
      const target = file ?? fileName(match?.[1]);
      return target ? `Editing ${target}` : "Editing files";
    }
    case "edit":
    case "multiedit":
      return file ? `Editing ${file}` : "Editing files";
    case "write":
      return file ? `Writing ${file}` : "Writing files";
    case "read":
      return file ? `Reading ${file}` : "Reading files";
    case "glob":
    case "grep":
    case "search":
      return "Searching files";
    case "bash":
    case "shell":
    case "powershell":
      return "Running command";
    case "task":
    case "dispatch":
      return "Dispatching agents";
    case "question":
    case "form":
      return "Preparing a question";
    default:
      return label(name) ? `Using ${label(name)}` : "Running tool";
  }
}

export class Tracker {
  private sessions = new Map<string, Session>();
  private revision = 0;
  private deleted = new Map<string, number>();
  private projects = new Map<string, string>();

  checkpoint(): number {
    return this.revision;
  }

  pendingJobs() {
    return [...this.sessions.values()].flatMap((node) =>
      node.assignment?.status === "running" && node.parent
        ? [
            {
              parent: node.parent,
              id: node.assignment.id,
              start: node.assignment.start,
            },
          ]
        : [],
    );
  }

  watched(now: number): string[] {
    return [...this.sessions.values()]
      .filter(
        (node) =>
          [...node.shells.values()].some(shellOutstanding) ||
          (node.seen &&
            (!node.outcome ||
              now - node.outcome.at < (node.parent ? 15_000 : 120_000))),
      )
      .map((node) => node.id);
  }

  missingShellOwners(list: readonly JobShell[]) {
    const owners = new Set<string>();
    for (const node of this.sessions.values()) {
      for (const [id, shell] of node.shells) {
        if (
          (shell.status === "running" || shell.unresolved) &&
          !list.some(
            (j) =>
              j.sessionID === node.id &&
              j.id === id &&
              j.shellID === shell.shellID,
          )
        )
          owners.add(node.id);
      }
    }
    return owners;
  }

  nextShellCheck(now: number): number {
    let next = Infinity;
    for (const node of this.sessions.values())
      for (const shell of node.shells.values())
        if (shell.recheckAt !== undefined && shell.recheckAt > now)
          next = Math.min(next, shell.recheckAt - now);
    return next;
  }

  resetObservations() {
    for (const node of this.sessions.values()) {
      if (!node.outcome) this.clearActivity(node);
    }
  }

  completedRoots() {
    return [...this.sessions.values()]
      .filter((node) => !node.parent && node.outcome?.status === "finished")
      .map((node) => node.id);
  }

  private node(id: string, at: number): Session {
    let node = this.sessions.get(id);
    if (!node) {
      node = {
        id,
        created: at,
        seen: false,
        phase: "idle",
        activity: "",
        tools: new Map(),
        pending: { forms: new Set(), permissions: new Set() },
        shells: new Map(),
        changed: 0,
      };
      this.sessions.set(id, node);
    }
    return node;
  }

  private begin(node: Session, at: number, force = false) {
    if (force || !node.seen || node.outcome) {
      node.start = at;
      node.outcome = undefined;
      node.publishedEnd = undefined;
      this.clearActivity(node);
    }
    node.seen = true;
    if (node.phase === "idle") node.phase = "working";
  }

  private clearActivity(node: Session, clearPending = true) {
    node.phase = "idle";
    node.activity = "";
    node.tools.clear();
    if (clearPending) {
      node.pending.forms.clear();
      node.pending.permissions.clear();
    }
  }

  private finish(node: Session, status: Outcome, at: number) {
    node.start ??= at;
    node.seen = true;
    node.outcome = { status, at };
    this.clearActivity(node);
  }

  private shell(
    job: JobShell,
    at: number,
    revision?: number,
    checkpoint = Infinity,
  ) {
    if (job.persistent === true || this.deleted.has(job.sessionID)) return;
    const node = this.node(job.sessionID, job.time.started);
    const prior = node.shells.get(job.id);
    if (prior && prior.start > job.time.started) return;
    const current = prior?.start === job.time.started ? prior : undefined;
    if (
      current &&
      current.status !== "running" &&
      current.status !== "missing"
    ) {
      // The live stream includes some terminal-only foreground shells. Keep a
      // tombstone, but only a background listing or running update confirms one
      // of these was backgrounded.
      if (
        !current.observed &&
        (revision === undefined || job.status === "running")
      ) {
        current.observed = true;
        current.revision = revision ?? current.revision;
        current.recheckAt = Math.max(at, current.end ?? at) + shellQuietPeriod;
      }
      return;
    }
    if ((prior?.revision ?? 0) > checkpoint) return;
    const observed =
      job.status === "running" || revision === undefined || !!current?.observed;
    node.shells.set(job.id, {
      shellID: job.shellID,
      start: job.time.started,
      durableStart: current?.durableStart,
      status: job.status,
      revision: revision ?? prior?.revision ?? 0,
      observed,
      lastRunning:
        job.status === "running"
          ? Math.max(at, current?.lastRunning ?? 0)
          : (current?.lastRunning ?? 0),
      end: job.status === "running" ? undefined : (job.time.completed ?? at),
      recheckAt:
        observed && job.status !== "running"
          ? Math.max(at, job.time.completed ?? at) + shellQuietPeriod
          : undefined,
    });
  }

  private job(job: JobSubagent, at: number, revision?: number) {
    if (
      this.deleted.has(job.childSessionID) ||
      this.deleted.has(job.sessionID) ||
      job.childSessionID === job.sessionID
    )
      return;
    const child = this.node(job.childSessionID, job.time.started);
    if (
      child.assignment &&
      (child.assignment.start > job.time.started ||
        (child.assignment.id === job.id &&
          child.assignment.start === job.time.started &&
          child.assignment.status !== "running" &&
          job.status === "running"))
    )
      return;
    const parent = this.node(job.sessionID, at);
    if (!parent.seen)
      parent.start = Math.min(
        parent.start ?? job.time.started,
        job.time.started,
      );
    if (revision !== undefined)
      child.jobRevision = child.changed = parent.changed = revision;
    const newDispatch =
      child.assignment?.id !== job.id ||
      child.assignment.start !== job.time.started;
    child.parent = parent.id;
    child.firstDispatch = Math.min(
      child.firstDispatch ?? job.time.started,
      job.time.started,
    );
    child.assignment = {
      id: job.id,
      agent: job.agent,
      description: job.description,
      status: job.status,
      start: job.time.started,
      listed: job.status === "running",
    };
    if (
      newDispatch &&
      ((!child.seen && !child.tools.size) ||
        (child.start !== undefined && child.start < job.time.started) ||
        (child.outcome && child.outcome.at < job.time.started))
    ) {
      this.begin(child, job.time.started, true);
    } else if (newDispatch && !child.outcome) {
      child.start = job.time.started;
    }
    if (job.status === "running") return;
    const status =
      job.status === "error"
        ? "failed"
        : job.status === "cancelled"
          ? "interrupted"
          : "finished";
    // A normal job return can still wrap a child execution failure.
    if (!child.outcome || child.outcome.status === "finished") {
      this.finish(child, status, job.time.completed ?? at);
    }
  }

  event(event: OpenCodeEvent) {
    if (event.type === "project.updated") {
      this.projects.set(event.data.id, event.data.canonical);
      return;
    }
    if (event.type === "experimental.job.updated") {
      if (event.data.info.kind === "subagent")
        this.job(event.data.info, event.created, ++this.revision);
      else if (event.data.info.kind === "shell")
        this.shell(event.data.info, event.created, ++this.revision);
      return;
    }
    if (event.type === "form.created") {
      const { form } = event.data;
      if (this.deleted.has(form.sessionID)) return;
      const node = this.node(form.sessionID, event.created);
      node.changed = ++this.revision;
      this.begin(node, event.created);
      node.pending.forms.add(form.id);
      return;
    }
    if (
      !("sessionID" in event.data) ||
      typeof event.data.sessionID !== "string" ||
      !("created" in event)
    )
      return;
    const { sessionID } = event.data;
    const at = event.created;
    if (event.type === "session.deleted") {
      ++this.revision;
      this.deleted.set(sessionID, at);
      this.sessions.delete(sessionID);
      return;
    }
    if (this.deleted.has(sessionID)) return;
    const node = this.node(sessionID, at);
    if ("durable" in event) {
      if (node.sequence !== undefined && event.durable.seq <= node.sequence)
        return;
      node.sequence = event.durable.seq;
    }
    node.changed = ++this.revision;
    node.directory ??= event.location?.directory;
    switch (event.type) {
      case "session.viewed":
        node.viewed = Math.max(node.viewed ?? 0, event.data.idle);
        break;
      case "session.archived":
      case "session.unarchived":
        node.archived = event.type === "session.archived";
        break;
      case "session.created":
        node.parent = event.data.parentID;
        node.directory = event.data.location.directory;
        node.project = event.data.projectID;
        node.title = event.data.title;
        node.agent = event.data.agent;
        node.model = event.data.model;
        node.created = at;
        break;
      case "session.moved":
        node.directory = event.data.location.directory;
        node.project = event.data.projectID;
        break;
      case "session.renamed":
        node.title = event.data.title;
        break;
      case "session.agent.selected":
        node.agent = event.data.agent;
        break;
      case "session.model.selected":
        node.model = event.data.model;
        break;
      case "session.execution.started":
        node.turnStarted = at;
        this.begin(
          node,
          node.assignment?.listed ? node.assignment.start : at,
          node.phase === "idle",
        );
        break;
      case "session.execution.succeeded":
        this.finish(node, "finished", at);
        break;
      case "session.execution.failed":
        this.finish(node, "failed", at);
        break;
      case "session.execution.interrupted":
        if (event.data.reason === "shutdown") this.clearActivity(node, false);
        else this.finish(node, "interrupted", at);
        break;
      case "session.status":
        switch (event.data.status.type) {
          case "busy":
            this.begin(node, at);
            if (node.phase === "retrying") {
              node.phase = "working";
              node.activity = "";
            }
            break;
          case "idle":
            this.clearActivity(node, false);
            break;
          case "retry":
            this.begin(node, at);
            node.phase = "retrying";
            node.activity = `Retrying (attempt ${event.data.status.attempt})`;
            break;
        }
        break;
      case "session.idle":
        this.clearActivity(node, false);
        break;
      case "session.retry.scheduled":
        this.begin(node, at);
        node.phase = "retrying";
        node.activity = `Retrying (attempt ${event.data.attempt})`;
        break;
      case "session.compaction.started":
        this.begin(node, at);
        node.phase = "compacting";
        node.activity = "Compacting context";
        break;
      case "session.compaction.ended":
      case "session.compaction.failed":
        if (node.phase === "compacting") {
          node.phase = "working";
          node.activity = "";
        }
        break;
      case "session.step.started":
        this.begin(node, at);
        node.agent = event.data.agent ?? node.agent;
        node.model = event.data.model ?? node.model;
        node.phase = "working";
        node.activity = "Thinking";
        break;
      case "session.reasoning.started":
        node.activity = "Thinking";
        break;
      case "session.text.started":
        node.activity = "Responding";
        break;
      case "session.step.ended":
      case "session.step.failed":
        node.activity = "";
        break;
      case "session.shell.started": {
        this.begin(node, at);
        node.tools.set(`shell/${event.data.shell.id}`, {
          name: "shell",
          activity: "Running command",
        });
        break;
      }
      case "session.shell.ended":
        node.tools.delete(`shell/${event.data.shell.id}`);
        break;
      case "session.tool.input.started": {
        this.begin(node, at);
        const { id, name, assistantMessageID } = event.data;
        node.tools.set(toolKey(assistantMessageID, id), {
          name,
          activity: toolActivity(name),
        });
        break;
      }
      case "session.tool.called": {
        const { id, input, assistantMessageID } = event.data;
        const key = toolKey(assistantMessageID, id);
        const name = node.tools.get(key)?.name;
        if (name)
          node.tools.set(key, { name, activity: toolActivity(name, input) });
        break;
      }
      case "session.tool.success":
      case "session.tool.failed":
        node.tools.delete(
          toolKey(event.data.assistantMessageID, event.data.id),
        );
        break;
      case "permission.asked":
        this.begin(node, at);
        node.pending.permissions.add(event.data.id);
        break;
      case "permission.replied":
        node.pending.permissions.delete(event.data.requestID);
        break;
      case "form.replied":
      case "form.cancelled":
        node.pending.forms.delete(event.data.id);
        break;
    }
  }

  reconcile(sample: Sample, checkpoint: number, now: number, sampledAt = now) {
    const fresh = (id: string) =>
      !this.deleted.has(id) &&
      (this.sessions.get(id)?.changed ?? 0) <= checkpoint;
    const jobs = sample.jobs?.filter(
      (job): job is JobSubagent => job.kind === "subagent",
    );
    const running = new Set<string>();
    for (const job of jobs ?? []) {
      if (job.status === "running")
        running.add(`${job.id}:${job.time.started}`);
      if (
        (this.sessions.get(job.childSessionID)?.jobRevision ?? 0) <= checkpoint
      )
        this.job(job, now);
    }
    if (jobs) {
      for (const node of this.sessions.values()) {
        if (
          (node.jobRevision ?? 0) <= checkpoint &&
          node.assignment?.listed &&
          !running.has(`${node.assignment.id}:${node.assignment.start}`)
        ) {
          // Job listing proves absence, not success, failure, or cancellation.
          node.assignment.listed = false;
        }
      }
    }
    const detailed = new Map(sample.sessions.map((info) => [info.id, info]));
    const listedShells = new Set<string>();
    if (sample.shellJobs) {
      const running = new Set<string>();
      for (const job of sample.shellJobs) {
        if (job.persistent === true) continue;
        const current = this.sessions.get(job.sessionID)?.shells.get(job.id);
        // v2.6.6 may reattach the same shell capture with a new live start
        // while its durable job row retains the original start. Retained
        // results must also overlap the reattached capture to establish an alias.
        if (
          current?.shellID === job.shellID &&
          current.revision <= checkpoint &&
          job.time.started < current.start &&
          (job.status === "running" ||
            (job.time.completed ?? -1) >= current.start)
        )
          current.durableStart = job.time.started;
        const start =
          current?.shellID === job.shellID &&
          current.durableStart === job.time.started
            ? current.start
            : job.time.started;
        const key = shellGeneration(job.sessionID, job.id, start);
        listedShells.add(key);
        if (job.status === "running") running.add(key);
        this.shell(
          start === job.time.started
            ? job
            : { ...job, time: { ...job.time, started: start } },
          sampledAt,
          undefined,
          checkpoint,
        );
      }
      for (const node of this.sessions.values()) {
        for (const [id, shell] of node.shells) {
          if (
            shell.revision <= checkpoint &&
            shell.status === "running" &&
            !running.has(shellGeneration(node.id, id, shell.start))
          ) {
            // A result can already have been consumed between connections. No
            // running entry is not proof of the command's or turn's outcome.
            shell.status = "missing";
            shell.unresolved = true;
          }
        }
      }
    }
    const backgroundTree = new Set<string>();
    for (const node of this.sessions.values()) {
      if (![...node.shells.values()].some(shellOutstanding)) continue;
      let id: string | undefined = node.id;
      while (id && !backgroundTree.has(id)) {
        backgroundTree.add(id);
        id = detailed.get(id)?.parentID ?? this.sessions.get(id)?.parent;
      }
    }
    for (const id of sample.active) {
      if (fresh(id) && !detailed.has(id)) {
        const node = this.node(id, now);
        if (!node.outcome) this.begin(node, now);
      }
    }
    for (const info of sample.sessions) {
      if (this.deleted.has(info.id)) continue;
      const node = this.node(info.id, info.time.created);
      if (info.time.viewed !== undefined)
        node.viewed = Math.max(node.viewed ?? 0, info.time.viewed);
      if (!fresh(info.id)) {
        // Keep live changes, but fill any gaps when attaching to an already running session.
        node.parent ??= info.parentID;
        node.directory ??= info.location.directory;
        node.project ??= info.projectID;
        node.title ??= info.title;
        node.agent ??= info.agent;
        node.model ??= info.model;
        continue;
      }
      node.created = info.time.created;
      node.archived = info.time.archived !== undefined;
      node.parent =
        info.parentID ?? (node.assignment ? node.parent : undefined);
      node.directory = info.location.directory;
      node.project = info.projectID;
      node.title = info.title;
      node.agent = info.agent;
      node.model = info.model ?? node.model;
      const busy = info.time.busy;
      const idle = info.time.idle;
      if (busy !== undefined)
        node.turnStarted = Math.max(busy, node.turnStarted ?? busy);
      if (sample.active.has(node.id)) {
        if (!node.outcome || (busy !== undefined && busy > node.outcome.at)) {
          this.begin(node, busy ?? now);
          if (node.assignment?.listed) node.start = node.assignment.start;
          else if (busy !== undefined) node.start = busy;
        }
      } else {
        if (!node.assignment?.listed) {
          if (
            info.outcome &&
            idle !== undefined &&
            (busy === undefined || idle >= busy) &&
            idle >= (node.start ?? 0) &&
            (node.outcome ||
              (!node.parent && info.outcome === "succeeded") ||
              node.seen ||
              backgroundTree.has(node.id) ||
              idle >= now - (node.parent ? 15_000 : 120_000))
          ) {
            if (!node.outcome || idle > node.outcome.at) {
              node.start = busy ?? node.start ?? info.time.created;
              this.finish(node, outcomeFor[info.outcome], idle);
            }
          } else if (node.seen && !node.outcome) {
            this.clearActivity(node, false);
          }
        } else if ([...node.shells.values()].some(shellOutstanding)) {
          this.clearActivity(node, false);
        }
      }
      if (sample.shellJobs) {
        for (const [id, shell] of node.shells) {
          if (shell.revision > checkpoint) continue;
          // A retained terminal job can still be waiting to admit its notice.
          if (
            shell.recheckAt !== undefined &&
            sampledAt >= shell.recheckAt &&
            !listedShells.has(shellGeneration(node.id, id, shell.start))
          )
            shell.recheckAt = undefined;
          if (
            shell.unresolved &&
            node.outcome &&
            node.outcome.at >= shell.lastRunning &&
            (node.outcome.status !== "finished" ||
              (node.turnStarted ?? 0) > shell.lastRunning ||
              sample.deliveries
                ?.get(node.id)
                ?.some(
                  (d) =>
                    d.jobID === id &&
                    d.shellID === shell.shellID &&
                    d.at >= shell.start &&
                    d.at <= node.outcome!.at,
                ))
          )
            shell.unresolved = false;
        }
      }
    }
    for (const [id, pending] of sample.pending ?? []) {
      if (!fresh(id)) continue;
      const node = this.node(id, now);
      for (const key of ["forms", "permissions"] as const) {
        if (pending[key] === undefined) continue;
        if (pending[key].length) this.begin(node, now);
        node.pending[key] = new Set(pending[key]);
      }
    }
    for (const [id, message] of sample.messages ?? []) {
      if (!fresh(id) || !sample.active.has(id)) continue;
      const node = this.sessions.get(id);
      if (
        !node ||
        !message ||
        node.phase === "retrying" ||
        node.phase === "compacting"
      )
        continue;
      if (message.type === "compaction" && message.status === "running") {
        node.phase = "compacting";
        node.activity = "Compacting context";
      } else if (message.type === "assistant") {
        node.tools.clear();
        for (const part of message.content) {
          if (
            part.type !== "tool" ||
            (part.state.status !== "running" &&
              part.state.status !== "streaming")
          )
            continue;
          const input =
            part.state.status === "running" ? part.state.input : undefined;
          node.tools.set(toolKey(message.id, part.id), {
            name: part.name,
            activity: toolActivity(part.name, input),
          });
        }
      }
    }
    for (const [project, directory] of sample.projects ?? [])
      this.projects.set(project, directory);
  }

  snapshot(connected: boolean, now: number): Snapshot {
    const byParent = new Map<string | undefined, Session[]>();
    for (const node of this.sessions.values()) {
      const parent =
        node.parent && this.sessions.has(node.parent) ? node.parent : undefined;
      if (!byParent.has(parent)) byParent.set(parent, []);
      byParent.get(parent)!.push(node);
    }
    const drop = (node: Session) => {
      this.sessions.delete(node.id);
      for (const child of byParent.get(node.id) ?? []) drop(child);
    };
    const build = (
      node: Session,
      root: boolean,
    ): { row?: Row; unsettled: boolean; ended: number; sticky: boolean } => {
      const results = (byParent.get(node.id) ?? []).map((child) =>
        build(child, false),
      );
      const children = (byParent.get(node.id) ?? [])
        .flatMap((child, index) => {
          const { row } = results[index];
          return row
            ? [{ row, dispatch: child.firstDispatch ?? child.created }]
            : [];
        })
        .sort(
          (a, b) => a.dispatch - b.dispatch || a.row.id.localeCompare(b.row.id),
        )
        .map(({ row }) => row);
      const descendantsActive = results.some(({ unsettled }) => unsettled);
      const shells = [...node.shells.values()];
      const background = shells
        .filter((shell) => shell.status === "running")
        .map(({ start, durableStart }) => ({
          name: "Background command",
          start: durableStart ?? start,
        }))
        .sort((a, b) => a.start - b.start);
      const shellPending = shells.some(shellOutstanding);
      const shellHandoff = shells.some(
        (shell) => shell.recheckAt !== undefined,
      );
      const end = Math.max(
        node.outcome?.at ?? 0,
        ...shells.map((shell) => (shell.observed ? (shell.end ?? 0) : 0)),
        ...results.map(({ ended }) => ended),
      );
      const sticky =
        node.outcome?.status === "failed" ||
        node.outcome?.status === "interrupted" ||
        results.some((child) => child.sticky);
      const unconfirmed =
        node.assignment?.status === "running" &&
        node.outcome?.status === "finished";
      const unsettled =
        unconfirmed ||
        shellPending ||
        descendantsActive ||
        node.pending.permissions.size > 0 ||
        node.pending.forms.size > 0 ||
        (node.seen && (!node.outcome || node.assignment?.listed === true));
      if (unsettled) node.publishedEnd = undefined;
      else if (connected && node.outcome) node.publishedEnd = end;
      const finished = node.outcome && node.publishedEnd !== undefined;
      // A TUI view acknowledges the root's idle time, not the later aggregate
      // end of its workers. Never clear a tree while it still owns work.
      if (
        root &&
        finished &&
        node.outcome?.status === "finished" &&
        (node.archived || (node.viewed ?? -1) >= node.outcome.at)
      ) {
        if (now - end >= 120_000) drop(node);
        return { unsettled, ended: end, sticky };
      }
      if (
        (!node.seen && !children.length && !shellPending) ||
        (!root && finished && !sticky && now - end >= 15_000)
      ) {
        if (
          !unsettled &&
          !children.length &&
          now - (end || node.created) >= (node.seen && !root ? 15_000 : 120_000)
        ) {
          // Preserve a hidden successful child while its parent might still need its end timestamp.
          if (root || !node.seen) drop(node);
        }
        return { unsettled, ended: end, sticky };
      }
      let status: Status = "unknown";
      let activity = "Waiting for session status";
      const pendingForms = node.pending.forms.size > 0;
      const pendingPermissions = node.pending.permissions.size > 0;
      const tool = [...node.tools.values()].at(-1);
      if (!connected && !finished) activity = "Connection lost";
      else if (pendingForms || pendingPermissions) {
        status = "input";
        activity =
          pendingForms && pendingPermissions
            ? "Waiting for answer and permission"
            : pendingForms
              ? "Waiting for answer"
              : "Waiting for permission";
      } else if (finished) {
        status = node.outcome!.status;
        activity = terminalActivity[node.outcome!.status];
      } else if (node.phase === "compacting" || node.phase === "retrying") {
        status = node.phase;
        activity = node.activity;
      } else if (node.phase === "idle" && (background.length || shellHandoff)) {
        status = "background";
        activity = background.length
          ? `Waiting for ${background.length === 1 ? "a background command" : `${background.length} background commands`}`
          : "Waiting for command result";
      } else if (descendantsActive) {
        status = "delegating";
        activity =
          tool && tool.activity !== "Dispatching agents"
            ? tool.activity
            : node.activity || "Waiting for agents";
      } else if (
        node.phase === "working" ||
        (node.assignment?.listed && !shellPending)
      ) {
        status = "working";
        activity = tool?.activity || node.activity || "Working";
      }
      const folder = fileName(node.directory);
      const name = root
        ? fileName(node.project && this.projects.get(node.project)) ||
          folder ||
          "OpenCode"
        : label(node.assignment?.agent ?? node.agent) || "Subagent";
      const workspace =
        folder && folder.toLowerCase() !== name.toLowerCase()
          ? `${name} · ${folder}`
          : name;
      return {
        row: {
          id: node.id,
          model: node.model?.id
            ? [node.model.id, node.model.variant].filter(Boolean).join(" · ")
            : undefined,
          name,
          workspace: root ? workspace : undefined,
          directory: root ? node.directory : undefined,
          task: root
            ? node.title?.trim().replace(/[\x00-\x1f\x7f]+/g, " ") || name
            : label(node.assignment?.description ?? node.title) ||
              "Delegated task",
          activity,
          background: background.length ? background : undefined,
          status,
          start:
            node.start ??
            background[0]?.start ??
            children[0]?.start ??
            node.created,
          end: finished ? node.publishedEnd : undefined,
          idle: root && finished ? node.outcome?.at : undefined,
          children,
        },
        unsettled,
        ended: end,
        sticky,
      };
    };
    const roots = (byParent.get(undefined) ?? [])
      .flatMap((node) => {
        const { row } = build(node, true);
        return row ? [row] : [];
      })
      .sort((a, b) => a.start - b.start || a.id.localeCompare(b.id));
    for (const [id, at] of this.deleted)
      if (now - at >= 120_000) this.deleted.delete(id);
    for (const node of this.sessions.values()) {
      for (const [id, shell] of node.shells) {
        if (
          !shellOutstanding(shell) &&
          now - (shell.end ?? shell.lastRunning) >= 120_000
        )
          node.shells.delete(id);
      }
    }
    return { connected, roots };
  }
}
