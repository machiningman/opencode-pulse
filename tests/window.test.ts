import test from "node:test";
import assert from "node:assert/strict";
import { fit, summary, visibleStatus } from "../src/view.ts";

test("an input request on a grandchild is visible when collapsed", () => {
  assert.equal(
    visibleStatus({
      status: "delegating",
      children: [
        { status: "delegating", children: [{ status: "input", children: [] }] },
      ],
    }),
    "input",
  );
});

test("restore inside the current monitor after docking and DPI changes", () => {
  assert.deepEqual(
    fit(
      { x: 1800, y: -500, width: 820, height: 920 },
      { x: -800, y: 20, width: 800, height: 720 },
    ),
    { x: -800, y: 20, width: 800, height: 720 },
  );
});
test("preserve usable position on secondary display", () => {
  const bounds = { x: -550, y: 88, width: 450, height: 520 };
  assert.deepEqual(
    fit(bounds, { x: -900, y: 0, width: 900, height: 800 }),
    bounds,
  );
});
test("summarize root status without losing input or error counts", () => {
  assert.deepEqual(
    summary([
      "finished",
      "working",
      "delegating",
      "retrying",
      "compacting",
      "input",
      "failed",
      "interrupted",
      "unknown",
    ]),
    [4, 1, 1, 1, 1, 1],
  );
});
test("a collapsed tree shows background work and counts it once", () => {
  const status = visibleStatus({
    status: "delegating",
    children: [
      {
        status: "delegating",
        children: [{ status: "background", children: [] }],
      },
    ],
  });
  assert.equal(status, "background");
  assert.deepEqual(summary([status]), [1, 0, 0, 0, 0, 0]);
  assert.equal(
    visibleStatus({
      status: "background",
      children: [{ status: "input", children: [] }],
    }),
    "input",
  );
});
