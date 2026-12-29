import { useThree } from '@react-three/fiber'
import { type RefObject, useEffect, useRef } from 'react'
import { type Group, type PerspectiveCamera, Raycaster, Vector2, Vector3 } from 'three'
import { createHandOverlay, squeezeWithHand } from '../../domain/handTouch'
import { contactFrom, type Poke, pokeWithFinger, type SoftTouch } from '../../domain/softTouch'
import { touchFeel, type TouchSettings } from '../../domain/touchSettings'

const PRESS_DELAY_MS = 130
const DRAG_TOLERANCE_PX = 5
const HOVER_INTERVAL_MS = 80

interface TouchControllerProps {
  touch: SoftTouch
  modelRef: RefObject<Group | null>
  settings: TouchSettings
}

/**
 * A click pokes or squeezes the model and a still press holds it. A drag keeps moving the camera.
 */
export function TouchController({ touch, modelRef, settings }: TouchControllerProps) {
  const { camera, gl, invalidate } = useThree()
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const showsHand = settings.mode === 'hand' && settings.showHand

  useEffect(() => {
    const canvas = gl.domElement
    const raycaster = new Raycaster()
    const overlay = showsHand ? createHandOverlay() : null
    if (overlay) canvas.parentElement?.appendChild(overlay.element)
    let pointer: { id: number; x: number; y: number } | null = null
    let pressTimer: ReturnType<typeof setTimeout> | undefined
    let hoverTimer: ReturnType<typeof setTimeout> | undefined
    let pokes: Poke[] = []
    let hover = { x: 0, y: 0 }

    // Hand overlay state. It lives outside the 3D scene, so moving it never redraws the model.
    const hand = { x: 0, y: 0, distance: 0, closed: 0, target: 0, frame: 0, visible: false }
    const drawHand = () => {
      const { fov } = camera as PerspectiveCamera
      const distance = hand.distance || camera.position.length()
      const pixelsPerUnit = canvas.clientHeight / (2 * Math.tan((fov * Math.PI) / 360) * distance)
      const { handTurn } = settingsRef.current
      overlay?.draw(hand.x, hand.y, touchFeel(settingsRef.current).handSize * pixelsPerUnit, handTurn, hand.closed)
    }
    const moveHand = (x: number, y: number) => {
      const rect = canvas.getBoundingClientRect()
      hand.x = x - rect.left
      hand.y = y - rect.top
      if (hand.visible && !hand.frame) drawHand()
    }
    const hideHand = () => {
      clearTimeout(hoverTimer)
      hoverTimer = undefined
      cancelAnimationFrame(hand.frame)
      Object.assign(hand, { frame: 0, closed: 0, target: 0, visible: false })
      overlay?.hide()
    }
    const animateHand = (target: number, hideAfter = false) => {
      if (!overlay) return
      hand.target = target
      hand.visible = true
      cancelAnimationFrame(hand.frame)
      let last = performance.now()
      const step = (time: number) => {
        hand.closed += (hand.target - hand.closed) * (1 - Math.exp(-Math.max(0, time - last) / 70))
        last = time
        const done = Math.abs(hand.target - hand.closed) < 0.01
        drawHand()
        hand.frame = done ? 0 : requestAnimationFrame(step)
        if (done && hideAfter) hideHand()
      }
      hand.frame = requestAnimationFrame(step)
    }

    const findHit = (x: number, y: number) => {
      const group = modelRef.current
      if (!group) return null
      const rect = canvas.getBoundingClientRect()
      raycaster.setFromCamera(new Vector2(
        ((x - rect.left) / rect.width) * 2 - 1,
        1 - ((y - rect.top) / rect.height) * 2,
      ), camera)
      return raycaster.intersectObject(group, true)[0] ?? null
    }
    const depthOf = (point: Vector3) => point.clone().sub(camera.position).dot(camera.getWorldDirection(new Vector3()))

    const press = (x: number, y: number) => {
      const group = modelRef.current
      const hit = findHit(x, y)
      const contact = hit && contactFrom(hit, raycaster.ray.direction)
      if (!group || !contact) return
      const toGroup = group.matrixWorld.clone().invert()
      if (settingsRef.current.mode === 'hand') {
        pokes = squeezeWithHand(touch, contact, group, toGroup, camera, settingsRef.current)
        hand.distance = depthOf(contact.point)
        moveHand(x, y)
        animateHand(1)
      } else {
        pokes = pokeWithFinger(touch, contact, toGroup, settingsRef.current)
      }
      invalidate()
    }
    const release = () => {
      clearTimeout(pressTimer)
      pointer = null
      if (!pokes.length) return
      pokes.forEach((poke) => touch.release(poke))
      pokes = []
      invalidate()
    }

    const onDown = (event: PointerEvent) => {
      // A second finger means zoom or pan.
      const isFirst = event.isPrimary && event.button === 0 && !event.shiftKey && !event.ctrlKey && !event.metaKey
      release()
      clearTimeout(hoverTimer)
      hoverTimer = undefined
      if (!isFirst) {
        hideHand()
        return
      }
      const { pointerId: id, clientX: x, clientY: y } = event
      pointer = { id, x, y }
      pressTimer = setTimeout(() => press(x, y), PRESS_DELAY_MS)
    }
    const onMove = (event: PointerEvent) => {
      if (event.pointerId !== pointer?.id) return
      if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) <= DRAG_TOLERANCE_PX) return
      release()
      hideHand()
    }
    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== pointer?.id) return
      if (!pokes.length) press(pointer.x, pointer.y)
      const pressed = pokes.length > 0
      release()
      if (pressed) animateHand(0, event.pointerType === 'touch')
    }
    const onCancel = () => {
      release()
      hideHand()
    }
    const onHover = (event: PointerEvent) => {
      if (!overlay || event.buttons || event.pointerType === 'touch') return
      moveHand(event.clientX, event.clientY)
      hover = { x: event.clientX, y: event.clientY }
      // Searching a heavy model on every move would stutter.
      hoverTimer ??= setTimeout(() => {
        hoverTimer = undefined
        const hit = findHit(hover.x, hover.y)
        if (!hit) {
          hideHand()
          return
        }
        hand.distance = depthOf(hit.point)
        hand.visible = true
        if (!hand.frame) drawHand()
      }, HOVER_INTERVAL_MS)
    }

    canvas.addEventListener('pointerdown', onDown)
    canvas.addEventListener('pointermove', onHover)
    canvas.addEventListener('pointerleave', hideHand)
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
    return () => {
      onCancel()
      overlay?.element.remove()
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onHover)
      canvas.removeEventListener('pointerleave', hideHand)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
    }
  }, [camera, gl, invalidate, touch, modelRef, showsHand])

  return null
}
