# Desktop notifications · a DeepSeek Harness plugin

[![check](https://github.com/zhaoguoqin/dsh-desktop-notifications/actions/workflows/check.yml/badge.svg)](https://github.com/zhaoguoqin/dsh-desktop-notifications/actions/workflows/check.yml)

English | [中文](README.md)

Raises a Windows notification when a turn finishes, and when a tool call is
waiting for your approval — including while the Harness window is minimized or
hidden to the system tray.

![A Windows notification](docs/screenshot.png)

## What it does

| Event | Title | Second line |
|---|---|---|
| Turn finished | `DeepSeek Harness · Turn completed` | session title |
| Turn failed / blocked / hit the output limit | `DeepSeek Harness · Turn failed`, … | session title |
| A tool call waits for approval | `DeepSeek Harness · Approval needed` | `tool · session title` |
| A turn you stopped yourself, subagent sessions | no notification | — |

A session without a title yet falls back to its working-directory name.

## Install

In DSH, open **Plugins → Add plugin** and paste one of:

```
github:zhaoguoqin/dsh-desktop-notifications      # straight from GitHub, no npm publish needed
dsh-desktop-notifications@1.2.0                 # once published to npm
E:\path\to\dsh-desktop-notifications            # a local directory (absolute path)
```

Confirm that *Desktop notifications* is enabled in **Plugins**. If a new version
does not take effect, restart the desktop app once.

## Requirements

- Windows 10/11 with `powershell.exe` on `PATH`.
- DeepSeek Harness `0.2.2-rc.x` (declared as `engines.dsh` in `package.json`).
- The toast identity comes from the AppUserModelID the installer registers on
  its Start Menu shortcut (`com.deepseek.dsh`); a self-built or portable copy can
  override it with `DSH_NOTIFY_APP_ID`.

## How it works

The plugin is a **Host plugin**, so it does not depend on a live page:

1. It listens to `turn/end` on `session/event` and picks copy by the turn's
   `reason`.
2. It listens to the `approval/request` waterfall and **prepends**: the Desktop
   approval UI is a terminal answerer, so a listener registered after it never
   runs.
3. It hands the toast to WinRT `ToastNotificationManager` through one
   `powershell.exe -EncodedCommand`, using the installer's AUMID. All user text
   travels through environment variables, never inside the script source.
4. The session label comes from the snapshot returned by
   `ctx.sessionTitle.get(session)`, reading its `.title`.

## Configuration

Nothing to configure. Two optional environment variables:

| Variable | Default | Meaning |
|---|---|---|
| `DSH_NOTIFY_LOCALE` | system locale | `zh` or `en`, the notification copy language |
| `DSH_NOTIFY_APP_ID` | `com.deepseek.dsh` | overrides the toast source identity |

## Known limitations

- **No click action**: a notification cannot bring the window forward or open
  the session; there is no COM activator.
- One `powershell.exe` process per notification (roughly a second).
- Windows only; other platforms stay silent.
- Only turn ends and approvals notify; other interactions such as
  `ask_user_question` do not.
- It does not mute itself while the window is in the foreground.

## Privacy

- No network requests, no telemetry.
- No files written; notification text reaches `powershell.exe` only through the
  process environment.
- It reads local session events and session titles, nothing else.

## Development

```powershell
node --check index.js
node -e "JSON.parse(require('node:fs').readFileSync('package.json','utf8'))"

# local install: give the plugin panel the absolute directory
E:\path\to\dsh-desktop-notifications
```

After editing `index.js`, disable and re-enable the plugin to reload the module.
To confirm delivery, check the Windows notification center or
`%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db`.

## License

[MIT](LICENSE)
