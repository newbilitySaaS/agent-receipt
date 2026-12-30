type Phrase = Float32Array[];

// At 16 kHz with a 512-point FFT each bin covers 31.25 Hz.
// Normalize log band energies to compare spectral shape across volume levels.
const edges = [3, 6, 9, 13, 17, 22, 28, 35, 44, 55, 68, 84, 102, 124, 150, 180, 218];

function spectrum(bins: Float32Array) {
  const bands = new Float32Array(edges.length - 1);
  let total = 0;
  for (let i = 0; i < bands.length; i++) {
    let peak = -100;
    for (let j = edges[i]; j < edges[i + 1]; j++) peak = Math.max(peak, bins[j]);
    bands[i] = peak;
    total += peak;
  }
  for (let i = 0; i < bands.length; i++) bands[i] -= total / bands.length;
  const length = Math.hypot(...bands) || 1;
  for (let i = 0; i < bands.length; i++) bands[i] /= length;
  return bands;
}

// Dynamic time warping tolerates modest changes in speaking rate.
// Two rows suffice because only the distance to the template matters.
function phraseDistance(reference: Phrase, spoken: Phrase) {
  const n = reference.length;
  if (spoken.length < n * .65 || spoken.length > n * 1.5) return Infinity;
  let previous = new Float32Array(n + 1).fill(Infinity);
  let row = new Float32Array(n + 1);
  previous[0] = 0;
  for (const frame of spoken) {
    row[0] = Infinity;
    for (let j = 1; j <= n; j++) {
      const sample = reference[j - 1];
      let dot = 0;
      for (let k = 0; k < frame.length; k++) dot += sample[k] * frame[k];
      row[j] = 1 - dot + Math.min(previous[j], previous[j - 1], row[j - 1]);
    }
    [previous, row] = [row, previous];
  }
  return previous[n] / Math.max(n, spoken.length);
}

class WakeListener {
  private stream?: MediaStream;
  private context?: AudioContext;
  private timer?: number;
  private reference?: Phrase;
  private threshold = .18;
  private enabled = false;
  private saving = false;
  private frames: Phrase = [];
  private draft?: Phrase;
  private peak = 0;
  private quiet = 0;
  private generation = 0;

  constructor(private status: (text: string) => void, private wake: () => void, private meter: (level: number, frames: number) => void) {}

  get enrolled() {
    return !!this.reference;
  }

  get autoListen() {
    return this.enabled;
  }

  get pending() {
    return this.saving;
  }

  async restore() {
    try {
      const profile = await window.kiosk.loadWake();
      if (!profile) return;
      this.reference = profile.frames.map(frame => Float32Array.from(frame));
      this.threshold = profile.threshold;
      this.enabled = profile.enabled;
      if (this.enabled && !document.hidden) await this.start();
      else this.status("已加载唤醒词，监听已暂停。");
    } catch {
      this.status("无法读取唤醒词，请重新录制。");
    }
  }

  private async persist(enabled: boolean, reference: Phrase | null = this.reference ?? null) {
    this.saving = true;
    this.status("正在保存唤醒设置…");
    try {
      await window.kiosk.saveWake(reference ? {
        version: 1, frames: reference.map(frame => Array.from(frame)),
        threshold: this.threshold, enabled
      } : null);
      this.reference = reference ?? undefined;
      this.enabled = enabled;
      this.saving = false;
      return true;
    } catch (error) {
      this.pause();
      this.saving = false;
      const reason = String(error);
      if (reason.includes("ENOSPC")) this.status("保存失败，磁盘空间不足。请清理后重试。");
      else if (/EPERM|EACCES/.test(reason)) this.status("保存失败，无法写入应用数据。请检查文件权限。");
      else this.status("唤醒设置保存或回读失败，请查看日志后重试。");
      return false;
    }
  }

  async forget() {
    this.pause();
    if (await this.persist(false, null)) this.status("唤醒词已删除，请重新录制。");
  }

  private micError(reason: string) {
    this.pause();
    window.kiosk.wakeEvent("mic error", reason);
    if (reason === "NotAllowedError") this.status("麦克风权限被拒绝，请在 Windows 隐私设置中允许桌面应用访问麦克风。");
    else if (reason === "NotFoundError") this.status("找不到麦克风，请连接输入设备。");
    else this.status("麦克风不可用，请检查设备连接或占用情况（" + reason + "）。");
  }

  async start() {
    const generation = ++this.generation;
    if (!this.reference) window.kiosk.wakeEvent("wake recording", "request microphone");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });
      if (generation !== this.generation) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      this.stream = stream;
      stream.getAudioTracks()[0].onended = () => {
        if (generation === this.generation) this.micError("track ended");
      };
      const context = this.context = new AudioContext({ sampleRate: 16000 });
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0;
      context.createMediaStreamSource(stream).connect(analyser);
      await context.resume();
      if (generation !== this.generation) return;
      const samples = new Float32Array(analyser.fftSize);
      const bins = new Float32Array(analyser.frequencyBinCount);
      if (this.reference && !this.enabled && !await this.persist(true)) return;
      if (generation !== this.generation) return;
      if (this.reference) window.kiosk.wakeEvent("wake listening");
      else window.kiosk.wakeEvent("wake recording", "microphone ready");
      this.status(this.reference ? "正在监听。" : "正在录制，请说一次唤醒词（1 至 2 秒），然后点「结束并保存」。");
      this.timer = window.setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        let energy = 0;
        for (const sample of samples) energy += sample * sample;
        const level = Math.sqrt(energy / samples.length);
        if (!this.reference && !this.saving && !this.draft) {
          this.peak = Math.max(this.peak, level);
          this.meter(level, this.frames.length);
        }
        if (this.saving || this.draft) return;
        if (level > .012) {
          if (!this.reference && !this.frames.length) {
            window.kiosk.wakeEvent("wake recording", "speech started");
            this.status("已检测到声音，说完请点「结束并保存」。");
          }
          this.quiet = 0;
          analyser.getFloatFrequencyData(bins);
          if (this.frames.length < 81) this.frames.push(spectrum(bins));
        } else if (this.frames.length && ++this.quiet >= 12) {
          this.finishPhrase();
        }
      }, 32);
    } catch (error) {
      if (generation === this.generation) this.micError(error instanceof Error ? error.name : "unknown");
    }
  }

  private finishPhrase() {
    const phrase = this.frames;
    this.frames = [];
    if (this.reference) {
      if (phrase.length >= 10 && phrase.length <= 80 && phraseDistance(this.reference, phrase) < this.threshold) {
        this.wake();
      }
      return;
    }
    if (phrase.length < 10 || phrase.length > 80) {
      window.kiosk.wakeEvent("wake recording", "rejected frames=" + phrase.length);
      this.status(phrase.length < 10 ? "声音太短，请再说一次。" : "声音过长或环境噪声持续，请在安静处再说一次。");
      return;
    }
    this.draft = phrase;
    this.meter(0, phrase.length);
    window.kiosk.wakeEvent("wake recording", "sample ready frames=" + phrase.length);
    this.status("已录到唤醒词，请点「结束并保存」或取消重录。");
  }

  async finish() {
    const phrase = this.draft ?? this.frames;
    window.kiosk.wakeEvent("wake recording", "finish frames=" + phrase.length + " peak=" + this.peak.toFixed(3));
    if (!this.draft && (phrase.length < 10 || phrase.length > 80)) {
      const reason = this.peak <= .012 ? "没有检测到足够响的声音，请检查音量或靠近麦克风。"
        : phrase.length > 80 ? "声音过长或有持续噪声，请在安静处说 1 至 2 秒。" : "有效语音太短，请说 1 至 2 秒。";
      window.kiosk.wakeEvent("wake recording", "save rejected: " + reason);
      this.pause();
      this.status("未保存。" + reason + "请重新录制。");
      return;
    }
    const generation = this.generation;
    if (!await this.persist(true, phrase)) return;
    this.frames = [];
    this.draft = undefined;
    this.quiet = 0;
    if (generation !== this.generation) {
      this.status("唤醒词已保存，麦克风已断开，请恢复监听。");
      return;
    }
    window.kiosk.wakeEvent("wake listening");
    this.status("录制成功，已保存并回读验证。返回待机后说唤醒词，重启后自动监听。");
  }

  pause() {
    this.generation++;
    this.draft = undefined;
    this.peak = 0;
    window.clearInterval(this.timer);
    this.stream?.getTracks().forEach(track => track.stop());
    void this.context?.close();
    this.stream = undefined;
    this.context = undefined;
    this.frames = [];
    this.quiet = 0;
  }

  async stop() {
    if (!this.reference) window.kiosk.wakeEvent("wake recording", "cancelled");
    this.pause();
    if (this.reference && !await this.persist(false)) return;
    this.status(this.reference ? "已停止监听，保留唤醒词。点击恢复监听可重新启用开机监听。" : "已取消录制。");
  }

  get active() {
    return !!this.stream;
  }
}
