import { invoke, isTauri } from '@tauri-apps/api/core'
import { isPermissionGranted, requestPermission } from '@tauri-apps/plugin-notification'
import { listen } from '@tauri-apps/api/event'
import { enable, disable, isEnabled } from '@tauri-apps/plugin-autostart'
import { type NotificationService } from '../domain/notifications'

export const desktop = isTauri()
export const windowsDesktop = desktop && navigator.userAgent.includes('Windows')
export const windowsLoginLaunch = () => desktop ? invoke<boolean>('windows_login_launch') : Promise.resolve(false)
export const foregroundExecutable = () => invoke<string | null>('foreground_executable')
export const openIntentPanel = () => invoke<void>('open_intention_panel')
export interface IntentPanelSnapshot { action: string; directive: string; minimum: string; challenge: string; next: string; status: string }
export const setIntentPanel = (snapshot: IntentPanelSnapshot) => invoke<void>('set_intention_panel', { snapshot })
export const getIntentPanel = () => invoke<IntentPanelSnapshot | null>('get_intention_panel')
export const openIntentionsMain = () => invoke<void>('open_intentions_main')
export const setIntentTray = (enabled: boolean, summary: string) => invoke<void>('set_intention_tray', { enabled, summary })
export function onIntentTray(action: (id: string) => void) {
  const registration = listen<string>('lock-it-intention-tray', ({ payload }) => action(payload))
  return () => { void registration.then((unlisten) => unlisten()).catch(() => undefined) }
}

export interface DesktopStatus {
  version: string
  tray: boolean
  windowVisible: boolean
  quickAddRegistered: boolean
  notificationPermission: 'enabled' | 'disabled' | 'not-requested' | 'unavailable'
  notificationError: string | null
}

export const desktopStatus = () => invoke<DesktopStatus>('desktop_status')
export const setQuickAdd = (enabled: boolean) => desktop ? invoke<void>('set_quick_add', { enabled }) : Promise.resolve()
export const quitDesktop = () => invoke<void>('quit_lock_it')

export const systemNotifications: NotificationService = {
  async permitted() {
    if (!desktop) return false
    if (navigator.userAgent.includes('Windows')) {
      const status = (await desktopStatus()).notificationPermission
      return status === 'enabled' || status === 'not-requested'
    }
    return isPermissionGranted()
  },
  async requestPermission() {
    if (!desktop) return false
    if (navigator.userAgent.includes('Windows')) return systemNotifications.permitted()
    return await requestPermission() === 'granted'
  },
  async notify(title, body, path) {
    if (desktop) await invoke('notify_desktop', { title, body, path })
  },
}

export const startup = {
  available: desktop,
  get: () => desktop ? isEnabled() : Promise.resolve(false),
  set: (enabled: boolean) => enabled ? enable() : disable(),
}

export async function setTray(enabled: boolean) {
  if (desktop) await invoke('set_minimize_to_tray', { enabled })
}

export function onNativeNotification(open: (path: string) => void) {
  if (!desktop) return () => undefined
  const registration = listen<string>('lock-it-notification', ({ payload }) => open(payload))
  return () => { void registration.then((unlisten) => unlisten()).catch(() => undefined) }
}

export function onNativeHeartbeat(reconcile: () => void) {
  if (!desktop) return () => undefined
  // Keep the personal WebView responsive while hidden. The Rust timer also wakes the
  // application event loop so JS timeout throttling cannot be the only scheduler input.
  let release: (() => void) | undefined
  const guarded = new AbortController()
  if (navigator.locks) {
    void navigator.locks.request('lock-it-background-scheduler', { signal: guarded.signal },
      () => new Promise<void>((resolve) => { release = resolve })).catch(() => undefined)
  }
  const registration = listen('lock-it-heartbeat', reconcile)
  return () => {
    guarded.abort()
    release?.()
    void registration.then((unlisten) => unlisten()).catch(() => undefined)
  }
}
