const { kiosk } = window;
const element = (id: string) => document.getElementById(id)!;
const dialog = document.querySelector("dialog")!;
const imagePath = element("imagePath") as HTMLInputElement;
const jsonPath = element("jsonPath") as HTMLInputElement;
const minutes = element("minutes") as HTMLInputElement;
const mode = element("mode") as HTMLSelectElement;
const fields = ["asr", "tts", "chat", "model"] as const;
const input = (id: typeof fields[number]) => element(id) as HTMLInputElement;
const call = element("call") as HTMLButtonElement;

function showMode() {
  element("custom").hidden = mode.value !== "custom";
  element("museHint").hidden = mode.value !== "muse";
  (element("audioSettings") as HTMLDetailsElement).open = mode.value === "custom";
}
mode.onchange = showMode;
const save = element("save") as HTMLButtonElement;
let current: Preferences;
let timer: number | undefined;

function restartTimer() {
  document.body.classList.remove("dim");
  window.clearTimeout(timer);
  if (current?.minutes) {
    timer = window.setTimeout(() => {
      document.body.classList.add("dim");
      kiosk.dimmed();
    }, current.minutes * 60000);
  }
}

for (const event of ["pointerdown", "pointermove", "wheel", "keydown"]) {
  window.addEventListener(event, restartTimer, { passive: true });
}

const clockFormat = new Intl.DateTimeFormat("zh-CN", { hourCycle: "h23", hour: "2-digit", minute: "2-digit" });
const dateFormat = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric", weekday: "long", month: "long", day: "numeric"
});

function tick() {
  const now = new Date();
  element("clock").textContent = clockFormat.format(now);
  element("date").textContent = dateFormat.format(now);
  window.setTimeout(tick, 60000 - now.getSeconds() * 1000 - now.getMilliseconds());
}
tick();

function display(data: Standby) {
  current = data.preferences;
  (element("room") as HTMLImageElement).src = data.image;
  element("brief").textContent = data.morningBrief;
  element("news").textContent = data.newsSummary;
  element("warning").textContent = data.warning ? "已使用默认内容。" + data.warning : "";
  restartTimer();
}

element("hide").onclick = () => {
  listener.pause();
  updateControls();
  indicator.textContent = "";
  dialog.close();
  kiosk.hide();
};
element("quit").onclick = () => kiosk.quit();
element("settings").onclick = () => {
  imagePath.value = current.room;
  jsonPath.value = current.widgets;
  minutes.value = String(current.minutes);
  mode.value = current.mode;
  for (const name of fields) input(name).value = current[name];
  showMode();
  element("error").textContent = "";
  dialog.showModal();
};

async function choose(kind: "room" | "widgets", input: HTMLInputElement) {
  const path = await kiosk.choose(kind);
  if (path) input.value = path;
}

element("chooseRoom").onclick = () => choose("room", imagePath);
element("chooseWidgets").onclick = () => choose("widgets", jsonPath);
element("resetRoom").onclick = () => imagePath.value = "";
element("resetWidgets").onclick = () => jsonPath.value = "";
element("cancel").onclick = () => {
  if (listener.active && !listener.enrolled) void changeWake("stop");
  dialog.close();
};

document.querySelector("form")!.onsubmit = async event => {
  event.preventDefault();
  if (save.disabled || changingWake || (listener.active && !listener.enrolled)) return;
  save.disabled = true;
  try {
    const result = await kiosk.save({
      room: imagePath.value, widgets: jsonPath.value, minutes: minutes.valueAsNumber,
      mode: mode.value === "custom" ? "custom" : "muse",
      asr: input("asr").value.trim(), tts: input("tts").value.trim(),
      chat: input("chat").value.trim(), model: input("model").value.trim()
    });
    if (typeof result === "string") {
      element("error").textContent = result;
      return;
    }
    display(result);
    dialog.close();
  } catch {
    element("error").textContent = "无法保存设置，请检查磁盘权限。";
  } finally {
    save.disabled = false;
  }
};

kiosk.load().then(async data => {
  display(data);
  await listener.restore();
  ready = true;
  updateControls();
}).catch(() => {
  element("warning").textContent = "无法加载，请重启 MuseRooms。";
});

let ready = false;
let changingWake = false;
const forget = element("forget") as HTMLButtonElement;
const hide = element("hide") as HTMLButtonElement;
const listen = element("listen") as HTMLButtonElement;
const recognize = element("recognize") as HTMLButtonElement;
const speak = element("speak") as HTMLButtonElement;
const voiceStatus = element("voiceStatus");
const finishWake = element("finishWake") as HTMLButtonElement;
const enrollment = element("enrollment");
const level = element("level") as HTMLMeterElement;
const duration = element("duration");
const indicator = element("listening");
let wakeTimeout: number | undefined;

function updateControls() {
  const locked = !ready || changingWake || listener.pending;
  const recording = listener.active && !listener.enrolled;
  enrollment.hidden = !recording;
  finishWake.disabled = listen.disabled = forget.disabled = locked;
  call.disabled = hide.disabled = locked || recording;
  save.disabled = recording || changingWake;
  (element("cancel") as HTMLButtonElement).disabled = changingWake;
  recognize.disabled = speak.disabled = locked || listener.active;
  forget.hidden = !listener.enrolled;
  if (listener.active) listen.textContent = listener.enrolled ? "停止监听" : "取消录制";
  else listen.textContent = listener.enrolled ? "恢复监听" : "录制唤醒词";
}

const listener = new WakeListener(message => {
  window.clearTimeout(wakeTimeout);
  voiceStatus.textContent = message;
  indicator.textContent = listener.active ? "麦克风已开启" : "";
  updateControls();
}, () => {
  if (!save.disabled && !changingWake && !dialog.open && !document.hidden) {
    kiosk.wakeEvent("wake detected");
    void runVoice("call");
  }
}, (rms, frames) => {
  level.value = Math.min(100, Math.round(500 * rms));
  duration.textContent = frames > 80 ? "录音过长，请取消重录" : "· 有效语音 " + (frames * .032).toFixed(1) + " 秒";
});
updateControls();

async function changeWake(action: "start" | "stop" | "forget" | "finish") {
  changingWake = true;
  updateControls();
  try {
    if (action === "start") voiceStatus.textContent = "正在打开麦克风…";
    await listener[action]();
    if (action === "start" && !enrollment.hidden) finishWake.scrollIntoView({ block: "center" });
  } finally {
    changingWake = false;
    updateControls();
  }
}

listen.onclick = () => changeWake(listener.active ? "stop" : "start");
finishWake.onclick = () => changeWake("finish");
forget.onclick = () => changeWake("forget");

document.addEventListener("visibilitychange", () => {
  if (ready && !document.hidden && !save.disabled && !changingWake && listener.autoListen && !listener.active) {
    void changeWake("start");
  }
});

function busy(message: string) {
  voiceStatus.textContent = indicator.textContent = message;
  mode.disabled = call.disabled = save.disabled = hide.disabled = true;
  forget.disabled = listen.disabled = recognize.disabled = speak.disabled = true;
  for (const name of fields) input(name).disabled = true;
}

let recorder: MediaRecorder | undefined;
let playback: AudioBufferSourceNode | undefined;
let cancelled = false;

dialog.addEventListener("close", () => {
  if (dialog.open) return;
  cancelled = true;
  recorder?.stop();
  playback?.stop();
});

async function recordSentence(test: boolean) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
  let timer: number | undefined;
  try {
    if (cancelled) return;
    const mic = new MediaRecorder(stream, { mimeType: "audio/webm;codecs=opus" });
    recorder = mic;
    const chunks: Blob[] = [];
    return await new Promise<Blob>((resolve, reject) => {
      mic.ondataavailable = event => chunks.push(event.data);
      mic.onerror = reject;
      mic.onstop = () => resolve(new Blob(chunks));
      mic.start();
      busy("请说一句话，最多录制 6 秒。");
      if (test) {
        recognize.textContent = "停止并识别";
        recognize.disabled = false;
      }
      timer = window.setTimeout(() => mic.stop(), 6000);
    });
  } finally {
    window.clearTimeout(timer);
    recorder = undefined;
    stream.getTracks().forEach(track => track.stop());
    recognize.textContent = "识别一句话";
  }
}

async function playReply(text?: string) {
  busy("正在合成语音…");
  const result = await kiosk.synthesize(text);
  if ("error" in result) return result.error;
  if (cancelled) return "朗读已取消。";
  const context = new AudioContext();
  try {
    await context.resume();
    const source = context.createBufferSource();
    source.buffer = await context.decodeAudioData(result.value);
    if (cancelled) return "朗读已取消。";
    source.connect(context.destination);
    busy("正在朗读…");
    await new Promise<void>(resolve => {
      source.onended = () => resolve();
      source.start();
      playback = source;
    });
    return cancelled ? "朗读已取消。" : "朗读完成。";
  } catch {
    return "朗读失败，请检查音频格式和本机播放设备。";
  } finally {
    playback = undefined;
    await context.close();
  }
}

type Action = "call" | "recognize" | "speak";

async function perform(action: Action) {
  if (action === "call" && current.mode === "muse") return kiosk.callMuse();
  if (action === "speak") return playReply();
  busy("正在打开麦克风…");
  const recording = await recordSentence(action === "recognize");
  if (cancelled || !recording) return "录音已取消。";
  if (!recording.size) return "未录到声音，请检查麦克风。";
  busy("正在识别…");
  const recognized = await kiosk.recognize(await recording.arrayBuffer());
  if ("error" in recognized) return recognized.error;
  if (action === "recognize") return recognized.value;
  if (cancelled) return "呼叫已取消。";
  busy("正在等待模型回复…");
  const reply = await kiosk.answer(recognized.value);
  if ("error" in reply) return reply.error;
  if (cancelled) return "呼叫已取消。";
  return playReply(reply.value);
}

async function runVoice(action: Action) {
  if (save.disabled) return;
  if (dialog.open && (mode.value !== current.mode || fields.some(name => input(name).value.trim() !== current[name]))) {
    voiceStatus.textContent = "请先保存语音设置，再打开设置测试。";
    return;
  }
  const resume = listener.active;
  if (resume) listener.pause();
  restartTimer();
  window.clearTimeout(wakeTimeout);
  cancelled = false;
  busy("正在呼叫…");
  let message: string;
  try {
    message = await perform(action);
  } catch {
    message = "语音操作失败，请检查应用、麦克风和设备权限。";
  }
  if (action === "call" && current.mode === "muse" && dialog.open) dialog.close();
  if (resume) await listener.start();
  mode.disabled = save.disabled = false;
  updateControls();
  for (const name of fields) input(name).disabled = false;
  if (resume && !listener.active) message += " 监听恢复失败，请重新打开麦克风。";
  voiceStatus.textContent = message;
  indicator.textContent = action === "call" ? message : "";
  wakeTimeout = window.setTimeout(() => {
    indicator.textContent = listener.active ? "麦克风已开启" : "";
  }, 8000);
  restartTimer();
}

call.onclick = () => runVoice("call");
recognize.onclick = () => recorder ? recorder.stop() : runVoice("recognize");
speak.onclick = () => runVoice("speak");
