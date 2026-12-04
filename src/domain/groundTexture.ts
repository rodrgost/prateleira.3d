import { SRGBColorSpace, TextureLoader } from 'three'
import woodTexture from '../assets/ground-wood.jpg'
import scratchedWoodTexture from '../assets/ground-scratched-wood.avif'
import type { GroundType } from './types'

export function normalizeGroundType(type?: GroundType): 'image' | 'mirror' | 'frosted-mirror' | 'none' {
  return type === 'none' || type === 'mirror' || type === 'frosted-mirror' ? type : 'image'
}

export const GROUND_SIZE = 4
export const GROUND_OFFSET = 0.002
export const groundTexturePresets = [
  { id: '', label: 'Madeira clara', source: woodTexture },
  { id: 'scratched-wood', label: 'Madeira arranhada', source: scratchedWoodTexture },
] as const

export function resolveGroundTextureSource(texture = ''): string {
  return groundTexturePresets.find((preset) => preset.id === texture)?.source ?? texture
}

export async function loadGroundTexture(image?: string) {
  const loader = new TextureLoader()
  const source = resolveGroundTextureSource(image)
  const texture = await loader.loadAsync(source).catch((error) => {
    if (source === woodTexture) throw error
    return loader.loadAsync(woodTexture)
  })
  texture.colorSpace = SRGBColorSpace
  const aspect = texture.image.width / texture.image.height
  const width = Math.min(1, 1 / aspect)
  const height = Math.min(1, aspect)
  texture.repeat.set(width, height)
  texture.offset.set((1 - width) / 2, (1 - height) / 2)
  return texture
}

export async function prepareGroundTexture(file: File, maxSize = 768): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) {
    throw new Error('Escolha uma imagem JPG, PNG, WebP ou AVIF.')
  }
  if (file.size > 10 * 1024 * 1024) throw new Error('Escolha uma imagem de até 10 MB.')

  const image = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, maxSize / Math.max(image.width, image.height))
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Não foi possível preparar a textura.')
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.82)
  } finally {
    image.close()
  }
}
