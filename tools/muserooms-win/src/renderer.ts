const { kiosk } = window;
const element = (id: string) => document.getElementById(id)!;
const dialog = document.querySelector("dialog")!;
const imagePath = element("imagePath") as HTMLInputElement;
const jsonPath = element("jsonPath") as HTMLInputElement;
const minutes = element("minutes") as HTMLInputElement;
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
      room: imagePath.value, widgets: jsonPath.value, minutes: minutes.valueAsNumber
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
  hide.disabled = listen.disabled = recognize.disabled = speak.disabled = true;
}

function done(message: string) {
  voiceStatus.textContent = message;
  indicator.textContent = "";
  hide.disabled = listen.disabled = recognize.disabled = speak.disabled = false;
}

recognize.onclick = async () => {
  busy("正在识别，请说话…");
  try {
    done(await kiosk.recognize());
  } catch {
    done("语音识别暂不可用。");
  }
};

speak.onclick = () => {
  const voice = window.speechSynthesis?.getVoices().find(item =>
    item.localService && /^zh[-_]CN/i.test(item.lang));
  if (!voice) {
    done("未找到本地简体中文语音，请安装中文语音包后重试。");
    return;
  }
  const utterance = new SpeechSynthesisUtterance("你好，我在这里。现在是" +
    new Date().toLocaleTimeString("zh-CN", { hour: "numeric", minute: "numeric" }));
  utterance.lang = "zh-CN";
  utterance.voice = voice;
  utterance.onend = () => done("朗读完成。");
  utterance.onerror = () => done("朗读失败，请检查语音包和音频设备。");
  busy("正在朗读…");
  speechSynthesis.speak(utterance);
};
