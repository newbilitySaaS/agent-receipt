import { contextBridge, ipcRenderer } from "electron";

const kiosk: Window["kiosk"] = {
  load: () => ipcRenderer.invoke("load"),
  choose: kind => ipcRenderer.invoke("choose", kind),
  save: preferences => ipcRenderer.invoke("save", preferences),
  recognize: recording => ipcRenderer.invoke("recognize", recording),
  callMuse: () => ipcRenderer.invoke("call-muse"),
  answer: text => ipcRenderer.invoke("answer", text),
  synthesize: text => ipcRenderer.invoke("synthesize", text),
  dimmed: () => ipcRenderer.send("dimmed"),
  hide: () => ipcRenderer.send("hide"),
  quit: () => ipcRenderer.send("quit")
};
contextBridge.exposeInMainWorld("kiosk", kiosk);

ipcRenderer.on("health-check", () => ipcRenderer.send("responsive"));
