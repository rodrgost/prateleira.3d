import { CanvasTexture, SRGBColorSpace, TextureLoader, type Texture } from 'three'

/** Crop centrally to fill the viewport without stretching the image. */
export function fitBackgroundImage(texture: Texture, width: number, height: number) {
  const imageAspect = texture.image.width / texture.image.height
  const viewportAspect = width / height
  const x = Math.min(1, viewportAspect / imageAspect)
  const y = Math.min(1, imageAspect / viewportAspect)
  texture.repeat.set(x, y)
  texture.offset.set((1 - x) / 2, (1 - y) / 2)
  texture.updateMatrix()
}

export async function loadBackgroundImage(source: string, blurred = false) {
  let texture = await new TextureLoader().loadAsync(source)
  if (blurred) {
    try {
      const image = texture.image as HTMLImageElement
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const context = canvas.getContext('2d')
      if (!context) throw new Error('Não foi possível borrar a imagem de fundo.')
      const radius = Math.max(1, Math.max(image.width, image.height) * 0.012)
      const padding = Math.ceil(radius * 3)
      const padded = document.createElement('canvas')
      padded.width = image.width + padding * 2
      padded.height = image.height + padding * 2
      const edge = padded.getContext('2d')
      if (!edge) throw new Error('Não foi possível preparar a imagem de fundo.')
      // Extend edge pixels so the blur fills the viewport without dark borders.
      const xs = [[0, 1, 0, padding], [0, image.width, padding, image.width], [image.width - 1, 1, padding + image.width, padding]]
      const ys = [[0, 1, 0, padding], [0, image.height, padding, image.height], [image.height - 1, 1, padding + image.height, padding]]
      for (const [sx, sw, dx, dw] of xs) {
        for (const [sy, sh, dy, dh] of ys) edge.drawImage(image, sx, sy, sw, sh, dx, dy, dw, dh)
      }
      context.filter = `blur(${radius}px)`
      context.drawImage(padded, -padding, -padding)
      texture.dispose()
      texture = new CanvasTexture(canvas)
    } catch (error) {
      texture.dispose()
      throw error
    }
  }
  texture.colorSpace = SRGBColorSpace
  return texture
}
