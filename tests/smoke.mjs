import { _electron } from "playwright-core";
import assert from "node:assert/strict";
import path from "node:path";
import { rm } from "node:fs/promises";
const profile = path.resolve("dist/test-profile");
await rm(profile, { recursive: true, force: true });
const launch = () =>
  _electron.launch({ args: ["--user-data-dir=" + profile, "dist/demo"] });
const app = await launch();
const opacity = (instance) =>
  instance.evaluate(({ BrowserWindow }) =>
    Math.round(BrowserWindow.getAllWindows()[0].getOpacity() * 100),
  );
try {
  const page = await app.firstWindow();
  page.on("pageerror", (e) => console.error(e));
  page.setDefaultTimeout(4500);
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const bounds = () =>
    app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].getBounds(),
    );
  await page.getByText("Robot Dynamics").first().waitFor();
  assert.equal(await page.locator("header,.stats").count(), 0);
  await app.evaluate(({ Menu, screen }) => {
    // Playwright pointer events do not move the physical cursor between monitors.
    screen.getCursorScreenPoint = () => screen.getPrimaryDisplay().workArea;
    Menu.prototype.popup = function () {
      globalThis.resolveMenu(this);
    };
  });
  const choose = async (label) => {
    await app.evaluate(() => {
      globalThis.testMenu = new Promise((resolve) => {
        globalThis.resolveMenu = resolve;
      });
    });
    await page.mouse.click(60, 16, { button: "right" });
    await app.evaluate(async ({ BrowserWindow }, label) => {
      const [parent, child] = label.split("/");
      const top = (await globalThis.testMenu).items.find(
        (i) => i.label === parent,
      );
      const item = child
        ? top?.submenu?.items.find((i) => i.label === child)
        : top;
      if (!item) throw Error(`Menu missing ${label}`);
      item.click(item, BrowserWindow.getAllWindows()[0], {});
    }, label);
  };
  await page.waitForFunction(() => innerHeight > 300 && innerHeight < 450);
  const initial = await bounds();
  await page.getByText("gpt-6-luna · xhigh").waitFor();
  await page.mouse.move(135, 43);
  await page.mouse.down();
  await page.mouse.move(105, 63);
  await page.mouse.up();
  const moved = await bounds();
  assert.ok(
    moved.x < initial.x && moved.y > initial.y,
    JSON.stringify({ initial, moved }),
  );
  assert.equal(await page.locator(".session > .row .model").count(), 0);
  await page.screenshot({ path: "dist/compact.png" });
  await choose("Detailed view");
  const trayMenu = async () =>
    app.evaluate(() => {
      const tray = globalThis.testTray;
      let items;
      tray.popUpContextMenu = (menu) => {
        items = menu.items;
      };
      tray.emit("right-click");
      globalThis.trayItems = items;
      return items?.map((i) => i.label);
    });
  assert.deepEqual(
    await trayMenu(),
    await app.evaluate(async () =>
      (await globalThis.testMenu).items.map((i) => i.label),
    ),
  );
  await page.getByText("Editing solver.py").first().waitFor();
  await page.waitForFunction((h) => innerHeight > h, initial.height);
  await page.screenshot({ path: "dist/detail.png" });
  assert.equal(await opacity(app), 100);
  for (const value of [30, 100, 80]) {
    await choose(`Opacity/${value}%`);
    assert.equal(await opacity(app), value);
  }
  await click("Collapse Robot Dynamics");
  await page.waitForFunction((h) => innerHeight < h, initial.height);
  await page.getByText("Refactor inverse kinematics").waitFor();
  assert.equal(await page.getByText("Editing solver.py").count(), 0);
  await click("Expand Robot Dynamics");
  await choose("Minimal view");
  await page.locator(".stats").waitFor();
  await page.waitForFunction(() => innerHeight < 50 && innerWidth < 200);
  assert.ok((await bounds()).width < 200);
  await page.screenshot({ path: "dist/mini.png" });
  await choose("Detailed view");
  await page.getByText("Robot Dynamics").first().waitFor();
  assert.equal((await bounds()).width, initial.width);
  await page.getByText("Editing solver.py").first().waitFor();
  await choose("Always on top");
  assert.equal(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].isAlwaysOnTop(),
    ),
    false,
  );
  await choose("Always on top");
  await click("Dismiss OpenCode");
  assert.equal(
    await page.getByRole("button", { name: "Dismiss OpenCode" }).count(),
    0,
  );
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0];
    const rect = { ...win.getBounds(), width: 380, height: 250 };
    win.emit("will-resize", {}, rect, { edge: "bottom-right" });
    win.setBounds(rect);
    win.emit("resized");
  });
  await page.waitForFunction(
    () =>
      innerHeight === 250 && document.querySelector("main").scrollHeight > 250,
  );
  await choose("Hide to tray");
  assert.equal(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].isVisible(),
    ),
    false,
  );
  assert.ok((await trayMenu()).includes("Show Pulse"));
  assert.equal(
    await app.evaluate(({ BrowserWindow }) => {
      const items = globalThis.trayItems;
      const show = items.find((i) => i.label === "Show Pulse");
      const win = BrowserWindow.getAllWindows()[0];
      show.click(show, win, {});
      return (
        win.isVisible() &&
        items.find((i) => i.label === "Detailed view").checked &&
        items
          .find((i) => i.label === "Opacity")
          .submenu.items.find((i) => i.label === "80%").checked
      );
    }),
    true,
  );
  console.log("Window and tray smoke passed");
} finally {
  await app.close();
}
const restored = await launch();
try {
  const page = await restored.firstWindow();
  await page.getByText("Editing solver.py").waitFor({ timeout: 4000 });
  await page.waitForFunction(() => innerHeight === 250);
  assert.equal(await opacity(restored), 80);
  assert.deepEqual(
    await restored.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].getSize(),
    ),
    [380, 250],
  );
  console.log("Preferences restored");
  await restored.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.send("state", {
      mode: "detail",
      connected: true,
      roots: [],
      pinned: true,
    }),
  );
  await page.getByText("No active sessions").waitFor({ timeout: 3000 });
  await page.waitForFunction(() => innerHeight < 50, null, { timeout: 3000 });
  console.log("Idle line height:", await page.evaluate(() => innerHeight));
} finally {
  await restored.close();
}
