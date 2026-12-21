import { useEffect, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  ChevronRight,
  Check,
  CircleAlert,
  CircleHelp,
  CirclePause,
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
function key(row: Row) {
  return row.id + ":" + row.start;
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
  const title = [r.name, r.model, labels[r.status], r.task, r.activity]
    .filter(Boolean)
    .join("\n");
  const showTask = r.task && r.task !== r.name && (root || detail);
  const time =
    done && r.end
      ? `${Math.max(0, Math.floor((now - r.end) / 1000))}s ago`
      : r.start
        ? duration((r.end ?? now) - r.start)
        : "";
  return (
    <div className={root ? "session" : "branch"}>
      <div className={"row " + status} title={title}>
        <div className="top">
          {root &&
            action(
              `${fold ? "Expand" : "Collapse"} ${r.name}`,
              <ChevronRight className={fold ? "" : "open"} />,
              () => setFold(!fold),
            )}
          <Icon className="indicator" aria-label={labels[status]} />
          <strong>{fold && showTask ? r.task : r.name}</strong>
          {!root && r.model && <span className="model">{r.model}</span>}
          {!["working", "delegating"].includes(status) && (
            <small>{labels[status]}</small>
          )}
          <time>{time}</time>
          {root && done && action(`Dismiss ${r.name}`, <X />, dismiss)}
        </div>
        {!fold && showTask && <div className="task">{r.task}</div>}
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
      !hidden.includes(key(r)) ||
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
            dismiss={() => hide((h) => [...h.slice(-99), key(r)])}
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
