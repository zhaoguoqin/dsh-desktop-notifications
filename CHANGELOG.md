# Changelog

## 1.3.3

- Windows 10 does not deliver protocol activation from a toast to an unpackaged
  app, which is why clicking never reached `dsh-notify://open`. The plugin now
  starts a resident `toast-listener.ps1` that keeps the ToastNotification alive
  and handles its in-process `Activated` event: clicking a visible toast starts
  `focus.ps1`, which reveals and focuses DeepSeek Harness. The `dsh-notify:` 
  protocol is still registered for the status-light click.

## 1.3.2

- Clicking a notification now uses the plugin's own `dsh-notify://open`
  protocol, handled by `focus.ps1`, instead of the app's `dsh://notify`. The
  plugin's handler reveals the main window directly, so a window hidden to the
  system tray comes back too 鈥?the app's second-instance path left it hidden.
  The handler is registered under `HKCU\Software\Classes\dsh-notify` while the
  plugin is enabled and removed when it is disabled.
- The status light opens the app through the same handler.

## 1.3.1

- The status light no longer takes keyboard focus: its window uses
  `WS_EX_NOACTIVATE` and `WS_EX_TOOLWINDOW`, so minimizing the main window
  keeps focus on the desktop instead of handing it to the light.
- Dragging the status light off the visible desktop now snaps it back on
  release instead of saving an off-screen position.

## 1.3.0

- Clicking a notification opens or focuses DeepSeek Harness through the `dsh:`
  protocol the Desktop installer registers.
- New desktop status light: an always-on-top traffic light (green idle, red
  turn running, yellow waiting for approval or an answer) that can be dragged,
  remembers its position, opens the app on click, and exits from its menu.
- The package now ships two independent Loader rows 鈥?*Desktop notifications*
  and *Desktop status light* 鈥?each with its own switch in **Plugins**.
- Question requests (`user-questions/request`) now notify and turn the light
  yellow.
- `engines.dsh` accepts `0.3.0-rc.1` alongside the `0.2.x` line.

## 1.2.0

- Toast copy follows the system locale (Chinese or English); `DSH_NOTIFY_LOCALE`
  overrides it.
- `DSH_NOTIFY_APP_ID` overrides the toast source identity, for self-built or
  portable copies of the app.
- Packaging metadata for distribution: `engines.dsh`, `dsh.manifestVersion`,
  repository, license, keywords, and icon.

## 1.1.0

- Rewritten as a Host plugin. Toasts are handed to Windows
  `ToastNotificationManager` with the installed app identity, so they still
  arrive while the window is minimized or hidden to the system tray.
- Approval toasts prepend the `approval/request` waterfall; the terminal Desktop
  answerer used to swallow listeners registered after it.
- Fixed the second line: `sessionTitle.get()` returns a snapshot, not a string,
  so the body showed the working-directory name instead of the session title.

## 1.0.0

- First release: client-side notifications on turn completion and pending
  approvals.
- Known issue: the renderer path produced no toast in the Desktop app, because
  Electron never sets an AppUserModelID for the process. Superseded by 1.1.0.
