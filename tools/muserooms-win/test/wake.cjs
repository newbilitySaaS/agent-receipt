// Run with Node. Each stage boots a new Electron process against the same profile.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { once } = require("node:events");
const { spawnSync } = require("node:child_process");
const { setTimeout: wait } = require("node:timers/promises");
const root = path.resolve(__dirname, "..");

function makeMicrophone(file) {
  // A repeatable one-second tone followed by silence, looped by Chromium.
  const rate = 44100;
  const data = Buffer.alloc(44 + 4 * rate);
  data.write("RIFF");
  data.writeUInt32LE(data.length - 8, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(rate, 24);
  data.writeUInt32LE(rate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(data.length - 44, 40);
  for (let i = 0; i < rate; i++) {
    data.writeInt16LE(Math.round(12000 * Math.sin(2 * Math.PI * 440 * i / rate)), 44 + i * 2);
  }
  fs.writeFileSync(file, data);
}

function run() {
  fs.mkdirSync(path.join(root, "out"), { recursive: true });
  const dir = fs.mkdtempSync(path.join(root, "out", "wake-"));
  makeMicrophone(path.join(dir, "mic.wav"));
  for (const stage of ["failed", "enroll", "restart", "paused", "denied", "delete", "corrupt"]) {
    const file = path.join(dir, "wake.json");
    if (stage === "failed") fs.mkdirSync(file + ".tmp");
    if (stage === "corrupt") fs.writeFileSync(file, '{"version":1,"frames":[]}');
    const result = spawnSync(require("electron"), [__filename, dir, stage], {
      stdio: "inherit", timeout: 25000
    });
    assert.equal(result.status, 0, stage);
    const log = fs.readFileSync(path.join(dir, "logs", "main.log"), "utf8");
    const events = log.split("[pid=" + result.pid + "]").slice(1).join("");
    if (stage === "enroll") {
      assert.match(events, /wake recording.*microphone ready/);
      assert.match(events, /wake recording.*finish frames=/);
      assert.match(events, /wake template saved and verified/);
      assert.equal(JSON.parse(fs.readFileSync(file)).threshold, .18);
    }
    if (stage === "failed") {
      assert.match(events, /wake template write failed/);
      assert(!fs.existsSync(file));
      fs.rmdirSync(file + ".tmp");
    }
    if (stage === "restart") {
      assert.match(events, /wake template loaded/);
      assert.match(events, /wake listening/);
      assert.match(events, /wake detected/);
    }
    if (stage === "paused") assert.doesNotMatch(events.split("wake template saved")[0], /wake listening/);
    if (stage === "denied") assert.match(events, /mic error/);
    if (stage === "delete") assert(!fs.existsSync(file));
    if (stage === "corrupt") assert.match(events, /wake template unreadable/);
    console.log("PASS", stage);
  }
}

async function stageTest(app, dir, stage) {
  app.setPath("userData", dir);
  app.setAppPath(root);
  process.env.MUSEROOMS_LIFECYCLE_TEST = "1";
  app.commandLine.appendSwitch("use-fake-device-for-media-stream");
  app.commandLine.appendSwitch("use-file-for-fake-audio-capture", path.join(dir, "mic.wav"));
  if (stage === "denied") {
    await app.whenReady();
    require("electron").session.defaultSession.setPermissionRequestHandler((_, __, callback) => callback(false));
  } else {
    app.commandLine.appendSwitch("use-fake-ui-for-media-stream");
  }
  // Keep the regression isolated from a signed-in Muse client on Windows.
  require("../dist/muse").callMuse = async () => "mock call";
  const created = once(app, "browser-window-created");
  require("../dist/main");
  const [, win] = await created;
  const wc = win.webContents;
  await once(wc, "did-finish-load");
  const js = code => wc.executeJavaScript(code, true);
  async function until(condition) {
    for (let i = 0; i < 120; i++) {
      if (await js(condition)) return;
      await wait(80);
    }
    throw new Error(stage + " timed out: " + condition + " " + await js("voiceStatus.textContent"));
  }
  await until("!listen.disabled");
  if (stage === "enroll" || stage === "failed") {
    await js("settings.click(); listen.click()");
    await until("!enrollment.hidden && !finishWake.disabled && level.value > 0");
    await until("voiceStatus.textContent.includes('已录到')");
    assert(!fs.existsSync(path.join(dir, "wake.json")));
    await js("finishWake.click()");
    if (stage === "failed") {
      await until("voiceStatus.textContent.includes('失败') && !listen.disabled");
      return;
    }
    await until("voiceStatus.textContent.includes('录制成功') && !save.disabled");
    await js("save.click()");
    await until("!document.querySelector('dialog').open");
  } else if (stage === "restart") {
    await until("voiceStatus.textContent === 'mock call'");
    await js("settings.click(); hide.click()");
    await until("document.hidden");
    app.emit("second-instance");
    await until("listen.textContent === '停止监听' && !listen.disabled");
    await js("settings.click(); listen.click()");
    await until("listen.textContent === '恢复监听' && !listen.disabled");
  } else if (stage === "paused") {
    assert.equal(await js("listen.textContent"), "恢复监听");
    await js("settings.click(); listen.click()");
    await until("listen.textContent === '停止监听' && !listen.disabled");
  } else if (stage === "denied") {
    await until("voiceStatus.textContent.includes('麦克风')");
  } else if (stage === "delete") {
    await js("settings.click(); forget.click()");
    await until("forget.hidden && !listen.disabled");
  } else {
    assert.equal(await js("listen.textContent"), "录制唤醒词");
  }
}

if (process.versions.electron) {
  const { app } = require("electron");
  stageTest(app, ...process.argv.slice(2)).then(() => app.exit(0)).catch(error => {
    console.error(error);
    app.exit(1);
  });
} else {
  run();
}
