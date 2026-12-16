# Open or focus DeepSeek Harness from a notification click.
# Registered as the dsh-notify: protocol handler; see index.js.
# ASCII-only on purpose so no UTF-8 BOM is required.

$ErrorActionPreference = 'SilentlyContinue'

Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;

public class DshFocus {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);

  public static IntPtr FindMainWindow() {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      var cls = new StringBuilder(128);
      GetClassName(h, cls, 128);
      if (cls.ToString() != "Chrome_WidgetWin_1") return true;
      var title = new StringBuilder(256);
      GetWindowText(h, title, 256);
      if (title.Length == 0) return true;
      uint pid;
      GetWindowThreadProcessId(h, out pid);
      try {
        if (System.Diagnostics.Process.GetProcessById((int)pid).ProcessName != "DeepSeek Harness") return true;
      } catch {
        return true;
      }
      found = h;
      return false;
    }, IntPtr.Zero);
    return found;
  }

  public static bool Reveal(IntPtr h) {
    // A hidden (tray) window needs SW_SHOW; a minimized one needs SW_RESTORE.
    if (IsIconic(h)) ShowWindow(h, 9);
    ShowWindow(h, 5);
    BringWindowToTop(h);
    return SetForegroundWindow(h);
  }
}
"@

$hwnd = [DshFocus]::FindMainWindow()
if ($hwnd -ne [IntPtr]::Zero) {
  [DshFocus]::Reveal($hwnd) | Out-Null
  exit 0
}

# Not running: start the executable the plugin recorded next to its state.
$config = Join-Path $env:LOCALAPPDATA 'dsh-desktop-notifications\focus.json'
try {
  $exe = (Get-Content -LiteralPath $config -Raw | ConvertFrom-Json).exe
  if ($exe -and (Test-Path -LiteralPath $exe)) {
    Start-Process -FilePath $exe
    exit 0
  }
} catch {
}

# Last resort: the protocol the Desktop installer registers.
Start-Process 'dsh://notify'
exit 0
