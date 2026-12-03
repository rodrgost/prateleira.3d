import { describe, expect, it } from 'vitest'
import { Texture } from 'three'
import { fitBackgroundImage } from './backgroundImage'

describe('fixed background framing', () => {
  it('fills portrait and landscape viewports without stretching and resets on resize', () => {
    const texture = new Texture({ width: 1600, height: 900 } as HTMLImageElement)
    fitBackgroundImage(texture, 900, 1600)
    expect(texture.repeat.x).toBeCloseTo((900 / 1600) / (1600 / 900))
    expect(texture.repeat.y).toBe(1)
    expect(texture.offset.x).toBeCloseTo((1 - texture.repeat.x) / 2)
    fitBackgroundImage(texture, 3200, 900)
    expect(texture.repeat.x).toBe(1)
    expect(texture.repeat.y).toBeCloseTo(0.5)
    expect(texture.offset.y).toBeCloseTo(0.25)
    fitBackgroundImage(texture, 1600, 900)
    expect(texture.repeat.toArray()).toEqual([1, 1])
    expect(texture.offset.toArray()).toEqual([0, 0])
  })
})
