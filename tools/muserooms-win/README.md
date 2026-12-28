# MuseRooms for Windows

Offline standby display for a Surface Pro 6 in landscape (12.3 inches, 2736 × 1824). Electron supplies a frameless kiosk window, native Windows file pickers and consistent Chromium layout across display scaling levels. Its bundled runtime costs disk space but lets us package x64 from Linux and run on the Surface without installing a separate web runtime.

## Run on Windows

Install Node.js 24 LTS x64 with npm. From the repository root in PowerShell, run the following. The first install and launch need internet access to download dependencies and Electron.

```powershell
cd tools\muserooms-win
npm ci
npm run typecheck
npm start
```

To compile only, run `npm run build`. To make and launch the portable Windows build, close the development window and run these commands from the same directory.

```powershell
npm run package:win
.\out\MuseRooms-win32-x64\MuseRooms.exe
```

Copy the entire `MuseRooms-win32-x64` folder to the tablet. The executable is unsigned. The packaged app includes Electron and runs offline.

## Controls and data

- Tap the sliders at top right to open settings. Browse for files, then tap **Save**. **Reset** clears a path so the next save restores that sample. **Cancel** discards edits.
- Press **Esc** to quit the app or tap the bottom-right 64 × 64 CSS pixels on standby. Windows shortcuts and system controls remain available. This kiosk runs in the user’s desktop session.
- After five idle minutes the app darkens the screen with a black overlay. Touch, pointer movement, scrolling or a key restores brightness. Set 0 to disable dimming or choose 1–1440 whole minutes. Electron requests that Windows keep the display awake while running. The overlay leaves hardware brightness and Windows power policies alone.
- Use a PNG or JPEG up to 16 MiB for the room. A landscape 3:2 image with the avatar right of center works best. The image fills the screen and crops at the edges.
- Choose a UTF-8 JSON file up to 256 KiB containing two nonempty strings. Copy [widgets.json](widgets.json) to an editable location or use this example. Longer text scrolls inside each card.

```json
{
  "morningBrief": "Bring an umbrella this afternoon.",
  "newsSummary": "The library opens a new reading room today."
}
```

The app reads files on launch and on Save. Save again to refresh edited content. Preferences live in `settings.json` under Electron's per-user app data directory (normally `%APPDATA%\muserooms-win`). Keep the original files in place. If one goes missing, standby shows the corresponding sample and a warning. Invalid selections prevent saving.

## Screenshot descriptions

**Standby** — A red panda in a window seat overlooks a sunrise. A large 24-hour local clock and date sit at top left. Translucent morning brief and news cards appear below, with an idle now-playing card at the bottom. The sliders button sits above the mountain view.

**Settings** — A dark dialog over the room shows both selected paths, Browse and Reset controls, an idle timeout and Cancel and Save buttons.

## Credits

Based on [MuseRooms Android](https://github.com/muserooms/android), MIT, © 2026 Atsushi Nakamura and Tsuyoshi Tsurushima. See [upstream license](LICENSE.upstream) and [porting notes](PORTING.md). The red panda room is an original AI-generated placeholder. Meta’s logo, characters and sounds are excluded. This independent port has no Meta affiliation.

## Windows installer and tray

Install NSIS 3.x and add its folder to PATH. Run `npm run installer:win` to create `out\MuseRooms-Setup-0.1.0-x64.exe`. Close any running copy before installing or uninstalling. Run the installer as the current user and open **MuseRooms** from Start. The default location is `%LOCALAPPDATA%\Programs\MuseRooms`.

Choose **Settings → Hide to tray** to return to the desktop and allow normal display sleep. Click the red panda in the notification area to restore fullscreen. Right-click it to toggle **Start at sign-in** (packaged Windows app only) or quit. Sign-in launch is off by default. Remove the installed app from Windows Settings → Apps. Preferences are retained.
