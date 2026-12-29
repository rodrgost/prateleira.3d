import { Object3D, PerspectiveCamera, Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
import { cameraAzimuth, turnModelInstead } from './modelSpin'

const cameraAt = (azimuth: number, target: Vector3) => {
  const camera = new PerspectiveCamera()
  camera.position.set(Math.sin(azimuth) * 4, 1.5, Math.cos(azimuth) * 4).add(target)
  camera.lookAt(target)
  camera.updateMatrixWorld()
  return camera
}

describe('turnModelInstead', () => {
  it('shows the model from the same side while the camera keeps its azimuth', () => {
    const target = new Vector3()
    const camera = cameraAt(0.9, target)
    const point = new Vector3(0.5, 0.3, 0.8)
    const orbited = point.clone().project(camera)

    const model = new Object3D()
    model.rotation.y = turnModelInstead(camera, target, 0.2)
    model.updateMatrixWorld()
    camera.updateMatrixWorld()

    expect(cameraAzimuth(camera, target)).toBeCloseTo(0.2)
    expect(camera.position.y).toBeCloseTo(1.5)
    expect(point.clone().applyMatrix4(model.matrixWorld).project(camera).distanceTo(orbited)).toBeLessThan(1e-6)
  })

  it('takes the short way across the back of the model', () => {
    const target = new Vector3(1, 0, -2)
    const camera = cameraAt(-Math.PI + 0.1, target)
    expect(turnModelInstead(camera, target, Math.PI - 0.1)).toBeCloseTo(-0.2)
    expect(camera.position.distanceTo(target)).toBeCloseTo(Math.hypot(4, 1.5))
  })
})
