import { BufferGeometry, Matrix4, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { contactFrom, SoftTouch, TOUCH } from './softTouch'

const still = new Matrix4()
const run = (touch: SoftTouch, seconds: number, matrix = still) => {
  let more = true
  for (let t = 0; t < seconds; t += 1 / 60) more = touch.update(1 / 60, matrix)
  return more
}
const press = (touch: SoftTouch, x = 0) => touch.press(new Vector3(x, 0, 0), new Vector3(0, 0, -1))

describe('SoftTouch', () => {
  it('sinks while held and stops asking for frames', () => {
    const touch = new SoftTouch()
    const poke = press(touch)
    expect(touch.update(1 / 60, still)).toBe(true)
    expect(run(touch, 4)).toBe(false)
    expect(poke.center).toBeCloseTo(1, 2)
    expect(touch.uniforms.uTouchCenter.value[0].z).toBeCloseTo(-TOUCH.radius * TOUCH.depth, 4)
  })

  it('overshoots after release, then comes fully to rest', () => {
    const touch = new SoftTouch()
    const poke = press(touch)
    run(touch, 1)
    touch.release(poke)
    let lowest = 1
    for (let i = 0; i < 60; i++) {
      touch.update(1 / 60, still)
      lowest = Math.min(lowest, poke.center)
    }
    expect(lowest).toBeLessThan(-0.1)
    expect(run(touch, 5)).toBe(false)
    expect(touch.uniforms.uTouchCount.value).toBe(0)
  })

  it('shows a quick click', () => {
    const touch = new SoftTouch()
    const poke = press(touch)
    touch.release(poke)
    run(touch, 0.1)
    expect(poke.center).toBeGreaterThan(0.5)
  })

  it('follows the model while it rotates', () => {
    const touch = new SoftTouch()
    press(touch, 1)
    run(touch, 0.5, new Matrix4().makeRotationY(Math.PI / 2))
    expect(touch.uniforms.uTouchPoint.value[0].z).toBeCloseTo(-1)
    expect(touch.uniforms.uTouchCenter.value[0].x).toBeLessThan(0)
  })

  it('keeps at most four dents', () => {
    const touch = new SoftTouch()
    for (let i = 0; i < 7; i++) press(touch, i)
    touch.update(1 / 60, still)
    expect(touch.uniforms.uTouchCount.value).toBe(4)
  })
})

describe('contactFrom', () => {
  const hitTriangle = (size: number) => {
    const geometry = new BufferGeometry().setFromPoints(
      [new Vector3(-size, -size, 0), new Vector3(size, -size, 0), new Vector3(0, size, 0)])
    const ray = new Raycaster(new Vector3(0, 0, 5), new Vector3(0, 0, -1))
    const [hit] = ray.intersectObject(new Mesh(geometry, new MeshBasicMaterial()))
    return contactFrom(hit, ray.ray.direction)!
  }

  it('uses the fingertip on dense meshes and widens on coarse ones', () => {
    expect(hitTriangle(0.002).radius).toBe(TOUCH.radius)
    expect(hitTriangle(0.01).radius).toBeGreaterThan(TOUCH.radius)
    expect(hitTriangle(1).radius).toBe(TOUCH.maxRadius)
  })

  it('pushes into the surface', () => {
    expect(hitTriangle(1).direction.z).toBeCloseTo(-1)
  })
})
