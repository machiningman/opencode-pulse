// Run while at least one OpenCode session is active. Print counts only.
import { _electron } from "playwright-core";
import path from "node:path";
import assert from "node:assert/strict";

const app = await _electron.launch({
  executablePath: path.resolve(
    "release/OpenCode Pulse-win32-x64/OpenCode Pulse.exe",
  ),
  args: ["--user-data-dir=" + path.resolve("dist/live-profile")],
});
try {
  const page = await app.firstWindow();
  const counts = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const timer = setTimeout(() => resolve(null), 15000);
        const stop = window.pulse.listen(({ connected, roots }) => {
          if (!connected || !roots.length) return;
          clearTimeout(timer);
          stop();
          const nodes = (rows) =>
            rows.flatMap((r) => [r, ...nodes(r.children)]);
          const tree = nodes(roots);
          resolve({
            roots: roots.length,
            descendants: tree.length - roots.length,
            models: tree.filter((r) => r.model).length,
            tasks: tree.filter((r) => r.task).length,
            activities: tree.filter((r) => r.activity).length,
            statuses: tree.map((r) => r.status),
          });
        });
      }),
  );
  assert.ok(counts, "No active OpenCode sessions detected");
  console.log(counts);
  await page.locator(".session").first().waitFor({ timeout: 3000 });
} finally {
  await app.close();
}
