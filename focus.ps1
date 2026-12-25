# Open or focus DeepSeek Harness from a notification click.
# Registered as the dsh-notify: protocol handler; see index.js.
# ASCII-only on purpose so no UTF-8 BOM is required.

$ErrorActionPreference = 'Continue'

# Record invocations before doing anything else, so a failure inside Add-Type is
# still visible in focus.log.
$stateDir = Join-Path $env:LOCALAPPDATA 'dsh-desktop-notifications'
$logPath = Join-Path $stateDir 'focus.log'
try {
  if (-not (Test-Path -LiteralPath $stateDir)) { New-Item -ItemType Directory -Path $stateDir -Force | Out-Null }
  Add-Content -LiteralPath $logPath -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss.fff') invoked args=[$($args -join ' ')]" -Encoding UTF8
} catch {
}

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
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint attach, uint attachTo, bool want);
  [DllImport("user32.dll")] static extern bool SwitchToThisWindow(IntPtr h, bool altTab);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowTextLength(IntPtr h);

  public static IntPtr FindMainWindow() {
    IntPtr best = IntPtr.Zero;
    int bestScore = 0;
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
      int score = 0;
      if (IsWindowVisible(h)) score += 2;
      if (title.ToString().IndexOf("DeepSeek Harness", StringComparison.Ordinal) >= 0) score += 2;
      if (score > bestScore) { bestScore = score; best = h; }
      return true;
    }, IntPtr.Zero);
    return best;
  }

  public static uint PidOf(IntPtr h) {
    uint pid;
    GetWindowThreadProcessId(h, out pid);
    return pid;
  }

  public static string TitleOf(IntPtr h) {
    var t = new StringBuilder(256);
    GetWindowText(h, t, 256);
    return t.ToString();
  }

  public static string ForegroundName() {
    try {
      uint p;
      GetWindowThreadProcessId(GetForegroundWindow(), out p);
      return System.Diagnostics.Process.GetProcessById((int)p).ProcessName;
    } catch {
      return "?";
    }
  }

  public static bool Reveal(IntPtr h) {
    // A hidden (tray) window needs SW_SHOW; a minimized one needs SW_RESTORE.
    ShowWindow(h, IsIconic(h) ? 9 : 5);
    ShowWindow(h, 5);
    BringWindowToTop(h);
    SetForegroundWindow(h);
    if (GetForegroundWindow() == h) return true;

    // Fallback: attach to the current foreground thread and ask again.
    IntPtr fg = GetForegroundWindow();
    uint fgPid, targetPid;
    uint fgThread = GetWindowThreadProcessId(fg, out fgPid);
    uint targetThread = GetWindowThreadProcessId(h, out targetPid);
    if (fgThread != 0 && targetThread != 0 && fgThread != targetThread) {
      AttachThreadInput(fgThread, targetThread, true);
      BringWindowToTop(h);
      SetForegroundWindow(h);
      AttachThreadInput(fgThread, targetThread, false);
    }
    if (GetForegroundWindow() == h) return true;

    // Last resort: the classic "treat it as an Alt+Tab switch" call.
    SwitchToThisWindow(h, true);
    return GetForegroundWindow() == h;
  }
}
"@

$stateDir = Join-Path $env:LOCALAPPDATA 'dsh-desktop-notifications'
$logPath = Join-Path $stateDir 'focus.log'

function Write-FocusLog([string]$line) {
  try {
    if (-not (Test-Path -LiteralPath $stateDir)) { New-Item -ItemType Directory -Path $stateDir -Force | Out-Null }
    $entry = "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss.fff') $line"
    Add-Content -LiteralPath $logPath -Value $entry -Encoding UTF8
    $info = Get-Item -LiteralPath $logPath
    if ($info.Length -gt 65536) {
      $tail = Get-Content -LiteralPath $logPath -Tail 200
      Set-Content -LiteralPath $logPath -Value $tail -Encoding UTF8
    }
  } catch {
  }
}

$argText = ($args -join ' ')
$hwnd = [DshFocus]::FindMainWindow()
if ($hwnd -ne [IntPtr]::Zero) {
  $before = "visible=$([DshFocus]::IsWindowVisible($hwnd)) iconic=$([DshFocus]::IsIconic($hwnd)) fg=$([DshFocus]::ForegroundName())"
  $ok = [DshFocus]::Reveal($hwnd)
  $after = "visible=$([DshFocus]::IsWindowVisible($hwnd)) iconic=$([DshFocus]::IsIconic($hwnd)) fg=$([DshFocus]::ForegroundName())"
  Write-FocusLog "click=[$argText] found hwnd=$hwnd title=[$([DshFocus]::TitleOf($hwnd))] before($before) after($after) ok=$ok"
  exit 0
}

Write-FocusLog "click=[$argText] no DeepSeek Harness window found; starting the app"

# Not running: start the executable the plugin recorded next to its state.
$config = Join-Path $stateDir 'focus.json'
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
