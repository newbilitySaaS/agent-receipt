import { app, BrowserWindow, globalShortcut, powerSaveBlocker, screen } from "electron";
import { createInterface } from "node:readline";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let cancel: (() => void) | undefined;

export function returnFromMuse() {
  cancel?.();
}

export async function callMuse(window: BrowserWindow, log: (message: string) => void) {
  if (process.platform !== "win32") return "请在 Windows 上使用 Muse 通话。";
  if (cancel) return "Muse 正在通话。";
  const script = readFileSync(join(app.getAppPath(), "muse.ps1"), "utf8");
  const display = screen.getDisplayMatching(window.getBounds());
  const target = screen.dipToScreenRect(window, display.bounds);
  const child = spawn("powershell.exe", [
    "-NoProfile", "-NonInteractive", "-STA", "-EncodedCommand",
    Buffer.from(script, "utf16le").toString("base64")
  ], {
    windowsHide: true, stdio: ["pipe", "pipe", "ignore"],
    env: {
      ...process.env,
      MUSE_WINDOW_SOURCE: join(app.isPackaged ? process.resourcesPath : app.getAppPath(), "muse-window.cs"),
      MUSE_SCREEN: [target.x, target.y, target.width, target.height].join(",")
    }
  });
  const shortcut = "Control+Alt+Home";
  const blocker = powerSaveBlocker.start("prevent-display-sleep");
  let manual = false;
  let selected = false;
  const result = new Promise<string>(resolve => {
    child.once("error", () => resolve("无法启动 Windows 通话助手。"));
    child.once("close", code => {
      log("Muse helper closed " + code);
      if (manual) return resolve("已返回待机，请确认 Muse 已挂断。");
      if (code === 0 && selected) return resolve("通话窗口已关闭或通话控件已消失。");
      if (code === 2) return resolve("请安装并打开 Muse，登录后重试。");
      if (code === 3) return resolve("Muse 已在通话中。");
      resolve("无法确认通话，请检查 Muse 通话快捷键和麦克风权限。");
    });
  });
  cancel = () => {
    manual = true;
    child.stdin.end();
    setTimeout(() => child.kill(), 2500).unref();
  };
  const registered = globalShortcut.register(shortcut, returnFromMuse);
  if (!registered) log("Muse return shortcut unavailable, use tray");
  const startup = setTimeout(() => child.kill(), 45000);
  createInterface({ input: child.stdout }).on("line", status => {
    log("Muse UI " + status);
    if (status.startsWith("selected ")) {
      selected = true;
      clearTimeout(startup);
    }
  });
  try {
    window.hide();
    return await result;
  } finally {
    clearTimeout(startup);
    cancel = undefined;
    if (registered) globalShortcut.unregister(shortcut);
    powerSaveBlocker.stop(blocker);
  }
}
