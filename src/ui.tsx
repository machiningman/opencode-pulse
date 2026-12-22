import { useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  ChevronRight,
  Check,
  CircleAlert,
  CircleHelp,
  CirclePause,
  Clock3,
  CircleSlash,
  X,
  CornerDownRight,
  Unplug,
  Activity,
  GitBranch,
  RefreshCw,
  Shrink,
} from "lucide-react";
import type { Row, Status } from "./types.ts";
import { summary, visibleStatus, type Bridge, type State } from "./view.ts";
import "./style.css";

declare global {
  interface Window {
    pulse: Bridge;
  }
}
const { move, measure, listen } = window.pulse;
const labels = {
  working: "Working",
  background: "Background",
  delegating: "Delegating",
  input: "Needs input",
  retrying: "Retrying",
  compacting: "Compacting",
  finished: "Finished",
  failed: "Failed",
  interrupted: "Interrupted",
  unknown: "Unknown",
};
const icons = {
  working: Activity,
  background: Clock3,
  delegating: GitBranch,
  input: CirclePause,
  retrying: RefreshCw,
  compacting: Shrink,
  finished: Check,
  failed: CircleAlert,
  interrupted: CircleSlash,
  unknown: CircleHelp,
};
const categories: Status[] = [
  "working",
  "input",
  "finished",
  "failed",
  "interrupted",
  "unknown",
];
function action(label: string, icon: ReactNode, click: () => void) {
  return (
    <button title={label} aria-label={label} onClick={click}>
      {icon}
    </button>
  );
}
function duration(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60,
  ]
    .slice(seconds < 3600 ? 1 : 0)
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
function age(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}
function key(row: Row) {
  return row.id + ":" + row.start;
}
function dismissalKey(row: Row) {
  return `${key(row)}:${row.idle}`;
}
function Dismiss({ row, hide }: { row: Row; hide: () => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  async function acknowledge() {
    if (pending || row.idle === undefined) return;
    setPending(true);
    setError(false);
    try {
      if (await window.pulse.markRead(row.id, row.idle)) hide();
      else setError(true);
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      {error && (
        <small
          role="alert"
          title="Could not confirm read status. Click × to retry."
        >
          Retry
        </small>
      )}
      <button
        title="Mark as read and dismiss"
        aria-label={`Mark as read and dismiss: ${row.task}`}
        disabled={pending}
        onClick={acknowledge}
      >
        {pending ? <RefreshCw /> : <X />}
      </button>
    </>
  );
}
function Branch({
  row: r,
  now,
  detail,
  dismiss,
  root = false,
}: {
  row: Row;
  now: number;
  detail: boolean;
  dismiss: () => void;
  root?: boolean;
}) {
  const [fold, setFold] = useState(false);
  const status = fold ? visibleStatus(r) : r.status;
  const Icon = icons[status];
  const done = ["finished", "interrupted", "failed"].includes(r.status);
  const heading = root ? r.task || r.name : r.name;
  const workspace = root ? r.workspace || r.name : undefined;
  const title = [
    heading,
    workspace !== heading && workspace,
    root && r.directory,
    r.model,
    labels[status],
    !root && r.task,
    r.activity,
    ...(r.background ?? []).map(
      (job) => `${job.name} · ${duration(now - job.start)}`,
    ),
  ]
    .filter(Boolean)
    .join("\n");
  const showTask = !root && r.task && r.task !== r.name && detail;
  const time =
    done && r.end
      ? age(now - r.end)
      : r.start
        ? duration((r.end ?? now) - r.start)
        : "";
  return (
    <div className={root ? "session" : "branch"}>
      <div className={"row " + status} title={title}>
        <div className="top">
          {root &&
            action(
              `${fold ? "Expand" : "Collapse"} ${heading}`,
              <ChevronRight className={fold ? "" : "open"} />,
              () => setFold(!fold),
            )}
          <Icon className="indicator" aria-label={labels[status]} />
          <strong>{heading}</strong>
          {!root && r.model && <span className="model">{r.model}</span>}
          {!["working", "delegating"].includes(status) && (
            <small>{labels[status]}</small>
          )}
          <time>{time}</time>
          {root && done && (
            <Dismiss key={dismissalKey(r)} row={r} hide={dismiss} />
          )}
        </div>
        {!fold && detail && workspace && workspace !== heading && (
          <div className="workspace">{workspace}</div>
        )}
        {showTask && <div className="task">{r.task}</div>}
        {!fold && detail && r.activity && r.activity !== labels[r.status] && (
          <div className="activity">
            <CornerDownRight />
            {r.activity}
          </div>
        )}
      </div>
      {!fold && r.children.length > 0 && (
        <div className="tree">
          {r.children.map((child) => (
            <Branch
              key={key(child)}
              row={child}
              now={now}
              detail={detail}
              dismiss={dismiss}
            />
          ))}
        </div>
      )}
    </div>
  );
}
function App() {
  const [{ roots, connected, mode }, setState] = useState<State>({
    roots: [],
    connected: false,
    pinned: true,
    mode: "compact",
  });
  const [now, setNow] = useState(Date.now);
  const [hidden, hide] = useState<string[]>([]);
  useEffect(() => listen(setState), []);
  useEffect(() => {
    const content = document.querySelector(".content")!;
    const observer = new ResizeObserver(() => {
      const { width, height } = content.getBoundingClientRect();
      measure(mode, width, height);
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, [mode]);
  useEffect(() => {
    const root = document.getElementById("root")!;
    let drag: { x: number; y: number; id: number } | undefined;
    function start(e: PointerEvent) {
      if (
        e.button !== 0 ||
        !(e.target instanceof Element) ||
        e.target.closest("button")
      )
        return;
      const main = e.target.closest("main");
      if (
        main &&
        e.clientX >= main.getBoundingClientRect().left + main.clientWidth
      )
        return;
      root.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
    }
    function position(e: PointerEvent) {
      if (drag?.id === e.pointerId && e.buttons === 1)
        move(e.screenX - drag.x, e.screenY - drag.y);
    }
    function stop() {
      drag = undefined;
    }
    root.addEventListener("pointerdown", start);
    root.addEventListener("pointermove", position);
    root.addEventListener("lostpointercapture", stop);
    return () => {
      root.removeEventListener("pointerdown", start);
      root.removeEventListener("pointermove", position);
      root.removeEventListener("lostpointercapture", stop);
    };
  }, []);
  useEffect(() => {
    if (!connected || !roots.length) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [connected, roots.length]);
  const rows = roots.filter(
    (r) =>
      !hidden.includes(dismissalKey(r)) ||
      !["finished", "interrupted", "failed"].includes(r.status),
  );
  const mini = mode === "mini",
    detail = mode === "detail";
  if (mini)
    return (
      <div className="content stats">
        {!connected ? (
          <span className="input">
            <Unplug />
            Reconnecting…
          </span>
        ) : !rows.length ? (
          <span>Idle</span>
        ) : (
          summary(rows.map(visibleStatus)).map((n, i) => {
            const s = categories[i],
              Icon = icons[s];
            return n > 0 ? (
              <span key={s} className={s} title={`${n} ${labels[s]}`}>
                <Icon />
                {n}
              </span>
            ) : null;
          })
        )}
      </div>
    );
  return (
    <main className={detail ? "detail" : ""}>
      <div className="content">
        {!connected && rows.length > 0 && (
          <aside>Offline · Showing last known activity</aside>
        )}
        {rows.map((r) => (
          <Branch
            root
            key={key(r)}
            row={r}
            detail={detail}
            now={now}
            dismiss={() => hide((h) => [...h.slice(-99), dismissalKey(r)])}
          />
        ))}
        {!rows.length && (
          <section>
            <Activity />
            <strong>
              {connected ? "No active sessions" : "Looking for OpenCode"}
            </strong>
          </section>
        )}
      </div>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
