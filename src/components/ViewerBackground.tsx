import { useThree } from '@react-three/fiber'
import { useEffect, useState } from 'react'
import { Color, type Texture } from 'three'
import { DISPLAY_CASE_BACKDROP, hasOwnStage } from '../domain/displayCaseStage'
import type { LightingPreset } from '../domain/types'
import { fitBackgroundImage, loadBackgroundImage } from '../domain/backgroundImage'

interface ViewerBackgroundProps {
  image?: string
  color: string
  blurred?: boolean
  lighting?: LightingPreset
}

export function ViewerBackground({ lighting, blurred = false, ...chosen }: ViewerBackgroundProps) {
  const image = hasOwnStage(lighting) ? undefined : chosen.image
  const color = hasOwnStage(lighting) ? DISPLAY_CASE_BACKDROP : chosen.color
  const { scene, size, invalidate } = useThree()
  const [texture, setTexture] = useState<Texture | null>(null)

  useEffect(() => {
    let active = true
    let loaded: Texture | undefined
    setTexture(null)
    if (image) {
      void loadBackgroundImage(image, blurred).then(result => {
        if (!active) { result.dispose(); return }
        loaded = result
        setTexture(result)
      }).catch(error => console.warn('Falha ao carregar imagem de fundo:', error))
    }
    return () => { active = false; loaded?.dispose() }
  }, [image, blurred])

  useEffect(() => {
    if (texture) fitBackgroundImage(texture, size.width, size.height)
    // A regular 2D scene background stays fixed regardless of camera movement.
    scene.background = texture ?? new Color(color)
    invalidate()
    return () => { scene.background = null }
  }, [scene, texture, color, size.width, size.height, invalidate])

  return null
}
