import { describe, expect, it } from 'vitest'
import { createCatalogBackup, parseCatalogBackup } from './catalogBackup'
import { resolveLibraryPreferences, resolveViewerSettings } from './settingsStorage'
import type { GlobalSettings, ModelAsset, Shelf } from '../domain/types'

describe('catalog settings roundtrip', () => {
  it('restores independent library preferences, their 3D environment and import dates from JSON', () => {
    const global: GlobalSettings = { theme: 'dark', defaultViewMode: 'showcase', defaultSortBy: 'name-asc', viewer: { autoRotate: true } }
    const shelves: Shelf[] = [{
      id: 'a', name: 'A', modelIds: ['model'], createdAt: '2026-12-01',
      viewMode: 'compact', sortBy: 'date-desc', showcaseDurationMs: 15000,
      settings: { backgroundColor: '#ffffff', groundTexture: 'scratched-wood', autoRotate: false },
    }, { id: 'b', name: 'B', modelIds: [], createdAt: '2026-12-01' }]
    const models: ModelAsset[] = [{ id: 'model', name: 'Model', format: 'glb', sizeBytes: 10, tags: [], createdAt: '2026-11-01', importedAt: '2026-12-02' }]
    const restored = parseCatalogBackup(JSON.stringify(createCatalogBackup(models, shelves, global)))
    expect(restored.models[0].importedAt).toBe('2026-12-02')
    expect(restored.shelves).toEqual(shelves)
    expect(resolveLibraryPreferences('a', restored.shelves[0], restored.globalSettings))
      .toEqual({ viewMode: 'compact', sortBy: 'date-desc', showcaseDurationMs: 15000 })
    expect(resolveLibraryPreferences('b', restored.shelves[1], restored.globalSettings))
      .toEqual({ viewMode: 'showcase', sortBy: 'name-asc', showcaseDurationMs: 6000 })
    expect(resolveViewerSettings(restored.shelves[0].settings, restored.globalSettings, 'dark'))
      .toMatchObject({ autoRotate: false, groundTexture: 'scratched-wood', backgroundColor: '#ffffff' })
  })

  it('exports legacy import dates without resetting them to the time of backup', () => {
    const global: GlobalSettings = { theme: 'dark', defaultViewMode: 'showcase', viewer: {} }
    const model: ModelAsset = { id: 'old', name: 'Old', format: 'glb', sizeBytes: 1, tags: [], createdAt: '2026-01-01' }
    expect(createCatalogBackup([model], [], global).models[0].importedAt).toBe('2026-01-01')
    expect(model.importedAt).toBeUndefined()
  })
})
