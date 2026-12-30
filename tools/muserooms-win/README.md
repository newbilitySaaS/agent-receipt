# MuseRooms for Windows

Standby display for a Surface Pro 6 (12.3 inches, 2736 × 1824 landscape or 1824 × 2736 portrait). Electron supplies a frameless kiosk window, native Windows file pickers and consistent Chromium layout across display scaling levels. Its bundled runtime costs disk space but lets us package x64 from Linux and run on the Surface without installing a separate web runtime.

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

Copy the entire `MuseRooms-win32-x64` folder to the tablet. The executable is unsigned. The packaged app includes Electron. Standby and wake detection work offline. The default call route uses the installed Windows Muse app. Custom calls use the configured network services.

## Controls and data

- Tap the sliders at top right to open settings. Browse for files, then tap **保存**. **重置** clears a path so the next save restores that sample. **取消** discards edits.
- Press **Esc** to quit the app or tap the bottom-right 64 × 64 CSS pixels on standby and confirm **退出**. Windows shortcuts and system controls remain available. This kiosk runs in the user’s desktop session.
- After five idle minutes the app darkens the screen with a black overlay. Touch, pointer movement, scrolling or a key restores brightness. Set 0 to disable dimming or choose 1–1440 whole minutes. Electron requests that Windows keep the display awake while running. The overlay leaves hardware brightness and Windows power policies alone.
- Use a PNG or JPEG up to 16 MiB for the room. A landscape 3:2 image with the avatar right of center works best. The image fills the room area and crops at the edges.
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

**Portrait** — Rotate the tablet or resize the viewport. The room and Chinese clock/date stay at the top, with full-width cards stacked below. Rotation keeps the current settings and listening session.

**Settings** — A dark dialog over the room shows both selected paths, Browse and Reset controls, an idle timeout and Cancel and Save buttons.

## 语音呼叫

Windows 设置中允许桌面应用访问麦克风。打开右上角设置，选择呼叫模式并保存。升级后默认“接入 Muse”，旧 K1 地址迁移为两个完整接口。可以先重新打开设置，点击 **立即呼叫** 验证保存的模式。

### 接入 Muse（默认，实验性）

1. 在 Surface 安装并打开 Windows 版 Muse，登录 Ada 所在账号，确认当前助手是 Ada。允许麦克风，手动试拨并挂断。保持 Muse 运行。
2. 在 Muse 的 Settings → Keyboard shortcuts 中确认 Ctrl+Alt+Shift+空格已绑定到通话，先在其他窗口前台试一次。该默认键来自[第三方 Windows 指南](https://pachipachi-chomolungma.doorblog.jp/archives/16251589.html)，需要按实际版本核实。
3. 唤醒后 MuseRooms 暂停监听并隐藏。Windows PowerShell 在本次呼叫期间通过 UI Automation 查找 Facebook.Muse 的窗口，必要时通过开始菜单应用 ID 启动。优先调用可见的语音通话按钮，找不到时发送一次通话快捷键。
4. 手动和唤醒呼叫都会先枚举 Muse 包的可见窗口和按钮。查看 main.log 的 Muse UI before、after、selected。日志记录进程号、窗口句柄、类名、尺寸、前台状态、按钮数量和通话相关匹配片段。无挂断控件时尝试识别新出现的前台浮窗或新增的通话标题、麦克风控件，这种判断可能误选弹窗。
5. 优先请求展开头像或全屏。窗口未覆盖显示器时尝试最大化、置顶和设为显示器物理边界。横屏检查 coverage target=0,0,2736,1824 和 actual，covers=True 只表示外框覆盖屏幕，需肉眼核实动态头像。固定尺寸或内部留白时请用 Muse 自带的展开控件。
6. 连续五次失去通话证据后尝试恢复窗口和待机监听。未识别到候选窗口时约 25 秒后返回，helper closed 4 表示超时。无挂断控件且浮窗常驻时，在 Muse 挂断后按 Ctrl+Alt+Home 或点托盘“显示 MuseRooms”返回。Windows 7.19 的控件和实际头像效果仍需真机验证。

### 自定义呼叫模型

填写完整的 HTTP(S) 识别、模型、朗读接口以及模型名称。使用免密 OpenAI 兼容服务，地址只含主机、端口及路径。K1 默认根地址为 `http://10.0.0.144:9882`。模型接口需自行配置，例如自建服务的 `/v1/chat/completions`。每次唤醒独立录制 6 秒，识别文本作为一条 user 消息发送至模型，读取非流式 choices[0].message.content 交给朗读服务。每个请求超时 30 秒。

### 本地唤醒及独立测试

1. 点击 **录制唤醒词**，等提示出现后，在安静处说一次“你好小木”，时长约 1 至 2 秒，然后停顿半秒。观察音量条和有效语音时长。第一段有效声音会暂存到内存，点击 **结束并保存** 写入并回读。取消录制会丢弃样本。v0.4.0 及更早版本没有保存样本，升级后需要录一次。
2. 看到“录制成功，已保存并回读验证”后点 **保存** 返回待机画面。模板独立保存，重启后自动监听。用相近的语速重复唤醒词。匹配成功时恢复亮度并呼叫已保存的模式。设置窗口打开时暂停触发，返回待机后生效。通话结束会重新打开麦克风。相似声音可能误触发，环境噪声可能导致漏检。
3. 点击 **停止监听** 再测试其他功能。停止监听会保留模板并关闭重启监听。点击 **恢复监听** 重新启用。隐藏到托盘时临时暂停，恢复窗口后继续。要换词，请先点 **删除唤醒词** 再录制。
4. 点击 **识别一句话**，看到录音提示再说话。6 秒后自动提交，也可以提前点击 **停止并识别**。录音中点击 **取消** 会丢弃本次录音。应用将单句 WebM/Opus 音频作为 multipart 文件提交至 `POST /v1/audio/transcriptions`，由 `sensevoice-int8` 识别，在设置中显示返回的文字。
5. 点击 **测试朗读**，应用将包含当前时间的中文短句发送至 `POST /v1/audio/speech`，请求 `fish-s3-pro`、音色“筠有归”和 WAV 音频。K1 负责 Kokoro 回退，客户端用 Web Audio 播放返回的音频。无需安装 Windows 中文语音包或配置密钥。
6. “无法连接”时检查地址和局域网。请求超过 30 秒会提示超时。识别或合成服务返回错误时会显示 HTTP 状态码，未识别到文字时可重新录音。

本机 `%APPDATA%\muserooms-win\wake.json` 存放归一化频谱特征、匹配阈值（默认 0.18）和监听开关。原始唤醒录音仅在内存处理。重启后检查 `logs\main.log` 中的 `wake template loaded` 和 `wake listening`。待机时说出唤醒词，应记录 `wake detected`，挂断后再次出现 `wake listening`。若出现 `mic error`，检查麦克风和 Windows 权限。

Run `npm run test:wake` to exercise enrollment, restart and detection across fresh Electron processes with a synthetic microphone and a mock call. It also checks explicit pause, permission denial, deletion and corrupt data recovery.

## Credits

Based on [MuseRooms Android](https://github.com/muserooms/android), MIT, © 2026 Atsushi Nakamura and Tsuyoshi Tsurushima. See [upstream license](LICENSE.upstream) and [porting notes](PORTING.md). The red panda room is an original AI-generated placeholder. Meta’s logo, characters and sounds are excluded. This independent port has no Meta affiliation.

## Windows installer and tray

Install NSIS 3.x and add its folder to PATH. Run `npm run installer:win` to create `out\MuseRooms-Setup-0.4.2-x64.exe`. Close any running copy before installing or uninstalling. Run the installer as the current user and open **MuseRooms** from Start. The default location is `%LOCALAPPDATA%\Programs\MuseRooms`.

Choose **显示设置 → 隐藏到托盘** to return to the desktop and allow normal display sleep. Click the red panda in the notification area to restore fullscreen. Right-click it to toggle **登录时启动** (packaged Windows app only) or quit. Sign-in launch is off by default. Remove the installed app from Windows Settings → Apps. Preferences are retained.

## 0.4.2 守护启动

- 先退出旧版和手动直启的实例。安装版从开始菜单打开，源码版运行上面的 `npm start`（编译后也可用 `npx electron .`）。两者都自动启用守护。命令返回只代表启动器完成交接。
- Windows 使用当前登录用户的交互式计划任务 `MuseRooms-<SID>` 或 `MuseRooms-Source-<SID>`，允许电池供电，无执行时限。请用同一个已登录桌面的用户启动。托盘“登录时启动”仍为可选项，登录后启动器也会把守护进程交给计划任务。任务按需运行，无额外登录触发器。卸载时移除安装版任务。源码测试结束后可在任务计划程序中删除对应 Source 任务。
- 在 `main.log` 中，启动器显示 `supervised: false`，交接后应出现另一个 PID 和 `supervised: true`。在 `watchdog.log` 中检查 `appPath`，源码应指向含 package.json 的目录，安装版应指向 resources\app.asar。守护进程每次启动子进程都传入此绝对路径。
- `watchdog.log` 的 `logDirectory` 是本次启动共用的日志目录。即使计划任务从项目目录外启动，`main.log` 也应包含与 `watching kiosk` 行末 PID 对应的 `startup`、`renderer ready` 和变暗后的 `idle dim`。强制结束 kiosk 后用新 PID 再检查一次。
- 观察至少 3 分钟。日志应在首次收到心跳时记录 `heartbeat received`，之后每 12 次记录一次（约 60 秒）。同一 PID 的 received 应从 1 增至 12、24、36。期间不应出现 `main missed heartbeat`、`restart scheduled` 或 PID 更换。异常重启后新 PID 从 1 开始。
- 远程执行测试时，等启动命令返回后结束远程任务，再按上述方法核对计划任务及心跳。直接运行 supervisor 脚本会跳过计划任务交接。

### 守护进程内存对比

源码版可以分别用 `npm start`（Electron 内置 Node 模式）和 `npm run start:node`（npm 使用的独立 Node）启动。每轮先从托盘退出旧实例。查看 `watchdog.log` 中的 `runtime`，前者应为 electron.exe，后者应为 node.exe。两者的 `kioskExecutable` 都应为 electron.exe。安装版使用内置运行时读取 app.asar。

两轮均关闭语音监听，使用相同的图片、方向和缩放，静置同样长的时间。在任务管理器「详细信息」中用相同的专用工作集列比较 kiosk 及其子进程、守护进程和计划任务的 PowerShell 总和。Linux 的两轮测试中独立 Node 降低了守护进程 RSS，但整个进程树的 PSS 上升约 20 MiB，因此默认保留内置运行时。

## Surface 验收与排查

1. 退出旧版，安装 0.4.2，从开始菜单启动。在设置中把变暗时间改为 1 分钟，保存后让设备保持唤醒，静置 15–30 分钟。屏幕应变暗，触摸中央后时钟应显示当前时间。
2. 试用 Alt+F4、切换窗口、隐藏到托盘并恢复、锁屏解锁、睡眠唤醒和旋转。检查每次返回后的时钟与卡片。托盘右键 **打开日志文件夹** 可查看 `%APPDATA%\muserooms-win\logs`。在 `main.log` 中确认 `idle dim` 前后主进程 PID 相同，期间没有新的 `startup` 或 `renderer ready`。启动时出现一次 `launcher handoff` 属于正常交接。
3. 从 `watchdog.log` 最后一条 `watching kiosk` 行末读取主进程 PID。任务管理器 → 详细信息，核对该 PID 对应 MuseRooms.exe，单独结束它。保留方括号内 pid 所指的守护进程。几秒后应自动回到全屏，日志出现 `unexpected`、`restart scheduled` 和新的 `watching kiosk`。用 `main.log` 最后一条 `renderer ready` 行末的 PID 重复测试，应看到 `render-process-gone` 和新的 `renderer ready`，主进程 PID 保持不变。
4. 用 Esc、右下角确认或托盘 **退出** 主动退出，等待 30 秒，确认没有重启。若仍有异常，保存两份日志和发生时间。每个日志由 electron-log 在约 2 MiB 时轮转。

Run `npm run test:kiosk` in a graphical session for the isolated lifecycle regression test. It exercises close and quit interception, simulated power events, dimming, renderer crash recovery, window recreation and log output. Use a normal source or installed launch to exercise the external supervisor. The isolated regression test bypasses it to operate on its own Electron process.
