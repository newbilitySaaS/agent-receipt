import { contextBridge, ipcRenderer } from "electron";

const kiosk: Window["kiosk"] = {
  load: () => ipcRenderer.invoke("load"),
  choose: kind => ipcRenderer.invoke("choose", kind),
  save: preferences => ipcRenderer.invoke("save", preferences),
  hide: () => ipcRenderer.send("hide"),
  quit: () => ipcRenderer.send("quit")
};
contextBridge.exposeInMainWorld("kiosk", kiosk);
