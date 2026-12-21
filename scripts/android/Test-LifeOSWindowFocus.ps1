# Synthetic WindowManager records only. No device or ADB server needed.
$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot 'LifeOS.Android.Common.ps1')
$visible = ' Window #0 Window{abc u0 com.lifeos.personal/.MainActivity}:'
$focused = '  mCurrentFocus=Window{1ab u0 com.lifeos.personal/.MainActivity}'
$other = '  mCurrentFocus=Window{abc u10 example.other/.MainActivity}'
$resumed = '  mFocusedApp=ActivityRecord{123 u0 com.lifeos.personal/.MainActivity}'
$checks = @(
  @{ lines=@($other,$visible); expected='example.other' }
  @{ lines=@($visible,$other); expected='example.other' }
  @{ lines=@($focused,$other); expected='' }
  @{ lines=@($visible,$resumed); expected='' }
  @{ lines=@('mCurrentFocus=null',$resumed); expected='' }
  @{ lines=@('mCurrentFocus=Window{abc u0 NotificationShade}',$resumed); expected='' }
  @{ lines=@($visible,$focused); expected='com.lifeos.personal' }
  @{ lines=@(); expected='' }
)
foreach ($check in $checks) {
  if ((Get-LifeOSWindowFocus -Lines $check.lines) -cne $check.expected) { throw 'Window focus regression failed.' }
}
"Passed $($checks.Count) synthetic foreground checks."

# Exercise only the startup wait. Shadow the device lookup in a child scope.
& {
  function Get-LifeOSForegroundPackage {
    param([string]$Serial)
    $state.calls++
    if ($state.calls -ge $state.ready) { return 'com.lifeos.personal' }
    return 'another.app'
  }
  foreach ($threshold in 1, 2, 6, 7) {
    $state = @{ calls = 0; ready = $threshold }
    $failed = $false
    try { Wait-LifeOSLaunchFocus -Serial 'synthetic' }
    catch {
      if ($_.Exception.Message -notlike 'LifeOS is not the foreground*') { throw }
      $failed = $true
    }
    if ($failed -ne ($threshold -gt 6) -or $state.calls -ne [Math]::Min(6, $threshold)) {
      throw 'Wrong startup focus decision.'
    }
  }
  'Passed 4 synthetic startup focus checks.'
}

# A card with the same accessible label as a tab must never receive the tap.
foreach ($order in 'Home,Finance,Quick add transaction,Vault','Home,Finance,Vault,Quick add transaction') {
  $tabs = ($order.Split(',') | ForEach-Object {
    '<node content-desc="' + $_ + '" clickable="true" enabled="true" />'
  }) -join ''
  [xml]$fixture = '<root><node content-desc="Finance" clickable="true" enabled="true" /><node id="tabs">' + $tabs + '</node></root>'
  $selected = Find-LifeOSTab -Nodes ($fixture.SelectNodes('//node')) -Label 'Finance'
  if (!$selected -or $selected.ParentNode.GetAttribute('id') -ne 'tabs') { throw 'Selected the wrong Finance target' }
  $duplicate = $selected.CloneNode($true)
  [void]$selected.ParentNode.AppendChild($duplicate)
  if (Find-LifeOSTab -Nodes ($fixture.SelectNodes('//node')) -Label 'Finance') { throw 'Accepted ambiguous Finance targets' }
}
Write-Output 'Passed Polar tab checks for both navigation orders.'
