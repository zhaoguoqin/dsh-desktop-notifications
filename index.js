/**
 * Toast half of dsh-desktop-notifications: a Windows notification when a turn
 * ends, or when a tool call waits for approval or the user's answer. Clicking a
 * visible toast opens or focuses the app: a resident PowerShell listener keeps
 * the ToastNotification alive and handles its in-process `Activated` event
 * (Windows 10 does not deliver protocol activation to unpackaged apps).
 *
 * Nothing is shown for subagent sessions, and a turn the user stopped
 * themselves stays silent. The traffic-light widget is a separate Loader row
 * (`dsh-desktop-notifications/widget`) so the two can be toggled independently.
 */
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Custom protocol the toast activation runs; handled by focus.ps1. */
const FOCUS_SCHEME = 'dsh-notify'
const FOCUS_KEY = `HKCU\\Software\\Classes\\${FOCUS_SCHEME}`
const FOCUS_SCRIPT = fileURLToPath(new URL('./focus.ps1', import.meta.url))
const STATE_DIR = join(process.env.LOCALAPPDATA ?? tmpdir(), 'dsh-desktop-notifications')
const FOCUS_CONFIG = join(STATE_DIR, 'focus.json')

/**
 * Register the click handler that really brings the app forward.
 *
 * The app's own `dsh://` protocol only raises a running instance's window
 * through Electron's second-instance event; a window hidden to the tray stays
 * hidden. focus.ps1 instead reveals the main window directly.
 */
function registerFocusHandler(logger) {
  if (process.platform !== 'win32') return
  try {
    mkdirSync(STATE_DIR, { recursive: true })
    writeFileSync(FOCUS_CONFIG, JSON.stringify({ exe: process.execPath }))
    const powershell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const command = `"${powershell}" -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "${FOCUS_SCRIPT}" "%1"`
    execFileSync('reg.exe', ['add', FOCUS_KEY, '/ve', '/d', `URL:${FOCUS_SCHEME}`, '/f'], { windowsHide: true })
    execFileSync('reg.exe', ['add', FOCUS_KEY, '/v', 'URL Protocol', '/d', '', '/f'], { windowsHide: true })
    execFileSync('reg.exe', ['add', `${FOCUS_KEY}\\shell\\open\\command`, '/ve', '/d', command, '/f'], { windowsHide: true })
  } catch (error) {
    logger.warn('could not register the notification click handler:', error)
  }
}

/** Remove the click handler this plugin registered. */
function unregisterFocusHandler(logger) {
  if (process.platform !== 'win32') return
  try {
    execFileSync('reg.exe', ['delete', FOCUS_KEY, '/f'], { windowsHide: true })
  } catch {
    // Not registered, or already removed.
  }
}

/**
 * AppUserModelID of the toast source.
 *
 * `com.deepseek.dsh` is the identity the official Desktop installer puts on its
 * Start Menu shortcut; a self-built or portable copy can override it with
 * `DSH_NOTIFY_APP_ID` after registering its own shortcut.
 */
const APP_ID = process.env.DSH_NOTIFY_APP_ID ?? 'com.deepseek.dsh'

/** Product prefix, matching the app grouping in the Windows notification center. */
const PRODUCT = 'DeepSeek Harness'

/** Toast copy per language. */
const COPY = {
  zh: {
    completed: '回合完成',
    error: '回合失败',
    blocked: '回合被阻止',
    maxTokens: '回合结束 · 达到输出上限',
    approval: '等待审批',
    question: '需要你的输入',
  },
  en: {
    completed: 'Turn completed',
    error: 'Turn failed',
    blocked: 'Turn blocked',
    maxTokens: 'Turn finished · output limit reached',
    approval: 'Approval needed',
    question: 'Input needed',
  },
}

/** Turn-end reason to copy key; every reason missing here stays silent. */
const TURN_REASONS = {
  completed: 'completed',
  error: 'error',
  blocked: 'blocked',
  'max-tokens': 'maxTokens',
}

/** Toast language: `DSH_NOTIFY_LOCALE` when set, otherwise the system locale. */
function pickLanguage() {
  const override = process.env.DSH_NOTIFY_LOCALE
  if (typeof override === 'string' && override !== '') {
    return override.toLowerCase().startsWith('zh') ? 'zh' : 'en'
  }
  try {
    const locale = Intl.DateTimeFormat().resolvedOptions().locale
    return locale.toLowerCase().startsWith('zh') ? 'zh' : 'en'
  } catch {
    return 'en'
  }
}

const TEXT = COPY[pickLanguage()]

/**
 * Compose one toast title.
 * @param phrase - event phrase such as 回合完成.
 * @returns the product-prefixed title.
 */
function titleOf(phrase) {
  return `${PRODUCT} · ${phrase}`
}

/**
 * Resident toast listener.
 *
 * Windows 10 does not deliver protocol activation from a toast to an unpackaged
 * app, and the COM activator interface has no proxy/stub on that build. What
 * works is the in-process `Activated` event: show the toast, keep the
 * ToastNotification objects alive, and handle the click in a process that stays
 * running. toast-listener.ps1 reads one JSON request per line on stdin and
 * starts focus.ps1 when a visible toast is clicked.
 */
const LISTENER_SCRIPT = fileURLToPath(new URL('./toast-listener.ps1', import.meta.url))
const POWERSHELL = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

/**
 * Start (lazily) the resident listener and send toasts to it.
 * @param logger - plugin logger.
 * @returns object with show(title, body) and dispose().
 */
function createToastListener(logger) {
  let child
  const start = () => {
    const c = spawn(POWERSHELL, [
      '-NoProfile',
      '-NonInteractive',
      '-STA',
      '-WindowStyle', 'Hidden',
      '-ExecutionPolicy', 'Bypass',
      '-File', LISTENER_SCRIPT,
    ], {
      windowsHide: true,
      stdio: ['pipe', 'ignore', 'ignore'],
      env: {
        ...process.env,
        DSH_NOTIFY_APP_ID: APP_ID,
        DSH_NOTIFY_FOCUS: FOCUS_SCRIPT,
      },
    })
    c.on('error', (error) => { logger.warn('toast listener could not start:', error) })
    c.on('exit', (code) => {
      if (code !== 0 && code !== null) logger.warn(`toast listener exited with ${String(code)}`)
      if (child === c) child = undefined
    })
    c.stdin.on('error', () => {})
    return c
  }
  return {
    show(title, body) {
      try {
        if (child === undefined) child = start()
        child.stdin.write(JSON.stringify({ title, body: body === '' ? title : body }) + '\n')
      } catch (error) {
        logger.warn('toast listener failed:', error)
      }
    },
    dispose() {
      try {
        child?.stdin.end()
        child?.kill()
      } catch {}
      child = undefined
    },
  }
}

/** Set by apply(); showToast forwards to it while the plugin is loaded. */
let listener

/**
 * Show one toast without blocking the caller.
 * @param ctx - plugin context, used for the diagnostic logger.
 * @param title - bold first line.
 * @param body - second line; an empty value falls back to the title.
 * @returns nothing; delivery failures are reported on the plugin logger.
 */
function showToast(ctx, title, body) {
  if (process.platform !== 'win32') return
  if (listener === undefined) return
  listener.show(title, body)
}

/**
 * Human-facing label for one session.
 * @param ctx - plugin context.
 * @param session - live session, when the caller already holds it.
 * @param sessionId - identity used to look the session up otherwise.
 * @returns durable title, then the working-directory name, then the id.
 */
function sessionLabel(ctx, session, sessionId) {
  const live = session ?? ctx.get('sessions')?.get?.(sessionId)
  // `sessionTitle.get()` folds the latest `session/title` event into a snapshot.
  const snapshot = live === undefined ? undefined : ctx.get('sessionTitle')?.get?.(live)
  const title = snapshot?.title
  if (typeof title === 'string' && title !== '') return title
  const cwd = live?.header?.cwd
  if (typeof cwd === 'string' && cwd !== '') {
    const base = cwd.split(/[\\/]/).filter((part) => part !== '').pop()
    if (base !== undefined) return base
  }
  return String(sessionId ?? '')
}

/**
 * Register the turn-end and waiting notifications.
 * @param ctx - Host plugin context.
 */
export function apply(ctx) {
  const logger = ctx.logger('desktop-notifications')

  ctx.effect(() => {
    registerFocusHandler(logger)
    return () => unregisterFocusHandler(logger)
  }, 'desktop-notifications: focus handler')

  listener = createToastListener(logger)
  ctx.effect(() => {
    return () => {
      listener?.dispose()
      listener = undefined
    }
  }, 'desktop-notifications: toast listener')

  ctx.on('session/event', (session, event) => {
    if (event?.type !== 'turn/end') return
    const copyKey = TURN_REASONS[event.data?.reason?.kind]
    if (copyKey === undefined) return
    if (session?.header?.origin === 'subagent') return
    showToast(ctx, titleOf(TEXT[copyKey]), sessionLabel(ctx, session, session?.id))
  })

  // The approval waterfall is answered by a terminal answerer (the Desktop UI
  // bridge). Prepend so the toast is raised before that answer settles the
  // request and stops later listeners from running.
  ctx.on('approval/request', (request, next) => {
    try {
      const sessionId = request?.agent?.id
      const tool = typeof request?.toolName === 'string' ? request.toolName : ''
      const label = sessionId === undefined ? '' : sessionLabel(ctx, undefined, sessionId)
      const body = tool === '' ? label : label === '' ? tool : `${tool} · ${label}`
      showToast(ctx, titleOf(TEXT.approval), body)
    } catch (error) {
      logger.warn('approval notification failed:', error)
    }
    return next()
  }, true)

  ctx.on('user-questions/request', (request, next) => {
    try {
      const sessionId = request?.agent?.id
      const label = sessionId === undefined ? '' : sessionLabel(ctx, undefined, sessionId)
      showToast(ctx, titleOf(TEXT.question), label)
    } catch (error) {
      logger.warn('question notification failed:', error)
    }
    return next()
  }, true)
}
