// THE RENDERER: reads the simulation, never changes it.
//
// One canvas, one or two views on it: the whole window for a match against
// the computer or online, two halves side by side for two players on one
// keyboard. Each view has its own camera following its own car, and its
// own screen shake.
//
// The same match can be seen from a car instead: `use3d` hands over the 3D
// scene (render/three/scene.ts, loaded only when asked for), and a view of
// 'chase', 'cockpit' or 'fixed' draws through it: behind the car, inside it,
// or from a camera that stands where the rules put it (camera.ts) and shows
// every driver here the one picture. What makes the sounds, the smoke and
// the shake is shared; only the picture changes, so a player can switch
// between them all in the middle of a match.
//
// Between fixed ticks the cars are drawn where they would be part-way to
// the next one (`capture` after every step, `alpha` at draw time), so motion
// is smooth on a display faster than sixty hertz.

import { createViewCamera, type ViewCamera } from '@ccllc/arcade/render'
import type { SpriteAsset } from '@ccllc/arcade/sprite'
import { AIR_OVER, BASE_RADIUS, DRIFT_SLIDE, GATE_RADIUS, PAD_RADIUS, RAMP_LENGTH, RAMP_WIDTH, TILE, TPS, driftPower, driftThreat, gapX, gapY, maxHp, objectiveFor, sameSide, teamOf, trialClock, tuneOf, type Car, type GameEvent, type Objective, type PickupKind, type State } from '../sim/index.js'
import type { Workshop } from '../store.js'
import { LIVERIES, PICKUP_LABELS, drawBarrel, drawBase, drawCar, drawCrate, drawFlag, drawGate, drawMine, drawPad, drawPickup, drawRamp, drawZipper } from './art.js'

/** A seat's colour: its side's, so teammates match and every car in a free-for-all has its own. */
const paint = (state: State, seat: number): string => LIVERIES[teamOf(state, seat) % LIVERIES.length]!

/** Two cars this close (pixels beyond their discs touching) are in contact. */
const GRIND_SLACK = 4
/** Sliding past each other slower than this is only leaning; at GRIND_FULL it is a full grind. */
const GRIND_MIN = 40
const GRIND_FULL = 520
const GRIND_SPARKS = ['#ffd27a', '#ffb23c', '#fff3c4', '#ff8a3c']
/** The same in the neon skin: cold sparks, with a magenta one among them. */
const NEON_GRIND_SPARKS = ['#9ff3ff', '#22d3ee', '#e8fbff', '#ff3df0']
import { createEffects, type Effects } from './effects.js'
import { createEngineSound } from './engine.js'
import { createGrindSound } from './grind.js'
import { createSounds, type Sounds } from './sounds.js'
import { NEON, neon, skinVersion } from './skin.js'
import { createTerrain, type Terrain } from './terrain.js'
import type { Projector, Scene3d } from './three/scene.js'
import { cameraOf, type FixedCamera } from './camera.js'

/** How a match is looked at: from above, from behind the car, from its driver's seat, or from a camera that stands where the rules put it. */
export type ViewMode = 'top' | 'chase' | 'cockpit' | 'fixed'
export const VIEW_MODES: readonly ViewMode[] = ['top', 'chase', 'cockpit', 'fixed']
export const VIEW_NAMES: Record<ViewMode, string> = { top: 'Top-down', chase: 'Chase camera', cockpit: 'Cockpit', fixed: 'Fixed camera' }
export const normalizeView = (value: unknown): ViewMode => (VIEW_MODES.includes(value as ViewMode) ? (value as ViewMode) : 'top')

export interface View {
  /** The seat this view follows. */
  seat: number
  /** Its rectangle on the canvas, CSS pixels. */
  x: number
  y: number
  w: number
  h: number
}

interface Pose {
  x: number
  y: number
  heading: number
}

export interface RenderOptions {
  zoom: number
  shake: boolean
  minimap: boolean
  volume: number
  /** The engines' share of the volume, 0 for none. */
  engine: number
  /** Held to pull every view back to the whole arena (Tab). */
  overview: boolean
  /** From above when left out. The 3D views fall back to it until `use3d` has been given a scene. */
  view?: ViewMode
  /** Real shadows in the 3D views; a dark patch under each car when off. */
  shadows?: boolean
  /** Where the fixed view's camera stands, when that is not where the match's rules put it: one being placed. */
  camera?: FixedCamera
  /** Nobody here is driving, so no car is picked out as the viewer's own: the match behind a camera being placed. */
  watching?: boolean
}

/** Below this zoom a car is a few pixels long, so each also gets a marker in its colour. */
const MARKER_ZOOM = 0.16

export interface Renderer {
  readonly sounds: Sounds
  readonly effects: Effects
  reset(state: State): void
  capture(state: State): void
  handleEvents(events: readonly GameEvent[], state: State, views: readonly View[]): void
  draw(ctx: CanvasRenderingContext2D, state: State, alpha: number, views: readonly View[], dt: number, options: RenderOptions): void
  useWorkshop(workshop: Workshop): void
  /** Car art from the other machine, by seat, over the workshop's; a hole keeps the workshop's. */
  useOnlineArt(art: readonly (SpriteAsset | null | undefined)[]): void
  /** The 3D scene, once it has loaded; null takes it away again. */
  use3d(scene: Scene3d | null): void
  /** In-match looking round, per seat's view; forgotten when the next match starts. */
  zoomView(seat: number, steps: number): void
  resetView(seat: number): void
  panView(seat: number, dx: number, dy: number): void
  holdView(seat: number, holding: boolean): void
}

/** How far a player may zoom their view in a match, as a factor of the Display zoom. */
const LOOK_MIN = 0.4
const LOOK_MAX = 2.5
const LOOK_STEP = 1.25

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const lerpAngle = (a: number, b: number, t: number) => {
  let d = b - a
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return a + d * t
}

export function viewZoom(view: View, zoom: number): number {
  return zoom * Math.max(0.45, Math.min(1.25, view.h / 1000))
}

export function createRenderer(): Renderer {
  const effectsSound = createSounds()
  const engine = createEngineSound()
  const grind = createGrindSound()
  // One unlock for them all: the one-shots, the engines' own audio and the grind.
  const sounds: Sounds = { ...effectsSound, resume: () => Promise.all([effectsSound.resume(), engine.resume(), grind.resume()]).then(() => undefined) }
  const effects = createEffects()
  let terrain: Terrain | null = null
  let terrainOf: unknown = null
  /** The skin the ground was painted in and the sounds were chosen for (skin.ts). */
  let skinSeen = skinVersion()
  /** Where each car's tail was last frame, for the ribbon of light it leaves in the neon skin. */
  const tails = new Map<number, { x: number; y: number }>()
  const prev: Pose[] = []
  const cur: Pose[] = []
  /** One camera per seat a view follows: GameBase's view camera, zoom set from the preference. */
  const cameras = new Map<number, ViewCamera>()
  /** Seats whose camera has been put on its car once; the first frame snaps rather than eases. */
  const placed = new Set<number>()
  /** EMP rings spreading out, in world units, and when each flame last made a sound. */
  const pulses: { x: number; y: number; r: number; age: number; seat: number }[] = []
  const flameHeard = [0, 0]
  /** Each seat's view zoom from the keys and the wheel, as a factor of the Display zoom. */
  const look = new Map<number, number>()
  /** The shake preference, as of the last frame drawn: off means no kick at all. */
  let shakeOn = true
  const wheels = new Map<number, { x: number; y: number }[]>()
  let workshop: Workshop | null = null
  let carSprites: [SpriteAsset | null, SpriteAsset | null] = [null, null]
  let onlineArt: readonly (SpriteAsset | null | undefined)[] = []
  let time = 0
  let scene3d: Scene3d | null = null
  /** Whether the last frame was drawn in 3D: looking round goes to whichever is showing. */
  let in3d = false

  const pose = (car: Car): Pose => ({ x: car.rig.x, y: car.rig.y, heading: car.rig.heading })

  function cameraFor(seat: number): ViewCamera {
    let camera = cameras.get(seat)
    if (!camera) {
      // Sized for real by the first frame that draws its view.
      // Eased zoom for looking round; after a drag the view waits a moment, then drifts back to the car.
      camera = createViewCamera({ viewWidth: 1, viewHeight: 1, minZoom: 0.04, maxZoom: 4, zoomRate: 10, followPause: 1.5, shakeDecay: 40 })
      cameras.set(seat, camera)
    }
    return camera
  }

  /** Shake the camera following `seat` by up to `amount`, when shaking is on. */
  function kick(seat: number, amount: number): void {
    if (!shakeOn || amount <= 0) return
    cameraFor(seat).kick(amount)
    scene3d?.kick(seat, amount)
  }

  function poseAt(state: State, seat: number, alpha: number): Pose {
    const a = prev[seat]
    const b = cur[seat]
    const car = state.cars[seat]!
    if (!a || !b) return pose(car)
    // Off one edge of a wraparound arena and on at the other is motion: the short way, from just past the edge.
    const dx = gapX(state.world, b.x - a.x)
    const dy = gapY(state.world, b.y - a.y)
    // A respawn or a long jump is not: no smearing across the arena.
    if (Math.abs(dx) > 200 || Math.abs(dy) > 200) return b
    return { x: b.x - dx * (1 - alpha), y: b.y - dy * (1 - alpha), heading: lerpAngle(a.heading, b.heading, alpha) }
  }

  /** Volume for an event at (x, y): full for what happens near a camera, fading with distance. */
  function loudness(views: readonly View[], state: State, x: number, y: number): number {
    let best = 0
    for (const view of views) {
      const car = state.cars[view.seat]
      if (!car) continue
      const d = Math.hypot(gapX(state.world, car.rig.x - x), gapY(state.world, car.rig.y - y))
      best = Math.max(best, Math.max(0, 1 - d / 1800))
    }
    return best
  }

  function shake(views: readonly View[], seat: number, amount: number): void {
    for (const view of views) if (view.seat === seat) kick(seat, amount)
  }

  /**
   * Cars rubbing along each other: touching (the simulation keeps them just
   * apart, so a few pixels off counts) and sliding past one another. It is
   * worked out here from the state being drawn, so it costs the simulation
   * nothing and each end of an online match hears its own. Throws sparks
   * from the contact; returns how loud the loudest grind is to whoever is
   * listening, and how fast it slides.
   */
  function grinding(state: State, views: readonly View[], dt: number): { level: number; slide: number } {
    let level = 0
    let slide = 0
    const { cars, world } = state
    for (let i = 0; i < cars.length; i += 1) {
      const a = cars[i]!
      if (!a.alive) continue
      const ta = tuneOf(state, a)
      for (let j = i + 1; j < cars.length; j += 1) {
        const b = cars[j]!
        if (!b.alive || Math.abs(a.rig.z - b.rig.z) > AIR_OVER) continue
        const tb = tuneOf(state, b)
        const touch = ta.radius + tb.radius + GRIND_SLACK
        // b where it is nearest a, across an edge of a wraparound arena.
        const bx0 = a.rig.x + gapX(world, b.rig.x - a.rig.x)
        const by0 = a.rig.y + gapY(world, b.rig.y - a.rig.y)
        const far = touch + ta.reach + tb.reach
        if (Math.abs(bx0 - a.rig.x) > far || Math.abs(by0 - a.rig.y) > far) continue
        // The nearest pair of the discs each car is made of, one at each end.
        let best = Infinity
        let px = 0
        let py = 0
        let nx = 0
        let ny = 0
        for (const ra of [ta.reach, -ta.reach]) {
          for (const rb of [tb.reach, -tb.reach]) {
            const ax = a.rig.x + Math.cos(a.rig.heading) * ra
            const ay = a.rig.y + Math.sin(a.rig.heading) * ra
            const bx = bx0 + Math.cos(b.rig.heading) * rb
            const by = by0 + Math.sin(b.rig.heading) * rb
            const d = Math.hypot(ax - bx, ay - by)
            if (d >= best || d < 1e-6) continue
            best = d
            nx = (ax - bx) / d
            ny = (ay - by) / d
            px = bx + nx * tb.radius
            py = by + ny * tb.radius
          }
        }
        if (best >= touch) continue
        // How fast the two slide past each other, along the contact.
        const along = Math.abs((a.rig.vx - b.rig.vx) * -ny + (a.rig.vy - b.rig.vy) * nx)
        if (along < GRIND_MIN) continue
        const strength = Math.min(1, (along - GRIND_MIN) / (GRIND_FULL - GRIND_MIN))
        const heard = views.some((view) => view.seat === a.seat || view.seat === b.seat) ? 1 : loudness(views, state, px, py)
        const loud = (0.35 + 0.65 * strength) * heard
        if (loud > level) {
          level = loud
          slide = along
        }
        if (dt > 0 && Math.random() < dt * (30 + 90 * strength)) {
          const count = 2 + Math.floor(Math.random() * (1 + 6 * strength))
          const hues = neon() ? NEON_GRIND_SPARKS : GRIND_SPARKS
          effects.spray(px, py, count, -ny, nx, hues[Math.floor(Math.random() * hues.length)])
          if (strength > 0.5 && Math.random() < 0.4) effects.sparks(px, py, 3, '#ffffff')
        }
      }
    }
    return { level, slide }
  }

  /** The neon skin's light trails: each car that is moving leaves a ribbon of its side's colour behind it. */
  function trackTrails(state: State): void {
    if (!neon()) {
      tails.clear()
      return
    }
    for (const car of state.cars) {
      const rig = car.rig
      const back = tuneOf(state, car).reach + 12
      const tail = { x: rig.x - Math.cos(rig.heading) * back, y: rig.y - Math.sin(rig.heading) * back }
      const last = tails.get(car.seat)
      const moving = car.alive && Math.hypot(rig.vx, rig.vy) > 90
      // A respawn, or the far edge of a wraparound arena, is not a line across the arena.
      if (last && moving && Math.abs(last.x - tail.x) < 60 && Math.abs(last.y - tail.y) < 60) effects.trail(last.x, last.y, tail.x, tail.y, paint(state, car.seat))
      if (car.alive) tails.set(car.seat, tail)
      else tails.delete(car.seat)
    }
  }

  function trackWheels(state: State): void {
    // Skid marks from the rear wheels when the car is sliding sideways, braking hard, or spinning.
    for (const car of state.cars) {
      const rig = car.rig
      const c = Math.cos(rig.heading)
      const s = Math.sin(rig.heading)
      const rear = [
        { x: rig.x - c * 17 + s * 17, y: rig.y - s * 17 - c * 17 },
        { x: rig.x - c * 17 - s * 17, y: rig.y - s * 17 + c * 17 },
      ]
      const sideways = Math.abs(-rig.vx * s + rig.vy * c)
      const last = wheels.get(car.seat)
      if (last && car.alive && (sideways > DRIFT_SLIDE || rig.spinTicks > 0)) {
        for (let i = 0; i < 2; i += 1) {
          const from = last[i]!
          const to = rear[i]!
          if (Math.abs(from.x - to.x) < 60 && Math.abs(from.y - to.y) < 60) effects.skid(from.x, from.y, to.x, to.y)
        }
      }
      wheels.set(car.seat, rear)
    }
  }

  return {
    sounds,
    effects,

    reset(state) {
      if (terrainOf !== state.world) {
        terrain = createTerrain(state.world)
        terrainOf = state.world
      }
      for (const spawn of state.world.spawns) terrain!.warm(spawn.x, spawn.y, 1200)
      prev.length = 0
      cur.length = 0
      for (const car of state.cars) {
        prev[car.seat] = pose(car)
        cur[car.seat] = pose(car)
      }
      engine.hush()
      grind.hush()
      tails.clear()
      pulses.length = 0
      cameras.clear()
      placed.clear()
      look.clear()
      wheels.clear()
      effects.clear()
      scene3d?.reset()
    },

    capture(state) {
      for (const car of state.cars) {
        prev[car.seat] = cur[car.seat] ?? pose(car)
        cur[car.seat] = pose(car)
      }
    },

    handleEvents(events, state, views) {
      const mine = (seat: number) => views.some((view) => view.seat === seat)
      for (const event of events) {
        // In a time trial each car has the course to itself: what another car picks up or drives through is its own business.
        if (state.mode === 'trial' && PRIVATE_EVENTS.has(event.type) && 'seat' in event && !mine(event.seat)) continue
        switch (event.type) {
          case 'count':
            sounds.play('count', event.n === 0 ? 1 : 0.6)
            break
          case 'flame': {
            const c = Math.cos(event.angle)
            const s = Math.sin(event.angle)
            for (let i = 0; i < 5; i += 1) {
              const a = event.angle + (Math.random() - 0.5) * 0.7
              const v = 320 + Math.random() * 260
              effects.puff(event.x + c * 8, event.y + s * 8, 'fire', Math.cos(a) * v + c * 40, Math.sin(a) * v + s * 40, 7 + Math.random() * 5)
            }
            if (time - (flameHeard[event.seat] ?? 0) > 0.14) {
              flameHeard[event.seat] = time
              sounds.play('flame', mine(event.seat) ? 0.7 : loudness(views, state, event.x, event.y) * 0.6)
            }
            break
          }
          case 'shot': {
            const volume = mine(event.seat) ? 0.8 : loudness(views, state, event.x, event.y) * 0.7
            sounds.play(event.mod === 'spread' ? 'spread' : 'gun', volume)
            const c = Math.cos(event.angle)
            const s = Math.sin(event.angle)
            effects.puff(event.x + c * 44, event.y + s * 44, 'fire', c * 60, s * 60, 6)
            break
          }
          case 'hit':
            if (event.seat < 0) {
              effects.sparks(event.x, event.y, 4, '#d9c8a0')
            } else {
              effects.burst('spark', event.x, event.y)
              effects.sparks(event.x, event.y, 6)
              sounds.play('hit', loudness(views, state, event.x, event.y) * 0.7)
              if (event.damage >= 10) shake(views, event.seat, Math.min(16, event.damage * 0.4))
            }
            break
          case 'drift': {
            // How well it was timed, in so many words, over where it landed.
            const perfect = event.power >= 1
            effects.float(event.x, event.y - 30, perfect ? `PERFECT DRIFT ${Math.round(event.damage)}` : `DRIFT HIT ${Math.round(event.damage)}`, perfect ? '#ffd23c' : '#ffb23c')
            effects.burst('spark', event.x, event.y, perfect ? 1.4 : 1)
            effects.sparks(event.x, event.y, perfect ? 24 : 14, '#ffb23c')
            sounds.play('crash', Math.min(1, loudness(views, state, event.x, event.y) * 1.2))
            break
          }
          case 'wall':
            effects.sparks(event.x, event.y, 6, '#f0f0f0')
            sounds.play('crash', loudness(views, state, event.x, event.y) * Math.min(1, event.speed / 700))
            if (event.speed > 450) shake(views, event.seat, 6)
            break
          case 'crash':
            effects.sparks(event.x, event.y, 12)
            sounds.play('crash', loudness(views, state, event.x, event.y))
            for (const view of views) kick(view.seat, Math.min(14, event.speed / 60))
            break
          case 'boom': {
            const slot = event.size === 'big' ? 'big' : event.size === 'car' ? 'car' : 'small'
            effects.burst(slot, event.x, event.y)
            if (event.size === 'car') effects.burst('big', event.x, event.y, 0.7)
            effects.scorch(event.x, event.y, event.size === 'big' ? 120 : event.size === 'car' ? 90 : 60)
            for (let i = 0; i < 10; i += 1) effects.puff(event.x, event.y, 'smoke', (Math.random() - 0.5) * 200, (Math.random() - 0.5) * 200, 14)
            scene3d?.flash(event.x, event.y, event.size === 'big' ? 7 : event.size === 'car' ? 6 : 4)
            const volume = loudness(views, state, event.x, event.y)
            sounds.play(event.size === 'car' ? 'wreck' : 'boom', volume)
            for (const view of views) {
              const car = state.cars[view.seat]
              if (!car) continue
              const d = Math.hypot(car.rig.x - event.x, car.rig.y - event.y)
              kick(view.seat, 26 * (1 - d / 900))
            }
            break
          }
          case 'lit':
            effects.sparks(event.x, event.y, 10, '#ffb23c')
            sounds.play('flame', 0.6 * loudness(views, state, event.x, event.y))
            break
          case 'pickup': {
            const label = PICKUP_LABELS[event.kind as PickupKind]
            const colour = event.kind === 'gas' ? '#ff7a5c' : event.kind === 'repair' ? '#7cf09a' : event.kind === 'token' ? '#ffcf3c' : '#ffe27a'
            effects.float(event.x, event.y - 20, event.kind === 'token' ? '+1' : label.toUpperCase(), colour)
            if (mine(event.seat)) sounds.play(event.kind === 'gas' ? 'gas' : event.kind === 'token' ? 'score' : 'pickup', event.kind === 'token' ? 0.6 : 0.9)
            break
          }
          case 'special': {
            const slot = event.kind === 'missile' ? 'missile' : event.kind === 'bomb' ? 'bomb' : event.kind === 'oil' ? 'oil' : event.kind === 'mine' ? 'mine' : event.kind === 'emp' ? 'emp' : 'nitro'
            if (event.kind === 'emp') pulses.push({ x: event.x, y: event.y, r: state.rules.empRadius, age: 0, seat: event.seat })
            sounds.play(slot, mine(event.seat) ? 0.9 : loudness(views, state, event.x, event.y))
            break
          }
          case 'spin': {
            const car = state.cars[event.seat]
            if (car) effects.float(car.rig.x, car.rig.y - 40, 'SPIN!', '#c9a8ff')
            break
          }
          case 'lowfuel': {
            const car = state.cars[event.seat]
            if (car) effects.float(car.rig.x, car.rig.y - 40, 'LOW ON GAS', '#ff7a5c')
            if (mine(event.seat)) sounds.play('lowfuel', 0.9)
            break
          }
          case 'empty': {
            const car = state.cars[event.seat]
            if (car) effects.float(car.rig.x, car.rig.y - 40, 'ON FUMES', '#ff7a5c')
            if (mine(event.seat)) sounds.play('empty', 0.8)
            break
          }
          case 'cough':
            for (let i = 0; i < 3; i += 1) effects.puff(event.x, event.y, 'smoke', (Math.random() - 0.5) * 80, (Math.random() - 0.5) * 80, 8)
            effects.puff(event.x, event.y, 'fire', 0, 0, 4)
            sounds.play('cough', mine(event.seat) ? 0.7 : loudness(views, state, event.x, event.y) * 0.7)
            break
          case 'dry': {
            const car = state.cars[event.seat]
            if (car) effects.float(car.rig.x, car.rig.y - 40, 'OUT OF GAS', '#ff7a5c')
            if (mine(event.seat)) sounds.play('empty', 0.8)
            break
          }
          case 'spilled':
            effects.float(event.x, event.y - 60, `-${event.count} TOKEN${event.count === 1 ? '' : 'S'}`, '#ffcf3c')
            break
          case 'hitched':
            effects.float(event.x, event.y - 30, 'HITCHED', '#e0c090')
            if (mine(event.seat)) sounds.play('grab', 0.7)
            break
          case 'loose':
            effects.float(event.x, event.y - 30, 'CUT LOOSE', '#ff9a6a')
            sounds.play('grab', loudness(views, state, event.x, event.y) * 0.6)
            break
          case 'delivered':
            effects.float(event.x, event.y - 40, 'DELIVERED', paint(state, event.seat))
            effects.sparks(event.x, event.y, 14, '#ffcf3c')
            sounds.play('score', mine(event.seat) ? 0.9 : 0.5)
            break
          case 'flag': {
            const words = { taken: 'FLAG TAKEN', dropped: 'FLAG DROPPED', returned: 'FLAG HOME', captured: 'CAPTURED!' }[event.action]
            effects.float(event.x, event.y - 70, words, paint(state, event.flag))
            if (event.action === 'captured') {
              effects.sparks(event.x, event.y, 20, '#ffcf3c')
              sounds.play('score', 0.9)
            } else sounds.play('grab', views.some((view) => view.seat === event.flag || view.seat === event.seat) ? 0.8 : 0.4)
            break
          }
          case 'pad':
            effects.float(event.x, event.y - 60, event.action === 'taken' ? 'PAD TAKEN' : 'PAD GREY', event.action === 'taken' ? paint(state, event.seat) : '#c9c2b4')
            sounds.play(event.action === 'taken' ? 'score' : 'grab', mine(event.seat) ? 0.8 : loudness(views, state, event.x, event.y) * 0.6)
            break
          case 'killed': {
            const car = state.cars[event.seat]
            if (car) effects.float(car.rig.x, car.rig.y - 50, event.cause === 'pit' ? 'DOWN THE PIT' : 'WRECKED', '#ff6a4a')
            shake(views, event.seat, 24)
            break
          }
          case 'zip':
            effects.float(event.x, event.y - 30, event.strong ? 'PERFECT ZIP!' : 'ZIP!', event.strong ? '#ffffff' : '#ffd23c')
            effects.sparks(event.x, event.y, event.strong ? 16 : 8, '#ffd23c')
            sounds.play('nitro', mine(event.seat) ? (event.strong ? 0.9 : 0.6) : loudness(views, state, event.x, event.y) * 0.5)
            break
          case 'jump':
            sounds.play('grab', mine(event.seat) ? 0.6 : loudness(views, state, event.x, event.y) * 0.4)
            break
          case 'land':
            for (let i = 0; i < 8; i += 1) effects.puff(event.x + (Math.random() - 0.5) * 40, event.y + (Math.random() - 0.5) * 40, 'smoke', (Math.random() - 0.5) * 160, (Math.random() - 0.5) * 160, 6)
            sounds.play('crash', (mine(event.seat) ? 0.7 : loudness(views, state, event.x, event.y) * 0.6) * Math.min(1, event.speed / 500))
            shake(views, event.seat, Math.min(12, event.speed / 45))
            break
          case 'gate':
            effects.float(event.x, event.y - 40, event.gate === event.of ? 'FINISH' : `GATE ${event.gate}/${event.of}`, '#3cd8c8')
            effects.sparks(event.x, event.y, 10, '#3cd8c8')
            sounds.play('score', 0.5)
            break
          case 'finished': {
            const car = state.cars[event.seat]
            if (car) effects.float(car.rig.x, car.rig.y - 60, trialClock(event.ticks), '#ffffff')
            sounds.play('score', 0.9)
            break
          }
          default:
            break
        }
      }
    },

    draw(ctx, state, alpha, views, dt, options) {
      if (skinSeen !== skinVersion()) {
        // Another skin: the ground is painted again, and every sound and burst nobody redesigned is the new skin's.
        skinSeen = skinVersion()
        terrain = createTerrain(state.world)
        terrainOf = state.world
        effectsSound.reskin()
        effects.reskin()
        effects.clear()
        tails.clear()
      }
      time += dt
      shakeOn = options.shake
      sounds.setVolume(options.volume)
      // The engines: full for a car someone is driving here, by distance for the rest; quiet while paused.
      engine.update(state, (car) => (views.some((view) => view.seat === car.seat) ? 1 : loudness(views, state, car.rig.x, car.rig.y)), dt > 0 ? options.volume * options.engine : 0)
      effects.advance(dt)
      trackWheels(state)
      if (dt > 0) trackTrails(state)
      // Two cars rubbing along each other: a grind and a spray of sparks.
      const rub = grinding(state, views, dt)
      grind.update(dt > 0 ? rub.level * options.volume : 0, rub.slide)
      // Smoke from the exhaust when on the gas, and from the engine when hurt.
      for (const car of state.cars) {
        if (!car.alive) continue
        const rig = car.rig
        const c = Math.cos(rig.heading)
        const s = Math.sin(rig.heading)
        const share = car.hp / maxHp(state, car)
        if (share < 0.45 && Math.random() < dt * (share < 0.2 ? 40 : 14)) effects.puff(rig.x + c * 14, rig.y + s * 14, 'smoke', 0, 0, 7)
        if (share < 0.2 && Math.random() < dt * 25) effects.puff(rig.x + c * 14, rig.y + s * 14, 'fire', 0, 0, 5)
        // (No exhaust in the neon skin: these cars leave light behind them, not smoke.)
        if (car.throttle > 0 && !neon() && Math.random() < dt * 10) effects.puff(rig.x - c * 36, rig.y - s * 36, 'smoke', -c * 40, -s * 40, 4)
        // Alight: flames all over it. Stalled: blue sparks off the engine.
        if (car.burning > 0 && Math.random() < dt * 45) effects.puff(rig.x + (Math.random() - 0.5) * 50, rig.y + (Math.random() - 0.5) * 40, 'fire', 0, -30, 6 + Math.random() * 5)
        if (car.stalled > 0 && Math.random() < dt * 20) effects.sparks(rig.x + c * 14, rig.y + s * 14, 2, '#7ad8ff')
        // A drift at its best moment to hit with: sparks fly off the swinging tail.
        if (dt > 0 && driftPower(car.drift) >= 1 && driftThreat(state, car) > 0 && Math.random() < dt * 50) effects.sparks(rig.x - c * 30, rig.y - s * 30, 2, '#ffb23c')
      }
      // A missile trails smoke.
      if (dt > 0) {
        for (const missile of state.missiles) {
          if (Math.random() < 0.8) effects.puff(missile.x - Math.cos(missile.heading) * 16, missile.y - Math.sin(missile.heading) * 16, 'smoke', 0, 0, 5)
        }
      }
      for (const pulse of pulses) pulse.age += dt
      while (pulses.length > 0 && pulses[0]!.age > 0.6) pulses.shift()

      // From a car: the 3D scene draws the world, and this canvas, on top of it, only what is flat.
      const mode = options.view ?? 'top'
      if (scene3d && mode !== 'top' && !options.overview) {
        in3d = true
        const projectors = scene3d.render({
          state,
          views,
          dt,
          time,
          alpha,
          view: mode,
          fixed: options.camera ?? cameraOf(state.rules, state.world),
          zoom: options.zoom,
          shadows: options.shadows ?? true,
          poseAt: (seat) => poseAt(state, seat, alpha),
          effects,
          pulses,
          lookOf: (seat) => look.get(seat) ?? 1,
          spriteFor: (car) => (onlineArt[car.seat] !== undefined ? onlineArt[car.seat]! : (carSprites[teamOf(state, car.seat)] ?? null)),
          pickupArt: (kind) => workshop?.pickups[kind],
        })
        for (const projector of projectors) {
          const view = projector.view
          // Back from 3D, the top-down camera starts on its car rather than where it was left.
          placed.delete(view.seat)
          ctx.save()
          ctx.beginPath()
          ctx.rect(view.x, view.y, view.w, view.h)
          ctx.clip()
          ctx.clearRect(view.x, view.y, view.w, view.h)
          if (mode === 'fixed') {
            // One picture for every driver here, or (a time trial on a split screen) one each from the same place.
            const seats = options.watching ? [] : projectors.length === views.length ? [view.seat] : views.map((own) => own.seat)
            drawOverlayFixed(ctx, state, projector, (seat) => poseAt(state, seat, alpha), effects, time, seats)
          } else drawOverlay3d(ctx, state, projector, (seat) => poseAt(state, seat, alpha), effects, time, mode)
          ctx.restore()
          if (options.minimap && terrain) drawMinimap(ctx, state, view, terrain, 0, 0, 0, 0, projector, mode === 'fixed')
        }
        return
      }
      in3d = false

      const budget = { paints: 3 }
      for (const view of views) {
        const car = state.cars[view.seat]!
        const camera = cameraFor(view.seat)
        const at = poseAt(state, view.seat, alpha)
        const lead = car.alive ? 0.32 : 0
        const tx = at.x + car.rig.vx * lead
        const ty = at.y + car.rig.vy * lead
        // The view is in CSS pixels on the canvas; the arena keeps it inside
        // its edges, or centred where the arena is the smaller.
        camera.setView(view.w, view.h)
        const world = state.world
        // A wraparound arena has no edge to keep the view inside, the ways it wraps.
        camera.setWorld(world.wrapsX ? 0 : world.width, world.wrapsY ? 0 : world.height)
        const near = viewZoom(view, options.zoom) * (look.get(view.seat) ?? 1)
        // The overview fits the whole arena in the view, and never zooms in to do it.
        const whole = Math.min(view.w / state.world.width, view.h / state.world.height) * 0.96
        const wanted = options.overview ? Math.min(near, whole) : near
        camera.zoomTo(wanted)
        if (!placed.has(view.seat)) {
          camera.snapTo(tx, ty, wanted)
          placed.add(view.seat)
        } else if (world.wrap) {
          // The car has come on at the far edge: the view goes with it, a whole arena over, and nothing is seen to move.
          const overX = tx - camera.centreX - gapX(world, tx - camera.centreX)
          const overY = ty - camera.centreY - gapY(world, ty - camera.centreY)
          if (overX !== 0 || overY !== 0) camera.snapTo(camera.centreX + overX, camera.centreY + overY)
        }
        camera.update(dt, { x: tx, y: ty, rate: 5 })
        const zoom = camera.zoom
        const cx = camera.centreX
        const cy = camera.centreY
        const halfW = view.w / 2 / zoom
        const halfH = view.h / 2 / zoom

        ctx.save()
        ctx.beginPath()
        ctx.rect(view.x, view.y, view.w, view.h)
        ctx.clip()
        ctx.fillStyle = neon() ? NEON.night : '#2a2420'
        ctx.fillRect(view.x, view.y, view.w, view.h)
        ctx.translate(view.x, view.y)
        camera.apply(ctx)
        const x0 = camera.left - TILE
        const y0 = camera.top - TILE
        const x1 = camera.right + TILE
        const y1 = camera.bottom + TILE
        if (world.wrap) {
          // The arena again past each edge that wraps, as many times as the view reaches: what is across the edge is in sight.
          const j0 = world.wrapsY ? Math.floor(y0 / world.height) : 0
          const j1 = world.wrapsY ? Math.floor(y1 / world.height) : 0
          const i0 = world.wrapsX ? Math.floor(x0 / world.width) : 0
          const i1 = world.wrapsX ? Math.floor(x1 / world.width) : 0
          for (let j = j0; j <= j1; j += 1) {
            for (let i = i0; i <= i1; i += 1) {
              const ox = i * world.width
              const oy = j * world.height
              ctx.save()
              ctx.translate(ox, oy)
              terrain?.draw(ctx, x0 - ox, y0 - oy, x1 - ox, y1 - oy, budget)
              effects.drawUnder(ctx)
              drawWorld(ctx, state, alpha, time, x0 - ox, y0 - oy, x1 - ox, y1 - oy, view.seat)
              effects.drawOver(ctx)
              ctx.restore()
            }
          }
        } else {
          terrain?.draw(ctx, x0, y0, x1, y1, budget)
          effects.drawUnder(ctx)
          drawWorld(ctx, state, alpha, time, x0, y0, x1, y1, view.seat)
          effects.drawOver(ctx)
        }
        ctx.restore()

        // The arrows go over the minimap: what they point at is often off in its corner.
        if (options.minimap && terrain) drawMinimap(ctx, state, view, terrain, cx, cy, halfW, halfH)
        drawNames(ctx, state, view, (seat) => poseAt(state, seat, alpha), cx, cy, zoom)
        // In a trial the other cars are not after you: nothing to point at.
        if (state.mode !== 'trial') drawPointer(ctx, state, view, cx, cy, zoom)
        drawGoal(ctx, state, objectiveFor(state, view.seat), view, cx, cy, zoom, time)
        if (zoom < MARKER_ZOOM) drawMarkers(ctx, state, view, (seat) => poseAt(state, seat, alpha), cx, cy, zoom)
      }

      function drawWorld(ctx: CanvasRenderingContext2D, state: State, alpha: number, t: number, x0: number, y0: number, x1: number, y1: number, seat: number): void {
        const lit = neon()
        const visible = (x: number, y: number, pad: number) => x > x0 - pad && x < x1 + pad && y > y0 - pad && y < y1 + pad
        // A trial's crates and tokens are one car's each: this view shows its own.
        const ours = (lane: number) => lane < 0 || lane === seat
        for (const zipper of state.world.zippers) {
          if (!visible(zipper.x, zipper.y, 60)) continue
          ctx.save()
          ctx.translate(zipper.x, zipper.y)
          ctx.rotate(((zipper.angle ?? 0) * Math.PI) / 180)
          drawZipper(ctx, t)
          ctx.restore()
        }
        for (const ramp of state.world.ramps) {
          if (!visible(ramp.x, ramp.y, 80)) continue
          ctx.save()
          ctx.translate(ramp.x, ramp.y)
          ctx.rotate(((ramp.angle ?? 0) * Math.PI) / 180)
          drawRamp(ctx, RAMP_LENGTH, RAMP_WIDTH)
          ctx.restore()
        }
        if (state.trial) {
          const done = state.cars[seat]?.gate ?? 0
          state.trial.gates.forEach((gate, index) => {
            if (!visible(gate.x, gate.y, GATE_RADIUS + 10)) return
            ctx.save()
            ctx.translate(gate.x, gate.y)
            const last = index === state.trial!.gates.length - 1
            drawGate(ctx, last ? 'FINISH' : String(index + 1), index < done ? 'done' : index === done ? 'next' : 'later', last, GATE_RADIUS, t)
            ctx.restore()
          })
          if (state.trial.crates.length > 0) {
            const base = state.world.bases[0]!
            if (visible(base.x, base.y, BASE_RADIUS + 20)) {
              ctx.save()
              ctx.translate(base.x, base.y)
              drawBase(ctx, seat, BASE_RADIUS, t, 'HOME')
              ctx.restore()
            }
          }
        }
        for (const slick of state.slicks) {
          if (!visible(slick.x, slick.y, 80)) continue
          const fade = Math.min(1, slick.life / 60)
          ctx.globalAlpha = 0.85 * fade
          ctx.fillStyle = lit ? '#030306' : '#0d0c12'
          ctx.beginPath()
          ctx.ellipse(slick.x, slick.y, 56, 44, (slick.x % 7) / 7, 0, Math.PI * 2)
          ctx.fill()
          if (lit) {
            // Black ice: its edge shows in magenta, and a cyan sheen lies across it.
            ctx.globalAlpha = 0.7 * fade
            ctx.strokeStyle = NEON.magenta
            ctx.lineWidth = 2
            ctx.stroke()
          }
          ctx.globalAlpha = 0.25 * fade
          ctx.fillStyle = lit ? NEON.cyan : '#8a6cff'
          ctx.beginPath()
          ctx.ellipse(slick.x - 10, slick.y - 8, 24, 10, 0.4, 0, Math.PI * 2)
          ctx.fill()
          ctx.globalAlpha = 1
        }
        // The ground a mode is played on: bases, then pads.
        if (state.mode === 'haul' || state.mode === 'flag') {
          state.world.bases.forEach((base, seat) => {
            if (!visible(base.x, base.y, BASE_RADIUS + 20)) return
            ctx.save()
            ctx.translate(base.x, base.y)
            drawBase(ctx, seat, BASE_RADIUS, t, seat === 0 ? 'RED BASE' : 'BLUE BASE')
            ctx.restore()
          })
        }
        const need = Math.max(1, state.rules.captureSeconds * TPS)
        for (const pad of state.pads) {
          if (!visible(pad.x, pad.y, PAD_RADIUS + 20)) continue
          ctx.save()
          ctx.translate(pad.x, pad.y)
          drawPad(ctx, pad.owner, pad.by, pad.progress / need, PAD_RADIUS, t)
          ctx.restore()
        }
        for (const pickup of state.pickups) {
          if (!ours(pickup.lane) || !visible(pickup.x, pickup.y, 50)) continue
          ctx.save()
          ctx.translate(pickup.x, pickup.y + Math.sin(t * 3 + pickup.id) * 3)
          drawPickup(ctx, pickup.kind, t + pickup.id, pickup.shrine, workshop?.pickups[pickup.kind])
          ctx.restore()
        }
        for (const barrel of state.barrels) {
          if (barrel.down > 0 || !visible(barrel.x, barrel.y, 50)) continue
          ctx.save()
          ctx.translate(barrel.x, barrel.y)
          drawBarrel(ctx, 1 - Math.max(0, barrel.hp) / state.rules.barrelHp, barrel.fuse > 0, t)
          ctx.restore()
        }
        for (const m of state.mines) {
          if (!visible(m.x, m.y, 30)) continue
          ctx.save()
          ctx.translate(m.x, m.y)
          drawMine(ctx, m.arm === 0, t, m.owner >= 0 ? teamOf(state, m.owner) : -1)
          ctx.restore()
        }
        for (const pulse of pulses) {
          const share = pulse.age / 0.6
          ctx.strokeStyle = `rgba(122, 216, 255, ${(1 - share) * 0.8})`
          ctx.lineWidth = 6 * (1 - share) + 1
          ctx.beginPath()
          ctx.arc(pulse.x, pulse.y, pulse.r * Math.min(1, share * 1.4), 0, Math.PI * 2)
          ctx.stroke()
          if (lit) {
            // A second ring a beat behind the first, in violet.
            ctx.strokeStyle = `rgba(139, 92, 255, ${(1 - share) * 0.7})`
            ctx.lineWidth = 3 * (1 - share) + 1
            ctx.beginPath()
            ctx.arc(pulse.x, pulse.y, pulse.r * Math.min(1, share * 1.4) * 0.82, 0, Math.PI * 2)
            ctx.stroke()
          }
        }
        for (const bomb of state.bombs) {
          if (!visible(bomb.x, bomb.y, 40)) continue
          ctx.fillStyle = lit ? NEON.hull : '#1b1b1b'
          ctx.beginPath()
          ctx.arc(bomb.x, bomb.y, 13, 0, Math.PI * 2)
          ctx.fill()
          ctx.strokeStyle = paint(state, bomb.owner)
          if (lit) {
            ctx.globalAlpha = 0.25
            ctx.lineWidth = 9
            ctx.stroke()
            ctx.globalAlpha = 1
          }
          ctx.lineWidth = 3
          ctx.stroke()
          const blink = bomb.fuse < 60 ? 10 : 3
          if (Math.sin(t * blink * Math.PI) > 0) {
            ctx.fillStyle = lit ? NEON.white : '#ff3a2a'
            ctx.beginPath()
            ctx.arc(bomb.x, bomb.y, 4, 0, Math.PI * 2)
            ctx.fill()
          }
        }
        // Tow lines, then the crates on them.
        for (const crate of state.crates) {
          if (crate.carrier < 0 || !ours(crate.lane)) continue
          let ax: number
          let ay: number
          if (crate.link === 0) {
            const p = poseAt(state, crate.carrier, alpha)
            ax = p.x - Math.cos(p.heading) * 38
            ay = p.y - Math.sin(p.heading) * 38
          } else {
            const ahead = state.crates.find((c) => c.carrier === crate.carrier && c.link === crate.link - 1)
            if (!ahead) continue
            ax = ahead.x
            ay = ahead.y
          }
          // The line is the short one: across an edge of a wraparound arena, from where the crate is.
          ax = crate.x + gapX(state.world, ax - crate.x)
          ay = crate.y + gapY(state.world, ay - crate.y)
          if (!visible(ax, ay, 120)) continue
          // A rope; in the neon skin a tether of light, its dashes running toward the car.
          ctx.strokeStyle = lit ? paint(state, crate.carrier) : '#2a1d10'
          ctx.globalAlpha = lit ? 0.22 : 1
          ctx.lineWidth = lit ? 7 : 4
          ctx.beginPath()
          ctx.moveTo(ax, ay)
          ctx.lineTo(crate.x, crate.y)
          ctx.stroke()
          ctx.globalAlpha = 1
          ctx.strokeStyle = paint(state, crate.carrier)
          ctx.lineWidth = 2
          if (lit) {
            ctx.setLineDash([8, 5])
            ctx.lineDashOffset = t * 40
          }
          ctx.stroke()
          ctx.setLineDash([])
        }
        for (const crate of state.crates) {
          if (!ours(crate.lane) || !visible(crate.x, crate.y, 40)) continue
          ctx.save()
          ctx.translate(crate.x, crate.y)
          ctx.rotate(Math.atan2(crate.vy, crate.vx) * 0.15 + crate.id)
          drawCrate(ctx, crate.carrier >= 0 ? teamOf(state, crate.carrier) : -1)
          ctx.restore()
        }
        // Flags on the ground: at home, or dropped with a ring running down to its return.
        for (const flag of state.flags) {
          if (flag.carrier >= 0 || !visible(flag.x, flag.y, 80)) continue
          ctx.save()
          ctx.translate(flag.x, flag.y)
          if (!flag.home) {
            ctx.strokeStyle = paint(state, flag.seat)
            ctx.lineWidth = 4
            ctx.beginPath()
            ctx.arc(0, 0, 34, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (flag.returnTicks / (state.rules.flagReturn * TPS)))
            ctx.stroke()
          }
          drawFlag(ctx, flag.seat, t + flag.seat)
          ctx.restore()
        }
        // In a trial this view's own car goes on last, over the ghosts of the others.
        const inOrder = state.mode === 'trial' ? [...state.cars].sort((a, b) => (a.seat === seat ? 1 : 0) - (b.seat === seat ? 1 : 0)) : state.cars
        for (const car of inOrder) {
          if (!car.alive) continue
          const p = poseAt(state, car.seat, alpha)
          if (!visible(p.x, p.y, 80)) continue
          ctx.save()
          // The other cars in a trial are there to be seen through, and driven through.
          if (state.mode === 'trial' && car.seat !== seat) ctx.globalAlpha = 0.4
          const high = car.rig.z
          if (high > 0) {
            // In the air: its shadow stays on the ground, and the car comes up toward the eye.
            ctx.save()
            ctx.translate(p.x + high * 0.25, p.y + high * 0.35)
            ctx.rotate(p.heading)
            ctx.fillStyle = `rgba(0, 0, 0, ${Math.max(0.12, 0.34 - high / 600)})`
            ctx.beginPath()
            ctx.ellipse(0, 0, 32 + high * 0.06, 18 + high * 0.04, 0, 0, Math.PI * 2)
            ctx.fill()
            ctx.restore()
          }
          ctx.translate(p.x, p.y - high * 0.3)
          ctx.rotate(p.heading)
          if (high > 0) ctx.scale(1 + high / 420, 1 + high / 420)
          drawCar(ctx, {
            seat: teamOf(state, car.seat),
            model: car.model,
            paint: car.paint,
            steer: car.rig.steer,
            mod: car.mod,
            nitro: car.nitroTicks > 0 || car.zipTicks > 0,
            shield: car.shield > 0,
            brake: car.throttle === 0 && Math.hypot(car.rig.vx, car.rig.vy) > 40,
            sprite: onlineArt[car.seat] !== undefined ? onlineArt[car.seat]! : (carSprites[teamOf(state, car.seat)] ?? null),
            time: t,
          })
          ctx.restore()
        }
        // A carried flag flies from its carrier's roof.
        for (const flag of state.flags) {
          if (flag.carrier < 0) continue
          const p = poseAt(state, flag.carrier, alpha)
          if (!visible(p.x, p.y, 80)) continue
          ctx.save()
          ctx.translate(p.x, p.y + 4)
          drawFlag(ctx, flag.seat, t, 0.8)
          ctx.restore()
        }
        ctx.lineCap = 'round'
        for (const bullet of state.bullets) {
          const bx = bullet.x - bullet.vx * (1 - alpha) / 60
          const by = bullet.y - bullet.vy * (1 - alpha) / 60
          if (!visible(bx, by, 40)) continue
          const speed = Math.hypot(bullet.vx, bullet.vy) || 1
          if (lit) {
            // A bolt of light in its owner's colour, white at the core; a cannon's is a ball of plasma on a longer tail.
            const colour = paint(state, bullet.owner)
            const heavy = bullet.size > 1.5
            const long = heavy ? 34 : 26 * bullet.size
            const tx = bx - (bullet.vx / speed) * long
            const ty = by - (bullet.vy / speed) * long
            ctx.strokeStyle = colour
            for (const [wide, a] of [[heavy ? 16 : 9, 0.18], [heavy ? 8 : 4.5, 0.9]] as const) {
              ctx.globalAlpha = a
              ctx.lineWidth = wide * Math.min(1.4, bullet.size)
              ctx.beginPath()
              ctx.moveTo(bx, by)
              ctx.lineTo(tx, ty)
              ctx.stroke()
            }
            ctx.globalAlpha = 1
            ctx.strokeStyle = NEON.white
            ctx.lineWidth = heavy ? 3 : 1.6
            ctx.beginPath()
            ctx.moveTo(bx, by)
            ctx.lineTo(bx - (bullet.vx / speed) * long * 0.5, by - (bullet.vy / speed) * long * 0.5)
            ctx.stroke()
            if (heavy) {
              ctx.fillStyle = NEON.white
              ctx.beginPath()
              ctx.arc(bx, by, 2.6 * bullet.size, 0, Math.PI * 2)
              ctx.fill()
            }
            continue
          }
          if (bullet.size > 1.5) {
            // A cannon shell: a dark slug in a hot glow, with a short smoky tail.
            ctx.strokeStyle = 'rgba(255,170,80,0.45)'
            ctx.lineWidth = 3 * bullet.size
            ctx.beginPath()
            ctx.moveTo(bx, by)
            ctx.lineTo(bx - (bullet.vx / speed) * 26, by - (bullet.vy / speed) * 26)
            ctx.stroke()
            ctx.fillStyle = '#ffcf7a'
            ctx.beginPath()
            ctx.arc(bx, by, 3.2 * bullet.size, 0, Math.PI * 2)
            ctx.fill()
            ctx.fillStyle = '#3a3027'
            ctx.beginPath()
            ctx.arc(bx, by, 2 * bullet.size, 0, Math.PI * 2)
            ctx.fill()
            continue
          }
          ctx.strokeStyle = bullet.owner === 0 ? '#ffd2a0' : '#bfe4ff'
          ctx.lineWidth = 4 * bullet.size
          ctx.beginPath()
          ctx.moveTo(bx, by)
          ctx.lineTo(bx - (bullet.vx / speed) * 18 * bullet.size, by - (bullet.vy / speed) * 18 * bullet.size)
          ctx.stroke()
        }
        for (const missile of state.missiles) {
          if (!visible(missile.x, missile.y, 60)) continue
          ctx.save()
          ctx.translate(missile.x, missile.y)
          ctx.rotate(missile.heading)
          if (lit) {
            // A dark dart edged in its owner's colour, on a tail of cyan plasma.
            const colour = paint(state, missile.owner)
            ctx.fillStyle = NEON.cyan
            ctx.globalAlpha = 0.85
            ctx.beginPath()
            ctx.moveTo(-12, -3)
            ctx.lineTo(-26 - Math.random() * 8, 0)
            ctx.lineTo(-12, 3)
            ctx.fill()
            ctx.globalAlpha = 1
            ctx.beginPath()
            ctx.moveTo(18, 0)
            ctx.lineTo(8, -4.5)
            ctx.lineTo(-12, -4.5)
            ctx.lineTo(-16, -8)
            ctx.lineTo(-12, 0)
            ctx.lineTo(-16, 8)
            ctx.lineTo(-12, 4.5)
            ctx.lineTo(8, 4.5)
            ctx.closePath()
            ctx.fillStyle = NEON.hull
            ctx.fill()
            ctx.strokeStyle = colour
            ctx.globalAlpha = 0.3
            ctx.lineWidth = 6
            ctx.stroke()
            ctx.globalAlpha = 1
            ctx.lineWidth = 2
            ctx.stroke()
            ctx.restore()
            continue
          }
          ctx.fillStyle = '#e8ecef'
          ctx.fillRect(-12, -4, 22, 8)
          ctx.fillStyle = paint(state, missile.owner)
          ctx.beginPath()
          ctx.moveTo(10, -4)
          ctx.lineTo(18, 0)
          ctx.lineTo(10, 4)
          ctx.fill()
          ctx.fillStyle = '#ffb53c'
          ctx.beginPath()
          ctx.moveTo(-12, -3)
          ctx.lineTo(-22 - Math.random() * 6, 0)
          ctx.lineTo(-12, 3)
          ctx.fill()
          ctx.restore()
        }
      }
    },

    zoomView(seat, steps) {
      const now = look.get(seat) ?? 1
      look.set(seat, Math.max(LOOK_MIN, Math.min(LOOK_MAX, now * LOOK_STEP ** steps)))
    },

    resetView(seat) {
      look.delete(seat)
      cameras.get(seat)?.hold(false)
      // Straight back onto the car, at the Display zoom.
      placed.delete(seat)
      scene3d?.resetView(seat)
    },

    panView(seat, dx, dy) {
      if (in3d) scene3d?.panView(seat, dx, dy)
      else cameras.get(seat)?.panBy(dx, dy)
    },

    holdView(seat, holding) {
      if (in3d) scene3d?.holdView(seat, holding)
      else cameras.get(seat)?.hold(holding)
    },

    useWorkshop(next) {
      workshop = next
      carSprites = next.cars
      sounds.use(next)
      effects.use(next)
      scene3d?.refreshArt()
    },

    useOnlineArt(art) {
      onlineArt = art
      scene3d?.refreshArt()
    },

    use3d(scene) {
      scene3d = scene
      if (!scene) in3d = false
    },
  }
}

/** Far out: a dot in each car's colour, with a tick for where it points. */
function drawMarkers(ctx: CanvasRenderingContext2D, state: State, view: View, poseOf: (seat: number) => Pose, cx: number, cy: number, zoom: number): void {
  for (const car of state.cars) {
    if (!car.alive) continue
    const pose = poseOf(car.seat)
    const x = view.x + view.w / 2 + gapX(state.world, pose.x - cx) * zoom
    const y = view.y + view.h / 2 + gapY(state.world, pose.y - cy) * zoom
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(pose.heading)
    ctx.fillStyle = paint(state, car.seat)
    ctx.strokeStyle = '#120e0b'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(10, 0)
    ctx.lineTo(-6, -6)
    ctx.lineTo(-3, 0)
    ctx.lineTo(-6, 6)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.restore()
  }
}

/** The other driver's name over their car, online, where they have sent one. */
function drawNames(ctx: CanvasRenderingContext2D, state: State, view: View, poseOf: (seat: number) => Pose, cx: number, cy: number, zoom: number): void {
  for (const car of state.cars) {
    if (car.seat === view.seat || !car.name || !car.alive) continue
    const at = poseOf(car.seat)
    const px = view.x + view.w / 2 + gapX(state.world, at.x - cx) * zoom
    const py = view.y + view.h / 2 + gapY(state.world, at.y - cy) * zoom - Math.max(34, 56 * zoom)
    if (px < view.x - 60 || px > view.x + view.w + 60 || py < view.y - 20 || py > view.y + view.h + 20) continue
    ctx.save()
    ctx.font = '700 13px Bahnschrift, system-ui, sans-serif'
    ctx.textAlign = 'center'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 4
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)'
    ctx.strokeText(car.name, px, py)
    ctx.fillStyle = paint(state, car.seat)
    ctx.fillText(car.name, px, py)
    ctx.restore()
  }
}

/** An arrow at the edge of a view pointing at each car on another side that is off screen. */
function drawPointer(ctx: CanvasRenderingContext2D, state: State, view: View, cx: number, cy: number, zoom: number): void {
  for (const foe of state.cars) {
    if (foe.alive && !sameSide(state, foe.seat, view.seat)) drawPointerAt(ctx, state, foe, view, cx, cy, zoom)
  }
}

function drawPointerAt(ctx: CanvasRenderingContext2D, state: State, foe: Car, view: View, cx: number, cy: number, zoom: number): void {
  const dx = gapX(state.world, foe.rig.x - cx) * zoom
  const dy = gapY(state.world, foe.rig.y - cy) * zoom
  const halfW = view.w / 2 - 30
  const halfH = view.h / 2 - 30
  if (Math.abs(dx) < halfW + 30 && Math.abs(dy) < halfH + 30) return
  const scale = Math.min(halfW / Math.abs(dx || 1), halfH / Math.abs(dy || 1))
  const px = view.x + view.w / 2 + dx * scale
  const py = view.y + view.h / 2 + dy * scale
  const angle = Math.atan2(dy, dx)
  ctx.save()
  ctx.translate(px, py)
  ctx.rotate(angle)
  ctx.fillStyle = paint(state, foe.seat)
  ctx.strokeStyle = '#000'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(16, 0)
  ctx.lineTo(-10, -11)
  ctx.lineTo(-4, 0)
  ctx.lineTo(-10, 11)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.restore()
  const metres = Math.round(Math.hypot(dx, dy) / zoom / 40)
  ctx.font = '700 12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = '#fff'
  ctx.fillText(`${metres} m`, px - Math.cos(angle) * 26, py - Math.sin(angle) * 26 + 4)
}

/** What only the car it happened to hears about in a time trial. */
const PRIVATE_EVENTS: ReadonlySet<GameEvent['type']> = new Set(['pickup', 'hitched', 'loose', 'delivered', 'gate', 'zip', 'jump', 'land', 'finished', 'killed', 'respawn', 'wall'])

const GOAL_WORDS: Record<Objective['what'], string> = { gas: 'GAS', token: 'TOKEN', crate: 'CRATE', home: 'HOME', flag: 'FLAG', pad: 'PAD', car: '', gate: 'GATE' }

/**
 * Where this view's car should be going in the mode: a bobbing marker over
 * it when it is on screen, an arrow at the edge with how far when it is not.
 * Nothing for a chase, which the other car's own arrow already points at.
 */
function drawGoal(ctx: CanvasRenderingContext2D, state: State, goal: Objective | null, view: View, cx: number, cy: number, zoom: number, time: number): void {
  if (!goal || goal.what === 'car') return
  // The short way to it, which in a wraparound arena may be across an edge.
  const dx = gapX(state.world, goal.x - cx) * zoom
  const dy = gapY(state.world, goal.y - cy) * zoom
  const halfW = view.w / 2 - 30
  const halfH = view.h / 2 - 30
  const words = GOAL_WORDS[goal.what]
  ctx.save()
  ctx.font = '800 12px Bahnschrift, system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.fillStyle = '#ffe27a'
  ctx.strokeStyle = '#000'
  ctx.lineWidth = 2
  if (Math.abs(dx) < halfW && Math.abs(dy) < halfH) {
    const px = view.x + view.w / 2 + dx
    const py = view.y + view.h / 2 + dy - 70 * zoom - Math.abs(Math.sin(time * 4)) * 8
    ctx.beginPath()
    ctx.moveTo(px - 9, py - 10)
    ctx.lineTo(px + 9, py - 10)
    ctx.lineTo(px, py)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.strokeText(words, px, py - 15)
    ctx.fillText(words, px, py - 15)
    ctx.restore()
    return
  }
  const scale = Math.min(halfW / Math.abs(dx || 1), halfH / Math.abs(dy || 1))
  const px = view.x + view.w / 2 + dx * scale
  const py = view.y + view.h / 2 + dy * scale
  const angle = Math.atan2(dy, dx)
  ctx.translate(px, py)
  ctx.save()
  ctx.rotate(angle)
  ctx.beginPath()
  ctx.moveTo(14, 0)
  ctx.lineTo(-8, -9)
  ctx.lineTo(-3, 0)
  ctx.lineTo(-8, 9)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.restore()
  const metres = Math.round(Math.hypot(dx, dy) / zoom / 40)
  const lx = -Math.cos(angle) * 30
  const ly = -Math.sin(angle) * 30
  ctx.strokeText(`${words} ${metres} m`, lx, ly + 4)
  ctx.fillText(`${words} ${metres} m`, lx, ly + 4)
  ctx.restore()
}

const PICKUP_DOT: Record<string, string> = { gas: '#ff5a3c', repair: '#55e07a', token: '#ffcf3c' }

function drawMinimap(ctx: CanvasRenderingContext2D, state: State, view: View, terrain: Terrain, cx: number, cy: number, halfW: number, halfH: number, eye?: Projector, standing = false): void {
  const world = state.world
  const width = Math.min(200, view.w * 0.22)
  const height = (width * world.height) / world.width
  const x = view.x + view.w - width - 14
  const y = view.y + view.h - height - 14
  const k = width / world.width
  ctx.save()
  ctx.globalAlpha = 0.85
  ctx.fillStyle = '#000'
  ctx.fillRect(x - 3, y - 3, width + 6, height + 6)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(terrain.map, x, y, width, height)
  ctx.imageSmoothingEnabled = true
  ctx.globalAlpha = 1
  const ours = (lane: number) => lane < 0 || lane === view.seat
  ctx.fillStyle = '#ffd23c'
  for (const zipper of state.world.zippers) ctx.fillRect(x + zipper.x * k - 1.5, y + zipper.y * k - 1.5, 3, 3)
  ctx.fillStyle = '#f08a2c'
  for (const ramp of state.world.ramps) ctx.fillRect(x + ramp.x * k - 2, y + ramp.y * k - 2, 4, 4)
  if (state.trial) {
    const done = state.cars[view.seat]?.gate ?? 0
    state.trial.gates.forEach((gate, index) => {
      if (index < done) return
      ctx.strokeStyle = index === done ? '#3cd8c8' : 'rgba(60, 216, 200, 0.45)'
      ctx.lineWidth = index === done ? 2 : 1
      ctx.beginPath()
      ctx.arc(x + gate.x * k, y + gate.y * k, Math.max(3, GATE_RADIUS * k), 0, Math.PI * 2)
      ctx.stroke()
    })
    if (state.trial.crates.length > 0) {
      const base = state.world.bases[0]!
      ctx.strokeStyle = paint(state, view.seat)
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(x + base.x * k, y + base.y * k, Math.max(4, BASE_RADIUS * k), 0, Math.PI * 2)
      ctx.stroke()
    }
  }
  for (const pickup of state.pickups) {
    if (!ours(pickup.lane)) continue
    ctx.fillStyle = pickup.shrine ? '#d77cff' : PICKUP_DOT[pickup.kind] ?? '#ffd23c'
    ctx.fillRect(x + pickup.x * k - 1.5, y + pickup.y * k - 1.5, 3, 3)
  }
  if (state.mode === 'haul' || state.mode === 'flag') {
    state.world.bases.forEach((base, seat) => {
      ctx.strokeStyle = paint(state, seat)
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(x + base.x * k, y + base.y * k, Math.max(4, BASE_RADIUS * k), 0, Math.PI * 2)
      ctx.stroke()
    })
  }
  for (const pad of state.pads) {
    ctx.fillStyle = pad.owner >= 0 ? paint(state, pad.owner) : '#9c968c'
    ctx.fillRect(x + pad.x * k - 3.5, y + pad.y * k - 3.5, 7, 7)
  }
  ctx.fillStyle = '#d8402c'
  for (const barrel of state.barrels) {
    if (barrel.down === 0) ctx.fillRect(x + barrel.x * k - 1.5, y + barrel.y * k - 1.5, 3, 3)
  }
  for (const crate of state.crates) {
    if (!ours(crate.lane)) continue
    ctx.fillStyle = '#c08a4a'
    ctx.fillRect(x + crate.x * k - 2, y + crate.y * k - 2, 4, 4)
  }
  for (const flag of state.flags) {
    ctx.fillStyle = paint(state, flag.seat)
    ctx.strokeStyle = '#000'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x + flag.x * k, y + flag.y * k - 6)
    ctx.lineTo(x + flag.x * k + 6, y + flag.y * k - 3)
    ctx.lineTo(x + flag.x * k, y + flag.y * k)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  }
  for (const car of state.cars) {
    if (!car.alive) continue
    ctx.fillStyle = paint(state, car.seat)
    ctx.strokeStyle = '#fff'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.arc(x + car.rig.x * k, y + car.rig.y * k, car.seat === view.seat ? 4 : 3.5, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }
  if (eye) {
    // In 3D there is no rectangle of ground in view: a wedge from the car, the way the camera faces. A camera that
    // stands still has its wedge where it stands, or at the edge of the map nearest that.
    const car = standing ? undefined : state.cars[view.seat]
    const px = x + Math.max(-4, Math.min(world.width + 4, car ? car.rig.x : eye.x)) * k
    const py = y + Math.max(-4, Math.min(world.height + 4, car ? car.rig.y : eye.y)) * k
    ctx.fillStyle = 'rgba(255,255,255,0.22)'
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(px, py)
    ctx.arc(px, py, 26, eye.yaw - 0.55, eye.yaw + 0.55)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
  } else {
    ctx.strokeStyle = 'rgba(255,255,255,0.6)'
    if (world.wrap) {
      // What the view shows, which may be some of each side of the arena.
      ctx.beginPath()
      ctx.rect(x, y, width, height)
      ctx.clip()
      const bx = world.wrapsX ? cx - Math.floor(cx / world.width) * world.width : cx
      const by = world.wrapsY ? cy - Math.floor(cy / world.height) * world.height : cy
      for (const oy of world.wrapsY ? [-world.height, 0, world.height] : [0]) {
        for (const ox of world.wrapsX ? [-world.width, 0, world.width] : [0]) ctx.strokeRect(x + (bx + ox - halfW) * k, y + (by + oy - halfH) * k, halfW * 2 * k, halfH * 2 * k)
      }
    } else ctx.strokeRect(x + (cx - halfW) * k, y + (cy - halfH) * k, halfW * 2 * k, halfH * 2 * k)
  }
  ctx.restore()
}

// -- flat things over the 3D picture ---------------------------------------------------

/** An arrow at the edge of a view toward something the camera cannot see, with a line of words beside it. */
function edgeArrow(ctx: CanvasRenderingContext2D, eye: Projector, x: number, y: number, colour: string, words: string, big: boolean): void {
  const view = eye.view
  // Which way it lies from where the camera faces: ahead is up the screen, to its right is right.
  const dx = eye.gapX(x - eye.x)
  const dy = eye.gapY(y - eye.y)
  const ahead = dx * Math.cos(eye.yaw) + dy * Math.sin(eye.yaw)
  const right = -dx * Math.sin(eye.yaw) + dy * Math.cos(eye.yaw)
  const halfW = view.w / 2 - 30
  const halfH = view.h / 2 - 30
  const scale = Math.min(halfW / Math.abs(right || 1), halfH / Math.abs(ahead || 1))
  const px = view.x + view.w / 2 + right * scale
  const py = view.y + view.h / 2 - ahead * scale
  const angle = Math.atan2(-ahead, right)
  const size = big ? 1 : 0.86
  ctx.save()
  ctx.translate(px, py)
  ctx.save()
  ctx.rotate(angle)
  ctx.fillStyle = colour
  ctx.strokeStyle = '#000'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(16 * size, 0)
  ctx.lineTo(-10 * size, -11 * size)
  ctx.lineTo(-4 * size, 0)
  ctx.lineTo(-10 * size, 11 * size)
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.restore()
  ctx.font = '800 12px Bahnschrift, system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.lineWidth = 3
  ctx.strokeStyle = 'rgba(0,0,0,0.8)'
  const lx = -Math.cos(angle) * 30
  const ly = -Math.sin(angle) * 30 + 4
  ctx.strokeText(words, lx, ly)
  ctx.fillStyle = '#fff'
  ctx.fillText(words, lx, ly)
  ctx.restore()
}

/**
 * Over the fixed camera's picture. It follows nobody, so there is no sight
 * and no arrow to what is out of it: words off things, a tick over every
 * car, and each driver here has their own car and where it should be going
 * picked out, since from far off one car looks much like another.
 */
function drawOverlayFixed(ctx: CanvasRenderingContext2D, state: State, eye: Projector, poseOf: (seat: number) => Pose, effects: Effects, time: number, seats: readonly number[]): void {
  const view = eye.view
  const inside = (p: { x: number; y: number; ahead: boolean }, pad: number): boolean => p.ahead && p.x > view.x + pad && p.x < view.x + view.w - pad && p.y > view.y + pad && p.y < view.y + view.h - pad

  ctx.textAlign = 'center'
  ctx.font = '800 16px system-ui, sans-serif'
  for (const f of effects.floats) {
    const p = eye.toScreen(f.x, f.y, 44 + f.age * 46)
    if (!inside(p, -60)) continue
    ctx.globalAlpha = Math.max(0, 1 - f.age / 1.3)
    ctx.fillStyle = '#000'
    ctx.fillText(f.text, p.x + 2, p.y + 2)
    ctx.fillStyle = f.colour
    ctx.fillText(f.text, p.x, p.y)
  }
  ctx.globalAlpha = 1

  ctx.lineJoin = 'round'
  for (const car of state.cars) {
    if (!car.alive) continue
    const at = poseOf(car.seat)
    const p = eye.toScreen(at.x, at.y, 58)
    if (!inside(p, 4)) continue
    const own = seats.includes(car.seat)
    const half = own ? 9 : 6
    ctx.fillStyle = paint(state, car.seat)
    ctx.strokeStyle = own ? '#fff' : 'rgba(0,0,0,0.75)'
    ctx.lineWidth = own ? 2.5 : 2
    ctx.beginPath()
    ctx.moveTo(p.x - half, p.y - half * 1.4)
    ctx.lineTo(p.x + half, p.y - half * 1.4)
    ctx.lineTo(p.x, p.y)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    // A driver here is named, or numbered when two share the screen; the rest only if they have a name.
    const words = car.name || (!own ? '' : seats.length > 1 ? `P${seats.indexOf(car.seat) + 1}` : 'YOU')
    if (words) {
      ctx.font = `${own ? 800 : 700} ${own ? 14 : 12}px Bahnschrift, system-ui, sans-serif`
      ctx.strokeStyle = 'rgba(0,0,0,0.75)'
      ctx.lineWidth = 4
      ctx.strokeText(words, p.x, p.y - half * 1.4 - 5)
      ctx.fillText(words, p.x, p.y - half * 1.4 - 5)
    }
  }

  // Where each driver here should be going in the mode; one mark where two are sent to the same place.
  const marked = new Set<string>()
  for (const seat of seats) {
    const goal = objectiveFor(state, seat)
    if (!goal || goal.what === 'car') continue
    const key = `${Math.round(goal.x)},${Math.round(goal.y)}`
    if (marked.has(key)) continue
    marked.add(key)
    const p = eye.toScreen(goal.x, goal.y, 70)
    if (!inside(p, 30)) continue
    const py = p.y - Math.abs(Math.sin(time * 4)) * 8
    ctx.font = '800 12px Bahnschrift, system-ui, sans-serif'
    ctx.fillStyle = seats.length > 1 ? paint(state, seat) : '#ffe27a'
    ctx.strokeStyle = '#000'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(p.x - 9, py - 10)
    ctx.lineTo(p.x + 9, py - 10)
    ctx.lineTo(p.x, py)
    ctx.closePath()
    ctx.fill()
    ctx.stroke()
    ctx.strokeText(GOAL_WORDS[goal.what], p.x, py - 15)
    ctx.fillText(GOAL_WORDS[goal.what], p.x, py - 15)
  }
}

function drawOverlay3d(ctx: CanvasRenderingContext2D, state: State, eye: Projector, poseOf: (seat: number) => Pose, effects: Effects, time: number, mode: ViewMode): void {
  const view = eye.view
  const me = state.cars[view.seat]
  const inside = (p: { x: number; y: number; ahead: boolean }, pad: number): boolean => p.ahead && p.x > view.x + pad && p.x < view.x + view.w - pad && p.y > view.y + pad && p.y < view.y + view.h - pad
  const metres = (x: number, y: number): number => (me ? Math.round(Math.hypot(x - me.rig.x, y - me.rig.y) / 40) : 0)

  // Where the gun points: a small sight out ahead of the bonnet.
  if (me?.alive) {
    const at = poseOf(view.seat)
    const far = eye.toScreen(at.x + Math.cos(at.heading) * 560, at.y + Math.sin(at.heading) * 560, 14)
    if (inside(far, 0)) {
      ctx.strokeStyle = mode === 'cockpit' ? 'rgba(255,255,255,0.85)' : 'rgba(255,255,255,0.5)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(far.x, far.y, 7, 0, Math.PI * 2)
      for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        ctx.moveTo(far.x + ax * 11, far.y + ay * 11)
        ctx.lineTo(far.x + ax * 17, far.y + ay * 17)
      }
      ctx.stroke()
    }
  }

  // Words floating up off things.
  ctx.textAlign = 'center'
  ctx.font = '800 20px system-ui, sans-serif'
  for (const f of effects.floats) {
    // Words are for what is near: across the arena they would only be clutter.
    const away = Math.hypot(eye.gapX(f.x - eye.x), eye.gapY(f.y - eye.y))
    if (away > 1100) continue
    const p = eye.toScreen(f.x, f.y, 44 + f.age * 46)
    if (!inside(p, -60)) continue
    ctx.font = `800 ${Math.round(Math.max(12, Math.min(22, 6400 / Math.max(1, away))))}px system-ui, sans-serif`
    ctx.globalAlpha = Math.max(0, 1 - f.age / 1.3)
    ctx.fillStyle = '#000'
    ctx.fillText(f.text, p.x + 2, p.y + 2)
    ctx.fillStyle = f.colour
    ctx.fillText(f.text, p.x, p.y)
  }
  ctx.globalAlpha = 1

  // The other cars: a name and a tick over each in sight, an arrow at the edge for each that is not.
  for (const car of state.cars) {
    if (car.seat === view.seat || !car.alive) continue
    const at = poseOf(car.seat)
    const p = eye.toScreen(at.x, at.y, 58)
    const foe = state.mode !== 'trial' && !sameSide(state, car.seat, view.seat)
    if (inside(p, 20)) {
      ctx.fillStyle = paint(state, car.seat)
      ctx.strokeStyle = 'rgba(0,0,0,0.75)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(p.x - 6, p.y - 8)
      ctx.lineTo(p.x + 6, p.y - 8)
      ctx.lineTo(p.x, p.y)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      if (car.name) {
        ctx.font = '700 13px Bahnschrift, system-ui, sans-serif'
        ctx.lineJoin = 'round'
        ctx.lineWidth = 4
        ctx.strokeText(car.name, p.x, p.y - 13)
        ctx.fillText(car.name, p.x, p.y - 13)
      }
    } else if (foe) {
      edgeArrow(ctx, eye, at.x, at.y, paint(state, car.seat), `${metres(at.x, at.y)} m`, true)
    }
  }

  // Where this car should be going in the mode.
  const goal = objectiveFor(state, view.seat)
  if (goal && goal.what !== 'car') {
    const words = GOAL_WORDS[goal.what]
    const p = eye.toScreen(goal.x, goal.y, 70)
    if (inside(p, 30)) {
      const py = p.y - Math.abs(Math.sin(time * 4)) * 8
      ctx.font = '800 12px Bahnschrift, system-ui, sans-serif'
      ctx.fillStyle = '#ffe27a'
      ctx.strokeStyle = '#000'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(p.x - 9, py - 10)
      ctx.lineTo(p.x + 9, py - 10)
      ctx.lineTo(p.x, py)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      ctx.strokeText(`${words} ${metres(goal.x, goal.y)} m`, p.x, py - 15)
      ctx.fillText(`${words} ${metres(goal.x, goal.y)} m`, p.x, py - 15)
    } else {
      edgeArrow(ctx, eye, goal.x, goal.y, '#ffe27a', `${words} ${metres(goal.x, goal.y)} m`, false)
    }
  }
}
