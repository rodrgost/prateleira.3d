import { useGLTF } from '@react-three/drei'
import type { Material, Mesh, Object3D, Texture } from 'three'

/**
 * useGLTF keeps every loaded URL cached forever. The viewer creates a new blob URL each time
 * a model opens, so a cached entry is never reused and has to be released explicitly.
 */
// Long enough for a remount (StrictMode, WebGL context recovery) to keep using the same model.
export const MODEL_RELEASE_DELAY_MS = 1000

const loadedModels = new Map<string, Object3D>()
const pendingReleases = new Map<string, ReturnType<typeof setTimeout>>()

export function disposeModel(root: Object3D) {
  const textures = new Set<Texture>()
  root.traverse((object) => {
    const mesh = object as Mesh
    if (!mesh.geometry || !mesh.material) return
    mesh.geometry.dispose()
    const materials: Material[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if ((value as Texture | null)?.isTexture) textures.add(value as Texture)
      }
      material.dispose()
    }
  })
  for (const texture of textures) {
    texture.dispose()
    // GLTFLoader decodes images into ImageBitmaps, which hold pixels outside the JS heap.
    const image = texture.source.data as { close?: () => void } | null
    image?.close?.()
  }
}

export function registerLoadedModel(url: string, root: Object3D) {
  loadedModels.set(url, root)
}

/** Keeps a model alive while mounted. The returned cleanup schedules its release. */
export function retainModel(url: string): () => void {
  clearTimeout(pendingReleases.get(url))
  pendingReleases.delete(url)
  return () => {
    clearTimeout(pendingReleases.get(url))
    pendingReleases.set(url, setTimeout(() => {
      pendingReleases.delete(url)
      useGLTF.clear(url)
      const root = loadedModels.get(url)
      loadedModels.delete(url)
      if (root) disposeModel(root)
    }, MODEL_RELEASE_DELAY_MS))
  }
}
