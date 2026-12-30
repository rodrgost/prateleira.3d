import {
  ACESFilmicToneMapping,
  AmbientLight,
  Box3,
  Color,
  DirectionalLight,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  SRGBColorSpace,
  Scene,
  type Texture,
  Vector3,
  VSMShadowMap,
  WebGLRenderer,
} from 'three'
import { fitBackgroundImage, loadBackgroundImage } from './backgroundImage'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { castModelShadows, createDisplayCaseStage, DISPLAY_CASE_BACKDROP, hasOwnStage, type DisplayCaseStage } from './displayCaseStage'
import type { ShelfViewerSettings } from './types'
import { GROUND_OFFSET, GROUND_SIZE, loadGroundTexture } from './groundTexture'
import { createGroundMirror, disposeGroundMirror } from './groundMirror'
import type { Reflector } from 'three/examples/jsm/objects/Reflector.js'

const THUMBNAIL_WIDTH = 512
const THUMBNAIL_HEIGHT = 680

export async function generateModelThumbnail(
  file: Blob,
  settings?: ShelfViewerSettings
): Promise<Blob | null> {
  const objectUrl = URL.createObjectURL(file)
  const canvas = document.createElement('canvas')
  canvas.width = THUMBNAIL_WIDTH
  canvas.height = THUMBNAIL_HEIGHT
  let renderer: WebGLRenderer | null = null
  let backgroundTexture: Texture | undefined
  let groundTexture: Texture | undefined
  let ground: Mesh<PlaneGeometry, MeshBasicMaterial> | undefined
  let mirror: Reflector | undefined
  let stage: DisplayCaseStage | undefined

  try {
    const gltf = await new GLTFLoader().loadAsync(objectUrl)
    const model = gltf.scene

    const size = new Vector3()
    const center = new Vector3()
    new Box3().setFromObject(model).getSize(size)
    new Box3().setFromObject(model).getCenter(center)
    const maxDimension = Math.max(size.x, size.y, size.z) || 1
    const scale = 2.05 / maxDimension
    model.scale.setScalar(scale)
    model.position.sub(center.multiplyScalar(scale))
    model.updateMatrixWorld(true)

    const bbox = new Box3().setFromObject(model)
    const bottomY = bbox.min.y

    const scene = new Scene()
    const ownStage = hasOwnStage(settings?.lighting)
    const bgColor = ownStage ? DISPLAY_CASE_BACKDROP : settings?.backgroundColor || '#141519'
    scene.background = new Color(bgColor)
    if (settings?.backgroundImage && !ownStage) {
      backgroundTexture = await loadBackgroundImage(settings.backgroundImage, settings.backgroundBlur).catch(() => undefined)
      if (backgroundTexture) {
        fitBackgroundImage(backgroundTexture, THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT)
        scene.background = backgroundTexture
      }
    }

    // Lighting setup based on settings
    const lightingPreset = settings?.lighting || 'studio'
    if (ownStage) {
      // createDisplayCaseStage brings its own lights and floor.
    } else if (lightingPreset === 'dramatic') {
      scene.add(new AmbientLight(0xffffff, 0.8))
      const keyLight = new DirectionalLight(0xffffff, 4.2)
      keyLight.position.set(3, 6, 4)
      scene.add(keyLight)
      const fillLight = new DirectionalLight(0x64748b, 0.5)
      fillLight.position.set(-4, 0, -2)
      scene.add(fillLight)
      const rimLight = new DirectionalLight(0x38bdf8, 3.0)
      rimLight.position.set(0, 5, -4)
      scene.add(rimLight)
    } else if (lightingPreset === 'warm') {
      scene.add(new AmbientLight(0xfff1e6, 2.0))
      const keyLight = new DirectionalLight(0xffe2b8, 3.6)
      keyLight.position.set(2, 5, 4)
      scene.add(keyLight)
      const fillLight = new DirectionalLight(0xfca5a5, 1.4)
      fillLight.position.set(-3.5, 2, -2)
      scene.add(fillLight)
      const rimLight = new DirectionalLight(0xfdba74, 1.2)
      rimLight.position.set(0, 4, -3)
      scene.add(rimLight)
    } else if (lightingPreset === 'soft') {
      scene.add(new AmbientLight(0xf8fafc, 2.6))
      const keyLight = new DirectionalLight(0xffffff, 2.2)
      keyLight.position.set(2, 4, 3)
      scene.add(keyLight)
      const fillLight = new DirectionalLight(0xe2e8f0, 2.0)
      fillLight.position.set(-3, 2, -2)
      scene.add(fillLight)
    } else {
      // studio
      scene.add(new AmbientLight(0xffffff, 1.9))
      const keyLight = new DirectionalLight(0xfff4de, 3.4)
      keyLight.position.set(2, 5, 4.5)
      scene.add(keyLight)
      const fillLight = new DirectionalLight(0x8fc5bd, 1.3)
      fillLight.position.set(-3.5, 1.5, 2)
      scene.add(fillLight)
      const rimLight = new DirectionalLight(0xe0e7ff, 1.1)
      rimLight.position.set(0, 4, -3)
      scene.add(rimLight)
    }

    const showGround = settings?.showGround !== false && settings?.groundType !== 'none'
    if (showGround && !ownStage) {
      if (settings?.groundType === 'mirror' || settings?.groundType === 'frosted-mirror') {
        mirror = createGroundMirror(settings.groundType === 'frosted-mirror')
        mirror.position.y = bottomY - GROUND_OFFSET
        scene.add(mirror)
      } else {
        groundTexture = await loadGroundTexture(settings?.groundTexture).catch(() => undefined)
        if (groundTexture) {
          ground = new Mesh(
            new PlaneGeometry(GROUND_SIZE, GROUND_SIZE),
            new MeshBasicMaterial({ map: groundTexture, toneMapped: false }),
          )
          ground.position.y = bottomY - GROUND_OFFSET
          ground.rotation.x = -Math.PI / 2
          scene.add(ground)
        }
      }
    }

    scene.add(model)

    // Vertical portrait camera with balanced 3D perspective framing
    const camera = new PerspectiveCamera(38, THUMBNAIL_WIDTH / THUMBNAIL_HEIGHT, 0.1, 100)
    camera.position.set(0.55, 0.48, 3.4)
    camera.lookAt(0, 0.05, 0)

    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: true })
    renderer.outputColorSpace = SRGBColorSpace
    renderer.setSize(THUMBNAIL_WIDTH, THUMBNAIL_HEIGHT)
    if (ownStage) {
      renderer.toneMapping = ACESFilmicToneMapping // Same as the viewer's canvas.
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = VSMShadowMap
      castModelShadows(model)
      stage = createDisplayCaseStage(renderer, scene)
      stage.setFloor(bottomY, showGround)
      scene.add(stage.group)
    }
    renderer.render(scene, camera)

    return await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))
  } catch (err) {
    console.error('generateModelThumbnail failed:', err)
    return null
  } finally {
    if (mirror) disposeGroundMirror(mirror)
    stage?.dispose()
    ground?.geometry.dispose()
    ground?.material.dispose()
    groundTexture?.dispose()
    backgroundTexture?.dispose()
    if (renderer) {
      renderer.dispose()
      renderer.forceContextLoss()
    }
    URL.revokeObjectURL(objectUrl)
  }
}
