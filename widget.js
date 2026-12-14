/**
 * Status-light half of dsh-desktop-notifications: a small always-on-top
 * traffic light (`widget.ps1`) that stays green while the Harness is idle, red
 * while a turn runs, and yellow while something waits for the user.
 *
 * The Host publishes the state to a small JSON file the widget polls, so the
 * light outlives individual notifications. This is a separate Loader row
 * (`dsh-desktop-notifications/widget`), so users can disable the light without
 * losing toast notifications, or the other way around.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Shared runtime files: the widget reads the state and remembers its corner. */
const STATE_DIR = join(process.env.LOCALAPPDATA ?? tmpdir(), 'dsh-desktop-notifications')
const STATE_FILE = join(STATE_DIR, 'state.json')
const POSITION_FILE = join(STATE_DIR, 'position.json')
const PID_FILE = join(STATE_DIR, 'widget.pid')
const WIDGET_SCRIPT = fileURLToPath(new URL('./widget.ps1', import.meta.url))

/**
 * Register the traffic-light state and the widget lifecycle.
 * @param ctx - Host plugin context.
 */
export function apply(ctx) {
  const logger = ctx.logger('desktop-notifications')

  /** Sessions with an open turn, kept in sync with the live agent roster. */
  const busySessions = new Set()
  /** Requests currently waiting for a human (approvals and questions). */
  let waiting = 0
  /** The widget process this plugin started, when it started one. */
  let widget

  /**
   * Re-read which sessions are running.
   *
   * The roster is authoritative: a `turn/start` that happened before this
   * plugin loaded still shows up here, and a missed `turn/end` heals on the
   * next sync instead of leaving the light red forever.
   */
  const syncBusy = () => {
    const agents = ctx.get('agents')
    if (typeof agents?.list !== 'function') return
    busySessions.clear()
    for (const agent of agents.list()) {
      if (agent?.status === 'running') busySessions.add(String(agent.id))
    }
  }

  /** Aggregate the light state: a pending question outranks running work. */
  const currentState = () => (waiting > 0 ? 'waiting' : busySessions.size > 0 ? 'busy' : 'idle')

  /** Publish the state for the widget; failures never break the plugin. */
  const publish = () => {
    syncBusy()
    try {
      mkdirSync(STATE_DIR, { recursive: true })
      const payload = JSON.stringify({
        state: currentState(),
        busy: busySessions.size,
        waiting,
        updatedAt: Date.now(),
        pid: process.pid,
      })
      const temp = `${STATE_FILE}.tmp`
      writeFileSync(temp, payload)
      renameSync(temp, STATE_FILE)
    } catch (error) {
      logger.warn('could not publish widget state:', error)
    }
  }

  /** @returns whether a process id is alive. */
  const alive = (pid) => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }

  /** Start the widget unless one is already running for this desktop. */
  const ensureWidget = () => {
    if (process.platform !== 'win32' || !existsSync(WIDGET_SCRIPT)) return
    if (widget !== undefined && widget.exitCode === null) return
    try {
      const pid = Number.parseInt(readFileSync(PID_FILE, 'utf8').trim(), 10)
      if (Number.isSafeInteger(pid) && pid > 0 && alive(pid)) return
    } catch {
      // No pid file yet: start one.
    }
    try {
      const child = spawn('powershell.exe', [
        '-NoProfile',
        '-STA',
        '-WindowStyle', 'Hidden',
        '-ExecutionPolicy', 'Bypass',
        '-File', WIDGET_SCRIPT,
      ], {
        windowsHide: true,
        stdio: 'ignore',
        env: {
          ...process.env,
          DSH_WIDGET_STATE: STATE_FILE,
          DSH_WIDGET_POSITION: POSITION_FILE,
          DSH_WIDGET_PID: PID_FILE,
        },
      })
      widget = child
      child.on('exit', () => { if (widget === child) widget = undefined })
      child.on('error', (error) => { logger.warn('status widget could not start:', error) })
    } catch (error) {
      logger.warn('status widget failed:', error)
    }
  }

  /** Stop the widget this plugin owns, or one left behind by a previous run. */
  const stopWidget = () => {
    const child = widget
    widget = undefined
    try {
      child?.kill()
    } catch {
      // Already gone.
    }
    try {
      const pid = Number.parseInt(readFileSync(PID_FILE, 'utf8').trim(), 10)
      rmSync(PID_FILE, { force: true })
      if (Number.isSafeInteger(pid) && pid > 0 && alive(pid)) process.kill(pid)
    } catch {
      // No pid file, nothing to stop.
    }
  }

  /**
   * Hold the waiting state for the lifetime of one waterfall request.
   * @param next - the waterfall continuation.
   * @returns the continuation's promise, unchanged for the caller.
   */
  const trackPending = (next) => {
    waiting += 1
    publish()
    let settled
    try {
      settled = next()
    } catch (error) {
      waiting -= 1
      publish()
      throw error
    }
    return Promise.resolve(settled).finally(() => {
      waiting = Math.max(0, waiting - 1)
      publish()
    })
  }

  // Turn boundaries give instant state changes; the heartbeat reconciles them
  // with the live roster so nothing is missed while the plugin is reloaded.
  ctx.on('session/event', (session, event) => {
    const type = event?.type
    if (type === 'turn/start') {
      busySessions.add(String(session?.id))
      publish()
    } else if (type === 'turn/end') {
      busySessions.delete(String(session?.id))
      publish()
    }
  })

  // Both waterfalls end at a terminal answerer (the Desktop UI bridge), so
  // prepend to observe the pending request before that answer settles it.
  ctx.on('approval/request', (_request, next) => trackPending(next), true)
  ctx.on('user-questions/request', (_request, next) => trackPending(next), true)

  ctx.effect(() => {
    publish()
    ensureWidget()
    // The widget treats a state file older than 90s as a dead plugin.
    const heartbeat = setInterval(() => { publish() }, 5000)
    return () => {
      clearInterval(heartbeat)
      stopWidget()
    }
  }, 'desktop-notifications: status widget')
}
