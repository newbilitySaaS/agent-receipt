# Run without a desktop or a signed-in Muse account.
$ErrorActionPreference = 'Stop'
$script = Get-Content -Raw -Encoding UTF8 "$PSScriptRoot/../muse.ps1"
$tree = [scriptblock]::Create($script).Ast
foreach ($function in $tree.FindAll({
    param($node)
    $node -is [Management.Automation.Language.FunctionDefinitionAst] -and
        $node.Name -in 'Select-Call', 'Test-Coverage'
}, $true)) {
    . ([scriptblock]::Create($function.Extent.Text))
}
Add-Type -Path "$PSScriptRoot/../muse-window.cs"
$confirmed = @{}
$shown = @{}
$baseline = @{ chat = $true }
$chat = @{ Key = 'chat'; Foreground = $true; Mute = $true }
$call = @{ Key = 'call'; Foreground = $true; New = $true }
if (Select-Call @($chat)) { throw 'Chat mistaken for call' }
if ((Select-Call @($chat, $call)).Key -ne 'call') { throw 'Missed new foreground capsule' }
$shown.call = $call
$call.Foreground = $false
if (!(Select-Call @($call))) { throw 'Lost capsule on blur' }
$call.End = $true
if (!(Select-Call @($call))) { throw 'Missed hangup control' }
$call.End = $false
if (Select-Call @($chat, $call)) { throw 'Missed hangup inside retained window' }
$target = @(0, 0, 2736, 1824)
$rect = @{ Left = 0; Top = 0; Right = 2736; Bottom = 1824 }
if (!(Test-Coverage $rect)) { throw 'Missed full display' }
$rect.Bottom = 1750
if (Test-Coverage $rect) { throw 'Missed taskbar gap' }
'PASS Muse selection, hangup and physical display bounds'
