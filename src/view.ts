import type { Status, Snapshot } from "./types.ts";

type Rect = { x: number; y: number; width: number; height: number };
export function fit(r: Rect, area: Rect) {
  const width = Math.min(area.width, r.width);
  const height = Math.min(area.height, r.height);
  const x = Math.max(area.x, Math.min(r.x, area.x + area.width - width));
  const y = Math.max(area.y, Math.min(r.y, area.y + area.height - height));
  return { x, y, width, height };
}

type BranchState = { status: Status; children: BranchState[] };
export function visibleStatus(row: BranchState): Status {
  const children = row.children.map(visibleStatus);
  if (children.includes("input")) return "input";
  if (row.status === "delegating" && children.includes("background"))
    return "background";
  return row.status;
}

export function summary(statuses: Status[]) {
  const counts = [0, 0, 0, 0, 0, 0];
  for (const s of statuses)
    counts[
      1 + ["input", "finished", "failed", "interrupted", "unknown"].indexOf(s)
    ]++;
  return counts;
}

export type Mode = "compact" | "detail" | "mini";
export type State = Snapshot & { mode: Mode; pinned: boolean };
export interface Bridge {
  markRead: (id: string, idle: number) => Promise<boolean>;
  listen: (fn: (s: State) => void) => () => void;
  measure: (mode: Mode, width: number, height: number) => void;
  move: (x: number, y: number) => void;
}
