import { describe, expect, it } from 'vitest'
import { groundTexturePresets, resolveGroundTextureSource } from '../domain/groundTexture'
import type { GlobalSettings } from '../domain/types'
import { resolveViewerSettings } from './settingsStorage'

const global: GlobalSettings = {
  theme: 'dark',
  defaultViewMode: 'showcase',
  viewer: { groundType: 'shadow', groundTexture: 'data:image/jpeg;base64,global' },
}

describe('ground image viewer settings', () => {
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
