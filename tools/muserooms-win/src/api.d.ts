interface Preferences {
  room: string;
  widgets: string;
  minutes: number;
}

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
    recognize(): Promise<string>;
    dimmed(): void;
    hide(): void;
    quit(): void;
  };
}
