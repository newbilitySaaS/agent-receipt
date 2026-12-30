# Windows PowerShell 5.1. Only inspect top-level windows owned by the Muse package.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
trap {
    [Console]::WriteLine("helper error line=$($_.InvocationInfo.ScriptLineNumber) type=$($_.Exception.GetType().Name)")
    exit 1
}
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms
Add-Type -Path $env:MUSE_WINDOW_SOURCE
$stop = [Console]::OpenStandardInput().ReadAsync([byte[]]::new(1), 0, 1)
$target = [int[]]($env:MUSE_SCREEN -split ',')
$package = Get-AppxPackage -Name Facebook.Muse | Select-Object -First 1
if (!$package) { exit 2 }
$button = [Windows.Automation.PropertyCondition]::new(
    [Windows.Automation.AutomationElement]::ControlTypeProperty,
    [Windows.Automation.ControlType]::Button)
$previous = @{}
$confirmed = @{}
$baseline = @{}
$roles = [ordered]@{
    End = 'hang[ -]?up|end[ -]?(voice |audio |video )?call|leave[ -]?call|disconnect call|挂断|结束(语音|视频)?通话|结束呼叫|掛斷|結束通話'
    Shrink = 'exit[ -]?full[ -]?screen|collapse (call|avatar)|退出全屏|收起(通话|头像)'
    Full = 'full[ -]?screen|expand (call|avatar)|全屏|展开(通话|头像)|全螢幕'
    Mute = 'mute|microphone|静音|麦克风|麥克風'
    Start = '^(start (a )?voice call|call muse|语音通话|发起语音通话|呼叫 Muse)(\s*\(.*\))?$'
}

function Get-Snapshot($phase) {
    $ids = @(Get-Process -ErrorAction SilentlyContinue | Where-Object {
        $_.Path -and $_.Path.StartsWith($package.InstallLocation + '\', [StringComparison]::OrdinalIgnoreCase)
    } | ForEach-Object { $_.Id })
    $foreground = [MuseWindow]::GetForegroundWindow()
    foreach ($native in [MuseWindow]::Visible($ids)) {
        $key = "$($native.Pid):$($native.Handle)"
        $bounds = $native.Bounds()
        $info = @{
            Key = $key; Native = $native; Foreground = $native.Handle -eq $foreground
            New = !$baseline.ContainsKey($key); TitleCall = $false
        }
        $labels = @()
        $className = 'unknown'
        try {
            $root = [Windows.Automation.AutomationElement]::FromHandle($native.Handle)
            $className = $root.Current.ClassName
            $info.TitleCall = $root.Current.Name -match 'voice call|audio call|in call|通话|通話'
            foreach ($control in $root.FindAll([Windows.Automation.TreeScope]::Descendants, $button)) {
                $item = $control.Current
                $name = $item.Name
                $id = $item.AutomationId
                # Only log call-related labels. Other buttons can contain private chat names.
                $label = 'other'
                foreach ($role in $roles.Keys) {
                    if ($name -match $roles[$role] -or $id -match $roles[$role]) {
                        $label = "$role=$($Matches[0])"
                        if ($role -eq 'End' -or ($item.IsEnabled -and !$item.IsOffscreen)) {
                            $info[$role] = $control
                        }
                        break
                    }
                }
                $labels += $label
            }
        } catch {
            $labels += "UIA-$($_.Exception.GetType().Name)"
        }
        $matched = @($labels | Where-Object { $_ -ne 'other' }) -join ','
        $summary = "pid:hwnd=$key class=$className rect=$bounds foreground=$($info.Foreground) buttons=$($labels.Count) [$matched]"
        if ($previous[$key] -ne $summary) {
            [Console]::WriteLine("$phase $summary")
            $previous[$key] = $summary
        }
        $info
    }
}

function Invoke-Button($control) {
    if (!$control) { return $false }
    $action = $null
    if (!$control.TryGetCurrentPattern([Windows.Automation.InvokePattern]::Pattern, [ref]$action)) {
        return $false
    }
    $action.Invoke()
    return $true
}

function Select-Call($windows) {
    # The voice capsule can expose no UIA buttons. Prefer a distinct call
    # surface over a main chat window that mirrors its mute/hangup controls.
    $best = $null
    $score = 0
    foreach ($item in $windows) {
        $rank = 0
        if ($item.End) { $confirmed[$item.Key] = $true }
        if ($confirmed[$item.Key] -and !$item.End) { continue }
        if ($item.New -and ($item.Foreground -or $shown.ContainsKey($item.Key))) { $rank = 1 }
        if (($item.Foreground -or $shown.ContainsKey($item.Key)) -and ($item.Mute -or $item.TitleCall) -and !$baseline[$item.Key]) { $rank = 2 }
        if ($item.End) { $rank = 3 }
        if ($item.New -and ($item.TitleCall -or $item.Mute -or $item.End)) { $rank = 4 }
        if ($rank -gt $score) { $score = $rank; $best = $item }
    }
    return $best
}

function Test-Coverage($rect) {
    return ($rect.Left -le $target[0] -and $rect.Top -le $target[1] -and
        $rect.Right -ge ($target[0] + $target[2]) -and $rect.Bottom -ge ($target[1] + $target[3]))
}

function Show-Call($item) {
    $native = $item.Native
    $native.Focus()
    if (!$item.Shrink -and $item.Full) {
        try {
            $item.Expanded = Invoke-Button $item.Full
            if ($item.Expanded) {
                Write-Output "expand requested $($item.Key)"
                Start-Sleep -Milliseconds 500
            }
        } catch { Write-Output 'expand failed' }
    }
    if (!(Test-Coverage ($native.Bounds()))) {
        $native.Maximize()
        Start-Sleep -Milliseconds 250
        $pinned = $native.Pin($target[0], $target[1], $target[2], $target[3])
        Write-Output "maximize topmost=$pinned"
        Start-Sleep -Milliseconds 350
    }
    $actual = $native.Bounds()
    Write-Output "coverage $($item.Key) target=$env:MUSE_SCREEN actual=$actual covers=$(Test-Coverage $actual)"
}

Write-Output "enumerate before target=$env:MUSE_SCREEN"
$windows = @(Get-Snapshot 'before')
if (!$windows.Count) {
    $app = Get-StartApps | Where-Object { $_.AppID -like ($package.PackageFamilyName + '!*') } | Select-Object -First 1
    if (!$app) { exit 2 }
    Start-Process explorer.exe ('shell:AppsFolder\' + $app.AppID)
    $startup = [DateTime]::UtcNow.AddSeconds(10)
    do {
        Start-Sleep -Milliseconds 500
        $windows = @(Get-Snapshot 'launch')
    } until ($windows.Count -or $stop.IsCompleted -or [DateTime]::UtcNow -gt $startup)
}
if (!$windows.Count) { exit 2 }
foreach ($window in $windows) {
    $baseline[$window.Key] = [bool]($window.Mute -or $window.TitleCall)
    if ($window.End) { exit 3 }
}
$invoked = $false
foreach ($window in $windows) {
    if ($stop.IsCompleted) { exit 0 }
    if (Invoke-Button $window.Start) {
        $invoked = $true
        Write-Output 'voice-button'
        break
    }
}
if (!$invoked) {
    if ($stop.IsCompleted) { exit 0 }
    [Windows.Forms.SendKeys]::SendWait('^%+ ')
    Write-Output 'shortcut'
}

$deadline = [DateTime]::UtcNow.AddSeconds(25)
$shown = @{}
$missing = 0
$candidate = ''
try {
    while (!$stop.IsCompleted) {
        Start-Sleep -Milliseconds 700
        $windows = @(Get-Snapshot 'after')
        $active = Select-Call $windows
        if (!$active) {
            $candidate = ''
            if (!$shown.Count -and [DateTime]::UtcNow -gt $deadline) {
                Write-Output "timeout windows=$($windows.Count) no call evidence"
                exit 4
            }
            if ($shown.Count) {
                $missing++
                if ($missing -ge 5) { Write-Output 'call controls/window gone'; break }
            }
            continue
        }
        $missing = 0
        if ($shown.ContainsKey($active.Key)) {
            if ($active.Full -and !$shown[$active.Key].Full) {
                $shown[$active.Key].Full = $active.Full
                Show-Call $shown[$active.Key]
            }
            continue
        }
        if (!$active.End -and $candidate -ne $active.Key) {
            $candidate = $active.Key
            continue
        }
        Write-Output "selected candidate=$($active.Key) new=$($active.New) hangup=$([bool]$active.End)"
        $shown[$active.Key] = $active
        Show-Call $active
    }
} finally {
    foreach ($item in $shown.Values) {
        try {
            if ($item.Expanded) {
                $current = $windows | Where-Object { $_.Key -eq $item.Key }
                $null = Invoke-Button $current.Shrink
            }
        } catch { Write-Output 'collapse unavailable' }
        $item.Native.Restore()
        Write-Output "restore $($item.Key)"
    }
}
