import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, powerSaveBlocker, Tray } from "electron";
import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

const defaults: Preferences = { room: "", widgets: "", minutes: 5 };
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
      warnings.push("Choose a readable PNG or JPEG up to 16 MiB.");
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
      warnings.push("Check the widget JSON (morningBrief and newsSummary, up to 256 KiB).");
    }
  }
  return {
    preferences, image, warning: warnings.join(" "),
    morningBrief: cards.morningBrief, newsSummary: cards.newsSummary
  };
}

ipcMain.handle("load", async () => {
  let preferences = defaults;
  try {
    const saved = JSON.parse(await readFile(settingsPath, "utf8"));
    if (valid(saved)) preferences = saved;
  } catch {
    // First run or unreadable settings. Keep the display usable.
  }
  return load(preferences);
});

ipcMain.handle("save", async (_, preferences: Preferences) => {
  if (!valid(preferences)) return "Enter a whole number from 0 to 1440.";
  const standby = await load(preferences);
  if (standby.warning) return standby.warning;
  const temporary = settingsPath + ".tmp";
  await writeFile(temporary, JSON.stringify(preferences));
  await rename(temporary, settingsPath);
  return standby;
});

ipcMain.handle("choose", async (event, kind: string) => {
  const parent = BrowserWindow.fromWebContents(event.sender)!;
  const result = await dialog.showOpenDialog(parent, {
    properties: ["openFile"],
    filters: [kind === "room"
      ? { name: "Room image", extensions: ["png", "jpg", "jpeg"] }
      : { name: "Widget data", extensions: ["json"] }]
  });
  return result.filePaths[0];
});

ipcMain.on("quit", () => app.quit());
app.on("window-all-closed", () => app.quit());

let tray: Tray;

function configureTray(window: BrowserWindow) {
  function show() {
    window.show();
    window.setKiosk(true);
    window.focus();
  }

  tray = new Tray(join(app.getAppPath(), "tray.png"));
  tray.setToolTip("MuseRooms");
  tray.on("click", show);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Show MuseRooms", click: show },
    {
      label: "Start at sign-in", type: "checkbox",
      enabled: process.platform === "win32" && app.isPackaged,
      checked: app.getLoginItemSettings().openAtLogin,
      click: item => app.setLoginItemSettings({ name: "MuseRooms", openAtLogin: item.checked })
    },
    { label: "Quit", click: () => app.quit() }
  ]));
  ipcMain.on("hide", () => window.hide());
  app.on("second-instance", show);
}

if (process.platform === "win32") app.setAppUserModelId("MuseRooms");
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  void app.whenReady().then(createWindow);
}

function createWindow() {
  const window = new BrowserWindow({
    frame: false, fullscreen: true, kiosk: true, backgroundColor: "#10212a",
    webPreferences: {
      preload: join(__dirname, "preload.js"),
      nodeIntegration: false, contextIsolation: true, sandbox: true
    }
  });
  window.removeMenu();
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", event => event.preventDefault());
  window.webContents.on("before-input-event", (_, input) => {
    if (input.type === "keyDown" && input.key === "Escape") app.quit();
  });
  configureTray(window);
  let blocker = powerSaveBlocker.start("prevent-display-sleep");
  window.on("hide", () => powerSaveBlocker.stop(blocker));
  window.on("show", () => {
    if (!powerSaveBlocker.isStarted(blocker)) {
      blocker = powerSaveBlocker.start("prevent-display-sleep");
    }
  });
  window.loadFile(join(app.getAppPath(), "index.html"));
}
