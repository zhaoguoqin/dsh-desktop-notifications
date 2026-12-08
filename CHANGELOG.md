# Changelog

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
