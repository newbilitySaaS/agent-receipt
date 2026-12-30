interface WakeProfile {
  version: 1;
  frames: number[][];
  threshold: number;
  enabled: boolean;
}

type WakeEvent = "wake recording" | "wake detected" | "mic error" | "wake listening";

interface Preferences {
  room: string;
  widgets: string;
  minutes: number;
  mode: "muse" | "custom";
  asr: string;
  tts: string;
  chat: string;
  model: string;
}

type SpeechResult<T> = { value: T } | { error: string };

interface Standby {
  preferences: Preferences;
  image: string;
  morningBrief: string;
  newsSummary: string;
  warning: string;
}

interface Window {
  kiosk: {
    loadWake(): Promise<WakeProfile | undefined>;
    saveWake(profile: WakeProfile | null): Promise<void>;
    wakeEvent(event: WakeEvent, reason?: string): void;
    load(): Promise<Standby>;
    choose(kind: "room" | "widgets"): Promise<string | undefined>;
    save(preferences: Preferences): Promise<Standby | string>;
    recognize(recording: ArrayBuffer): Promise<SpeechResult<string>>;
    callMuse(): Promise<string>;
    answer(text: string): Promise<SpeechResult<string>>;
    synthesize(text?: string): Promise<SpeechResult<ArrayBuffer>>;
    dimmed(): void;
    hide(): void;
    quit(): void;
  };
}
