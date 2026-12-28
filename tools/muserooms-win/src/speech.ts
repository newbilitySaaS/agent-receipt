import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";

// Windows PowerShell loads the installed desktop recognizer for one utterance.
// Keep the script fixed. No user input or microphone data goes on the command line.
const recognizeOnce = `
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech
$culture = [Globalization.CultureInfo]::GetCultureInfo("zh-CN")
$engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new($culture)
try {
  $engine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
  $engine.SetInputToDefaultAudioDevice()
  $result = $engine.Recognize([TimeSpan]::FromSeconds(6))
  if ($result) { [Console]::WriteLine($result.Text) }
} finally {
  $engine.Dispose()
}`;

let recognizing = false;

export async function recognize(): Promise<string> {
  if (recognizing) return "正在识别，请稍候。";
  if (process.platform !== "win32") return "语音识别需要 Windows 中文语音包。";
  recognizing = true;
  try {
    const powershell = join(process.env.SystemRoot!, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const { stdout } = await promisify(execFile)(powershell,
      ["-NoProfile", "-NonInteractive", "-Command", recognizeOnce],
      { windowsHide: true, timeout: 15000, encoding: "utf8" });
    return stdout.trim() ? "识别结果：" + stdout.trim() : "没有听清，请重试。";
  } catch {
    return "识别失败，请检查简体中文语音包、麦克风权限和 Windows PowerShell。";
  } finally {
    recognizing = false;
  }
}
