import { describe, expect, it } from 'vitest'
import { getModelImportedAt, getModelImportTime } from './modelDates'
import type { ModelAsset } from './types'

describe('model import dates', () => {
  it('orders by import date even if file creation dates use the opposite order', () => {
    const models = [
      { id: 'older-import', createdAt: '2026-12-03', importedAt: '2026-12-01' },
      { id: 'newer-import', createdAt: '2020-01-01', importedAt: '2026-12-02' },
    ] as ModelAsset[]
    expect(models.sort((a, b) => getModelImportTime(b) - getModelImportTime(a)).map(model => model.id))
      .toEqual(['newer-import', 'older-import'])
  })

  it('keeps known legacy dates and handles missing or invalid dates without NaN', () => {
    expect(getModelImportedAt({ createdAt: '2026-12-01' })).toBe('2026-12-01')
    expect(getModelImportedAt({ createdAt: '2026-12-01', importedAt: 'invalid' })).toBe('2026-12-01')
    expect(getModelImportedAt({ createdAt: '' })).toBeUndefined()
    expect(getModelImportTime({ createdAt: '' } as ModelAsset)).toBe(0)
  })
})
