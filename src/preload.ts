import { contextBridge, ipcRenderer } from "electron";
import type { Bridge } from "./view.ts";
const bridge: Bridge = {
  markRead: (id, idle) => ipcRenderer.invoke("mark-read", id, idle),
  listen(fn) {
    const receive = (_: unknown, value: Parameters<typeof fn>[0]) => fn(value);
    ipcRenderer.on("state", receive);
    ipcRenderer.send("ready");
    return () => ipcRenderer.removeListener("state", receive);
  },
  measure(mode, width, height) {
    ipcRenderer.send("measure", mode, width, height);
  },
  move(x, y) {
    ipcRenderer.send("move", x, y);
  },
};
contextBridge.exposeInMainWorld("pulse", bridge);
