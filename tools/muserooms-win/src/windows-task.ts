import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";

// Register on demand in the signed-in user's desktop session. The scheduler
// owns the process tree even when a remote runner tears down the launcher.
const registerAndRun = `
$ErrorActionPreference = 'Stop'
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$name = $env:MUSEROOMS_TASK_PREFIX + $sid
$service = New-Object -ComObject Schedule.Service
$service.Connect()
$folder = $service.GetFolder('\\')
$task = $service.NewTask(0)
$task.Principal.UserId = $sid
$task.Principal.LogonType = 3 # TASK_LOGON_INTERACTIVE_TOKEN
$task.Settings.DisallowStartIfOnBatteries = $false
$task.Settings.StopIfGoingOnBatteries = $false
$task.Settings.ExecutionTimeLimit = 'PT0S'
# Parallel launches let Electron's single-instance lock restore a hidden window.
$task.Settings.MultipleInstances = 0
$action = $task.Actions.Create(0)
$action.Path = Join-Path $PSHOME 'powershell.exe'
$action.Arguments = $env:MUSEROOMS_TASK_ARGUMENTS
$registered = $folder.RegisterTaskDefinition($name, $task, 6, $sid, $null, 3)
$running = $registered.Run($null)
Write-Output $name
`;

export async function runWindowsTask(runtime: string, args: string[], packaged: boolean) {
  const powershell = join(process.env.SystemRoot!, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  // PowerShell literal strings preserve spaces, dollar signs and apostrophes.
  const command = [runtime, ...args]
    .map(value => "'" + value.replaceAll("'", "''") + "'").join(" ");
  // A pipeline keeps the scheduled action alive for the GUI subsystem executable.
  const setup = runtime === process.execPath ? "$env:ELECTRON_RUN_AS_NODE='1'; " : "";
  const action = "-NoProfile -NonInteractive -WindowStyle Hidden -Command "
    + setup + "& " + command + " | Out-Null; exit $LASTEXITCODE";
  const { stdout } = await promisify(execFile)(powershell, [
    "-NoProfile", "-NonInteractive", "-Command", registerAndRun
  ], {
    windowsHide: true,
    env: {
      ...process.env,
      MUSEROOMS_TASK_PREFIX: packaged ? "MuseRooms-" : "MuseRooms-Source-",
      MUSEROOMS_TASK_ARGUMENTS: action
    }
  });
  return stdout.trim();
}
