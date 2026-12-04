import { afterEach, describe, expect, it, vi } from 'vitest'
import { groundTexturePresets, resolveGroundTextureSource } from '../domain/groundTexture'
import type { GlobalSettings, Shelf } from '../domain/types'
import { getStoredGlobalSettings, resolveLibraryPreferences, resolveViewerSettings, saveStoredGlobalSettings } from './settingsStorage'

const global: GlobalSettings = {
  theme: 'dark',
  defaultViewMode: 'showcase',
  viewer: { groundType: 'shadow', groundTexture: 'data:image/jpeg;base64,global' },
}

describe('ground image viewer settings', () => {
  it('preserves mirror bases through global inheritance and library overrides', () => {
    const settings = { ...global, viewer: { groundType: 'mirror' as const } }
    expect(resolveViewerSettings({}, settings, 'dark').groundType).toBe('mirror')
    expect(resolveViewerSettings({ groundType: 'frosted-mirror' }, settings, 'dark').groundType).toBe('frosted-mirror')
    expect(resolveViewerSettings({ groundType: 'image' }, settings, 'dark').groundType).toBe('image')
    expect(resolveViewerSettings({ groundType: 'none' }, settings, 'dark').groundType).toBe('none')
  })
  it('keeps legacy ground rotation and inherits or overrides the global choice', () => {
    expect(resolveViewerSettings(undefined, global, 'dark').rotateGround).toBe(true)
    const settings = { ...global, viewer: { rotateGround: false } }
    expect(resolveViewerSettings({}, settings, 'dark').rotateGround).toBe(false)
    expect(resolveViewerSettings({ rotateGround: true }, settings, 'dark').rotateGround).toBe(true)
    expect(resolveViewerSettings({ rotateGround: false }, global, 'dark').rotateGround).toBe(false)
  })
  it('inherits the background while allowing a library to override or remove it', () => {
    const settings = { ...global, viewer: { backgroundImage: 'global-image' } }
    expect(resolveViewerSettings({}, settings, 'dark').backgroundImage).toBe('global-image')
    expect(resolveViewerSettings({ backgroundImage: 'library-image' }, settings, 'dark').backgroundImage).toBe('library-image')
    expect(resolveViewerSettings({ backgroundImage: '' }, settings, 'dark').backgroundImage).toBe('')
    expect(resolveViewerSettings({}, global, 'dark').backgroundImage).toBe('')
  })
  it('uses a ground image for older floor types while preserving a hidden floor', () => {
    expect(resolveViewerSettings(undefined, global, 'dark').groundType).toBe('image')
    expect(resolveViewerSettings({ groundType: 'pedestal' }, global, 'dark').groundType).toBe('image')
    expect(resolveViewerSettings({ groundType: 'none' }, global, 'dark').groundType).toBe('none')
    expect(resolveViewerSettings({ showGround: false }, global, 'dark').showGround).toBe(false)
  })

  it('inherits the global texture and allows overrides or the default wood', () => {
    expect(resolveViewerSettings({}, global, 'dark').groundTexture).toBe(global.viewer.groundTexture)
    const scratchedWood = groundTexturePresets[1]
    const shelf = resolveViewerSettings({ groundTexture: scratchedWood.id }, global, 'dark')
    expect(shelf.groundTexture).toBe('scratched-wood')
    expect(resolveGroundTextureSource(shelf.groundTexture)).toBe(scratchedWood.source)
    expect(resolveGroundTextureSource(global.viewer.groundTexture)).toBe(global.viewer.groundTexture)
    expect(resolveViewerSettings({ groundTexture: '' }, global, 'dark').groundTexture).toBe('')
    expect(resolveGroundTextureSource('')).toBe(groundTexturePresets[0].source)
  })
})

describe('library preferences', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('loads separate preferences for virtual libraries after reopening the app', () => {
    const storage = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value) })
    vi.stubGlobal('window', {})
    saveStoredGlobalSettings({ ...global, libraryPreferences: {
      all: { viewMode: 'compact', sortBy: 'date-desc', showcaseDurationMs: 10000 },
      unassigned: { viewMode: 'showcase', sortBy: 'size-asc' },
    } })
    const restored = getStoredGlobalSettings()
    expect(resolveLibraryPreferences('all', undefined, restored)).toEqual({ viewMode: 'compact', sortBy: 'date-desc', showcaseDurationMs: 10000 })
    expect(resolveLibraryPreferences('unassigned', undefined, restored)).toEqual({ viewMode: 'showcase', sortBy: 'size-asc', showcaseDurationMs: 6000 })
    expect(resolveLibraryPreferences('new-library', undefined, restored).viewMode).toBe('showcase')
  })

  it('uses global changes only for preferences a library has not overridden', () => {
    const shelf = { id: 'a', viewMode: 'compact', showcaseDurationMs: -1 } as Shelf
    expect(resolveLibraryPreferences('a', shelf, { ...global, defaultViewMode: 'showcase', defaultSortBy: 'date-asc' }))
      .toEqual({ viewMode: 'compact', sortBy: 'date-asc', showcaseDurationMs: 6000 })
  })
})
