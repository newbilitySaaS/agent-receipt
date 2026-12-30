# Android to Windows

The Android display centers a 3:1 room and slides between widgets, avatar and conversation. On a 3:2 Surface this MVP keeps two text widgets visible alongside a static room. It replaces the Android widget stack and scheduled WebViews with plain text from local JSON. The now-playing card shows the idle state.

Sources — [Android README](https://github.com/muserooms/android#readme), [rooms](https://github.com/muserooms/android/blob/main/docs/rooms.md), [widgets](https://github.com/muserooms/android/blob/main/docs/widgets.md), [kiosk](https://github.com/muserooms/android/blob/main/docs/kiosk.md), [module layout](https://github.com/muserooms/android/blob/main/docs/development.md).

| Android module | Windows equivalent in this MVP |
| --- | --- |
| service | Electron main process in src/main.ts handles lifecycle, files and settings. A sandboxed preload exposes selected operations through contextBridge. |
| ui | index.html and src/renderer.ts render standby, local time, cards and settings. Native file dialogs run in the main process. |
| screen | style.css uses viewport dimensions, orientation queries and scalable cards. Chromium handles Windows display scaling. |
| kiosk | BrowserWindow kiosk and fullscreen flags remove chrome. Electron requests display wakefulness. Renderer input resets a dim timer. Android device-owner restrictions would require separate Windows administration. |
| audio | Web Audio captures 16 kHz audio for local template matching. A versioned wake.json persists normalized features, threshold and the listening preference across restarts. The default route hands the microphone to the installed Muse desktop client using Windows UI Automation and a global shortcut fallback. Win32 enumerates package windows, tracks new foreground call candidates and requests maximization and topmost placement if native expansion leaves a gap. Window bounds cannot verify avatar content. A persistent capsule without accessible hangup state requires manual return. In custom mode, MediaRecorder captures WebM/Opus and the main process calls configurable recognition, chat completions and synthesis endpoints. Web Audio plays the response. Music remains a placeholder. |

## Remaining work

Estimates are relative engineering difficulty for a working Windows integration, assuming access to compatible services and test devices.

| Feature deferred | Difficulty | What drives the estimate |
| --- | --- | --- |
| Muse gadget protocol pairing | Very high | Establish Windows SDK or protocol support, implement onboarding, secure credential storage, session recovery and validate against a device. |
| Production wake word | High | The prototype learns a single utterance. Reliable far-field operation still needs noise and echo handling, false-trigger measurements across speakers and Surface power tests. |
| Bluetooth music | High | Validate Windows Bluetooth audio receiver support, audio routing, track metadata and playback controls across different phones. |
| Phone gate | Medium–high | Track a selected paired phone through disconnects and suspend, then enforce presence at conversation start. iPhone call and notification integration adds separate permissions and device testing. |

Generated room videos, voice conversations and captions, remotely supplied widgets, notices, scheduled content, machine-wide startup and OS-level lockdown are also outside this standby port.

## Kiosk recovery

The former last-window handler quit unconditionally. Ordinary close and unsolicited quit requests are now blocked. Losing the window recreates it. Idle only dims. Focus, display topology, lock and suspend events are diagnostic. Electron requests display wakefulness while visible. Windows controls physical panel power and session termination.

- [electron-log](https://github.com/megahertz/electron-log) supplies synchronous rotating files and uncaught exception and rejection handling. Electron supplies renderer console errors and process termination details.
- [respawn](https://github.com/mafintosh/respawn) manages the source or packaged kiosk as a child of a separate Node process (Electron’s built-in runtime by default). It provides restart scheduling and a rapid failure limit without a separate service installation. An unexpected exit, including status zero, triggers retries after 2, 5, then 15 seconds, up to five rapid retries. Explicit exit, duplicate launch and Windows session end signal a stop. Terminating the entire process tree also ends supervision.
- [watchdog-timer](https://www.npmjs.com/package/watchdog-timer) tracks 5-second IPC heartbeats independently of the event loop under observation. Two consecutive 30-second misses trigger main process replacement or renderer crash and reload. Another missed renderer check replaces the window if recovery stalls. A renderer crash normally reloads after 1.5 seconds. Recovery clears in-memory voice enrollment.

The source-only `npm run start:node` comparison uses npm’s Node executable for supervision. The launcher passes the Electron executable and absolute app path through to every spawn so stock Electron loads the project. Windows Task Scheduler owns the interactive supervisor independently of the invoking process. The sign-in option opens the same launcher. The scheduled PowerShell action stays alive for the supervisor lifetime, so include both processes when measuring Windows memory.

The logger explicitly sets the app name before electron-log resolves file transport metadata. Task Scheduler can start outside the project, where inferring the name from package.json fails. Every supervised launch inherits the original log directory.

Linux fault injection exercised process termination, suspended processes and simulated power events. Native Windows sleep, display power transitions, K1 recognition and playback and the Surface resource budget require hardware validation.
