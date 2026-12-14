/**
 * Toast half of dsh-desktop-notifications: a Windows notification when a turn
 * ends, or when a tool call waits for approval or the user's answer. Clicking a
 * toast opens or focuses the app through the `dsh:` protocol the Desktop
 * installer registers.
 *
 * Nothing is shown for subagent sessions, and a turn the user stopped
 * themselves stays silent. The traffic-light widget is a separate Loader row
 * (`dsh-desktop-notifications/widget`) so the two can be toggled independently.
 */
import { spawn } from 'node:child_process'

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
 * Static helper: all user text arrives through the environment, so nothing is
 * interpolated into PowerShell source. `dsh://notify` is the protocol the
 * Desktop installer registers, so a click opens or focuses the running app.
 */
const HELPER = `$ErrorActionPreference = 'Stop'
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$title = [System.Security.SecurityElement]::Escape($env:DSH_NOTIFY_TITLE)
$body = [System.Security.SecurityElement]::Escape($env:DSH_NOTIFY_BODY)
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml('<toast activationType="protocol" launch="dsh://notify"><visual><binding template="ToastGeneric"><text>' + $title + '</text><text>' + $body + '</text></binding></visual></toast>')
$toast = New-Object Windows.UI.Notifications.ToastNotification $xml
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($env:DSH_NOTIFY_APP_ID).Show($toast)
`

const HELPER_COMMAND = Buffer.from(HELPER, 'utf16le').toString('base64')

/**
 * Show one toast without blocking the caller.
 * @param ctx - plugin context, used for the diagnostic logger.
 * @param title - bold first line.
 * @param body - second line; an empty value falls back to the title.
 * @returns nothing; delivery failures are reported on the plugin logger.
 */
function showToast(ctx, title, body) {
  if (process.platform !== 'win32') return
  const logger = ctx.logger('desktop-notifications')
  try {
    const child = spawn('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-WindowStyle', 'Hidden',
      '-EncodedCommand', HELPER_COMMAND,
    ], {
      windowsHide: true,
      stdio: 'ignore',
      env: {
        ...process.env,
        DSH_NOTIFY_APP_ID: APP_ID,
        DSH_NOTIFY_TITLE: title,
        DSH_NOTIFY_BODY: body === '' ? title : body,
      },
    })
    child.on('error', (error) => { logger.warn('toast helper could not start:', error) })
    child.on('exit', (code) => {
      if (code !== 0) logger.warn(`toast helper exited with ${String(code)}`)
    })
    child.unref()
  } catch (error) {
    logger.warn('toast helper failed:', error)
  }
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
