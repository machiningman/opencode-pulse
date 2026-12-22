import { Tray } from "electron";
let attempts = 0;
export async function markRead() {
  return ++attempts > 1;
}
import type { Row, Snapshot } from "../src/types.ts";
export function monitor(emit: (s: Snapshot) => void) {
  let index = 0;
  const row = (
    name: string,
    task: string,
    activity: string,
    status: Row["status"] = "working",
    children: Row[] = [],
  ): Row => ({
    id: String(index++),
    name,
    workspace: name === "Robot Dynamics" ? "Robot Dynamics · solver" : name,
    directory: name === "Robot Dynamics" ? "C:\\trees\\solver" : undefined,
    model:
      name === "programmer" ? "gpt-6-luna · xhigh" : "gpt-6.3-astra · medium",
    task,
    activity,
    status,
    children,
    start: Date.now() - [492, 225, 662, 754, 322, 121, 100][index - 1] * 1000,
    end: status === "finished" ? Date.now() - 32000 : undefined,
    idle: status === "finished" ? Date.now() - 32000 : undefined,
  });
  emit({
    connected: true,
    roots: [
      row("Robot Dynamics", "Refactor inverse kinematics", "", "delegating", [
        row(
          "manager",
          "Coordinate solver implementation",
          "Waiting on agents",
          "delegating",
          [
            row("programmer", "Implement Jacobian solver", "Editing solver.py"),
            row(
              "researcher",
              "Investigate singularities",
              "Reading dynamics.py",
            ),
          ],
        ),
      ]),
      row("RL Training", "Investigate reward convergence", "Running tests"),
      row("Manuscript", "Revise methods section", "Question pending", "input"),
      row("OpenCode", "Update agent permissions", "", "finished"),
    ],
  });
  return () => {};
}
// Capture the real tray instance in the isolated smoke-test build.
const tooltip = Tray.prototype.setToolTip;
Tray.prototype.setToolTip = function (text) {
  Object.assign(globalThis, { testTray: this });
  tooltip.call(this, text);
};
