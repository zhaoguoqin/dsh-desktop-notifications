# Resident toast listener for dsh-desktop-notifications.
#
# Reads one JSON request per line from stdin: {"title":"...","body":"..."}
#
# Windows 10 does not deliver protocol activation from a toast to an unpackaged
# app (and the COM activator interface has no proxy/stub there). What does work
# is the in-process `Activated` event: keep the ToastNotification objects alive
# in this process, and a click on the visible toast calls OnActivated below.
# On activation we start focus.ps1, which reveals and focuses DeepSeek Harness.
#
# ASCII only, so no UTF-8 BOM is required.

$ErrorActionPreference = 'Continue'

Add-Type @"
using System;
using System.Diagnostics;

public static class DshToastEvents
{
    public static void OnActivated(object sender, object args)
    {
        try
        {
            var script = Environment.GetEnvironmentVariable("DSH_NOTIFY_FOCUS");
            if (string.IsNullOrEmpty(script)) return;
            var psi = new ProcessStartInfo(
                "powershell.exe",
                "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File \"" + script + "\"");
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            Process.Start(psi);
        }
        catch
        {
        }
    }
}
"@

try {
    [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
    [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
} catch {
    exit 1
}

$appId = $env:DSH_NOTIFY_APP_ID
$keep = New-Object System.Collections.ArrayList
$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), [System.Text.Encoding]::UTF8)

while ($true) {
    $line = $stdin.ReadLine()
    if ($null -eq $line) { break }
    if ([string]::IsNullOrWhiteSpace($line)) { continue }
    try {
        $req = $line | ConvertFrom-Json
        $title = [System.Security.SecurityElement]::Escape([string]$req.title)
        $body = [System.Security.SecurityElement]::Escape([string]$req.body)
        $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
        $xml.LoadXml('<toast><visual><binding template="ToastGeneric"><text>' + $title + '</text><text>' + $body + '</text></binding></visual></toast>')
        $toast = New-Object Windows.UI.Notifications.ToastNotification $xml
        $ev = $toast.GetType().GetEvent('Activated')
        if ($null -ne $ev) {
            $handler = [System.Delegate]::CreateDelegate($ev.EventHandlerType, [DshToastEvents].GetMethod('OnActivated'))
            $toast.add_Activated($handler)
        }
        [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)
        [void]$keep.Add($toast)
        if ($keep.Count -gt 40) { $keep.RemoveAt(0) }
    } catch {
    }
}
