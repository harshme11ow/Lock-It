import { invoke, isTauri } from '@tauri-apps/api/core'
import { isPermissionGranted, requestPermission } from '@tauri-apps/plugin-notification'
import { listen } from '@tauri-apps/api/event'
import { enable, disable, isEnabled } from '@tauri-apps/plugin-autostart'
import { type NotificationService } from '../domain/notifications'

export const desktop = isTauri()

export const systemNotifications: NotificationService = {
  permitted: () => desktop ? isPermissionGranted() : Promise.resolve(false),
  requestPermission: async () => desktop && await requestPermission() === 'granted',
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
