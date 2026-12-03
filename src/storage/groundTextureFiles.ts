import type { GlobalSettings, Shelf } from '../domain/types'

export interface GroundTextureFile {
  name: string
  blob: Blob
}

/** Content-based names let shelves share a base without overwriting other images. */
export function groundTextureFile(source?: string): GroundTextureFile | undefined {
  const match = source?.match(/^data:image\/(jpeg|png|webp|avif);base64,([A-Za-z0-9+/=]+)$/)
  if (!match) return undefined
  const bytes = Uint8Array.from(atob(match[2]), character => character.charCodeAt(0))
  let hash = 0xcbf29ce484222325n
  for (const byte of bytes) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n)
  const extension = match[1] === 'jpeg' ? 'jpg' : match[1]
  return {
    name: `ground-${hash.toString(16).padStart(16, '0')}.${extension}`,
    blob: new Blob([bytes], { type: `image/${match[1]}` }),
  }
}

export function catalogGroundTextureFiles(settings: GlobalSettings, shelves: Shelf[]): GroundTextureFile[] {
  const files = new Map<string, GroundTextureFile>()
  for (const source of [settings.viewer.groundTexture, settings.viewer.backgroundImage,
    ...shelves.flatMap(shelf => [shelf.settings?.groundTexture, shelf.settings?.backgroundImage])]) {
    const file = groundTextureFile(source)
    if (file) files.set(file.name, file)
  }
  return [...files.values()]
}
