// Exercise real Electron lifecycle events with isolated preferences.
const { app, powerMonitor } = require("electron");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");

const root = path.resolve(__dirname, "..");
fs.mkdirSync(path.join(root, "out"), { recursive: true });
const profile = fs.mkdtempSync(path.join(root, "out", "test-profile-"));
app.setPath("userData", profile);
app.setAppPath(root);
// Task Scheduler starts outside the project, without a local package.json.
process.chdir(require("node:os").tmpdir());
process.env.MUSEROOMS_LIFECYCLE_TEST = "1";
fs.writeFileSync(path.join(profile, "settings.json"), JSON.stringify({
  minutes: 1, room: "", widgets: ""
}));

let quitting = false;
app.on("will-quit", () => {
  if (!quitting) process.exit(1);
});
setTimeout(() => {
  console.error("Timed out waiting for kiosk recovery");
  app.exit(1);
}, 100000);

async function run() {
  const first = once(app, "browser-window-created");
  require("../dist/main.js");
  const [, window] = await first;
  const contents = window.webContents;
  await once(contents, "did-finish-load");
  window.close();
  app.quit();
  assert(!window.isDestroyed());
  window.emit("blur");
  for (const event of ["suspend", "resume", "lock-screen", "unlock-screen"]) {
    powerMonitor.emit(event);
  }
  window.hide();
  window.show();
  const renderer = contents.getOSProcessId();
  await wait(65000);
  assert.equal(contents.getOSProcessId(), renderer);
  assert(await contents.executeJavaScript('document.body.classList.contains("dim")'));
  console.log("PASS idle dim with original renderer after close, blur and power events");

  const reloaded = once(contents, "did-finish-load");
  contents.forcefullyCrashRenderer();
  await reloaded;
  assert.notEqual(contents.getOSProcessId(), renderer);
  assert(await contents.executeJavaScript('!!document.getElementById("clock").textContent'));
  console.log("PASS renderer recovery");

  const replacement = once(app, "browser-window-created");
  window.destroy();
  const [, next] = await replacement;
  await once(next.webContents, "did-finish-load");
  const log = fs.readFileSync(path.join(profile, "logs", "main.log"), "utf8");
  for (const event of ["startup", "window close blocked", "before-quit blocked", "idle dim",
    "render-process-gone", "window-all-closed recreating window"]) {
    assert(log.includes(event), event);
  }
  console.log("PASS window replacement and lifecycle logs");
  quitting = true;
  next.focus();
  next.webContents.sendInputEvent({ type: "keyDown", keyCode: "Escape" });
}

run().catch(error => {
  console.error(error);
  app.exit(1);
});
