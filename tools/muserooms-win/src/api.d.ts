interface Preferences {
  room: string;
  widgets: string;
  minutes: number;
  service: string;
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
    load(): Promise<Standby>;
    choose(kind: "room" | "widgets"): Promise<string | undefined>;
    save(preferences: Preferences): Promise<Standby | string>;
    recognize(recording: ArrayBuffer): Promise<SpeechResult<string>>;
    synthesize(): Promise<SpeechResult<ArrayBuffer>>;
    dimmed(): void;
    hide(): void;
    quit(): void;
  };
}
