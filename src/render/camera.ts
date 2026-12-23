// THE FIXED CAMERA: one that stands still and watches the arena, where the
// chase camera and the cockpit ride with a car.
//
// Where it stands is in the rules (the `cam` group of sim/rules.ts),
// measured from the middle of the arena in shares of its longer side, so one
// place is the same place on an arena of any size or shape: saved with a
// ruleset, and the host's on both machines. This file
// turns those rules into a place in an arena and back, points the lens, and
// moves the camera for whoever is placing it (main.ts puts them in the arena
// with the keys). Nothing here touches the page or three.js, so it is all
// tested from Node.

import { CAMERA_KEYS, RULE_SPECS, normalizeRules, type Rules } from '../sim/index.js'

/** The fixed camera in one arena: where it stands in world units, and how it looks. */
export interface FixedCamera {
  x: number
  y: number
  /** How high above the ground. */
  h: number
  /** Which way it looks over the ground, as a car's heading is measured: 0 is along +x, a quarter turn is down the arena. */
  yaw: number
  /** How far below level it looks, in radians. */
  pitch: number
  /** The lens: the angle it sees from top to bottom, in degrees. */
  fov: number
}

/** The rules that place it. */
export type CameraRules = Pick<Rules, 'camX' | 'camY' | 'camHeight' | 'camTurn' | 'camTilt' | 'camLens'>

interface Ground {
  width: number
  height: number
}

const RAD = Math.PI / 180
const longer = (world: Ground): number => Math.max(world.width, world.height)
const spec = (key: keyof CameraRules) => RULE_SPECS.find((found) => found.key === key)!
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

/** The camera these rules place, in an arena of this size. */
export function cameraOf(rules: CameraRules, world: Ground): FixedCamera {
  return {
    x: world.width / 2 + (rules.camX / 100) * longer(world),
    y: world.height / 2 + (rules.camY / 100) * longer(world),
    h: (rules.camHeight / 100) * longer(world),
    // Up the arena is a quarter turn back from a heading of 0.
    yaw: (rules.camTurn - 90) * RAD,
    pitch: rules.camTilt * RAD,
    fov: rules.camLens,
  }
}

/** The rules that place this camera: each on its step and inside its range, as the rules window would hold them. */
export function cameraRules(camera: FixedCamera, world: Ground): CameraRules {
  const turn = (((camera.yaw / RAD + 90) % 360) + 360) % 360
  const rules = normalizeRules({
    camX: ((camera.x - world.width / 2) / longer(world)) * 100,
    camY: ((camera.y - world.height / 2) / longer(world)) * 100,
    camHeight: (camera.h / longer(world)) * 100,
    // 359.6 degrees is 0, not past the end of the dial.
    camTurn: Math.round(turn) % 360,
    camTilt: camera.pitch / RAD,
    camLens: camera.fov,
  })
  const out = {} as Record<string, number>
  for (const key of CAMERA_KEYS) out[key] = rules[key]
  return out as unknown as CameraRules
}

/** A camera kept where the rules can hold it: inside each one's range. */
export function clampCamera(camera: FixedCamera, world: Ground): FixedCamera {
  const side = longer(world)
  const share = (key: keyof CameraRules, value: number): number => clamp(value, (spec(key).min / 100) * side, (spec(key).max / 100) * side)
  return {
    x: world.width / 2 + share('camX', camera.x - world.width / 2),
    y: world.height / 2 + share('camY', camera.y - world.height / 2),
    h: share('camHeight', camera.h),
    yaw: camera.yaw,
    pitch: clamp(camera.pitch, spec('camTilt').min * RAD, spec('camTilt').max * RAD),
    fov: clamp(camera.fov, spec('camLens').min, spec('camLens').max),
  }
}

/** Where the camera stands and a point it looks straight at, as GameBase's stage points a lens (view3d's Shot). */
export function fixedShot(camera: FixedCamera, reach = 1000): { x: number; y: number; h: number; tx: number; ty: number; th: number } {
  const level = Math.cos(camera.pitch) * reach
  return {
    x: camera.x,
    y: camera.y,
    h: camera.h,
    tx: camera.x + Math.cos(camera.yaw) * level,
    ty: camera.y + Math.sin(camera.yaw) * level,
    th: camera.h - Math.sin(camera.pitch) * reach,
  }
}

/**
 * Where a point of the arena lands in the camera's picture: -1 to 1 across
 * and up it (0, 0 is the middle), in a picture `aspect` times as wide as it
 * is tall, and whether the point is in front of the lens at all.
 */
export function cameraSees(camera: FixedCamera, aspect: number, x: number, y: number, h = 0): { x: number; y: number; ahead: boolean } {
  const cy = Math.cos(camera.yaw)
  const sy = Math.sin(camera.yaw)
  const cp = Math.cos(camera.pitch)
  const sp = Math.sin(camera.pitch)
  const dx = x - camera.x
  const dy = y - camera.y
  const dh = h - camera.h
  const depth = dx * cy * cp + dy * sy * cp - dh * sp
  const right = -dx * sy + dy * cy
  const up = dx * cy * sp + dy * sy * sp + dh * cp
  const half = Math.tan((camera.fov * RAD) / 2)
  if (depth <= 1e-6) return { x: 0, y: 0, ahead: false }
  return { x: right / (depth * half * aspect), y: up / (depth * half), ahead: true }
}

/** What whoever is placing the camera is asking of it: each from -1 to 1. */
export interface CameraMove {
  /** Along the way it looks, over the ground: forward is 1. */
  forward: number
  /** To its right is 1. */
  strafe: number
  /** Up is 1. */
  rise: number
  /** Turning clockwise, seen from above, is 1. */
  turn: number
  /** Tilting to look further down is 1. */
  tilt: number
  /** A wider lens is 1. */
  lens: number
  fast: boolean
}

/** Radians a second the camera turns and tilts, and degrees a second its lens opens. */
const TURN_RATE = 1.3
const TILT_RATE = 0.9
const LENS_RATE = 28

/**
 * The camera a moment later, flown by the keys. It moves level over the
 * ground whichever way it is tilted, and up and down on keys of their own,
 * faster the higher it is: from high up the arena is small and the same
 * push has to cover more of it.
 */
export function flyCamera(camera: FixedCamera, move: CameraMove, dt: number, world: Ground): FixedCamera {
  const speed = Math.max(260, camera.h * 0.9) * (move.fast ? 3 : 1) * dt
  const cos = Math.cos(camera.yaw)
  const sin = Math.sin(camera.yaw)
  return clampCamera(
    {
      x: camera.x + (cos * move.forward - sin * move.strafe) * speed,
      y: camera.y + (sin * move.forward + cos * move.strafe) * speed,
      h: camera.h + move.rise * speed * 0.7,
      yaw: camera.yaw + move.turn * TURN_RATE * dt * (move.fast ? 2 : 1),
      pitch: camera.pitch + move.tilt * TILT_RATE * dt * (move.fast ? 2 : 1),
      fov: camera.fov + move.lens * LENS_RATE * dt,
    },
    world,
  )
}

/** A drag across a picture `viewHeight` pixels tall: the arena is pulled round with the pointer. */
export function dragCamera(camera: FixedCamera, dx: number, dy: number, viewHeight: number, world: Ground): FixedCamera {
  const perPixel = (camera.fov * RAD) / Math.max(1, viewHeight)
  return clampCamera({ ...camera, yaw: camera.yaw - dx * perPixel, pitch: camera.pitch - dy * perPixel }, world)
}

const COMPASS = ['up the arena', 'up and to the right', 'to the right', 'down and to the right', 'down the arena', 'down and to the left', 'to the left', 'up and to the left']

/** Where the camera is, in a line of words. */
export function describeCamera(rules: CameraRules): string {
  const way = COMPASS[Math.round(rules.camTurn / 45) % 8]!
  const side = (value: number, under: string, over: string): string => (Math.abs(value) < 0.25 ? '' : `${Math.abs(Math.round(value))}% ${value < 0 ? under : over}`)
  const from = [side(rules.camX, 'left of', 'right of'), side(rules.camY, 'above', 'below')].filter(Boolean).join(' and ')
  return `${from ? `${from} the middle` : 'Over the middle'}, ${Math.round(rules.camHeight)}% high, looking ${way}, tilted ${Math.round(rules.camTilt)}° down, with a ${Math.round(rules.camLens)}° lens`
}
