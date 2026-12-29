const { kiosk } = window;
const element = (id: string) => document.getElementById(id)!;
const dialog = document.querySelector("dialog")!;
const imagePath = element("imagePath") as HTMLInputElement;
const jsonPath = element("jsonPath") as HTMLInputElement;
const minutes = element("minutes") as HTMLInputElement;
const service = element("service") as HTMLInputElement;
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
  listener.stop();
  dialog.close();
  kiosk.hide();
};
element("quit").onclick = () => kiosk.quit();
element("settings").onclick = () => {
  imagePath.value = current.room;
  jsonPath.value = current.widgets;
  minutes.value = String(current.minutes);
  service.value = current.service;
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
element("cancel").onclick = () => dialog.close();

document.querySelector("form")!.onsubmit = async event => {
  event.preventDefault();
  if (save.disabled) return;
  save.disabled = true;
  try {
    const result = await kiosk.save({
      room: imagePath.value, widgets: jsonPath.value, minutes: minutes.valueAsNumber,
      service: service.value.trim()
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

kiosk.load().then(display).catch(() => {
  element("warning").textContent = "无法加载，请重启 MuseRooms。";
});

const hide = element("hide") as HTMLButtonElement;
const listen = element("listen") as HTMLButtonElement;
const recognize = element("recognize") as HTMLButtonElement;
const speak = element("speak") as HTMLButtonElement;
const voiceStatus = element("voiceStatus");
const indicator = element("listening");
let wakeTimeout: number | undefined;

const listener = new WakeListener(message => {
  window.clearTimeout(wakeTimeout);
  voiceStatus.textContent = message;
  listen.textContent = listener.active ? "停止监听" : "录制唤醒词";
  indicator.textContent = listener.active ? "麦克风已开启" : "";
  recognize.disabled = speak.disabled = listener.active;
}, () => {
  restartTimer();
  voiceStatus.textContent = indicator.textContent = "已唤醒，正在监听";
  window.clearTimeout(wakeTimeout);
  wakeTimeout = window.setTimeout(() => {
    if (listener.active) indicator.textContent = "麦克风已开启";
  }, 3500);
});

listen.onclick = async () => {
  if (listener.active) {
    listener.stop();
    return;
  }
  hide.disabled = listen.disabled = recognize.disabled = speak.disabled = true;
  voiceStatus.textContent = "正在打开麦克风…";
  await listener.start();
  hide.disabled = listen.disabled = false;
};

function busy(message: string) {
  voiceStatus.textContent = indicator.textContent = message;
  service.disabled = save.disabled = hide.disabled = true;
  listen.disabled = recognize.disabled = speak.disabled = true;
}

function done(message: string) {
  voiceStatus.textContent = message;
  indicator.textContent = "";
  service.disabled = save.disabled = hide.disabled = false;
  listen.disabled = recognize.disabled = speak.disabled = false;
}

function serviceSaved() {
  if (service.value.trim() === current.service) return true;
  voiceStatus.textContent = "请先保存新的 K1 地址，再打开设置测试。";
  return false;
}

let recorder: MediaRecorder | undefined;
let playback: AudioBufferSourceNode | undefined;
let cancelled = false;

dialog.addEventListener("close", () => {
  cancelled = true;
  recorder?.stop();
  playback?.stop();
});

async function recordSentence() {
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
      recognize.textContent = "停止并识别";
      recognize.disabled = false;
      timer = window.setTimeout(() => mic.stop(), 6000);
    });
  } finally {
    window.clearTimeout(timer);
    recorder = undefined;
    stream.getTracks().forEach(track => track.stop());
    recognize.textContent = "识别一句话";
  }
}

recognize.onclick = async () => {
  if (recorder) {
    recorder.stop();
    return;
  }
  if (!serviceSaved()) return;
  cancelled = false;
  busy("正在打开麦克风…");
  try {
    const recording = await recordSentence();
    if (cancelled || !recording) return done("录音已取消。");
    if (!recording.size) return done("未录到声音，请检查麦克风。");
    busy("K1 正在识别…");
    const result = await kiosk.recognize(await recording.arrayBuffer());
    done("error" in result ? result.error : result.value);
  } catch {
    done("录音或提交失败，请检查麦克风和录音权限。");
  }
};

speak.onclick = async () => {
  if (!serviceSaved()) return;
  cancelled = false;
  busy("K1 正在合成语音…");
  let context: AudioContext | undefined;
  try {
    context = new AudioContext();
    await context.resume();
    const result = await kiosk.synthesize();
    if ("error" in result) return done(result.error);
    if (cancelled) return done("朗读已取消。");
    const source = context.createBufferSource();
    source.buffer = await context.decodeAudioData(result.value);
    if (cancelled) return done("朗读已取消。");
    source.connect(context.destination);
    busy("正在朗读…");
    await new Promise<void>(resolve => {
      source.onended = () => resolve();
      source.start();
      playback = source;
    });
    done(cancelled ? "朗读已取消。" : "朗读完成。");
  } catch {
    done("朗读失败，请检查 K1 返回的音频格式和本机播放设备。");
  } finally {
    playback = undefined;
    await context?.close();
  }
};
