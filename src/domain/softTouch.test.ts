import { BufferGeometry, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Raycaster, SphereGeometry, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { squeezeWithHand, turnPoint } from './handTouch'
import { type Contact, contactFrom, MAX_WIDENED_RADIUS, pokeWithFinger, SLOTS, SoftTouch, visibleRadius } from './softTouch'
import { DEFAULT_TOUCH_SETTINGS, normalizeTouchSettings, touchFeel } from './touchSettings'

const still = new Matrix4()
const run = (touch: SoftTouch, seconds: number, matrix = still) => {
  let more = true
  for (let t = 0; t < seconds; t += 1 / 60) more = touch.update(1 / 60, matrix)
  return more
}
const feel = touchFeel(DEFAULT_TOUCH_SETTINGS)
const contactAt = (x: number): Contact => ({ point: new Vector3(x, 0, 0), direction: new Vector3(0, 0, -1), edge: 0 })
const press = (touch: SoftTouch, x = 0) => pokeWithFinger(touch, contactAt(x), still, DEFAULT_TOUCH_SETTINGS)[0]

describe('SoftTouch', () => {
  it('sinks while held and stops asking for frames', () => {
    const touch = new SoftTouch()
    const poke = press(touch)
    expect(touch.update(1 / 60, still)).toBe(true)
    expect(run(touch, 4)).toBe(false)
    expect(poke.center).toBeCloseTo(1, 2)
    expect(touch.uniforms.uTouchCenter.value[0].z).toBeCloseTo(-feel.fingerRadius * feel.depth, 4)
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

  it('drops the oldest dents when there are too many', () => {
    const touch = new SoftTouch()
    for (let i = 0; i < SLOTS + 3; i++) press(touch, i)
    touch.update(1 / 60, still)
    expect(touch.uniforms.uTouchCount.value).toBe(SLOTS)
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
    const radius = (size: number) => visibleRadius(feel.fingerRadius, hitTriangle(size).edge)
    expect(radius(0.002)).toBe(feel.fingerRadius)
    expect(radius(0.01)).toBeGreaterThan(feel.fingerRadius)
    expect(radius(1)).toBe(MAX_WIDENED_RADIUS)
  })

  it('pushes into the surface', () => {
    expect(hitTriangle(1).direction.z).toBeCloseTo(-1)
  })
})

describe('squeezeWithHand', () => {
  const squeeze = (handTurn = 0) => {
    const camera = new PerspectiveCamera(42, 1, 0.01, 100)
    camera.position.z = 4
    camera.updateMatrixWorld()
    const ball = new Mesh(new SphereGeometry(1, 48, 32), new MeshBasicMaterial())
    const contact = { point: new Vector3(0, 0, 1), direction: new Vector3(0, 0, -1), edge: 0.05 }
    const touch = new SoftTouch()
    return squeezeWithHand(touch, contact, ball, still, camera, { ...DEFAULT_TOUCH_SETTINGS, mode: 'hand', handTurn })
  }

  it('raises the palm and closes fingers and thumb toward it', () => {
    const [palm, ...others] = squeeze()
    expect(palm.push.z).toBeGreaterThan(0)
    expect(others).toHaveLength(7)
    for (const poke of others) {
      expect(poke.push.z).toBeLessThan(0)
      expect(poke.push.dot(palm.point.clone().sub(poke.point))).toBeGreaterThan(0)
      expect(poke.point.length()).toBeCloseTo(1, 1)
    }
  })

  it('is a right hand: thumb on the left, and it turns clockwise', () => {
    const thumb = squeeze().at(-1)!
    expect(thumb.point.x).toBeLessThan(-0.1)
    expect(squeeze(90).at(-1)!.point.y).toBeGreaterThan(0.1)
    expect(turnPoint([0, 1], 90)[0]).toBeCloseTo(1)
  })
})

describe('normalizeTouchSettings', () => {
  it('keeps valid values and replaces the rest', () => {
    expect(normalizeTouchSettings(null)).toEqual(DEFAULT_TOUCH_SETTINGS)
    expect(normalizeTouchSettings({ mode: 'foot', grip: 900, bounce: 'x', handSize: 10, showHand: false }))
      .toEqual({ ...DEFAULT_TOUCH_SETTINGS, grip: 100, handSize: 10, showHand: false })
  })
})
