# Windows PowerShell 5.1, invoked only for the duration of a Muse call.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms
$stop = [Console]::OpenStandardInput().ReadAsync([byte[]]::new(1), 0, 1)
$desktop = [Windows.Automation.AutomationElement]::RootElement
$button = [Windows.Automation.PropertyCondition]::new(
    [Windows.Automation.AutomationElement]::ControlTypeProperty,
    [Windows.Automation.ControlType]::Button)
$package = Get-AppxPackage -Name Facebook.Muse | Select-Object -First 1
if (!$package) { exit 2 }

function Get-MuseWindows {
    $ids = @(Get-Process -Name 'Muse*' -ErrorAction SilentlyContinue | Where-Object {
        $_.Path -and $_.Path.StartsWith($package.InstallLocation + '\', [StringComparison]::OrdinalIgnoreCase)
    } | ForEach-Object { $_.Id })
    foreach ($id in $ids) {
        $match = [Windows.Automation.PropertyCondition]::new(
            [Windows.Automation.AutomationElement]::ProcessIdProperty, [int]$id)
        $desktop.FindAll([Windows.Automation.TreeScope]::Children, $match)
    }
}

function Find-Button($window, $pattern) {
    foreach ($control in $window.FindAll([Windows.Automation.TreeScope]::Descendants, $button)) {
        $info = $control.Current
        # A call can remain active while controls are hidden or the window is minimized.
        if ($info.Name -match $pattern -and ($pattern -eq $hangup -or ($info.IsEnabled -and !$info.IsOffscreen))) {
            return $control
        }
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

$start = '^(Start voice call|Start a voice call|Call Muse|语音通话|发起语音通话|呼叫 Muse)(\s*\(.*\))?$'
$hangup = '^(End call|Hang up|Leave call|Disconnect call|结束通话|挂断|挂断电话|结束语音通话)(\s*\(.*\))?$'
$full = '^(Enter full screen|Full screen|Fullscreen|Expand call|Expand avatar|全屏|进入全屏|展开通话|展开头像)$'
$shrink = '^(Exit full screen|Exit fullscreen|Collapse call|Collapse avatar|退出全屏|收起通话|收起头像)$'
$windows = @(Get-MuseWindows)
if (!$windows.Count) {
    $app = Get-StartApps | Where-Object { $_.AppID -like ($package.PackageFamilyName + '!*') } | Select-Object -First 1
    if (!$app) { exit 2 }
    Start-Process explorer.exe ('shell:AppsFolder\' + $app.AppID)
    $startup = [DateTime]::UtcNow.AddSeconds(10)
    do {
        Start-Sleep -Milliseconds 500
        $windows = @(Get-MuseWindows)
    } until ($windows.Count -or $stop.IsCompleted -or [DateTime]::UtcNow -gt $startup)
}
if (!$windows.Count) { exit 2 }
foreach ($window in $windows) {
    if (Find-Button $window $hangup) { exit 3 }
}
# Dispatch exactly once. Retrying after a slow activation could toggle a live call.
$invoked = $false
foreach ($window in $windows) {
    if ($stop.IsCompleted) { exit 0 }
    if (Invoke-Button (Find-Button $window $start)) {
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
$call = $null
$expanded = $false
$restore = $null
$missing = 0
try {
    while (!$stop.IsCompleted) {
        Start-Sleep -Milliseconds 700
        $active = $null
        foreach ($window in Get-MuseWindows) {
            try {
                if (Find-Button $window $hangup) { $active = $window; break }
            } catch [Windows.Automation.ElementNotAvailableException] { continue }
        }
        if (!$active) {
            if (!$call -and [DateTime]::UtcNow -gt $deadline) { exit 4 }
            if ($call) {
                $missing++
                if ($missing -ge 5) { break }
            }
            continue
        }
        $missing = 0
        if ($call) { continue }
        $call = $active
        Write-Output 'connected'
        try {
            $call.SetFocus()
        } catch { }
        try {
            $expanded = Invoke-Button (Find-Button $call $full)
            if ($expanded) { Write-Output 'expanded' }
            elseif (!(Find-Button $call $shrink)) {
                $pattern = $call.GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern)
                $state = [Windows.Automation.WindowVisualState]
                if ($pattern.Current.CanMaximize -and $pattern.Current.WindowVisualState -eq $state::Normal) {
                    $pattern.SetWindowVisualState($state::Maximized)
                    $restore = $pattern
                    Write-Output 'maximized'
                } else { Write-Output 'fixed-size' }
            }
        } catch { Write-Output 'window-unavailable' }
    }
} finally {
    try {
        if ($expanded) { $null = Invoke-Button (Find-Button $call $shrink) }
        if ($restore) { $restore.SetWindowVisualState($state::Normal) }
    } catch [Windows.Automation.ElementNotAvailableException] { }
}
