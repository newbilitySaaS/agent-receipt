import { contextBridge, ipcRenderer } from "electron";

const kiosk: Window["kiosk"] = {
  load: () => ipcRenderer.invoke("load"),
  choose: kind => ipcRenderer.invoke("choose", kind),
  save: preferences => ipcRenderer.invoke("save", preferences),
  recognize: recording => ipcRenderer.invoke("recognize", recording),
  synthesize: () => ipcRenderer.invoke("synthesize"),
  dimmed: () => ipcRenderer.send("dimmed"),
  hide: () => ipcRenderer.send("hide"),
  quit: () => ipcRenderer.send("quit")
};
contextBridge.exposeInMainWorld("kiosk", kiosk);

ipcRenderer.on("health-check", () => ipcRenderer.send("responsive"));
