import type { GlobalSettings, ModelAsset, Shelf } from '../domain/types'
import type { GDriveBackupConfig } from '../features/gdrive/types'

/** Shared manifest for Drive and local folders; binary files remain separate. */
export function createCatalogBackup(models: ModelAsset[], shelves: Shelf[], globalSettings: GlobalSettings): GDriveBackupConfig {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    globalSettings,
    shelves,
    models: models.map(({ id, name, format, sizeBytes, shelfId, tags, createdAt }) => ({
      id, name, format, sizeBytes, shelfId, tags: tags || [], createdAt,
    })),
  }
}

export function parseCatalogBackup(text: string): GDriveBackupConfig {
  const value = JSON.parse(text) as GDriveBackupConfig
  if (value?.version !== 1 || !Array.isArray(value.models) || !Array.isArray(value.shelves)
    || !value.globalSettings || !['light', 'dark'].includes(value.globalSettings.theme)
    || !value.globalSettings.viewer
    || value.models.some(m => !m || typeof m.id !== 'string' || !m.id || typeof m.name !== 'string'
      || !['glb', 'gltf'].includes(m.format) || !Array.isArray(m.tags))
    || value.shelves.some(s => !s || typeof s.id !== 'string' || typeof s.name !== 'string' || !Array.isArray(s.modelIds))) {
    throw new Error('O config.json da pasta local é inválido ou usa uma versão incompatível.')
  }
  return value
}
