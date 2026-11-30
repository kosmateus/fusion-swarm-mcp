/** New read-only adapter, deliberately independent of legacy action helpers. */
export const uiSnapshotScript = `
$ErrorActionPreference = 'Stop'
$OutputEncoding = [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class UiSnapshotWindow {
    [DllImport("user32.dll")]
    public static extern IntPtr GetWindow(IntPtr hWnd, uint command);
}
'@
$request = [Console]::In.ReadToEnd() | ConvertFrom-Json
function Assert-ProcessIdentity {
    $p = Get-Process -Id ([int]$request.processId) -ErrorAction Stop
    if ($p.ProcessName -cne 'Fusion360' -or
        [string]$p.StartTime.ToUniversalTime().Ticks -cne [string]$request.processStartTicks -or
        [string]$p.MainWindowHandle.ToInt64() -cne [string]$request.mainWindowHandle) {
        throw 'Fusion process identity changed'
    }
}
function Read-Text($value) {
    $text = [string]$value
    if ($text.Length -gt 1024) { throw 'UI text bound exceeded' }
    return $text
}
function Read-Modal($element) {
    $value = $element.GetCurrentPropertyValue(
        [System.Windows.Automation.WindowPattern]::IsModalProperty, $true)
    if ($value -eq [System.Windows.Automation.AutomationElement]::NotSupported) {
        return $false
    }
    return [bool]$value
}
Assert-ProcessIdentity
$root = [System.Windows.Automation.AutomationElement]::FromHandle(
    [IntPtr]([long]$request.mainWindowHandle))
if ($null -eq $root -or $root.Current.ProcessId -ne [int]$request.processId) {
    throw 'Fusion window identity mismatch'
}
$walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
$pending = New-Object System.Collections.Queue
$pending.Enqueue(@{ element=$root; parent=$null; depth=0; isMain=$true })
$condition = New-Object System.Windows.Automation.PropertyCondition(
    [System.Windows.Automation.AutomationElement]::ProcessIdProperty,
    [int]$request.processId)
$topWindows = [System.Windows.Automation.AutomationElement]::RootElement.FindAll(
    [System.Windows.Automation.TreeScope]::Children, $condition)
if ($topWindows.Count -gt 32) { throw 'UI window bound exceeded' }
$windows = New-Object System.Collections.ArrayList
$rows = New-Object System.Collections.ArrayList
$truncated = $false
foreach ($window in $topWindows) {
    if ([string]$window.Current.NativeWindowHandle -ceq [string]$request.mainWindowHandle) {
        continue
    }
    if ($pending.Count -ge [int]$request.maxControls) {
        $truncated = $true
        break
    }
    $pending.Enqueue(@{ element=$window; parent=$null; depth=0; isMain=$false })
}
while ($pending.Count -gt 0) {
    $entry = $pending.Dequeue()
    $element = $entry.element
    $current = $element.Current
    if ($current.ProcessId -ne [int]$request.processId) {
        throw 'UI subtree crossed the pinned process'
    }
    $index = $rows.Count
    $isPassword = [bool]$current.IsPassword
    $name = if ($isPassword) { '[redacted]' } else { Read-Text $current.Name }
    if ($null -eq $entry.parent) {
        [void]$windows.Add(@{
            handle=[string]$current.NativeWindowHandle
            root=$index
            isMain=[bool]$entry.isMain
            className=(Read-Text $current.ClassName)
            title=$name
            isModal=(Read-Modal $element)
            ownerHandle=[string]([UiSnapshotWindow]::GetWindow(
                [IntPtr]$current.NativeWindowHandle, 4)).ToInt64()
        })
    }
    $invokePattern = $null
    $invokeAvailable = $element.TryGetCurrentPattern(
        [System.Windows.Automation.InvokePattern]::Pattern, [ref]$invokePattern)
    [void]$rows.Add(@{
        parent=$entry.parent
        runtimeId=@($element.GetRuntimeId() | ForEach-Object { [string]$_ })
        name=$name
        automationId=(Read-Text $current.AutomationId)
        className=(Read-Text $current.ClassName)
        controlType=(Read-Text $current.ControlType.ProgrammaticName)
        enabled=[bool]$current.IsEnabled
        offscreen=[bool]$current.IsOffscreen
        invokeAvailable=[bool]$invokeAvailable
        isPassword=$isPassword
        isModal=(Read-Modal $element)
    })
    $child = $walker.GetFirstChild($element)
    if ($null -ne $child -and $entry.depth -ge [int]$request.maxDepth) {
        $truncated = $true
        continue
    }
    while ($null -ne $child) {
        if ($rows.Count + $pending.Count -ge [int]$request.maxControls) {
            $truncated = $true
            break
        }
        $pending.Enqueue(@{ element=$child; parent=$index; depth=($entry.depth + 1) })
        $child = $walker.GetNextSibling($child)
    }
}
Assert-ProcessIdentity
if ($root.Current.ProcessId -ne [int]$request.processId -or
    [string]$root.Current.NativeWindowHandle -cne [string]$request.mainWindowHandle) {
    throw 'Fusion window identity changed during observation'
}
@{
    requestId=$request.requestId
    documentCreationId=$request.documentCreationId
    processId=[int]$request.processId
    processStartTicks=[string]$request.processStartTicks
    mainWindowHandle=[string]$request.mainWindowHandle
    osBuild=[Environment]::OSVersion.Version.ToString()
    locale=[System.Globalization.CultureInfo]::CurrentUICulture.Name
    windows=@($windows.ToArray())
    controls=@($rows.ToArray())
    truncated=$truncated
} | ConvertTo-Json -Depth 8 -Compress
`;
