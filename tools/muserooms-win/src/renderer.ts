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
    timer = window.setTimeout(() => document.body.classList.add("dim"), current.minutes * 60000);
  }
}

for (const event of ["pointerdown", "pointermove", "wheel", "keydown"]) {
  window.addEventListener(event, restartTimer, { passive: true });
}

const clockFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const dateFormat = new Intl.DateTimeFormat("en-US", {
  weekday: "long", month: "long", day: "numeric"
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
  element("warning").textContent = data.warning ? "Using defaults. " + data.warning : "";
  restartTimer();
}

element("hide").onclick = () => {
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
    element("error").textContent = "Unable to save settings. Check disk access.";
  } finally {
    save.disabled = false;
  }
};

kiosk.load().then(display).catch(() => {
  element("warning").textContent = "Unable to load the display. Restart MuseRooms.";
});
