import {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  screen,
  nativeImage,
} from "electron";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { monitor, markRead } from "./monitor.ts";
import { fit, type Mode, type State } from "./view.ts";

const asset = (file: string) => join(import.meta.dirname, file);
const opacityLevels = [100, 90, 80, 70, 60, 50, 40, 30];
let tray: Tray;
let win: BrowserWindow;
let quitting = false;
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => win?.show());
  app.whenReady().then(start);
}
function start() {
  const file = join(app.getPath("userData"), "window.json");
  const area = screen.getPrimaryDisplay().workArea;
  const defaults = {
    x: area.x + area.width - 442,
    y: area.y + 36,
    width: 418,
    height: 510,
  };
  let expanded = defaults;
  let mode: Mode = "compact";
  let pinned = true;
  let opacity = 100;
  try {
    const saved = JSON.parse(readFileSync(file, "utf8"));
    if (
      Object.keys(defaults).every((k) =>
        Number.isSafeInteger(saved.bounds[k]),
      ) &&
      saved.bounds.width >= 340 &&
      saved.bounds.height >= 42
    )
      expanded = saved.bounds;
    if (["mini", "detail", "compact"].includes(saved.mode)) mode = saved.mode;
    pinned = saved.pinned !== false;
    if (opacityLevels.includes(saved.opacity)) opacity = saved.opacity;
  } catch {
    /* First launch uses defaults. */
  }
  let contentHeight = 42;
  let stripWidth = 150;
  function bounds(m: Mode) {
    const r = {
      ...expanded,
      width: m === "mini" ? stripWidth : expanded.width,
      height: Math.min(expanded.height, contentHeight),
    };
    return fit(r, screen.getDisplayMatching(r).workArea);
  }
  const icon = nativeImage.createFromPath(asset("icon.png"));
  win = new BrowserWindow({
    ...bounds(mode),
    frame: false,
    skipTaskbar: true,
    show: false,
    backgroundColor: "#151a20",
    icon,
    alwaysOnTop: pinned,
    opacity: opacity / 100,
    resizable: mode !== "mini",
    minWidth: mode === "mini" ? 96 : 340,
    minHeight: 42,
    maximizable: false,
    fullscreenable: false,
    webPreferences: {
      preload: asset("preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.once("ready-to-show", () => win.showInactive());
  let snapshot: Pick<State, "connected" | "roots"> = {
    connected: false,
    roots: [],
  };
  function update() {
    if (!win.isDestroyed())
      win.webContents.send("state", { ...snapshot, mode, pinned });
  }
  function save() {
    const r = win.getBounds();
    expanded.x = r.x;
    expanded.y = r.y;
    try {
      writeFileSync(
        file,
        JSON.stringify({ mode, pinned, opacity, bounds: expanded }),
      );
    } catch {
      console.warn("Could not save window preferences");
    }
  }
  function select(next: Mode) {
    if (next === mode) return;
    save();
    mode = next;
    if (mode === "mini") contentHeight = 42;
    win.setResizable(true);
    win.setMinimumSize(mode === "mini" ? 96 : 340, 42);
    win.setBounds(bounds(mode));
    win.setResizable(mode !== "mini");
    save();
    update();
  }
  function pulseMenu() {
    return Menu.buildFromTemplate([
      {
        label: "Minimal view",
        type: "radio",
        checked: mode === "mini",
        click: () => select("mini"),
      },
      {
        label: "Compact view",
        type: "radio",
        checked: mode === "compact",
        click: () => select("compact"),
      },
      {
        label: "Detailed view",
        type: "radio",
        checked: mode === "detail",
        click: () => select("detail"),
      },
      { type: "separator" },
      {
        label: "Opacity",
        submenu: opacityLevels.map((value) => ({
          label: `${value}%`,
          type: "radio" as const,
          checked: opacity === value,
          click: () => {
            win.setOpacity(value / 100);
            opacity = value;
            save();
          },
        })),
      },
      {
        label: "Always on top",
        type: "checkbox",
        checked: pinned,
        click: () => {
          pinned = !pinned;
          win.setAlwaysOnTop(pinned);
          save();
          update();
        },
      },
      { type: "separator" },
      win.isVisible()
        ? { label: "Hide to tray", click: () => win.hide() }
        : { label: "Show Pulse", click: () => win.show() },
      { label: "Quit Pulse", click: () => app.quit() },
    ]);
  }
  win.webContents.on("context-menu", () => {
    pulseMenu().popup({ window: win });
  });
  tray = new Tray(icon.resize({ width: 24, height: 24 }));
  tray.setToolTip("OpenCode Pulse");
  tray.on("click", () => (win.isVisible() ? win.hide() : win.show()));
  tray.on("right-click", () => tray.popUpContextMenu(pulseMenu()));
  let pendingSave: ReturnType<typeof setTimeout>;
  win.on("moved", () => {
    clearTimeout(pendingSave);
    pendingSave = setTimeout(save, 200);
  });
  let resizing = false;
  win.on("will-resize", (_, r, { edge }) => {
    resizing = true;
    if (edge !== "left" && edge !== "right")
      expanded.height = Math.max(42, r.height);
  });
  win.on("resized", () => {
    if (!resizing) return;
    resizing = false;
    expanded.width = win.getBounds().width;
    save();
    win.setBounds(bounds(mode));
  });
  screen.on("display-removed", () => win.setBounds(bounds(mode)));
  win.on("close", (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  ipcMain.on("ready", update);
  ipcMain.handle("mark-read", (event, id: string, idle: number) => {
    if (
      event.sender !== win.webContents ||
      !snapshot.connected ||
      !Number.isSafeInteger(idle)
    )
      return false;
    const row = snapshot.roots.find((r) => r.id === id);
    if (
      !row ||
      row.idle !== idle ||
      !["finished", "failed", "interrupted"].includes(row.status)
    )
      return false;
    return markRead(row.id, idle);
  });
  ipcMain.on("measure", (_, m, width, height) => {
    if (m !== mode || !Number.isFinite(height) || !Number.isFinite(width))
      return;
    contentHeight = Math.max(42, Math.ceil(height) + 2);
    if (mode === "mini") stripWidth = Math.max(96, Math.ceil(width) + 2);
    if (!resizing) {
      const current = win.getBounds();
      expanded.x = current.x;
      expanded.y = current.y;
      const target = bounds(mode);
      if (target.height !== current.height || target.width !== current.width)
        win.setBounds(target);
    }
  });
  ipcMain.on("move", (_, x, y) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const r = { ...win.getBounds(), x: Math.round(x), y: Math.round(y) };
    const pos = fit(
      r,
      screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea,
    );
    win.setPosition(pos.x, pos.y);
  });
  void win.loadFile(asset("index.html"));
  const stop = monitor((value) => {
    snapshot = value;
    update();
  });
  app.once("before-quit", () => {
    quitting = true;
    clearTimeout(pendingSave);
    save();
    stop();
    tray.destroy();
  });
}
