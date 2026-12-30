import { Center, OrbitControls, useGLTF } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { Component, Suspense, type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Box3, Euler, MOUSE, type Group, type Texture, Vector3 } from 'three'
import { GROUND_OFFSET, GROUND_SIZE, loadGroundTexture } from '../../domain/groundTexture'
import type { GroundType, LightingPreset } from '../../domain/types'
import type { CameraActionSignal } from './ModelViewerModal'
import { createGroundMirror, disposeGroundMirror } from '../../domain/groundMirror'
import { castModelShadows, createDisplayCaseStage, hasOwnStage, type DisplayCaseStage } from '../../domain/displayCaseStage'
import { registerLoadedModel, retainModel } from '../../domain/modelRelease'
import { SoftTouch } from '../../domain/softTouch'
import { cameraAzimuth, turnModelInstead } from '../../domain/modelSpin'
import { DEFAULT_TOUCH_SETTINGS, type TouchSettings } from '../../domain/touchSettings'
import { TouchController } from './TouchController'
import type { Reflector } from 'three/examples/jsm/objects/Reflector.js'

export interface ModelViewerProps {
  url: string
  showGround?: boolean
  groundType?: GroundType
  groundTexture?: string
  autoRotate?: boolean
  rotateGround?: boolean
  autoRotateSpeed?: number
  lighting?: LightingPreset
  wireframe?: boolean
  controlMode?: 'orbit' | 'pan' | 'fps'
  cameraSignal?: CameraActionSignal | null
  touchSettings?: TouchSettings
  onFpsLockChange?: (locked: boolean) => void
}

interface LoadedModelProps {
  url: string
  wireframe?: boolean
  touch: SoftTouch
  onBoundsCalculated?: (bottomY: number) => void
  /** Called before the first draw of each shape the model takes. */
  onShapeChange?: () => void
}

function LoadedModel({ url, wireframe = false, touch, onBoundsCalculated, onShapeChange }: LoadedModelProps) {
  const { scene } = useGLTF(url)
  const invalidate = useThree((state) => state.invalidate)

  useEffect(() => registerLoadedModel(url, scene), [url, scene])

  // Before the first draw, so that the materials compile only once.
  useLayoutEffect(() => touch.attach(scene), [touch, scene])

  // Only the presets with a shadow map use these flags.
  useLayoutEffect(() => {
    castModelShadows(scene)
    onShapeChange?.()
  }, [scene, wireframe, onShapeChange])

  // Toggle wireframe on all meshes if requested
  useEffect(() => {
    scene.traverse((child) => {
      if ((child as any).isMesh && (child as any).material) {
        const mat = (child as any).material
        if (Array.isArray(mat)) {
          mat.forEach((m) => {
            m.wireframe = wireframe
          })
        } else {
          mat.wireframe = wireframe
        }
      }
    })
    invalidate()
  }, [scene, wireframe, invalidate])

  const normalizedScale = useMemo(() => {
    const box = new Box3().setFromObject(scene)
    const size = new Vector3()
    box.getSize(size)
    const maxDim = Math.max(size.x, size.y, size.z)
    const scale = maxDim > 0 ? 2.2 / maxDim : 1
    if (onBoundsCalculated) {
      const bottom = -(size.y * scale) / 2
      onBoundsCalculated(bottom)
    }
    return scale
  }, [scene, onBoundsCalculated])

  return (
    <Center scale={normalizedScale}>
      <primitive object={scene} />
    </Center>
  )
}

function LoadingModel() {
  return (
    <mesh>
      <sphereGeometry args={[0.45, 24, 16]} />
      <meshStandardMaterial color="#bd6948" wireframe />
    </mesh>
  )
}

function ViewerLighting({ preset = 'studio' }: { preset?: LightingPreset }) {
  switch (preset) {
    case 'display-case':
      return null // DisplayCase brings its own lights.
    case 'dramatic':
      return (
        <>
          <ambientLight intensity={0.8} />
          <directionalLight position={[5, 8, 4]} intensity={4.5} color="#ffffff" castShadow />
          <directionalLight position={[-5, 0, -2]} intensity={0.4} color="#64748b" />
          <directionalLight position={[0, 5, -5]} intensity={3.0} color="#38bdf8" />
        </>
      )
    case 'warm':
      return (
        <>
          <ambientLight intensity={2.0} color="#fff1e6" />
          <directionalLight position={[4, 6, 4]} intensity={3.8} color="#ffe2b8" />
          <directionalLight position={[-4, 2, -2]} intensity={1.4} color="#fca5a5" />
          <directionalLight position={[0, 4, -4]} intensity={1.2} color="#fdba74" />
        </>
      )
    case 'soft':
      return (
        <>
          <ambientLight intensity={2.6} color="#f8fafc" />
          <directionalLight position={[2, 5, 3]} intensity={2.2} color="#ffffff" />
          <directionalLight position={[-3, 3, -2]} intensity={2.0} color="#e2e8f0" />
        </>
      )
    case 'studio':
    default:
      return (
        <>
          <ambientLight intensity={1.8} />
          <directionalLight position={[4, 6, 5]} intensity={3.5} color="#fff4de" />
          <directionalLight position={[-4, 2, -2]} intensity={1.3} color="#8fc5bd" />
          <directionalLight position={[0, 4, -4]} intensity={1.0} color="#e0e7ff" />
        </>
      )
  }
}

function DisplayCase({ stageRef, bottomY, showGround }: {
  stageRef: RefObject<DisplayCaseStage | null>
  bottomY: number
  showGround: boolean
}) {
  const { gl, scene, invalidate } = useThree()
  const [stage, setStage] = useState<DisplayCaseStage | null>(null)

  useEffect(() => {
    const next = createDisplayCaseStage(gl, scene)
    stageRef.current = next
    setStage(next)
    return () => {
      stageRef.current = null
      next.dispose()
      invalidate()
    }
  }, [gl, scene, stageRef, invalidate])

  useLayoutEffect(() => {
    stage?.setFloor(bottomY, showGround)
    invalidate()
  }, [stage, bottomY, showGround, invalidate])

  return stage ? <primitive object={stage.group} dispose={null} /> : null
}

function GroundMirror({ frosted, bottomY }: { frosted: boolean; bottomY: number }) {
  const [mirror, setMirror] = useState<Reflector | null>(null)
  useEffect(() => {
    const next = createGroundMirror(frosted)
    setMirror(next)
    return () => disposeGroundMirror(next)
  }, [frosted])
  return mirror ? <primitive object={mirror} position={[0, bottomY - GROUND_OFFSET, 0]} /> : null
}

function GroundImage({ image, bottomY }: { image?: string; bottomY: number }) {
  const [texture, setTexture] = useState<Texture | null>(null)

  useEffect(() => {
    let active = true
    let loaded: Texture | undefined
    setTexture(null)
    void loadGroundTexture(image).then((result) => {
      if (!active) {
        result.dispose()
        return
      }
      loaded = result
      setTexture(result)
    }).catch((error) => console.warn('Falha ao carregar a imagem da base:', error))
    return () => {
      active = false
      loaded?.dispose()
    }
  }, [image])

  if (!texture) return null

  return (
    <mesh position={[0, bottomY - GROUND_OFFSET, 0]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[GROUND_SIZE, GROUND_SIZE]} />
      <meshBasicMaterial map={texture} toneMapped={false} />
    </mesh>
  )
}

class ViewerErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  state = { hasError: false }

  static getDerivedStateFromError() {
    return { hasError: true }
  }

  render() {
    return this.state.hasError ? <LoadingModel /> : this.props.children
  }
}

/**
 * FirstPersonController: FPS / Free-fly camera navigation with WASD and mouse look
 */
function FirstPersonController({
  onLockChange,
  cameraSignal,
}: {
  onLockChange?: (locked: boolean) => void
  cameraSignal?: CameraActionSignal | null
}) {
  const { camera, gl, invalidate } = useThree()
  const keysPressed = useRef<{ [key: string]: boolean }>({})
  const isLockedRef = useRef(false)
  const wasMovingRef = useRef(false)
  const euler = useRef(new Euler(0, 0, 0, 'YXZ'))

  // Synchronize euler when camera position / lookAt is updated via signals
  useEffect(() => {
    euler.current.setFromQuaternion(camera.quaternion, 'YXZ')
  }, [camera, cameraSignal])

  useEffect(() => {
    euler.current.setFromQuaternion(camera.quaternion, 'YXZ')

    const onKeyDown = (e: KeyboardEvent) => {
      // Don't capture keys if typing in an input
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return
      keysPressed.current[e.code] = true
      invalidate()
    }

    const onKeyUp = (e: KeyboardEvent) => {
      keysPressed.current[e.code] = false
    }

    const onMouseMove = (e: MouseEvent) => {
      if (!isLockedRef.current) return
      const movementX = e.movementX || 0
      const movementY = e.movementY || 0

      euler.current.y -= movementX * 0.0022
      euler.current.x -= movementY * 0.0022
      // Clamp pitch (-85 to +85 degrees)
      euler.current.x = Math.max(-Math.PI / 2.05, Math.min(Math.PI / 2.05, euler.current.x))

      camera.quaternion.setFromEuler(euler.current)
      invalidate()
    }

    const onPointerLockChange = () => {
      const locked = document.pointerLockElement === gl.domElement
      isLockedRef.current = locked
      onLockChange?.(locked)
    }

    const onClickCanvas = () => {
      if (!isLockedRef.current) {
        gl.domElement.requestPointerLock()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('mousemove', onMouseMove)
    document.addEventListener('pointerlockchange', onPointerLockChange)
    gl.domElement.addEventListener('click', onClickCanvas)

    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('pointerlockchange', onPointerLockChange)
      gl.domElement.removeEventListener('click', onClickCanvas)
      if (document.pointerLockElement === gl.domElement) {
        document.exitPointerLock()
      }
    }
  }, [camera, gl, onLockChange, invalidate])

  useFrame((_, delta) => {
    if (!isLockedRef.current) return
    // Keep rendering while a movement key is held; the canvas only draws on demand.
    const isMoving = Object.values(keysPressed.current).some(Boolean)
    const wasMoving = wasMovingRef.current
    wasMovingRef.current = isMoving
    if (!isMoving) return
    invalidate()
    const isSprint = keysPressed.current['ShiftLeft'] || keysPressed.current['ShiftRight']
    const speed = isSprint ? 6.5 : 3.2
    const moveDist = speed * (wasMoving ? Math.min(delta, 0.1) : 1 / 60) // delta includes idle time on the first step

    // Direction vectors
    const forward = new Vector3()
    camera.getWorldDirection(forward)

    // Flat horizontal forward for natural walking
    const forwardXZ = new Vector3(forward.x, 0, forward.z).normalize()
    const right = new Vector3().crossVectors(forwardXZ, new Vector3(0, 1, 0)).normalize()

    // Walk forward / backward
    if (keysPressed.current['KeyW'] || keysPressed.current['ArrowUp']) {
      camera.position.addScaledVector(forwardXZ, moveDist)
    }
    if (keysPressed.current['KeyS'] || keysPressed.current['ArrowDown']) {
      camera.position.addScaledVector(forwardXZ, -moveDist)
    }
    // Strafe left / right
    if (keysPressed.current['KeyA'] || keysPressed.current['ArrowLeft']) {
      camera.position.addScaledVector(right, -moveDist)
    }
    if (keysPressed.current['KeyD'] || keysPressed.current['ArrowRight']) {
      camera.position.addScaledVector(right, moveDist)
    }
    // Elevate up / down
    if (keysPressed.current['Space'] || keysPressed.current['KeyE']) {
      camera.position.y += moveDist
    }
    if (keysPressed.current['KeyQ'] || keysPressed.current['ControlLeft']) {
      camera.position.y -= moveDist
    }
  })

  return null
}

/**
 * CameraDirector handles camera commands, panning, angle presets, and zoom
 */
function CameraDirector({
  cameraSignal,
  controlMode = 'orbit',
  onFpsLockChange,
  onInteractionStart,
  onInteractionEnd,
  onTurnModel,
  onCameraPreset,
}: {
  cameraSignal?: CameraActionSignal | null
  controlMode?: 'orbit' | 'pan' | 'fps'
  onFpsLockChange?: (locked: boolean) => void
  onInteractionStart?: () => void
  onInteractionEnd?: () => void
  /** When given, dragging sideways turns the model by this angle and the camera keeps its side. */
  onTurnModel?: (angle: number) => void
  onCameraPreset?: () => void
}) {
  const { camera, invalidate } = useThree()
  const controlsRef = useRef<any>(null)
  const azimuthRef = useRef<number | null>(null)

  // OrbitControls has already moved the camera in this frame, damping included.
  useFrame(() => {
    const controls = controlsRef.current
    if (!controls) {
      azimuthRef.current = null
      return
    }
    if (onTurnModel && azimuthRef.current !== null) {
      const angle = turnModelInstead(camera, controls.target, azimuthRef.current)
      if (angle) onTurnModel(angle)
      return
    }
    azimuthRef.current = cameraAzimuth(camera, controls.target)
  })

  useEffect(() => {
    if (!cameraSignal) return
    const { type, payload } = cameraSignal
    if (type === 'preset' || type === 'reset') {
      azimuthRef.current = null // The camera changes sides on purpose here.
      onCameraPreset?.()
    }

    if (controlsRef.current) {
      const controls = controlsRef.current
      switch (type) {
        case 'preset': {
          const { pos, target } = payload
          controls.target.set(target[0], target[1], target[2])
          camera.position.set(pos[0], pos[1], pos[2])
          camera.lookAt(target[0], target[1], target[2])
          controls.update()
          break
        }
        case 'zoomIn':
        case 'zoomOut': {
          const offset = new Vector3().subVectors(camera.position, controls.target)
          if (type === 'zoomIn' && offset.length() <= 0.03) break
          const zoomInScale = 0.65
          offset.multiplyScalar(type === 'zoomIn' ? zoomInScale : 1 / zoomInScale)
          camera.position.copy(controls.target).add(offset)
          controls.update()
          break
        }
        case 'setTarget': {
          const [tx, ty, tz] = payload
          const offset = new Vector3().subVectors(camera.position, controls.target)
          controls.target.set(tx, ty, tz)
          camera.position.set(tx + offset.x, ty + offset.y, tz + offset.z)
          controls.update()
          break
        }
        case 'reset': {
          controls.target.set(0, 0, 0)
          camera.position.set(0, 0.5, 4.2)
          camera.lookAt(0, 0, 0)
          controls.update()
          break
        }
      }
    } else if (controlMode === 'fps') {
      // In FPS mode without OrbitControls
      switch (type) {
        case 'preset': {
          const { pos, target } = payload
          camera.position.set(pos[0], pos[1], pos[2])
          camera.lookAt(target[0], target[1], target[2])
          break
        }
        case 'reset': {
          camera.position.set(0, 0.5, 4.2)
          camera.lookAt(0, 0, 0)
          break
        }
      }
    }
    invalidate()
  }, [cameraSignal, camera, controlMode, invalidate, onCameraPreset])

  if (controlMode === 'fps') {
    return <FirstPersonController onLockChange={onFpsLockChange} cameraSignal={cameraSignal} />
  }

  return (
    <OrbitControls
      ref={controlsRef}
      onStart={onInteractionStart}
      onEnd={onInteractionEnd}
      makeDefault
      enablePan={true}
      screenSpacePanning={true}
      zoomSpeed={2}
      minDistance={0.01}
      maxDistance={80}
      enableDamping={true}
      dampingFactor={0.08}
      mouseButtons={{
        LEFT: controlMode === 'pan' ? MOUSE.PAN : MOUSE.ROTATE,
        MIDDLE: MOUSE.DOLLY,
        RIGHT: controlMode === 'pan' ? MOUSE.ROTATE : MOUSE.PAN,
      }}
    />
  )
}

export function ModelViewer({
  url,
  showGround = true,
  groundType = 'image',
  groundTexture,
  autoRotate = false,
  rotateGround = true,
  autoRotateSpeed = 2.0,
  lighting = 'studio',
  wireframe = false,
  controlMode = 'orbit',
  cameraSignal = null,
  touchSettings = DEFAULT_TOUCH_SETTINGS,
  onFpsLockChange,
}: ModelViewerProps) {
  const [bottomY, setBottomY] = useState(-1.1)
  const modelRef = useRef<Group>(null)
  const groundRef = useRef<Group>(null)
  const stageRef = useRef<DisplayCaseStage | null>(null)
  const shadowAngle = useRef(0)
  const interacting = useRef(false)
  const draggedAngle = useRef(0)
  const touch = useMemo(() => new SoftTouch(), [url])
  const invalidate = useThree((state) => state.invalidate)
  const isRotating = autoRotate && controlMode !== 'fps'

  const ownStage = hasOwnStage(lighting)
  const refreshShadow = useCallback(() => stageRef.current?.refreshShadow(), [])

  const turnModel = useCallback((angle: number) => {
    if (!modelRef.current) return
    modelRef.current.rotation.y += angle
    draggedAngle.current += angle
  }, [])

  // Without this, "front" would show whichever side the drag left facing the camera.
  const undoDraggedTurn = useCallback(() => {
    if (modelRef.current) modelRef.current.rotation.y -= draggedAngle.current
    draggedAngle.current = 0
  }, [])

  useEffect(() => retainModel(url), [url])

  // The canvas draws on demand, so rotation has to request its first frame.
  useEffect(() => {
    if (isRotating) invalidate()
  }, [isRotating, invalidate])

  useFrame((_, delta) => {
    if (!isRotating) return
    invalidate()
    if (interacting.current) return
    // Match OrbitControls' speed: 1x completes a revolution in 60 seconds.
    const angle = (Math.PI * 2 / 60) * autoRotateSpeed * Math.min(delta, 0.1)
    if (modelRef.current) modelRef.current.rotation.y += angle
    if (rotateGround && groundRef.current) groundRef.current.rotation.y += angle
  })

  // Runs after the rotation above, so the dents stay on the same spot of the model.
  useFrame((_, delta) => {
    if (!modelRef.current) return
    if (shadowAngle.current !== modelRef.current.rotation.y) {
      shadowAngle.current = modelRef.current.rotation.y
      refreshShadow()
    }
    modelRef.current.updateMatrixWorld()
    if (touch.update(delta, modelRef.current.matrixWorld)) invalidate()
  })

  return (
    <>
      <ViewerLighting preset={lighting} />
      {ownStage && (
        <DisplayCase stageRef={stageRef} bottomY={bottomY} showGround={showGround && groundType !== 'none'} />
      )}

      <group ref={modelRef}>
        <ViewerErrorBoundary>
          <Suspense fallback={<LoadingModel />}>
            <LoadedModel url={url} wireframe={wireframe} touch={touch} onBoundsCalculated={setBottomY} onShapeChange={refreshShadow} />
          </Suspense>
        </ViewerErrorBoundary>
      </group>

      <group ref={groundRef}>
        {!ownStage && showGround && groundType !== 'none' && (
          groundType === 'mirror' || groundType === 'frosted-mirror'
            ? <GroundMirror frosted={groundType === 'frosted-mirror'} bottomY={bottomY} />
            : <GroundImage image={groundTexture} bottomY={bottomY} />
        )}
      </group>

      {controlMode !== 'fps' && touchSettings.mode !== 'off' && (
        <TouchController touch={touch} modelRef={modelRef} settings={touchSettings} />
      )}

      <CameraDirector
        cameraSignal={cameraSignal}
        controlMode={controlMode}
        onFpsLockChange={onFpsLockChange}
        onInteractionStart={() => { interacting.current = true }}
        onInteractionEnd={() => { interacting.current = false }}
        onTurnModel={rotateGround ? undefined : turnModel}
        onCameraPreset={undoDraggedTurn}
      />
    </>
  )
}
