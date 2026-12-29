import {
  BufferGeometry,
  type Camera,
  DoubleSide,
  Float32BufferAttribute,
  type InstancedMesh,
  type Matrix4,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  Raycaster,
  type SkinnedMesh,
  Sphere,
  Vector2,
  Vector3,
} from 'three'
import { type Contact, contactFrom, type Poke, type PokeShape, type SoftTouch, visibleRadius } from './softTouch'
import { touchFeel, type TouchSettings } from './touchSettings'

type Point = readonly [number, number]

/**
 * Right hand as its owner sees it: back of the hand toward the camera, thumb on the left.
 * Coordinates are fractions of the hand size, with the palm at the origin.
 */
const FINGERS: { base: Point; open: Point; closed: Point; width: number }[] = [
  { base: [-0.34, 0.24], open: [-0.56, 1.0], closed: [-0.4, 0.72], width: 0.095 },
  { base: [-0.12, 0.32], open: [-0.18, 1.16], closed: [-0.14, 0.84], width: 0.1 },
  { base: [0.11, 0.3], open: [0.2, 1.08], closed: [0.13, 0.79], width: 0.097 },
  { base: [0.32, 0.18], open: [0.54, 0.84], closed: [0.37, 0.6], width: 0.085 },
  { base: [-0.34, -0.22], open: [-1.0, 0.22], closed: [-0.62, 0.12], width: 0.125 },
]
const PALM: Point[] = [[-0.34, 0.22], [-0.12, 0.3], [0.11, 0.28], [0.32, 0.16], [0.3, -0.42], [-0.2, -0.46], [-0.36, -0.2]]
/** Fingers on one side and thumb on the other close the flesh between them. */
const PINCH: { at: Point; width: number }[] = [{ at: [0.02, 0.72], width: 0.36 }, { at: [-0.62, 0.06], width: 0.3 }]

const mix = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]

export function turnPoint([x, y]: Point, clockwiseDegrees: number): Point {
  const angle = (-clockwiseDegrees * Math.PI) / 180
  return [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)]
}

/** Copies the triangles near the hand, so that each finger does not search the whole model. */
function skinNear(root: Object3D, center: Vector3, radius: number) {
  const positions: number[] = []
  const area = new Sphere(center, radius)
  const vertex = new Vector3()
  root.traverse((object) => {
    const mesh = object as Mesh
    if (!mesh.isMesh || (mesh as unknown as InstancedMesh).isInstancedMesh) return
    const { geometry } = mesh
    if (!(mesh as SkinnedMesh).isSkinnedMesh) {
      if (!geometry.boundingSphere) geometry.computeBoundingSphere()
      if (!geometry.boundingSphere!.clone().applyMatrix4(mesh.matrixWorld).intersectsSphere(area)) return
    }
    const { count } = geometry.attributes.position
    const world = new Float32Array(count * 3)
    const near = new Uint8Array(count)
    for (let i = 0; i < count; i++) {
      mesh.getVertexPosition(i, vertex).applyMatrix4(mesh.matrixWorld).toArray(world, i * 3)
      near[i] = vertex.distanceToSquared(center) < radius * radius ? 1 : 0
    }
    const { index } = geometry
    const total = index ? index.count : count
    for (let i = 0; i + 2 < total; i += 3) {
      const a = index ? index.getX(i) : i
      const b = index ? index.getX(i + 1) : i + 1
      const c = index ? index.getX(i + 2) : i + 2
      if (!near[a] && !near[b] && !near[c]) continue
      for (const v of [a, b, c]) positions.push(world[v * 3], world[v * 3 + 1], world[v * 3 + 2])
    }
  })
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  return new Mesh(geometry, new MeshBasicMaterial({ side: DoubleSide }))
}

export function squeezeWithHand(
  touch: SoftTouch, contact: Contact, root: Object3D, toGroup: Matrix4, camera: Camera, settings: TouchSettings,
): Poke[] {
  const feel = touchFeel(settings)
  const size = feel.handSize
  const force = feel.squeeze
  const skin = skinNear(root, contact.point, size * 1.8)
  const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0)
  const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1)
  const raycaster = new Raycaster()

  // Finds the skin under a point of the hand. Past the outline, the finger shortens until it touches.
  const under = (point: Point): Contact => {
    for (const reach of [1, 0.8, 0.6, 0.4, 0.2]) {
      const [x, y] = turnPoint([point[0] * reach, point[1] * reach], settings.handTurn)
      const target = contact.point.clone().addScaledVector(right, x * size).addScaledVector(up, y * size).project(camera)
      raycaster.setFromCamera(new Vector2(target.x, target.y), camera)
      const [hit] = raycaster.intersectObject(skin)
      const found = hit && contactFrom(hit, raycaster.ray.direction)
      if (found && found.point.distanceTo(contact.point) < size * 1.7) return found
    }
    return contact
  }
  const towardPalm = (from: Contact) => {
    const pull = contact.point.clone().sub(from.point)
    return pull.addScaledVector(from.direction, -pull.dot(from.direction)).normalize()
  }
  const press = (shape: Pick<PokeShape, 'point' | 'push' | 'radius' | 'segment' | 'baseStrength' | 'bulge'>) => {
    const local = (vector: Vector3) => vector.clone().transformDirection(toGroup).multiplyScalar(vector.length())
    return touch.press({
      ...shape,
      point: shape.point.clone().applyMatrix4(toGroup),
      push: local(shape.push),
      segment: shape.segment ? local(shape.segment) : new Vector3(),
      frequency: feel.frequency,
      damping: feel.damping,
      pressFrequency: 3.2,
      minPress: 0.35,
    })
  }

  // The flesh gathers in the palm and rises.
  const pokes = [press({
    point: contact.point,
    push: contact.direction.clone().multiplyScalar(-size * 0.4 * force),
    radius: size * 0.5,
    bulge: 0,
  })]
  for (const { at, width } of PINCH) {
    const side = under(at)
    const radius = size * width
    pokes.push(press({
      point: side.point,
      push: side.direction.clone().multiplyScalar(radius * 0.55 * force)
        .addScaledVector(towardPalm(side), radius * 0.6 * force),
      radius,
      bulge: 0.5,
    }))
  }
  for (const { base, closed, width } of FINGERS) {
    const tip = under(closed)
    const root = under(mix(base, closed, 0.15))
    const radius = visibleRadius(width * size, tip.edge)
    pokes.push(press({
      point: tip.point,
      push: tip.direction.clone().multiplyScalar(radius * 0.95 * force)
        .addScaledVector(towardPalm(tip), radius * 0.35 * force),
      radius,
      segment: root.point.clone().sub(tip.point),
      baseStrength: 0.5,
      bulge: 1.1,
    }))
  }
  skin.geometry.dispose()
  skin.material.dispose()
  return pokes
}

const SVG = 'http://www.w3.org/2000/svg'

/** Translucent hand over the canvas, drawn from the same points that press the model. */
export function createHandOverlay() {
  const svg = document.createElementNS(SVG, 'svg')
  svg.setAttribute('class', 'viewer-touch-hand')
  svg.setAttribute('aria-hidden', 'true')
  const group = svg.appendChild(document.createElementNS(SVG, 'g'))
  const lines = FINGERS.map(() => group.appendChild(document.createElementNS(SVG, 'line')))
  const palm = group.appendChild(document.createElementNS(SVG, 'path'))
  svg.style.display = 'none'

  return {
    element: svg,
    hide() {
      svg.style.display = 'none'
    },
    /** `size` is the hand size in pixels. `closed` goes from 0 to 1. */
    draw(x: number, y: number, size: number, turn: number, closed: number) {
      svg.style.display = ''
      const place = (point: Point) => {
        const [px, py] = turnPoint(point, turn)
        return [x + px * size, y - py * size]
      }
      FINGERS.forEach((finger, i) => {
        const [x1, y1] = place(finger.base)
        const [x2, y2] = place(mix(finger.open, finger.closed, closed))
        const values = { x1, y1, x2, y2, 'stroke-width': finger.width * 2 * size }
        for (const [name, value] of Object.entries(values)) lines[i].setAttribute(name, String(value))
      })
      palm.setAttribute('d', `M${PALM.map((point) => place(point).join(' ')).join('L')}Z`)
      palm.setAttribute('stroke-width', String(0.2 * size))
    },
  }
}
