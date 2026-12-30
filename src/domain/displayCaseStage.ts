import {
  BackSide,
  Color,
  DirectionalLight,
  Group,
  LinearMipmapLinearFilter,
  type Material,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
  PlaneGeometry,
  PMREMGenerator,
  Scene,
  ShadowMaterial,
  SphereGeometry,
  type WebGLRenderer,
} from 'three'
import { Reflector } from 'three/examples/jsm/objects/Reflector.js'
import { GROUND_OFFSET } from './groundTexture'
import type { LightingPreset } from './types'

/** This preset is a whole set: its floor fades into its own backdrop, so it replaces both. */
export function hasOwnStage(lighting?: LightingPreset) {
  return lighting === 'display-case'
}

export const DISPLAY_CASE_BACKDROP = '#1b1c17'
const FLOOR_NEAR = '#4a473d'
const FLOOR_SIZE = 24

const floorShader = {
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    backdrop: { value: new Color(DISPLAY_CASE_BACKDROP) },
  },
  vertexShader: `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorld;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      #include <logdepthbuf_vertex>
    }
  `,
  // No tone mapping: the far floor must match the scene background, which has none either.
  fragmentShader: `
    uniform vec3 color;
    uniform vec3 backdrop;
    uniform sampler2D tDiffuse;
    varying vec4 vUv;
    varying vec3 vWorld;
    #include <common>
    #include <logdepthbuf_pars_fragment>
    void main() {
      #include <logdepthbuf_fragment>
      // The floor brightens toward the viewer from any side and has no visible horizon.
      float nearness = dot(vWorld.xz, cameraPosition.xz / max(length(cameraPosition.xz), 1.5));
      float fade = 1.0 - smoothstep(3.0, 8.0, length(vWorld.xz));
      vec3 floorColor = mix(backdrop, color, smoothstep(-3.5, 1.6, nearness) * fade);

      // A point closer to the viewer mirrors a higher part of the model, which a satin floor blurs more.
      float height = clamp(nearness * 0.5 + 0.35, 0.0, 1.0);
      vec2 uv = vUv.xy / vUv.w;
      vec2 spread = mix(vec2(0.004, 0.005), vec2(0.012, 0.018), height);
      vec3 reflection = vec3(0.0);
      float total = 0.0;
      for (int x = -1; x <= 1; x++) {
        for (int y = -4; y <= 4; y++) {
          vec2 offset = vec2(float(x), float(y));
          float weight = exp(-(offset.x * offset.x / 1.5 + offset.y * offset.y / 7.0));
          vec2 at = clamp(uv + offset * spread, 0.0, 1.0);
          reflection += min(textureLod(tDiffuse, at, mix(1.5, 3.8, height)).rgb, vec3(1.5)) * weight;
          total += weight;
        }
      }
      vec3 added = (reflection / total - backdrop) * mix(0.3, 0.1, height) * fade;
      gl_FragColor = vec4(max(floorColor + added, vec3(0.0)), 1.0);
      #include <colorspace_fragment>
      // Hides the banding that such a dark gradient shows.
      gl_FragColor.rgb += (rand(gl_FragCoord.xy) - 0.5) / 255.0;
    }
  `,
}

/** Large soft panels, which light the model and show up as wide highlights on it. */
function createEnvironment(renderer: WebGLRenderer) {
  const room = new Scene()
  const add = (geometry: SphereGeometry | PlaneGeometry, color: number, intensity: number, position?: [number, number, number]) => {
    const material = new MeshBasicMaterial({ color: new Color(color).multiplyScalar(intensity), side: BackSide })
    const mesh = new Mesh(geometry, material)
    if (position) {
      mesh.position.set(...position)
      mesh.lookAt(0, 0, 0)
      mesh.rotateY(Math.PI)
    }
    room.add(mesh)
  }
  add(new SphereGeometry(20, 24, 16), 0x6b6860, 0.55)
  add(new PlaneGeometry(7, 7), 0xfff4e6, 9, [6, 6, 5])
  add(new PlaneGeometry(5, 7), 0xf3f1ec, 2.2, [-6, 3, 6])
  add(new PlaneGeometry(3, 8), 0xe8eeff, 4, [-6, 4, -6])

  const generator = new PMREMGenerator(renderer)
  const target = generator.fromScene(room, 0.03)
  generator.dispose()
  room.traverse((object) => {
    const mesh = object as Mesh
    if (!mesh.isMesh) return
    mesh.geometry.dispose()
    ;(mesh.material as Material).dispose()
  })
  return target
}

export interface DisplayCaseStage {
  /** Holds the light and the floor; belongs at the root of the scene. */
  group: Group
  setFloor: (bottomY: number, visible: boolean) => void
  /** The shadow is only drawn again on request, because moving the camera does not change it. */
  refreshShadow: () => void
  dispose: () => void
}

export function castModelShadows(model: Object3D) {
  model.traverse((object) => {
    if (!(object as Mesh).isMesh) return
    object.castShadow = true
    object.receiveShadow = true
  })
}

/** Shared by the live viewer and the thumbnail renderer. The renderer needs variance shadow maps enabled. */
export function createDisplayCaseStage(renderer: WebGLRenderer, scene: Scene): DisplayCaseStage {
  const previousEnvironment = scene.environment
  const environment = createEnvironment(renderer)
  scene.environment = environment.texture

  const group = new Group()
  const light = new DirectionalLight(0xfff1e0, 2.4)
  light.position.set(5, 4.6, 3)
  light.castShadow = true
  light.shadow.mapSize.set(512, 512)
  light.shadow.radius = 12
  light.shadow.blurSamples = 16
  light.shadow.bias = -0.0008
  light.shadow.normalBias = 0.02
  light.shadow.autoUpdate = false
  light.shadow.needsUpdate = true
  const frame = light.shadow.camera
  frame.left = frame.bottom = -2.6
  frame.right = frame.top = 2.6
  frame.near = 1
  frame.far = 14
  group.add(light, light.target)

  const floor = new Group()
  const geometry = new PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE)
  const mirror = new Reflector(geometry, {
    color: FLOOR_NEAR,
    textureWidth: 512,
    textureHeight: 512,
    clipBias: 0.003,
    multisample: 0,
    shader: floorShader,
  })
  const reflection = mirror.getRenderTarget().texture
  reflection.generateMipmaps = true
  reflection.minFilter = LinearMipmapLinearFilter
  const shadowMaterial = new ShadowMaterial({ opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  const shadow = new Mesh(geometry, shadowMaterial)
  shadow.receiveShadow = true
  shadow.position.z = 0.001
  floor.add(mirror, shadow)
  floor.rotation.x = -Math.PI / 2
  group.add(floor)

  return {
    group,
    setFloor(bottomY, visible) {
      floor.position.y = bottomY - GROUND_OFFSET
      floor.visible = visible
    },
    refreshShadow() {
      light.shadow.needsUpdate = true
    },
    dispose() {
      scene.environment = previousEnvironment
      environment.dispose()
      geometry.dispose()
      mirror.dispose()
      shadowMaterial.dispose()
      light.dispose()
    },
  }
}
