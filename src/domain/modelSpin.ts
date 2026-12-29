import { type Camera, MathUtils, Vector3 } from 'three'

const UP = new Vector3(0, 1, 0)

export function cameraAzimuth(camera: Camera, target: Vector3) {
  return Math.atan2(camera.position.x - target.x, camera.position.z - target.z)
}

/**
 * Puts the camera back at an earlier azimuth and returns the turn that the model needs
 * to look the same from there. Height, distance and target stay as they are.
 */
export function turnModelInstead(camera: Camera, target: Vector3, azimuth: number) {
  const turned = MathUtils.euclideanModulo(cameraAzimuth(camera, target) - azimuth + Math.PI, Math.PI * 2) - Math.PI
  if (Math.abs(turned) < 1e-7) return 0
  camera.position.sub(target).applyAxisAngle(UP, -turned).add(target)
  camera.lookAt(target)
  return -turned
}
