import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Texture } from 'three'

const clear = vi.hoisted(() => vi.fn())
vi.mock('@react-three/drei', () => ({ useGLTF: { clear } }))

import { MODEL_RELEASE_DELAY_MS, registerLoadedModel, retainModel } from './modelRelease'

function createModel() {
  const close = vi.fn()
  const texture = new Texture({ close } as unknown as HTMLImageElement)
  const geometry = new BoxGeometry()
  const material = new MeshStandardMaterial({ map: texture, emissiveMap: texture })
  const root = new Group().add(new Mesh(geometry, [material]))
  const disposed = vi.fn()
  for (const resource of [texture, geometry, material]) {
    (resource as Texture).addEventListener('dispose', () => disposed())
  }
  return { root, close, disposed }
}

describe('modelRelease', () => {
  beforeEach(() => { vi.useFakeTimers(); clear.mockClear() })
  afterEach(() => { vi.useRealTimers() })

  it('libera cache, geometria, material e textura depois de fechar', () => {
    const { root, close, disposed } = createModel()
    const release = retainModel('blob:a')
    registerLoadedModel('blob:a', root)
    release()
    expect(clear).not.toHaveBeenCalled()
    vi.advanceTimersByTime(MODEL_RELEASE_DELAY_MS)
    expect(clear).toHaveBeenCalledExactlyOnceWith('blob:a')
    expect(disposed).toHaveBeenCalledTimes(3)
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('mantém o modelo quando o visualizador é remontado em seguida', () => {
    const { root, disposed } = createModel()
    registerLoadedModel('blob:b', root)
    retainModel('blob:b')()
    retainModel('blob:b')
    vi.advanceTimersByTime(MODEL_RELEASE_DELAY_MS * 2)
    expect(clear).not.toHaveBeenCalled()
    expect(disposed).not.toHaveBeenCalled()
  })

  it('limpa o cache mesmo se fechar antes de terminar de carregar', () => {
    retainModel('blob:c')()
    vi.advanceTimersByTime(MODEL_RELEASE_DELAY_MS)
    expect(clear).toHaveBeenCalledExactlyOnceWith('blob:c')
  })
})
