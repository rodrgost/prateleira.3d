import type { GlobalSettings, LibraryPreferences, Shelf, ShelfViewerSettings } from '../domain/types'
import { normalizeGroundType } from '../domain/groundTexture'

export const DEFAULT_VIEWER_SETTINGS: Required<ShelfViewerSettings> = {
  backgroundColor: '#141519',
  backgroundImage: '',
  backgroundBlur: false,
  showGround: true,
  groundType: 'image',
  groundTexture: '',
  autoRotate: false,
  rotateGround: true,
  autoRotateSpeed: 2.0,
  lighting: 'studio',
}

const STORAGE_KEY = 'prateleira-global-settings'

export function getStoredGlobalSettings(): GlobalSettings {
  const savedTheme = localStorage.getItem('prateleira-theme') as 'light' | 'dark' | null
  const defaultTheme: 'light' | 'dark' =
    savedTheme === 'light' || savedTheme === 'dark'
      ? savedTheme
      : typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'

  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GlobalSettings>
      return {
        theme: parsed.theme || defaultTheme,
        defaultViewMode: parsed.defaultViewMode || 'showcase',
        defaultSortBy: parsed.defaultSortBy || 'custom',
        libraryPreferences: parsed.libraryPreferences,
        viewer: {
          ...DEFAULT_VIEWER_SETTINGS,
          ...(parsed.viewer || {}),
        },
      }
    }
  } catch {
    // fallback
  }

  return {
    theme: defaultTheme,
    defaultViewMode: 'showcase',
    defaultSortBy: 'custom',
    viewer: {
      ...DEFAULT_VIEWER_SETTINGS,
      backgroundColor: defaultTheme === 'dark' ? '#141519' : '#eae5dc',
    },
  }
}

/** Resolve without copying defaults into a library that still inherits them. */
export function resolveLibraryPreferences(shelfId: string, shelf: Shelf | undefined, global: GlobalSettings): Required<LibraryPreferences> {
  const preferences = shelfId === 'all' || shelfId === 'unassigned'
    ? global.libraryPreferences?.[shelfId] : shelf
  return {
    viewMode: preferences?.viewMode ?? global.defaultViewMode ?? 'showcase',
    sortBy: preferences?.sortBy ?? global.defaultSortBy ?? 'custom',
    showcaseDurationMs: [3000, 6000, 10000, 15000].includes(preferences?.showcaseDurationMs ?? 0)
      ? preferences!.showcaseDurationMs! : 6000,
  }
}

export function saveStoredGlobalSettings(settings: GlobalSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new Event('prateleira-settings-saved'))
    }
  } catch (err) {
    console.error('Failed to save global settings', err)
  }
}

export function resolveViewerSettings(
  shelfSettings: ShelfViewerSettings | undefined,
  globalSettings: GlobalSettings,
  currentTheme: 'light' | 'dark'
): Required<ShelfViewerSettings> {
  const defaultBg = currentTheme === 'dark' ? '#141519' : '#eae5dc'
  const fallback = {
    ...DEFAULT_VIEWER_SETTINGS,
    ...globalSettings.viewer,
    backgroundColor: globalSettings.viewer.backgroundColor || defaultBg,
  }

  return {
    backgroundColor: shelfSettings?.backgroundColor || fallback.backgroundColor,
    backgroundImage: shelfSettings?.backgroundImage ?? fallback.backgroundImage,
    backgroundBlur: shelfSettings?.backgroundBlur ?? fallback.backgroundBlur,
    showGround: shelfSettings?.showGround !== undefined ? shelfSettings.showGround : fallback.showGround,
    groundType: normalizeGroundType(shelfSettings?.groundType ?? fallback.groundType),
    groundTexture: shelfSettings?.groundTexture ?? fallback.groundTexture,
    autoRotate: shelfSettings?.autoRotate !== undefined ? shelfSettings.autoRotate : fallback.autoRotate,
    rotateGround: shelfSettings?.rotateGround ?? fallback.rotateGround,
    autoRotateSpeed: shelfSettings?.autoRotateSpeed !== undefined ? shelfSettings.autoRotateSpeed : fallback.autoRotateSpeed,
    lighting: shelfSettings?.lighting || fallback.lighting,
  }
}
