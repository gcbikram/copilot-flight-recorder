import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * A duration at one significant step — "2.4s", "18m", "3h 20m".
 *
 * Turn latencies in these logs span four orders of magnitude, from a sub-second
 * reply to a nine-hour agent run, so a fixed unit is unreadable at one end or
 * the other.
 */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—"
  if (ms < 1000) return `${Math.round(ms)}ms`
  const s = ms / 1000
  if (s < 60) return `${s < 10 ? s.toFixed(1) : Math.round(s)}s`
  const m = s / 60
  if (m < 60) return `${m < 10 ? m.toFixed(1) : Math.round(m)}m`
  const h = Math.floor(m / 60)
  const rem = Math.round(m % 60)
  return rem ? `${h}h ${rem}m` : `${h}h`
}
