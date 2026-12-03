import { describe, expect, it } from 'vitest'
import { catalogGroundTextureFiles, groundTextureFile } from './groundTextureFiles'
import type { GlobalSettings, Shelf } from '../domain/types'

describe('ground texture files', () => {
  const source = 'data:image/jpeg;base64,YmFzZQ=='
  it('includes backgrounds in backups and deduplicates images shared with bases', () => {
    const settings: GlobalSettings = { theme: 'dark', defaultViewMode: 'showcase', viewer: { backgroundImage: source, groundTexture: source } }
    const shelf = { settings: { backgroundImage: 'data:image/png;base64,c2hlbGY=' } } as Shelf
    expect(catalogGroundTextureFiles(settings, [shelf])).toHaveLength(2)
  })
  it('preserves image bytes and gives identical images the same filename', async () => {
    const file = groundTextureFile(source)!
    expect(file.name).toMatch(/^ground-[a-f0-9]{16}\.jpg$/)
    expect(file.blob.type).toBe('image/jpeg')
    expect(await file.blob.text()).toBe('base')
    expect(groundTextureFile(source)?.name).toBe(file.name)
    expect(groundTextureFile('data:image/jpeg;base64,b3RoZXI=')?.name).not.toBe(file.name)
  })

  it('backs up unique custom images from both global and shelf settings, excluding presets', () => {
    const settings: GlobalSettings = { theme: 'dark', defaultViewMode: 'showcase', viewer: { groundTexture: source } }
    const shelves: Shelf[] = [source, 'scratched-wood', 'data:image/png;base64,c2hlbGY='].map((groundTexture, index) => ({
      id: `${index}`, name: 'Library', modelIds: [], createdAt: '', settings: { groundTexture },
    }))
    const files = catalogGroundTextureFiles(settings, shelves)
    expect(files).toHaveLength(2)
    expect(files[1].name).toMatch(/\.png$/)
    expect(groundTextureFile('')).toBeUndefined()
    expect(groundTextureFile('https://example.test/image.jpg')).toBeUndefined()
  })
})
