import {
  type Intersection,
  type IUniform,
  type Material,
  Matrix3,
  type Matrix4,
  type Mesh,
  type Object3D,
  Vector3,
  Vector4,
} from 'three'

/**
 * Soft touch: the surface sinks under the pointer, bulges around it and springs back.
 * Springs run on the CPU and the vertex shader applies the deformation, so the geometry never changes.
 * Sizes assume the viewer's normalized model, 2.2 units along its largest side.
 */
export const TOUCH = {
  /** Fingertip radius. */
  radius: 0.0135,
  /** Upper bound when a coarse mesh needs a larger area to show any dent. */
  maxRadius: 0.13,
  /** Dent depth as a fraction of the radius. Above ~1.1 the surface would fold over itself. */
  depth: 0.72,
  frequency: 1.7,
  damping: 0.4,
  /** Shortest press, so that a quick click is still visible. */
  minPress: 0.11,
}

const SLOTS = 4
const STEP = 1 / 240
const REST = 1e-4 // relative to the target depth

interface Poke {
  active: boolean
  held: boolean
  age: number
  radius: number
  /** Contact point and push, in the space of the model group, which may be rotating. */
  point: Vector3
  push: Vector3
  /** Amount of the push reached by the center and by the rim, which lags behind it. */
  center: number
  centerSpeed: number
  rim: number
  rimSpeed: number
}

const FIELD = /* glsl */ `
uniform int uTouchCount;
uniform vec4 uTouchPoint[${SLOTS}];
uniform vec3 uTouchCenter[${SLOTS}];
uniform vec3 uTouchRim[${SLOTS}];
vec3 touchField(vec3 world) {
  vec3 result = world;
  for (int i = 0; i < ${SLOTS}; i++) {
    if (i >= uTouchCount) break;
    vec3 offset = world - uTouchPoint[i].xyz;
    float radius = uTouchPoint[i].w;
    float q = dot(offset, offset) / (radius * radius);
    if (q > 9.0) continue;
    float falloff = exp(-q);
    result += uTouchCenter[i] * falloff - uTouchRim[i] * q * falloff * 0.8;
    result += offset * (length(uTouchRim[i]) / radius) * 0.35 * falloff;
  }
  return result;
}
`

const PROJECT = /* glsl */ `
vec4 touchWorld = vec4(transformed, 1.0);
#ifdef USE_BATCHING
  touchWorld = batchingMatrix * touchWorld;
#endif
#ifdef USE_INSTANCING
  touchWorld = instanceMatrix * touchWorld;
#endif
touchWorld = modelMatrix * touchWorld;
if (uTouchCount > 0) {
  vec3 touched = touchField(touchWorld.xyz);
  #ifdef TOUCH_NORMALS
    #ifndef FLAT_SHADED
      vec3 n = inverseTransformDirection(normalize(vNormal), viewMatrix);
      vec3 t1 = normalize(cross(n, abs(n.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
      vec3 t2 = cross(n, t1);
      const float e = 0.001;
      vec3 bent = cross(touchField(touchWorld.xyz + t1 * e) - touched, touchField(touchWorld.xyz + t2 * e) - touched);
      if (dot(bent, bent) > 1e-18) vNormal = normalize((viewMatrix * vec4(bent, 0.0)).xyz);
    #endif
  #endif
  touchWorld.xyz = touched;
}
vec4 mvPosition = viewMatrix * touchWorld;
gl_Position = projectionMatrix * mvPosition;
`

export class SoftTouch {
  readonly pokes: Poke[] = []
  readonly uniforms: Record<string, IUniform> = {
    uTouchCount: { value: 0 },
    uTouchPoint: { value: Array.from({ length: SLOTS }, () => new Vector4(0, 0, 0, 1)) },
    uTouchCenter: { value: Array.from({ length: SLOTS }, () => new Vector3()) },
    uTouchRim: { value: Array.from({ length: SLOTS }, () => new Vector3()) },
  }
  private leftover = 0

  attach(root: Object3D) {
    root.traverse((object) => {
      const mesh = object as Mesh
      if (!mesh.isMesh) return
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      materials.forEach((material) => this.patch(material))
    })
  }

  private patch(material: Material) {
    const lit = !(material as { isMeshBasicMaterial?: boolean }).isMeshBasicMaterial
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.uniforms)
      shader.vertexShader = (lit ? '#define TOUCH_NORMALS\n' : '') + shader.vertexShader
        .replace('#include <common>', `#include <common>\n${FIELD}`)
        .replace('#include <project_vertex>', PROJECT)
    }
    material.customProgramCacheKey = () => `soft-touch-${lit}`
    material.needsUpdate = true
  }

  /** `point` and `direction` are in the space of the model group. */
  press(point: Vector3, direction: Vector3, radius = TOUCH.radius): Poke {
    let poke = this.pokes.find((item) => item.point.distanceTo(point) < item.radius * 0.5)
    if (!poke) {
      if (this.pokes.length === SLOTS) this.pokes.shift()
      poke = {
        active: true, held: true, age: 0, radius, point: point.clone(), push: new Vector3(),
        center: 0, centerSpeed: 0, rim: 0, rimSpeed: 0,
      }
      this.pokes.push(poke)
    }
    poke.held = true
    poke.age = 0
    poke.push.copy(direction).normalize().multiplyScalar(poke.radius * TOUCH.depth)
    return poke
  }

  release(poke: Poke) {
    poke.held = false
  }

  /** Advances the springs. Returns whether another frame is needed. */
  update(delta: number, groupMatrix: Matrix4): boolean {
    this.leftover += Math.min(delta, 0.05)
    for (; this.leftover >= STEP; this.leftover -= STEP) this.pokes.forEach(stepPoke)
    for (let i = this.pokes.length - 1; i >= 0; i--) if (!this.pokes[i].active) this.pokes.splice(i, 1)

    this.uniforms.uTouchCount.value = this.pokes.length
    this.pokes.forEach((poke, i) => {
      const point = poke.point.clone().applyMatrix4(groupMatrix)
      const push = poke.push.clone().transformDirection(groupMatrix).multiplyScalar(poke.push.length())
      this.uniforms.uTouchPoint.value[i].set(point.x, point.y, point.z, poke.radius)
      this.uniforms.uTouchCenter.value[i].copy(push).multiplyScalar(poke.center)
      this.uniforms.uTouchRim.value[i].copy(push).multiplyScalar(poke.rim)
    })
    return this.pokes.some((poke) => !poke.held || !isSettled(poke, 1))
  }
}

function isSettled(poke: Poke, target: number) {
  return Math.abs(poke.center - target) < REST && Math.abs(poke.rim - target) < REST
    && Math.abs(poke.centerSpeed) < REST * 10 && Math.abs(poke.rimSpeed) < REST * 10
}

function stepPoke(poke: Poke) {
  poke.age += STEP
  const pressing = poke.held || poke.age < TOUCH.minPress
  const target = pressing ? 1 : 0
  const w = 2 * Math.PI * (pressing ? 7 : TOUCH.frequency)
  const damping = pressing ? 0.8 : TOUCH.damping
  poke.centerSpeed += (w * w * (target - poke.center) - 2 * damping * w * poke.centerSpeed) * STEP
  poke.center += poke.centerSpeed * STEP
  const rimW = 2 * Math.PI * 3
  poke.rimSpeed += (rimW * rimW * (poke.center - poke.rim) - 2 * 0.45 * rimW * poke.rimSpeed) * STEP
  poke.rim += poke.rimSpeed * STEP
  if (!pressing && isSettled(poke, 0)) poke.active = false
}

/** Contact in world space: pushes along the surface, slightly toward where the camera looks. */
export function contactFrom(hit: Intersection, rayDirection: Vector3) {
  const { object, face, point } = hit
  if (!face) return null
  const normal = face.normal.clone().applyNormalMatrix(new Matrix3().getNormalMatrix(object.matrixWorld))
  if (normal.dot(rayDirection) > 0) normal.negate()
  const direction = normal.negate().lerp(rayDirection, 0.35).normalize()

  // A dent smaller than the triangles would move no vertex at all.
  const mesh = object as Mesh
  const [a, b, c] = [face.a, face.b, face.c].map((index) =>
    mesh.getVertexPosition(index, new Vector3()).applyMatrix4(object.matrixWorld))
  const edge = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a))
  const radius = Math.min(TOUCH.maxRadius, Math.max(TOUCH.radius, edge * 1.5))
  return { point: point.clone(), direction, radius }
}
