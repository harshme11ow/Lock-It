import { type Preferences, instant, iso } from './model'

const formatters = new Map<string, Intl.DateTimeFormat>()

function wallParts(at: number, zone: string) {
  let formatter = formatters.get(zone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    })
    formatters.set(zone, formatter)
  }
  return Object.fromEntries(formatter.formatToParts(at).map(({ type, value }) => [type, value]))
}

export function localDay(at: number, zone: string) {
  const p = wallParts(at, zone)
  return [p.year, p.month, p.day].join('-')
}

export function localTime(at: number, zone: string) {
  const p = wallParts(at, zone)
  return [p.hour, p.minute].join(':')
}

export const addDays = (day: string, count: number) => iso(instant(day) + 86_400_000 * count).slice(0, 10)
export const weekday = (day: string) => new Date(instant(day)).getUTCDay()
export const daysApart = (a: string, b: string) => (instant(b) - instant(a)) / 86_400_000
export const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
export const fromMinutes = (minutes: number) => [Math.floor((minutes % 1440) / 60), minutes % 60]
  .map((value) => String(value).padStart(2, '0')).join(':')

const wallCache = new Map<string, number>()

// Choose the earlier repeated time. Move nonexistent times forward by the DST gap.
export function atLocal(day: string, time: string, zone: string): number {
  const key = [day, time, zone].join('/')
  const cached = wallCache.get(key)
  if (cached !== undefined) return cached
  const target = instant(day + 'T' + time + ':00Z')
  const samples = [target - 86_400_000, target, target + 86_400_000]
  const asUtcWall = (at: number) => instant(localDay(at, zone) + 'T' + localTime(at, zone) + ':00Z')
  const candidates = [...new Set(samples.map((at) => target - (asUtcWall(at) - at)))].sort((a, b) => a - b)
  const resolved = candidates.find((at) => asUtcWall(at) === target)
    ?? candidates.find((at) => asUtcWall(at) > target) ?? candidates[0]
  if (wallCache.size > 25000) wallCache.clear()
  wallCache.set(key, resolved)
  return resolved
}

export function formatTime(at: string | number, prefs: Preferences) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: prefs.zone, hour: 'numeric', minute: '2-digit',
    hour12: prefs.timeFormat === 'system' ? undefined : prefs.timeFormat === '12h',
  }).format(typeof at === 'string' ? instant(at) : at)
}

export function formatDay(day: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }) {
  return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(instant(day))
}
