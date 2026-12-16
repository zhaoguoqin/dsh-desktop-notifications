# DSH status widget: a tiny always-on-top traffic light driven by state.json.
# Launched by the dsh-desktop-notifications Host plugin; not meant to run by hand.

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -Namespace DshWidget -Name Native -MemberDefinition @'
[DllImport("user32.dll", EntryPoint = "GetWindowLongPtrW")]
public static extern IntPtr GetWindowLongPtr(IntPtr hWnd, int nIndex);
[DllImport("user32.dll", EntryPoint = "SetWindowLongPtrW")]
public static extern IntPtr SetWindowLongPtr(IntPtr hWnd, int nIndex, IntPtr dwNewLong);
'@

$statePath = $env:DSH_WIDGET_STATE
$posPath = $env:DSH_WIDGET_POSITION
if ([string]::IsNullOrWhiteSpace($statePath)) { exit 0 }

# One widget per desktop session; a reloaded plugin reuses the running one.
$mutex = New-Object System.Threading.Mutex($false, 'Local\dsh-desktop-notifications-widget')
if (-not $mutex.WaitOne(0)) { exit 0 }

# Record the real pid so the plugin can stop this window on unload.
$pidPath = $env:DSH_WIDGET_PID
if (-not [string]::IsNullOrWhiteSpace($pidPath)) {
  try { Set-Content -LiteralPath $pidPath -Value $PID -Encoding ASCII } catch { }
}

$script:active = 'idle'
$script:dragging = $false
$script:moved = $false
$script:dragStart = $null
$script:formStart = $null

function Read-State {
  try {
    if (-not (Test-Path -LiteralPath $statePath)) { return $null }
    $raw = Get-Content -LiteralPath $statePath -Raw -ErrorAction Stop
    if ([string]::IsNullOrWhiteSpace($raw)) { return $null }
    return $raw | ConvertFrom-Json
  } catch {
    return $null
  }
}

$width = 46
$height = 132

$form = New-Object System.Windows.Forms.Form
$form.FormBorderStyle = 'None'
$form.StartPosition = 'Manual'
$form.TopMost = $true
$form.ShowInTaskbar = $false
$form.BackColor = [System.Drawing.Color]::FromArgb(27, 31, 37)
$form.Opacity = 0.94
$form.Width = $width
$form.Height = $height
$form.Text = 'DSH status'

# Rounded panel so the borderless window does not look like a rectangle.
$path = New-Object System.Drawing.Drawing2D.GraphicsPath
$radius = 14
$diameter = $radius * 2
$path.AddArc(0, 0, $diameter, $diameter, 180, 90)
$path.AddArc($width - $diameter, 0, $diameter, $diameter, 270, 90)
$path.AddArc($width - $diameter, $height - $diameter, $diameter, $diameter, 0, 90)
$path.AddArc(0, $height - $diameter, $diameter, $diameter, 90, 90)
$path.CloseFigure()
$form.Region = New-Object System.Drawing.Region $path

# Restore the last dragged position, clamped to the visible desktop.
$area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$left = $area.Right - $width - 24
$top = $area.Top + 24
if ($posPath -and (Test-Path -LiteralPath $posPath)) {
  try {
    $saved = Get-Content -LiteralPath $posPath -Raw | ConvertFrom-Json
    $left = [int]$saved.x
    $top = [int]$saved.y
  } catch {
    # A corrupt position file just falls back to the default corner.
  }
}
if ($left -lt $area.Left -or $left -gt $area.Right - $width) { $left = $area.Right - $width - 24 }
if ($top -lt $area.Top -or $top -gt $area.Bottom - $height) { $top = $area.Top + 24 }
$form.Left = $left
$form.Top = $top

# Show status without ever taking focus (WS_EX_NOACTIVATE) and stay out of
# Alt+Tab (WS_EX_TOOLWINDOW); minimizing the main window must not focus this.
$null = $form.Handle
$exStyle = [DshWidget.Native]::GetWindowLongPtr($form.Handle, -20).ToInt64()
[void][DshWidget.Native]::SetWindowLongPtr($form.Handle, -20, [IntPtr]($exStyle -bor 0x08000000 -bor 0x00000080))

$form.Add_Paint({
  $graphics = $_.Graphics
  $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $lamps = @(
    @{ key = 'busy'; color = [System.Drawing.Color]::FromArgb(229, 72, 77) },
    @{ key = 'waiting'; color = [System.Drawing.Color]::FromArgb(245, 165, 36) },
    @{ key = 'idle'; color = [System.Drawing.Color]::FromArgb(48, 164, 108) }
  )
  $centerY = 26
  foreach ($lamp in $lamps) {
    if ($script:active -eq $lamp.key) { $color = $lamp.color } else { $color = [System.Drawing.Color]::FromArgb(58, 64, 72) }
    $brush = New-Object System.Drawing.SolidBrush $color
    $graphics.FillEllipse($brush, 13, $centerY - 10, 20, 20)
    $brush.Dispose()
    $centerY += 40
  }
})

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 250
$timer.Add_Tick({
  $state = Read-State
  if ($null -eq $state) { return }
  if ($state.state -in @('busy', 'waiting', 'idle')) {
    if ($script:active -ne $state.state) {
      $script:active = $state.state
      $form.Invalidate()
    }
  }
  if ($state.updatedAt) {
    $age = ([DateTimeOffset]::Now - [DateTimeOffset]::FromUnixTimeMilliseconds([long]$state.updatedAt)).TotalSeconds
    # The plugin rewrites the file every few seconds; a stale one means it is gone.
    if ($age -gt 90) { $form.Close() }
  }
})
$timer.Start()

$form.Add_MouseDown({
  if ($_.Button -ne [System.Windows.Forms.MouseButtons]::Left) { return }
  $script:dragging = $true
  $script:moved = $false
  $script:dragStart = [System.Windows.Forms.Cursor]::Position
  $script:formStart = @{ x = $form.Left; y = $form.Top }
})

$form.Add_MouseMove({
  if (-not $script:dragging) { return }
  $now = [System.Windows.Forms.Cursor]::Position
  $dx = $now.X - $script:dragStart.X
  $dy = $now.Y - $script:dragStart.Y
  if ([Math]::Abs($dx) -gt 3 -or [Math]::Abs($dy) -gt 3) { $script:moved = $true }
  $form.Left = $script:formStart.x + $dx
  $form.Top = $script:formStart.y + $dy
})

$form.Add_MouseUp({
  if ($_.Button -ne [System.Windows.Forms.MouseButtons]::Left) { return }
  $script:dragging = $false
  if ($script:moved) {
    # Never leave the light dragged off the visible desktop.
    $area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
    if ($form.Left -lt $area.Left) { $form.Left = $area.Left }
    if ($form.Top -lt $area.Top) { $form.Top = $area.Top }
    if ($form.Right -gt $area.Right) { $form.Left = $area.Right - $form.Width }
    if ($form.Bottom -gt $area.Bottom) { $form.Top = $area.Bottom - $form.Height }
    if ($posPath) {
      try {
        @{ x = $form.Left; y = $form.Top } | ConvertTo-Json -Compress | Set-Content -LiteralPath $posPath -Encoding UTF8
      } catch {
        # Losing the position only costs the saved corner.
      }
    }
    return
  }
  Start-Process 'dsh-notify://open'
})

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$openItem = $menu.Items.Add('打开 DeepSeek Harness')
$openItem.Add_Click({ Start-Process 'dsh-notify://open' })
$exitItem = $menu.Items.Add('退出挂件')
$exitItem.Add_Click({ $form.Close() })
$form.ContextMenuStrip = $menu

$form.Add_FormClosing({
  $timer.Stop()
})

[System.Windows.Forms.Application]::Run($form)
