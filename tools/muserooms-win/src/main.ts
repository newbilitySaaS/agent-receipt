import { callMuse, returnFromMuse } from "./muse";
import { runWindowsTask } from "./windows-task";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { createWatchdogTimer } from "watchdog-timer";
import { openLog } from "./logging";
import { answer, defaultService, recognize, endpoint, synthesize } from "./speech";
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, powerMonitor, powerSaveBlocker, screen, shell, Tray } from "electron";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

function voiceDefaults(origin = defaultService): Preferences {
  return {
    room: "", widgets: "", minutes: 5, mode: "muse",
    asr: origin + "/v1/audio/transcriptions", tts: origin + "/v1/audio/speech",
    chat: "", model: ""
  };
}
let active = voiceDefaults();

function validateVoice(prefs: Preferences) {
  if (!["muse", "custom"].includes(prefs.mode) || typeof prefs.model !== "string" || typeof prefs.chat !== "string") return "请选择呼叫模式。";
  if (!endpoint(prefs.asr) || !endpoint(prefs.tts) || (prefs.chat && !endpoint(prefs.chat))) {
    return "请填写完整 HTTP 或 HTTPS 接口地址，不含账号、查询参数或片段。";
  }
  if (prefs.mode === "custom" && (!prefs.chat || !prefs.model?.trim())) {
    return "请填写模型接口和模型名称。";
  }
}
const settingsPath = join(app.getPath("userData"), "settings.json");

function valid(value: Preferences) {
  return typeof value?.room === "string" && typeof value.widgets === "string"
    && Number.isInteger(value.minutes) && value.minutes >= 0 && value.minutes <= 1440;
}

async function load(preferences: Preferences): Promise<Standby> {
  const warnings: string[] = [];
  let image = "room.webp";
  if (preferences.room) {
    try {
      if (!/\.(png|jpe?g)$/i.test(preferences.room)
        || (await stat(preferences.room)).size > 16 * 1024 * 1024) throw Error();
      const room = nativeImage.createFromPath(preferences.room);
      if (room.isEmpty()) throw Error();
      image = room.toDataURL();
    } catch {
      warnings.push("请选择不超过 16 MiB 的有效 PNG 或 JPEG 图片。");
    }
  }

  let cards = JSON.parse(await readFile(join(app.getAppPath(), "widgets.json"), "utf8"));
  if (preferences.widgets) {
    try {
      if (!/\.json$/i.test(preferences.widgets)
        || (await stat(preferences.widgets)).size > 256 * 1024) throw Error();
      const raw = await readFile(preferences.widgets, "utf8");
      const data = JSON.parse(raw.replace(/^\uFEFF/, ""));
      for (const text of [data.morningBrief, data.newsSummary]) {
        if (typeof text !== "string" || !text.trim()) throw Error();
      }
      cards = data;
    } catch {
      warnings.push("请检查小组件 JSON 文件，需包含 morningBrief 和 newsSummary，大小不超过 256 KiB。");
    }
  }
  return {
    preferences, image, warning: warnings.join(" "),
    morningBrief: cards.morningBrief, newsSummary: cards.newsSummary
  };
}

ipcMain.handle("load", async () => {
  let preferences = voiceDefaults();
  try {
    const saved = JSON.parse(await readFile(settingsPath, "utf8"));
    if (valid(saved)) {
      const origin = endpoint(saved.service);
      const migrated = { ...voiceDefaults(origin && new URL(origin).origin), ...saved };
      delete migrated.service;
      preferences = validateVoice(migrated)
        ? { ...voiceDefaults(), room: saved.room, widgets: saved.widgets, minutes: saved.minutes }
        : migrated;
    }
  } catch {
    // First run or unreadable settings. Keep the display usable.
  }
  active = preferences;
  return load(preferences);
});

ipcMain.handle("save", async (_, preferences: Preferences) => {
  if (!valid(preferences)) return "请输入 0 到 1440 之间的整数。";
  const error = validateVoice(preferences);
  if (error) return error;
  const standby = await load(preferences);
  if (standby.warning) return standby.warning;
  const temporary = settingsPath + ".tmp";
  await writeFile(temporary, JSON.stringify(preferences));
  await rename(temporary, settingsPath);
  active = preferences;
  return standby;
});

ipcMain.handle("choose", async (event, kind: string) => {
  const parent = BrowserWindow.fromWebContents(event.sender)!;
  const result = await dialog.showOpenDialog(parent, {
    properties: ["openFile"],
    title: kind === "room" ? "选择房间图片" : "选择小组件数据",
    buttonLabel: "打开",
    filters: [kind === "room"
      ? { name: "房间图片", extensions: ["png", "jpg", "jpeg"] }
      : { name: "小组件数据", extensions: ["json"] }]
  });
  return result.filePaths[0];
});

ipcMain.handle("recognize", (_, recording: ArrayBuffer) => recognize(active.asr, recording));
ipcMain.handle("answer", (_, text: string) => answer(active, text));
ipcMain.handle("synthesize", (_, text?: string) => synthesize(active.tts, text));

const supervised = process.env.MUSEROOMS_SUPERVISED === "1" && process.connected === true;
const logDirectory = (supervised && process.env.MUSEROOMS_LOG_DIRECTORY)
  || join(app.getPath("userData"), "logs");
const log = openLog(logDirectory, "main");
const wakePath = join(app.getPath("userData"), "wake.json");

// Version 1 uses up to 80 normalized 16-band frames at 16 kHz.
function validWake(profile: WakeProfile) {
  return profile?.version === 1 && typeof profile.enabled === "boolean"
    && Number.isFinite(profile.threshold) && profile.threshold >= .05 && profile.threshold <= .4
    && Array.isArray(profile.frames) && profile.frames.length >= 10 && profile.frames.length <= 80
    && profile.frames.every(frame => Array.isArray(frame) && frame.length === 16
      && frame.every(value => Number.isFinite(value) && Math.abs(value) <= 1));
}

ipcMain.handle("load-wake", async () => {
  try {
    const profile = JSON.parse(await readFile(wakePath, "utf8"));
    if (!validWake(profile)) throw new Error("invalid template");
    log.info("wake template loaded", { enabled: profile.enabled, threshold: profile.threshold });
    return profile;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      log.info("wake template missing");
      return;
    }
    log.warn("wake template unreadable");
    throw new Error("Cannot load wake template");
  }
});

ipcMain.handle("save-wake", (_, profile: WakeProfile | null) => {
  try {
    if (profile === null) {
      rmSync(wakePath, { force: true });
      log.info("wake template deleted");
      return;
    }
    log.info("wake template save requested");
    if (!validWake(profile)) throw new Error("Invalid wake template");
    const temporary = wakePath + ".tmp";
    const serialized = JSON.stringify(profile);
    writeFileSync(temporary, serialized, { mode: 0o600, flush: true });
    renameSync(temporary, wakePath);
    if (readFileSync(wakePath, "utf8") !== serialized) throw new Error("Wake template readback mismatch");
    log.info("wake template saved and verified", {
      enabled: profile.enabled, threshold: profile.threshold, frames: profile.frames.length
    });
  } catch (error) {
    log.error("wake template write failed", error);
    throw error;
  }
});

ipcMain.on("wake-event", (_, event: WakeEvent, reason?: string) => {
  if (event === "wake recording") log.info(event, reason?.slice(0, 96));
  if (event === "mic error") log.warn(event, reason?.slice(0, 64));
  if (event === "wake detected" || event === "wake listening") log.info(event);
});

let exitReason: string | undefined;
let mainWindow: BrowserWindow | undefined;
let tray: Tray;
let hiddenToTray = false;

function notifySupervisor(message: string) {
  if (supervised && process.connected) process.send?.(message);
}

function quit(reason: string) {
  if (exitReason) return;
  exitReason = reason;
  returnFromMuse();
  log.info("quit requested", reason);
  if (supervised && process.connected && process.send) {
    // Flush the intent through the pipe before tearing down the event loop.
    process.send("stop:" + reason, undefined, undefined, (error) => {
      if (error) log.error("could not notify supervisor", error);
      app.quit();
    });
  } else {
    app.quit();
  }
}

ipcMain.handle("call-muse", async () => {
  if (!mainWindow || exitReason || !mainWindow.isVisible()) return "窗口不可用。";
  try {
    return await callMuse(mainWindow, status => log.info(status));
  } finally {
    if (!exitReason && !hiddenToTray) show();
  }
});

function show() {
  returnFromMuse();
  if (!mainWindow || mainWindow.isDestroyed()) return;
  hiddenToTray = false;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.setKiosk(true);
  mainWindow.focus();
}

function configureTray() {
  tray = new Tray(join(app.getAppPath(), "tray.png"));
  tray.setToolTip("MuseRooms");
  tray.on("click", show);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "显示 MuseRooms", click: show },
    {
      label: "登录时启动", type: "checkbox",
      enabled: process.platform === "win32" && app.isPackaged,
      checked: app.getLoginItemSettings().openAtLogin,
      click: item => app.setLoginItemSettings({ name: "MuseRooms", openAtLogin: item.checked })
    },
    { label: "打开日志文件夹", click: () => void shell.openPath(logDirectory) },
    { label: "退出", click: () => quit("tray") }
  ]));
}

function monitorRenderer(window: BrowserWindow) {
  const contents = window.webContents;
  const health = createWatchdogTimer({
    timeout: 30000,
    onTimeout({ consequentTimeouts }) {
      if (exitReason || contents.isDestroyed()) return;
      log.warn("renderer missed health check", consequentTimeouts);
      if (consequentTimeouts === 2) {
        // Electron guarantees a fresh renderer when these calls are paired.
        contents.forcefullyCrashRenderer();
        contents.reload();
      } else if (consequentTimeouts > 2) {
        log.error("renderer recovery stalled, replacing window");
        window.destroy();
      }
    }
  });
  // Send from the main loop so background renderer timer throttling is harmless.
  const probe = setInterval(() => {
    if (!contents.isDestroyed() && !contents.isCrashed()) contents.send("health-check");
  }, 5000);
  const reset = () => health.reset();
  contents.ipc.on("responsive", reset);
  powerMonitor.on("resume", reset);
  contents.on("unresponsive", () => log.warn("renderer unresponsive"));
  contents.on("responsive", () => log.info("renderer responsive"));
  contents.on("console-message", event => {
    if (event.level === "error") {
      log.error("renderer error", event.message, event.sourceId, event.lineNumber);
    }
  });
  contents.on("preload-error", (_, _file, error) => log.error("preload failed", error));
  contents.on("render-process-gone", (_, details) => {
    log.error("render-process-gone", details);
    if (exitReason) return;
    health.reset();
    setTimeout(() => {
      if (!exitReason && !contents.isDestroyed() && contents.isCrashed()) {
        log.info("reloading renderer");
        contents.reload();
      }
    }, 1500);
  });
  contents.on("did-finish-load", () => log.info("renderer ready", contents.getOSProcessId()));
  contents.once("destroyed", () => {
    log.info("renderer contents destroyed", exitReason || "window replacement");
    clearInterval(probe);
    powerMonitor.off("resume", reset);
    health.destroy();
  });
}

function createWindow() {
  const window = new BrowserWindow({
    frame: false, fullscreen: true, kiosk: true, show: !hiddenToTray, backgroundColor: "#10212a",
    webPreferences: {
      preload: join(__dirname, "preload.js"),
      nodeIntegration: false, contextIsolation: true, sandbox: true
    }
  });
  mainWindow = window;
  window.removeMenu();
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", event => event.preventDefault());
  window.webContents.on("before-input-event", (_, input) => {
    if (input.type === "keyDown" && input.key === "Escape" && !input.isAutoRepeat) quit("Escape");
  });
  window.on("close", event => {
    log.info("window close", exitReason || "blocked");
    if (!exitReason) event.preventDefault();
  });
  window.on("query-session-end", () => log.info("Windows query-session-end"));
  window.on("session-end", () => {
    exitReason = "Windows session-end";
    log.info(exitReason);
    notifySupervisor("stop:" + exitReason);
  });
  window.on("minimize", () => log.info("minimized"));
  window.on("restore", () => log.info("restored"));
  window.on("blur", () => log.info("blur"));
  window.on("focus", () => log.info("focus"));
  let blocker: number | undefined;
  function preventSleep() {
    if (blocker === undefined) blocker = powerSaveBlocker.start("prevent-display-sleep");
  }
  function release() {
    if (blocker !== undefined) powerSaveBlocker.stop(blocker);
    blocker = undefined;
  }
  if (!hiddenToTray) preventSleep();
  window.on("hide", () => {
    log.info("hide", { hiddenToTray });
    release();
  });
  window.on("show", preventSleep);
  window.on("closed", () => {
    log.info("window closed", exitReason || "unexpected");
    release();
    mainWindow = undefined;
  });
  monitorRenderer(window);
  void window.loadFile(join(app.getAppPath(), "index.html"));
}

function startKiosk() {
  if (!app.requestSingleInstanceLock()) {
    quit("duplicate instance");
    return;
  }
  app.on("second-instance", show);
  app.on("before-quit", event => {
    log.info("before-quit", exitReason || "blocked");
    if (!exitReason) event.preventDefault();
  });
  app.on("will-quit", () => log.info("will-quit", exitReason));
  app.on("window-all-closed", () => {
    log.info("window-all-closed", exitReason || "recreating window");
    if (!exitReason) setImmediate(() => {
      if (!exitReason && !mainWindow) createWindow();
    });
  });
  app.on("child-process-gone", (_, details) => log.error("child-process-gone", details));
  ipcMain.on("dimmed", () => log.info("idle dim"));
  ipcMain.on("hide", () => {
    hiddenToTray = true;
    mainWindow?.hide();
  });
  ipcMain.on("quit", async () => {
    if (!mainWindow) return;
    const answer = await dialog.showMessageBox(mainWindow, {
      message: "确定要退出 MuseRooms 吗？", buttons: ["取消", "退出"], defaultId: 0, cancelId: 0
    });
    if (answer.response === 1) quit("corner confirmed");
  });
  if (supervised) {
    notifySupervisor("alive");
    setInterval(() => {
      if (mainWindow && !mainWindow.isDestroyed()) notifySupervisor("alive");
    }, 5000);
  }
  void app.whenReady().then(() => {
    powerMonitor.on("suspend", () => log.info("suspend"));
    powerMonitor.on("resume", () => log.info("resume"));
    powerMonitor.on("lock-screen", () => log.info("lock-screen"));
    powerMonitor.on("unlock-screen", () => log.info("unlock-screen"));
    screen.on("display-added", () => log.info("display added"));
    screen.on("display-removed", () => log.info("display removed"));
    screen.on("display-metrics-changed", (_, _display, metrics) => log.info("display changed", metrics));
    createWindow();
    configureTray();
  });
}

log.info("startup", app.getVersion(), { supervised, packaged: app.isPackaged });
app.on("quit", (_, code) => log.info("quit", { code, exitReason }));
process.on("exit", code => log.info("process exit", code, exitReason || "unexpected"));
if (process.platform === "win32") app.setAppUserModelId("MuseRooms");
async function launchSupervisor() {
  // npm supplies the absolute Node runtime used to start this source build.
  // Packaged scripts live inside app.asar and require Electron's Node runtime.
  const node = process.argv.includes("--node-supervisor") ? process.env.npm_node_execpath : undefined;
  const runtime = !app.isPackaged && node && isAbsolute(node) ? node : process.execPath;
  const args = [join(__dirname, "supervisor.js"), logDirectory, app.getAppPath(), process.execPath];
  if (process.platform === "win32") return runWindowsTask(runtime, args, app.isPackaged);

  const supervisor = spawn(runtime, args, {
    env: runtime === process.execPath ? { ...process.env, ELECTRON_RUN_AS_NODE: "1" } : process.env,
    detached: true, windowsHide: true, stdio: "ignore"
  });
  await once(supervisor, "spawn");
  supervisor.unref();
  return supervisor.pid;
}

const lifecycleTest = !app.isPackaged && process.env.MUSEROOMS_LIFECYCLE_TEST === "1";
if (supervised || lifecycleTest) {
  startKiosk();
} else {
  void launchSupervisor().then(owner => {
    exitReason = "launcher handoff";
    log.info(exitReason, owner);
    app.exit(0);
  }).catch(error => {
    log.error("supervisor launch failed", error);
    dialog.showErrorBox("MuseRooms", "无法启动守护进程，请检查任务计划程序和日志。\n" + logDirectory);
    app.exit(1);
  });
}
