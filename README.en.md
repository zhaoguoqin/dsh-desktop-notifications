# Desktop notifications · a DeepSeek Harness plugin

[![check](https://github.com/zhaoguoqin/dsh-desktop-notifications/actions/workflows/check.yml/badge.svg)](https://github.com/zhaoguoqin/dsh-desktop-notifications/actions/workflows/check.yml)

English | [中文](README.md)

Raises a Windows notification when a turn finishes or a tool call waits for
your approval, and adds a desktop status light so you can see whether the
Harness is idle, busy, or waiting for you without opening the notification
center.

![A Windows notification](docs/screenshot.png)

## Two components

The package contains two independent Loader rows, each with its own switch in
**Plugins**:

| Component | What it does |
|---|---|
| **Desktop notifications** | A Windows toast on turn end / failure / pending approval / pending answer |
| **Desktop status light** | An always-on-top traffic light: green idle, red turn running, yellow waiting for approval or an answer |

### Notifications

| Event | Title | Second line |
|---|---|---|
| Turn finished | `DeepSeek Harness · Turn completed` | session title |
| Turn failed / blocked / hit the output limit | `DeepSeek Harness · Turn failed`, … | session title |
| A tool call waits for approval | `DeepSeek Harness · Approval needed` | `tool · session title` |
| The app asks you a question (`ask_user_question`) | `DeepSeek Harness · Input needed` | session title |
| A turn you stopped yourself, subagent sessions | no notification | — |

A session without a title yet falls back to its working-directory name.

**Clicking a notification opens or focuses DeepSeek Harness**: a resident
PowerShell listener (`toast-listener.ps1`) keeps the ToastNotification objects
alive and handles the in-process `Activated` event — a click on a toast
**still visible on screen** runs `focus.ps1`, which reveals the main window and
brings it to the front (a minimized or tray-hidden window comes back). If the
app is not running, it starts it. Observed on Windows 10: once the toast has
moved into the notification center, clicking it may do nothing (a system
limitation for unpackaged apps). It does not jump to a specific session.

### Status light

![The status light](docs/widget.png)

- Starts in the top-right corner; **drag** to move it, and the position is
  remembered in `position.json`.
- **Left-click** opens or focuses DSH; **right-click** offers *Open DeepSeek
  Harness* and *Exit widget*.
- The state is aggregated over all sessions: waiting (approval or question)
  shows yellow, otherwise a running turn shows red, otherwise green.
- It is its own `powershell.exe` WinForms window (roughly 40–80 MB) and is
  stopped when the plugin is disabled.
- The widget closes itself when the state file has not changed for 90 seconds
  (the plugin is gone).

## Install

In DSH, open **Plugins → Add plugin** and paste one of:

```
github:zhaoguoqin/dsh-desktop-notifications      # straight from GitHub, no npm publish needed
dsh-desktop-notifications@1.3.0                 # once published to npm
E:\path\to\dsh-desktop-notifications            # a local directory (absolute path)
```

Then expand *Desktop notifications* in **Plugins** and switch the two
components on or off as you like. If a new version does not take effect, restart
the desktop app once.

## Requirements

- Windows 10/11 with `powershell.exe` on `PATH`.
- DeepSeek Harness `0.2.2-rc.x` or `0.3.0-rc.x` (`engines.dsh`:
  `>=0.2.2-rc.3 <0.3.0 || >=0.3.0-rc.1 <0.4.0`).
- The toast identity comes from the AppUserModelID the installer registers on
  its Start Menu shortcut (`com.deepseek.dsh`); a self-built or portable copy can
  override it with `DSH_NOTIFY_APP_ID`.
- A toast click is handled by the resident `toast-listener.ps1` (in-process
  `Activated`) which runs `focus.ps1`; the `dsh-notify:` protocol
  (`HKCU\Software\Classes\dsh-notify`) is still registered for the status-light click.

## How it works

Both components are **Host plugins**, independent of a live page:

**Notifications** (`index.js`)

1. Listens to `turn/end` on `session/event` and picks copy by the turn's
   `reason`.
2. Listens to the `approval/request` and `user-questions/request` waterfalls
   and **prepends**: the Desktop UI is a terminal answerer, so a listener
   registered after it never runs.
3. Sends toast requests (JSON, one per line) over stdin to the resident
   `toast-listener.ps1`, which shows a plain toast through WinRT
   `ToastNotificationManager` (AUMID from the installer), keeps the object alive
   and subscribes to `Activated`; a click starts `focus.ps1`, which reveals and
   focuses the window. User text travels inside the JSON, never in script source.
4. The session label comes from the snapshot returned by
   `ctx.sessionTitle.get(session)`, reading its `.title`.

**Status light** (`widget.js` + `widget.ps1`)

1. Tracks `turn/start`, `turn/end`, and both waiting waterfalls, reconciling
   against the live `agents` roster every 5 seconds so a boundary missed during
   a plugin reload still heals.
2. Publishes the aggregate to `%LOCALAPPDATA%\dsh-desktop-notifications\state.json`
   with an `updatedAt` heartbeat.
3. `widget.ps1` is the resident WinForms window; it polls the file every 250ms,
   enforces one instance with a named mutex, and writes its own `widget.pid` so
   the plugin can stop it on unload.

## Configuration

Nothing to configure. Two optional environment variables:

| Variable | Default | Meaning |
|---|---|---|
| `DSH_NOTIFY_LOCALE` | system locale | `zh` or `en`, the notification copy language |
| `DSH_NOTIFY_APP_ID` | `com.deepseek.dsh` | overrides the toast source identity |

## Files and privacy

- No network requests, no telemetry.
- Writes three small files under `%LOCALAPPDATA%\dsh-desktop-notifications\`:
  `state.json` (widget state, heartbeat every 5s), `position.json` (widget
  position), and `widget.pid` (widget process id).
- Notification text reaches `powershell.exe` only through the process
  environment.
- Reads local session events, session titles, and the agent roster, nothing
  else.

## Known limitations

- Clicking a notification or the light only opens and focuses the app; it does
  not navigate to a specific session.
- One `powershell.exe` process per notification (roughly a second), plus one
  resident `powershell.exe` for the light.
- Windows only; other platforms stay silent (no widget).
- It does not mute itself while the window is in the foreground.
- The light is always on top and shows over fullscreen games and videos; exit
  it from its menu or switch off *Desktop status light*.

## Development

```powershell
node --check index.js
node --check widget.js
node -e "JSON.parse(require('node:fs').readFileSync('package.json','utf8'))"

# local install: give the plugin panel the absolute directory
E:\path\to\dsh-desktop-notifications
```

After editing a `.js` file, disable and re-enable the plugin to reload the
module. `widget.ps1` contains Chinese text and **must keep its UTF-8 BOM**, or
PowerShell 5.1 reads it as ANSI. To confirm delivery, check the Windows
notification center or
`%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db`.

## License

[MIT](LICENSE)
