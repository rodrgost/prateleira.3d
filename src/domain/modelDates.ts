import type { ModelAsset } from './types'

/** Old catalogs used createdAt for the import date. Never replace it on restore. */
export function getModelImportedAt(model?: Pick<ModelAsset, 'importedAt' | 'createdAt'>): string | undefined {
  return [model?.importedAt, model?.createdAt].find(date => date && Number.isFinite(Date.parse(date)))
}

export function getModelImportTime(model: ModelAsset): number {
  const date = getModelImportedAt(model)
  return date ? Date.parse(date) : 0
}
