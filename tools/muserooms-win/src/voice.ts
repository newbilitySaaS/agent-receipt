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
  private frames: Phrase = [];
  private quiet = 0;
  private generation = 0;

  constructor(private status: (text: string) => void, private wake: () => void) {}

  async start() {
    const generation = ++this.generation;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      });
      if (generation !== this.generation) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      this.stream = stream;
      stream.getAudioTracks()[0].onended = () => this.stop("麦克风已断开。");
      const context = this.context = new AudioContext({ sampleRate: 16000 });
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0;
      context.createMediaStreamSource(stream).connect(analyser);
      await context.resume();
      if (generation !== this.generation) return;
      const samples = new Float32Array(analyser.fftSize);
      const bins = new Float32Array(analyser.frequencyBinCount);
      this.status(this.reference ? "正在监听。" : "请说唤醒词，时长约 1 至 2 秒。");
      this.timer = window.setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        let energy = 0;
        for (const sample of samples) energy += sample * sample;
        const voiced = energy / samples.length > .012 ** 2;
        if (voiced) {
          this.quiet = 0;
          analyser.getFloatFrequencyData(bins);
          if (this.frames.length < 81) this.frames.push(spectrum(bins));
        } else if (this.frames.length && ++this.quiet >= 12) {
          this.finishPhrase();
        }
      }, 32);
    } catch {
      if (generation === this.generation) this.stop("无法使用麦克风，请检查设备和权限。");
    }
  }

  private finishPhrase() {
    const phrase = this.frames;
    this.frames = [];
    if (phrase.length < 10 || phrase.length > 80) {
      if (!this.reference) this.status("录音过短或过长，请在安静环境中再说一次。");
      return;
    }
    if (!this.reference) {
      this.reference = phrase;
      this.status("录制成功。请返回待机界面后重复唤醒词。");
    } else if (phraseDistance(this.reference, phrase) < .18) {
      this.wake();
    }
  }

  pause() {
    this.generation++;
    window.clearInterval(this.timer);
    this.stream?.getTracks().forEach(track => track.stop());
    void this.context?.close();
    this.stream = undefined;
    this.context = undefined;
    this.frames = [];
    this.quiet = 0;
  }

  stop(message = "监听已停止，唤醒词已清除。") {
    this.pause();
    this.reference = undefined;
    this.status(message);
  }

  get active() {
    return !!this.stream;
  }
}
