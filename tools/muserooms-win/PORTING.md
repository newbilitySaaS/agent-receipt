# Android to Windows

The Android display centers a 3:1 room and slides between widgets, avatar and conversation. On a 3:2 Surface this MVP keeps two text widgets visible alongside a static room. It replaces the Android widget stack and scheduled WebViews with plain text from local JSON. The now-playing card shows the idle state.

Sources — [Android README](https://github.com/muserooms/android#readme), [rooms](https://github.com/muserooms/android/blob/main/docs/rooms.md), [widgets](https://github.com/muserooms/android/blob/main/docs/widgets.md), [kiosk](https://github.com/muserooms/android/blob/main/docs/kiosk.md), [module layout](https://github.com/muserooms/android/blob/main/docs/development.md).

| Android module | Windows equivalent in this MVP |
| --- | --- |
| service | Electron main process in src/main.ts handles lifecycle, files and settings. A sandboxed preload exposes four operations through contextBridge. |
| ui | index.html and src/renderer.ts render standby, local time, cards and settings. Native file dialogs run in the main process. |
| screen | style.css uses viewport dimensions, a full-bleed image and scalable cards. Chromium handles Windows display scaling. |
| kiosk | BrowserWindow kiosk and fullscreen flags remove chrome. Electron requests display wakefulness. Renderer input resets a dim timer. Android device-owner restrictions would require separate Windows administration. |
| audio | The idle card represents playback state visually. There is no audio engine in this build. |

## Remaining work

Estimates are relative engineering difficulty for a working Windows integration, assuming access to compatible services and test devices.

| Feature deferred | Difficulty | What drives the estimate |
| --- | --- | --- |
| Muse gadget protocol pairing | Very high | Establish Windows SDK or protocol support, implement onboarding, secure credential storage, session recovery and validate against a device. |
| Wake word | High | Select a licensed detector, integrate continuous microphone capture, suppress playback echo and measure false triggers and power use on Surface hardware. |
| Bluetooth music | High | Validate Windows Bluetooth audio receiver support, audio routing, track metadata and playback controls across different phones. |
| Phone gate | Medium–high | Track a selected paired phone through disconnects and suspend, then enforce presence at conversation start. iPhone call and notification integration adds separate permissions and device testing. |

Generated room videos, voice conversations and captions, remotely supplied widgets, notices, scheduled content, machine-wide startup and OS-level lockdown are also outside this standby port.
