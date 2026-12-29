export type TouchMode = 'off' | 'finger' | 'hand'

export interface TouchSettings {
  mode: TouchMode
  /** 0 (soft) to 100 (hard). */
  firmness: number
  /** 0 (stops at once) to 100 (wobbles for long). */
  bounce: number
  /** Finger only: 1 (fingertip) to 100. */
  area: number
  /** Hand only: 0 (rests on the surface) to 100 (squeezes). */
  grip: number
  /** Hand only: 0 to 100. */
  handSize: number
  /** Hand only: clockwise degrees, -180 to 180. */
  handTurn: number
  showHand: boolean
}

export const DEFAULT_TOUCH_SETTINGS: TouchSettings = {
  mode: 'finger',
  firmness: 0,
  bounce: 25,
  area: 1,
  grip: 65,
  handSize: 45,
  handTurn: 0,
  showHand: true,
}

const STORAGE_KEY = 'prateleira-touch-settings'

const RANGES = {
  firmness: [0, 100],
  bounce: [0, 100],
  area: [1, 100],
  grip: [0, 100],
  handSize: [0, 100],
  handTurn: [-180, 180],
} as const

export function normalizeTouchSettings(value: unknown): TouchSettings {
  const saved = (value && typeof value === 'object' ? value : {}) as Partial<TouchSettings>
  const result = { ...DEFAULT_TOUCH_SETTINGS }
  if (saved.mode === 'off' || saved.mode === 'finger' || saved.mode === 'hand') result.mode = saved.mode
  if (typeof saved.showHand === 'boolean') result.showHand = saved.showHand
  for (const key of Object.keys(RANGES) as (keyof typeof RANGES)[]) {
    const number = saved[key]
    if (typeof number !== 'number' || !Number.isFinite(number)) continue
    result[key] = Math.min(RANGES[key][1], Math.max(RANGES[key][0], number))
  }
  return result
}

export function loadTouchSettings(): TouchSettings {
  try {
    return normalizeTouchSettings(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null'))
  } catch {
    return { ...DEFAULT_TOUCH_SETTINGS }
  }
}

export function saveTouchSettings(settings: TouchSettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // The choice still applies until the viewer closes.
  }
}

const lerp = (from: number, to: number, t: number) => from + (to - from) * t

/** Turns the 0-100 controls into physical values, for a model 2.2 units along its largest side. */
export function touchFeel(settings: TouchSettings) {
  const firmness = settings.firmness / 100
  return {
    frequency: lerp(1.7, 8, firmness ** 1.2),
    damping: lerp(0.62, 0.045, (settings.bounce / 100) ** 0.7),
    /** Dent depth as a fraction of the radius. Above ~1.1 the surface would fold over itself. */
    depth: lerp(0.72, 0.32, firmness),
    fingerRadius: 0.0135 * (0.52 / 0.0135) ** ((settings.area - 1) / 99),
    handSize: lerp(0.16, 0.72, settings.handSize / 100),
    squeeze: (settings.grip / 100) * lerp(1.15, 0.45, firmness),
  }
}
