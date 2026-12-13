// THE SIMULATION. Everything that decides what happens in a match, and
// nothing that decides what it looks like.
//
// Two machines run this over the same inputs and must agree bit for bit,
// forever, so it keeps GameBase's three promises:
//
//   - no clock: time is `tick`, and everything counts ticks;
//   - no `Math.random`: the generator's state is `rngState`, in the state,
//     snapshotted and rewound with everything else;
//   - no `Math.sin`, `cos`, `atan2` or `hypot`: angles go through
//     `@ccllc/arcade/core`'s trig, which returns the same bits everywhere.
//
// The cars are GameBase's racing rig (`stepRacingCar`): a body on two
// friction-limited axles over the arena's ground. Everything else — guns,
// pickups, fuel, slicks, bombs, missiles, walls of rock, who killed whom —
// is this game's, and is here.
//
// What happens is reported as events (`drainEvents`), which the renderer
// turns into sound and fire. A rollback replays ticks, so nothing in here
// makes a noise itself.

import { atan2, cos, hypot, normalizeAngle, sin } from '@ccllc/arcade/core'
import {
  RACING_OIL,
  createRacingCar,
  normalizeRacingCar,
  normalizeRacingFeel,
  racingTune,
  seatRacingCar,
  stepRacingCar,
  type RacingCarState,
  type RacingFeel,
  type RacingTune,
} from '@ccllc/arcade/racing'
import { FINGERPRINT_SEED, mixFloat, mixInt, nextInt, nextRandom, type RandomState } from '@ccllc/coop/determinism'
import { PIT, TILE, buildArena, discClear, solidAt, tileAt, type ArenaDoc, type ArenaWorld } from './arena.js'
import { BRAKE, FIRE, GAS, HANDBRAKE, LEFT, RIGHT, SPECIAL, held, type Input } from './input.js'
import { normalizeRules, type Rules } from './rules.js'

export const TPS = 60
const DT = 1 / TPS
export const SEATS = 2

// -- the car ------------------------------------------------------------------

/**
 * A combat buggy, in the racing rig's own terms: every number an
 * acceleration or a speed. Sixty-eight pixels long, so a big arena is a lot
 * of room; tuned to be quick, to slide when pushed, and to turn round in a
 * chamber a few car-lengths across.
 */
export const CAR_SPEC = {
  name: 'Buggy',
  length: 68, width: 36, wheelbase: 44, balance: 0.46, mass: 1,
  power: 1500, topSpeed: 820, braking: 1900, reverse: 0.5, drive: 0,
  steer: 34, steerRate: 320, steerFade: 950,
  grip: 1500, rearGrip: 0.97, cornering: 8, handbrake: 0.42, transfer: 0.12,
  inertia: 1, drag: 0.0002, bounce: 0.3,
}

const NOSE = CAR_SPEC.length / 2 + 4
const TAIL = CAR_SPEC.length / 2 + 4

// -- what is in a match --------------------------------------------------------

export type GunMod = 'none' | 'spread' | 'reverse'
export type Special = 'none' | 'oil' | 'bomb' | 'missile' | 'nitro'
export type PickupKind = 'gas' | 'repair' | 'spread' | 'reverse' | 'oil' | 'bomb' | 'missile' | 'nitro'

export const PICKUP_KINDS: readonly PickupKind[] = ['gas', 'repair', 'spread', 'reverse', 'oil', 'bomb', 'missile', 'nitro']

export interface Car {
  seat: number
  rig: RacingCarState
  hp: number
  /** Percent of a tank. */
  fuel: number
  alive: boolean
  /** Ticks until a wrecked car comes back. */
  respawn: number
  /** Ticks a fresh car cannot be hurt. */
  shield: number
  kills: number
  deaths: number
  gunCooldown: number
  mod: GunMod
  modTicks: number
  special: Special
  charges: number
  specialCooldown: number
  nitroTicks: number
  /** Ticks before the next spin-out can take: one slick spins you once. */
  spinGuard: number
  /** Who hurt this car last, and when, for credit when it dies some other way. */
  lastHitBy: number
  lastHitTick: number
  /** The special button last tick, so a press fires once. */
  specialWas: boolean
  /** Throttle this tick, 0 or 1, for the renderer's exhaust and sound. */
  throttle: number
}

export interface Bullet {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  owner: number
}

export interface Missile {
  x: number
  y: number
  heading: number
  life: number
  owner: number
}

export interface Bomb {
  x: number
  y: number
  fuse: number
  owner: number
}

export interface Slick {
  x: number
  y: number
  life: number
  owner: number
}

export interface Pickup {
  id: number
  kind: PickupKind
  x: number
  y: number
  /** Index of the spot it sits on in its list, or -1 for open ground. */
  spot: number
  shrine: boolean
}

export type GameEvent =
  | { type: 'count'; n: number }
  | { type: 'shot'; seat: number; x: number; y: number; angle: number; mod: GunMod }
  | { type: 'hit'; seat: number; by: number; x: number; y: number; damage: number }
  | { type: 'wall'; seat: number; x: number; y: number; speed: number }
  | { type: 'crash'; x: number; y: number; speed: number }
  | { type: 'boom'; x: number; y: number; size: 'small' | 'big' | 'car' }
  | { type: 'pickup'; seat: number; kind: PickupKind; x: number; y: number }
  | { type: 'spawned'; kind: PickupKind; x: number; y: number }
  | { type: 'special'; seat: number; kind: Special; x: number; y: number }
  | { type: 'spin'; seat: number }
  | { type: 'empty'; seat: number }
  | { type: 'killed'; seat: number; by: number; cause: 'weapon' | 'pit' }
  | { type: 'respawn'; seat: number }
  | { type: 'overtime' }
  | { type: 'won'; seat: number }

export interface Dynamic extends RandomState {
  tick: number
  rngState: number
  /** Ticks of countdown left before anyone may move. */
  countdown: number
  /** Ticks left on the clock, or -1 for no limit. */
  clock: number
  overtime: boolean
  over: boolean
  /** The winner's seat, once over. */
  winner: number
  nextId: number
  gasTimer: number
  powerTimer: number
  shrineTimer: number
  cars: Car[]
  bullets: Bullet[]
  missiles: Missile[]
  bombs: Bomb[]
  slicks: Slick[]
  pickups: Pickup[]
}

/** A match: what never changes during it, and what does. */
export interface State extends Dynamic {
  world: ArenaWorld
  rules: Rules
  tune: RacingTune
  feel: RacingFeel
  events: GameEvent[]
}

export interface MatchSetupLike {
  arena: ArenaDoc | unknown
  rules: Rules | unknown
}

// -- building a match ----------------------------------------------------------

export function carTune(rules: Rules): RacingTune {
  return racingTune(normalizeRacingCar({
    ...CAR_SPEC,
    topSpeed: CAR_SPEC.topSpeed * rules.carSpeed,
    power: CAR_SPEC.power * rules.carSpeed,
    grip: CAR_SPEC.grip * rules.carGrip,
  }))
}

export function createMatch(seed: number, setup: MatchSetupLike, world?: ArenaWorld): State {
  const rules = normalizeRules(setup.rules)
  const arena = world ?? buildArena(setup.arena)
  const feel = normalizeRacingFeel({ preset: 'stadium', maxSpeed: 1800, maxYaw: 12, wallBounce: 0.35, wallFriction: 0.25, carBounce: 0.4, spinTicks: 60 })
  const state: State = {
    world: arena,
    rules,
    tune: carTune(rules),
    feel,
    events: [],
    tick: 0,
    rngState: seed | 0,
    countdown: 3 * TPS,
    clock: rules.timeLimit > 0 ? Math.round(rules.timeLimit * 60 * TPS) : -1,
    overtime: false,
    over: false,
    winner: -1,
    nextId: 1,
    gasTimer: Math.round(1.5 * TPS),
    powerTimer: Math.round(1 * TPS),
    shrineTimer: Math.round(rules.shrineEvery * TPS),
    cars: [],
    bullets: [],
    missiles: [],
    bombs: [],
    slicks: [],
    pickups: [],
  }
  for (let seat = 0; seat < SEATS; seat += 1) {
    const spawn = arena.spawns[seat % arena.spawns.length]!
    state.cars.push({
      seat,
      rig: createRacingCar(spawn.x, spawn.y, (spawn.angle * Math.PI) / 180),
      hp: rules.maxHealth,
      fuel: rules.startFuel,
      alive: true,
      respawn: 0,
      shield: 0,
      kills: 0,
      deaths: 0,
      gunCooldown: 0,
      mod: 'none',
      modTicks: 0,
      special: 'none',
      charges: 0,
      specialCooldown: 0,
      nitroTicks: 0,
      spinGuard: 0,
      lastHitBy: -1,
      lastHitTick: -10000,
      specialWas: false,
      throttle: 0,
    })
  }
  // Something to fight over from the first second.
  for (let i = 0; i < Math.min(3, arena.gas.length); i += 1) spawnGas(state)
  for (let i = 0; i < Math.min(4, arena.power.length + 2); i += 1) spawnPower(state)
  for (let i = 0; i < arena.shrines.length; i += 1) spawnShrine(state, i)
  state.events.push({ type: 'count', n: 3 })
  return state
}

// -- the step ------------------------------------------------------------------

const CONTROL = { throttle: 0, brake: 0, steer: 0, handbrake: false, pace: 1 }

export function step(state: State, inputs: readonly Input[]): void {
  state.tick += 1
  if (state.over) return

  if (state.countdown > 0) {
    state.countdown -= 1
    if (state.countdown > 0 && state.countdown % TPS === 0) state.events.push({ type: 'count', n: state.countdown / TPS })
    if (state.countdown === 0) state.events.push({ type: 'count', n: 0 })
    return
  }

  for (const car of state.cars) driveCar(state, car, inputs[car.seat] ?? 0)
  collideCars(state)
  moveBullets(state)
  moveMissiles(state)
  tickBombs(state)
  tickSlicks(state)
  collectPickups(state)
  spawnPickups(state)
  settleDeaths(state)
  runClock(state)
}

function driveCar(state: State, car: Car, input: Input): void {
  const { rules, tune, feel, world } = state
  if (!car.alive) {
    car.throttle = 0
    if (car.respawn > 0) car.respawn -= 1
    if (car.respawn === 0) respawnCar(state, car)
    return
  }
  const rig = car.rig
  if (car.shield > 0) car.shield -= 1
  if (car.gunCooldown > 0) car.gunCooldown -= 1
  if (car.specialCooldown > 0) car.specialCooldown -= 1
  if (car.spinGuard > 0) car.spinGuard -= 1
  if (rig.spinTicks > 0) rig.spinTicks -= 1
  if (car.modTicks > 0) {
    car.modTicks -= 1
    if (car.modTicks === 0) car.mod = 'none'
  }

  const forward = rig.vx * cos(rig.heading) + rig.vy * sin(rig.heading)
  const hasFuel = car.fuel > 0
  const gas = held(input, GAS)
  const brake = held(input, BRAKE)
  CONTROL.steer = (held(input, RIGHT) ? 1 : 0) - (held(input, LEFT) ? 1 : 0)
  CONTROL.throttle = gas && hasFuel ? 1 : 0
  // Out of gas, "back" still brakes a rolling car; it cannot drive it backwards.
  CONTROL.brake = brake && (hasFuel || forward > 5) ? 1 : 0
  CONTROL.handbrake = held(input, HANDBRAKE)
  CONTROL.pace = car.nitroTicks > 0 ? rules.nitroBoost : 1
  if (car.nitroTicks > 0) car.nitroTicks -= 1
  car.throttle = CONTROL.throttle

  if (hasFuel) {
    const working = CONTROL.throttle > 0 || (CONTROL.brake > 0 && forward <= 5)
    car.fuel -= (rules.idleBurn + (working ? rules.throttleBurn : 0)) / TPS
    if (car.fuel <= 0) {
      car.fuel = 0
      state.events.push({ type: 'empty', seat: car.seat })
    }
  }

  const substeps = feel.substeps
  const h = DT / substeps
  let wall = 0
  for (let k = 0; k < substeps; k += 1) {
    const report = stepRacingCar(rig, tune, world.track, feel, CONTROL, h)
    if (report.wall > wall) wall = report.wall
    const hit = collideSolids(rig, tune, world, feel)
    if (hit > wall) wall = hit
  }
  if (wall > 260) state.events.push({ type: 'wall', seat: car.seat, x: rig.x, y: rig.y, speed: wall })

  // Oil, the spilled kind and the dropped kind, spins a car that meets it at speed.
  const speed = hypot(rig.vx, rig.vy)
  if (car.spinGuard === 0 && speed > 220) {
    let oiled = false
    for (let wheel = 0; wheel < 4 && !oiled; wheel += 1) if (rig.ground[wheel] === RACING_OIL) oiled = true
    for (const slick of state.slicks) {
      if (oiled) break
      if (slick.owner === car.seat && slick.life > (rules.oilSeconds - 1) * TPS) continue
      const dx = rig.x - slick.x
      const dy = rig.y - slick.y
      if (dx * dx + dy * dy < SLICK_RADIUS * SLICK_RADIUS) oiled = true
    }
    if (oiled) {
      rig.spinTicks = feel.spinTicks
      rig.spinDir = rig.w >= 0 ? 1 : -1
      car.spinGuard = feel.spinTicks + TPS
      state.events.push({ type: 'spin', seat: car.seat })
    }
  }

  // A pit swallows a car whose middle goes over it.
  const under = tileAt(world, rig.x, rig.y)
  if (under >= 0 && world.cells[under] === PIT) {
    wreck(state, car, 'pit')
    return
  }

  if (held(input, FIRE) && car.gunCooldown === 0) fireGun(state, car)
  const special = held(input, SPECIAL)
  if (special && !car.specialWas) useSpecial(state, car)
  car.specialWas = special
}

// -- walls of rock ---------------------------------------------------------------

const PUSH = { nx: 0, ny: 0 }

/**
 * Push both of a car's discs out of every solid tile they overlap, with an
 * impulse at the contact point, so a car that clips a rock with its rear
 * quarter is turned by it. The same response the racing rig gives its own
 * walls, against squares.
 */
function collideSolids(rig: RacingCarState, tune: RacingTune, world: ArenaWorld, feel: RacingFeel): number {
  let hardest = 0
  const radius = tune.radius
  for (let disc = 0; disc < 2; disc += 1) {
    for (let pass = 0; pass < 2; pass += 1) {
      const along = disc === 0 ? tune.reach : -tune.reach
      const cx = rig.x + cos(rig.heading) * along
      const cy = rig.y + sin(rig.heading) * along
      const c0 = Math.floor((cx - radius) / TILE)
      const c1 = Math.floor((cx + radius) / TILE)
      const r0 = Math.floor((cy - radius) / TILE)
      const r1 = Math.floor((cy + radius) / TILE)
      let best = 0
      let px = 0
      let py = 0
      for (let row = r0; row <= r1; row += 1) {
        for (let col = c0; col <= c1; col += 1) {
          if (col < 0 || row < 0 || col >= world.cols || row >= world.rows) continue
          if (world.solid[row * world.cols + col] !== 1) continue
          const x0 = col * TILE
          const y0 = row * TILE
          const qx = cx < x0 ? x0 : cx > x0 + TILE ? x0 + TILE : cx
          const qy = cy < y0 ? y0 : cy > y0 + TILE ? y0 + TILE : cy
          const dx = cx - qx
          const dy = cy - qy
          const d2 = dx * dx + dy * dy
          let depth: number
          if (d2 > 1e-9) {
            if (d2 >= radius * radius) continue
            const d = Math.sqrt(d2)
            depth = radius - d
            if (depth <= best) continue
            PUSH.nx = dx / d
            PUSH.ny = dy / d
          } else {
            // The disc's centre is inside the tile: out by the nearest face.
            const left = cx - x0
            const right = x0 + TILE - cx
            const top = cy - y0
            const bottom = y0 + TILE - cy
            const least = Math.min(left, right, top, bottom)
            depth = least + radius
            if (depth <= best) continue
            PUSH.nx = least === left ? -1 : least === right ? 1 : 0
            PUSH.ny = least === top ? -1 : least === bottom ? 1 : 0
            if (PUSH.nx !== 0) PUSH.ny = 0
          }
          best = depth
          px = qx
          py = qy
        }
      }
      if (best <= 0) break
      const hit = resolveFixed(rig, tune, px, py, PUSH.nx, PUSH.ny, best, feel.wallBounce, feel.wallFriction)
      if (hit > hardest) hardest = hit
    }
  }
  return hardest
}

/** A normal impulse with bounce, Coulomb friction along the face, and a push out. */
function resolveFixed(car: RacingCarState, tune: RacingTune, px: number, py: number, nx: number, ny: number, depth: number, bounce: number, friction: number): number {
  const invMass = 1 / tune.mass
  const invInertia = 1 / tune.inertia
  const rx = px - car.x
  const ry = py - car.y
  const vn = (car.vx - car.w * ry) * nx + (car.vy + car.w * rx) * ny
  let closing = 0
  if (vn < 0) {
    closing = -vn
    const rn = rx * ny - ry * nx
    const normal = (-(1 + bounce) * vn) / (invMass + rn * rn * invInertia)
    car.vx += normal * nx * invMass
    car.vy += normal * ny * invMass
    car.w += rn * normal * invInertia
    const tx = -ny
    const ty = nx
    const vt = (car.vx - car.w * ry) * tx + (car.vy + car.w * rx) * ty
    const rt = rx * ty - ry * tx
    const limit = friction * normal
    let tangent = -vt / (invMass + rt * rt * invInertia)
    if (tangent > limit) tangent = limit
    if (tangent < -limit) tangent = -limit
    car.vx += tangent * tx * invMass
    car.vy += tangent * ty * invMass
    car.w += rt * tangent * invInertia
  }
  car.x += nx * depth
  car.y += ny * depth
  return closing
}

// -- cars against each other -------------------------------------------------------

function collideCars(state: State): void {
  const [a, b] = state.cars
  if (!a || !b || !a.alive || !b.alive) return
  const { tune, feel, rules } = state
  const radius = tune.radius
  let hardest = 0
  let hx = 0
  let hy = 0
  for (let i = 0; i < 2; i += 1) {
    for (let j = 0; j < 2; j += 1) {
      const ra = i === 0 ? tune.reach : -tune.reach
      const rb = j === 0 ? tune.reach : -tune.reach
      const ax = a.rig.x + cos(a.rig.heading) * ra
      const ay = a.rig.y + sin(a.rig.heading) * ra
      const bx = b.rig.x + cos(b.rig.heading) * rb
      const by = b.rig.y + sin(b.rig.heading) * rb
      const dx = ax - bx
      const dy = ay - by
      const d2 = dx * dx + dy * dy
      if (d2 >= 4 * radius * radius || d2 < 1e-9) continue
      const d = Math.sqrt(d2)
      const nx = dx / d
      const ny = dy / d
      const depth = 2 * radius - d
      const px = (ax + bx) / 2
      const py = (ay + by) / 2
      const closing = resolvePair(a.rig, b.rig, tune, px, py, nx, ny, depth, feel.carBounce)
      if (closing > hardest) {
        hardest = closing
        hx = px
        hy = py
      }
    }
  }
  if (hardest > 200) state.events.push({ type: 'crash', x: hx, y: hy, speed: hardest })
  if (hardest > 320 && rules.ramDamage > 0) {
    const damage = (hardest - 320) * 0.05 * rules.ramDamage
    // The faster car does the ramming and takes less of it.
    const aFast = hypot(a.rig.vx, a.rig.vy) >= hypot(b.rig.vx, b.rig.vy)
    hurt(state, aFast ? b : a, damage, aFast ? a.seat : b.seat, hx, hy)
    hurt(state, aFast ? a : b, damage * 0.4, aFast ? b.seat : a.seat, hx, hy)
  }
}

function resolvePair(a: RacingCarState, b: RacingCarState, tune: RacingTune, px: number, py: number, nx: number, ny: number, depth: number, bounce: number): number {
  const invMass = 1 / tune.mass
  const invInertia = 1 / tune.inertia
  const arx = px - a.x
  const ary = py - a.y
  const brx = px - b.x
  const bry = py - b.y
  const avx = a.vx - a.w * ary
  const avy = a.vy + a.w * arx
  const bvx = b.vx - b.w * bry
  const bvy = b.vy + b.w * brx
  const vn = (avx - bvx) * nx + (avy - bvy) * ny
  let closing = 0
  if (vn < 0) {
    closing = -vn
    const arn = arx * ny - ary * nx
    const brn = brx * ny - bry * nx
    const impulse = (-(1 + bounce) * vn) / (2 * invMass + (arn * arn + brn * brn) * invInertia)
    a.vx += impulse * nx * invMass
    a.vy += impulse * ny * invMass
    a.w += arn * impulse * invInertia
    b.vx -= impulse * nx * invMass
    b.vy -= impulse * ny * invMass
    b.w -= brn * impulse * invInertia
  }
  a.x += (nx * depth) / 2
  a.y += (ny * depth) / 2
  b.x -= (nx * depth) / 2
  b.y -= (ny * depth) / 2
  return closing
}

// -- weapons ------------------------------------------------------------------------

const SPREAD = [-0.26, -0.13, 0, 0.13, 0.26]
const BULLET_LIFE = Math.round(0.85 * TPS)
const SLICK_RADIUS = 52
const BOMB_FUSE = 4 * TPS
const BOMB_ARM = Math.round(0.6 * TPS)
const BOMB_TRIGGER = 90
const MISSILE_SPEED = 1000
const MISSILE_TURN = 3.2
const MISSILE_LIFE = Math.round(3.2 * TPS)

function addBullet(state: State, car: Car, angle: number, back: boolean): void {
  const rig = car.rig
  const c = cos(angle)
  const s = sin(angle)
  const out = back ? TAIL : NOSE
  state.bullets.push({
    x: rig.x + c * out,
    y: rig.y + s * out,
    vx: c * state.rules.gunSpeed + rig.vx,
    vy: s * state.rules.gunSpeed + rig.vy,
    life: BULLET_LIFE,
    owner: car.seat,
  })
}

function fireGun(state: State, car: Car): void {
  const heading = car.rig.heading
  car.gunCooldown = Math.round(state.rules.gunCooldown)
  if (car.mod === 'spread') {
    for (const offset of SPREAD) addBullet(state, car, heading + offset, false)
  } else {
    addBullet(state, car, heading, false)
    if (car.mod === 'reverse') addBullet(state, car, heading + Math.PI, true)
  }
  state.events.push({ type: 'shot', seat: car.seat, x: car.rig.x, y: car.rig.y, angle: heading, mod: car.mod })
}

function useSpecial(state: State, car: Car): void {
  if (car.special === 'none' || car.charges <= 0 || car.specialCooldown > 0) return
  const rig = car.rig
  const c = cos(rig.heading)
  const s = sin(rig.heading)
  const kind = car.special
  if (kind === 'oil') {
    state.slicks.push({ x: rig.x - c * (TAIL + 30), y: rig.y - s * (TAIL + 30), life: Math.round(state.rules.oilSeconds * TPS), owner: car.seat })
    car.specialCooldown = Math.round(0.4 * TPS)
  } else if (kind === 'bomb') {
    state.bombs.push({ x: rig.x - c * (TAIL + 16), y: rig.y - s * (TAIL + 16), fuse: BOMB_FUSE, owner: car.seat })
    car.specialCooldown = Math.round(0.5 * TPS)
  } else if (kind === 'missile') {
    state.missiles.push({ x: rig.x + c * (NOSE + 10), y: rig.y + s * (NOSE + 10), heading: rig.heading, life: MISSILE_LIFE, owner: car.seat })
    car.specialCooldown = Math.round(0.6 * TPS)
  } else if (kind === 'nitro') {
    car.nitroTicks = Math.round(state.rules.nitroSeconds * TPS)
    car.specialCooldown = car.nitroTicks
  }
  state.events.push({ type: 'special', seat: car.seat, kind, x: rig.x, y: rig.y })
  car.charges -= 1
  if (car.charges <= 0) {
    car.special = 'none'
    car.charges = 0
  }
}

/** Whether a point is inside a car's capsule, grown by `pad`. */
function inCar(state: State, car: Car, x: number, y: number, pad: number): boolean {
  const { tune } = state
  const rig = car.rig
  const c = cos(rig.heading)
  const s = sin(rig.heading)
  const dx = x - rig.x
  const dy = y - rig.y
  let along = dx * c + dy * s
  if (along > tune.reach) along = tune.reach
  if (along < -tune.reach) along = -tune.reach
  const ex = dx - c * along
  const ey = dy - s * along
  const r = tune.radius + pad
  return ex * ex + ey * ey <= r * r
}

function moveBullets(state: State): void {
  const { world } = state
  const list = state.bullets
  let kept = 0
  outer: for (let i = 0; i < list.length; i += 1) {
    const bullet = list[i]!
    // Two halves a tick, so a fast bullet cannot step over a rock's corner or a car.
    for (let half = 0; half < 2; half += 1) {
      bullet.x += (bullet.vx * DT) / 2
      bullet.y += (bullet.vy * DT) / 2
      if (solidAt(world, bullet.x, bullet.y)) {
        state.events.push({ type: 'hit', seat: -1, by: bullet.owner, x: bullet.x, y: bullet.y, damage: 0 })
        continue outer
      }
      for (const car of state.cars) {
        if (!car.alive || car.seat === bullet.owner) continue
        if (inCar(state, car, bullet.x, bullet.y, 3)) {
          hurt(state, car, state.rules.gunDamage, bullet.owner, bullet.x, bullet.y)
          // A little shove along the bullet's way.
          car.rig.vx += bullet.vx * 0.012
          car.rig.vy += bullet.vy * 0.012
          continue outer
        }
      }
    }
    bullet.life -= 1
    if (bullet.life <= 0) continue
    list[kept] = bullet
    kept += 1
  }
  list.length = kept
}

function moveMissiles(state: State): void {
  const list = state.missiles
  let kept = 0
  for (let i = 0; i < list.length; i += 1) {
    const missile = list[i]!
    const target = state.cars.find((car) => car.seat !== missile.owner && car.alive)
    if (target && missile.life < MISSILE_LIFE - 8) {
      const want = atan2(target.rig.y - missile.y, target.rig.x - missile.x)
      const turn = normalizeAngle(want - missile.heading)
      const most = MISSILE_TURN * DT
      missile.heading = normalizeAngle(missile.heading + (turn > most ? most : turn < -most ? -most : turn))
    }
    missile.x += cos(missile.heading) * MISSILE_SPEED * DT
    missile.y += sin(missile.heading) * MISSILE_SPEED * DT
    missile.life -= 1
    let burst = missile.life <= 0 || solidAt(state.world, missile.x, missile.y)
    for (const car of state.cars) if (!burst && car.alive && car.seat !== missile.owner && inCar(state, car, missile.x, missile.y, 6)) burst = true
    if (burst) {
      explode(state, missile.x, missile.y, 110, state.rules.missileDamage, missile.owner, 'small')
      continue
    }
    list[kept] = missile
    kept += 1
  }
  list.length = kept
}

function tickBombs(state: State): void {
  const list = state.bombs
  let kept = 0
  for (let i = 0; i < list.length; i += 1) {
    const bomb = list[i]!
    bomb.fuse -= 1
    let go = bomb.fuse <= 0
    if (!go && BOMB_FUSE - bomb.fuse > BOMB_ARM) {
      for (const car of state.cars) {
        if (!car.alive || car.seat === bomb.owner) continue
        const dx = car.rig.x - bomb.x
        const dy = car.rig.y - bomb.y
        if (dx * dx + dy * dy < BOMB_TRIGGER * BOMB_TRIGGER) go = true
      }
    }
    if (go) {
      explode(state, bomb.x, bomb.y, state.rules.bombRadius, state.rules.bombDamage, bomb.owner, 'big')
      continue
    }
    list[kept] = bomb
    kept += 1
  }
  list.length = kept
}

function tickSlicks(state: State): void {
  const list = state.slicks
  let kept = 0
  for (let i = 0; i < list.length; i += 1) {
    const slick = list[i]!
    slick.life -= 1
    if (slick.life <= 0) continue
    list[kept] = slick
    kept += 1
  }
  list.length = kept
}

/** Damage falling off to nothing at the edge, and a shove outwards. Hurts its owner too, at half. */
function explode(state: State, x: number, y: number, radius: number, damage: number, owner: number, size: 'small' | 'big'): void {
  state.events.push({ type: 'boom', x, y, size })
  for (const car of state.cars) {
    if (!car.alive) continue
    const dx = car.rig.x - x
    const dy = car.rig.y - y
    const d = hypot(dx, dy)
    const reach = radius + state.tune.radius
    if (d >= reach) continue
    const share = 1 - d / reach
    hurt(state, car, damage * share * (car.seat === owner ? 0.5 : 1), owner, car.rig.x, car.rig.y)
    const push = 700 * share
    const nx = d > 1e-6 ? dx / d : 1
    const ny = d > 1e-6 ? dy / d : 0
    car.rig.vx += nx * push
    car.rig.vy += ny * push
    car.rig.w += (car.seat % 2 === 0 ? 1 : -1) * 6 * share
  }
}

function hurt(state: State, car: Car, damage: number, by: number, x: number, y: number): void {
  if (!car.alive || car.shield > 0 || damage <= 0) return
  car.hp -= damage
  if (by >= 0 && by !== car.seat) {
    car.lastHitBy = by
    car.lastHitTick = state.tick
  }
  state.events.push({ type: 'hit', seat: car.seat, by, x, y, damage })
}

// -- pickups --------------------------------------------------------------------------

const PICKUP_REACH = 54

const POWER_TABLE: ReadonlyArray<[PickupKind, number]> = [
  ['spread', 18], ['reverse', 13], ['oil', 15], ['bomb', 13], ['missile', 11], ['nitro', 16], ['repair', 14],
]
const SHRINE_TABLE: ReadonlyArray<[PickupKind, number]> = [
  ['missile', 30], ['bomb', 24], ['spread', 16], ['nitro', 14], ['repair', 16],
]

function pickFrom(state: State, table: ReadonlyArray<[PickupKind, number]>): PickupKind {
  let total = 0
  for (const [, weight] of table) total += weight
  let roll = nextInt(state, total)
  for (const [kind, weight] of table) {
    if (roll < weight) return kind
    roll -= weight
  }
  return table[0]![0]
}

function occupied(state: State, x: number, y: number): boolean {
  for (const pickup of state.pickups) {
    const dx = pickup.x - x
    const dy = pickup.y - y
    if (dx * dx + dy * dy < 80 * 80) return true
  }
  return false
}

/** A free spot from a list, or a random patch of open ground when `wild`. */
function placeFor(state: State, spots: readonly { x: number; y: number }[], wild: boolean): { x: number; y: number; spot: number } | null {
  const { world } = state
  if (!wild && spots.length > 0) {
    const first = nextInt(state, spots.length)
    for (let k = 0; k < spots.length; k += 1) {
      const index = (first + k) % spots.length
      const spot = spots[index]!
      if (!occupied(state, spot.x, spot.y) && discClear(world, spot.x, spot.y, 18)) return { x: spot.x, y: spot.y, spot: index }
    }
  }
  for (let tries = 0; tries < 12; tries += 1) {
    const x = TILE * 2 + nextRandom(state) * (world.width - TILE * 4)
    const y = TILE * 2 + nextRandom(state) * (world.height - TILE * 4)
    const rx = Math.round(x)
    const ry = Math.round(y)
    if (discClear(world, rx, ry, 30) && !occupied(state, rx, ry)) return { x: rx, y: ry, spot: -1 }
  }
  return null
}

function addPickup(state: State, kind: PickupKind, x: number, y: number, spot: number, shrine: boolean): void {
  state.pickups.push({ id: state.nextId, kind, x, y, spot, shrine })
  state.nextId += 1
  state.events.push({ type: 'spawned', kind, x, y })
}

function spawnGas(state: State): void {
  const place = placeFor(state, state.world.gas, nextInt(state, 10) < 3)
  if (place) addPickup(state, 'gas', place.x, place.y, place.spot, false)
}

function spawnPower(state: State): void {
  const place = placeFor(state, state.world.power, nextInt(state, 10) < 3)
  if (place) addPickup(state, pickFrom(state, POWER_TABLE), place.x, place.y, place.spot, false)
}

function spawnShrine(state: State, index: number): void {
  const shrine = state.world.shrines[index]
  if (!shrine) return
  if (state.pickups.some((pickup) => pickup.shrine && pickup.spot === index)) return
  addPickup(state, pickFrom(state, SHRINE_TABLE), shrine.x, shrine.y, index, true)
}

function spawnPickups(state: State): void {
  const { rules } = state
  let gas = 0
  let power = 0
  for (const pickup of state.pickups) {
    if (pickup.shrine) continue
    if (pickup.kind === 'gas') gas += 1
    else power += 1
  }
  state.gasTimer -= 1
  if (state.gasTimer <= 0) {
    state.gasTimer = Math.round(rules.gasEvery * TPS)
    if (gas < rules.maxGas) spawnGas(state)
  }
  state.powerTimer -= 1
  if (state.powerTimer <= 0) {
    state.powerTimer = Math.round(rules.powerupEvery * TPS)
    if (power < rules.maxPowerups) spawnPower(state)
  }
  state.shrineTimer -= 1
  if (state.shrineTimer <= 0) {
    state.shrineTimer = Math.round(rules.shrineEvery * TPS)
    for (let i = 0; i < state.world.shrines.length; i += 1) spawnShrine(state, i)
  }
}

function collectPickups(state: State): void {
  const { rules } = state
  const list = state.pickups
  let kept = 0
  for (let i = 0; i < list.length; i += 1) {
    const pickup = list[i]!
    let taker: Car | null = null
    for (const car of state.cars) {
      if (!car.alive) continue
      if (inCar(state, car, pickup.x, pickup.y, PICKUP_REACH - state.tune.radius)) {
        taker = car
        break
      }
    }
    if (!taker || !grant(state, taker, pickup.kind, rules)) {
      list[kept] = pickup
      kept += 1
      continue
    }
    state.events.push({ type: 'pickup', seat: taker.seat, kind: pickup.kind, x: pickup.x, y: pickup.y })
  }
  list.length = kept
}

/** Give a pickup to a car. False when the car has no use for it, so it stays for the other one. */
function grant(state: State, car: Car, kind: PickupKind, rules: Rules): boolean {
  switch (kind) {
    case 'gas':
      if (car.fuel >= 100) return false
      car.fuel = Math.min(100, car.fuel + rules.canFuel)
      return true
    case 'repair':
      if (car.hp >= rules.maxHealth) return false
      car.hp = Math.min(rules.maxHealth, car.hp + rules.repairAmount)
      return true
    case 'spread':
    case 'reverse':
      car.mod = kind
      car.modTicks = Math.round(rules.modSeconds * TPS)
      return true
    default: {
      const charges = kind === 'oil' ? rules.oilCharges : kind === 'bomb' ? rules.bombCharges : kind === 'missile' ? rules.missileCharges : rules.nitroCharges
      // The same again tops up; something new replaces what is held.
      car.charges = car.special === kind ? Math.min(car.charges + charges, charges * 2) : charges
      car.special = kind
      return true
    }
  }
}

// -- death, respawn and the end ---------------------------------------------------------

function wreck(state: State, car: Car, cause: 'weapon' | 'pit'): void {
  car.alive = false
  car.hp = 0
  car.deaths += 1
  car.respawn = Math.round(state.rules.respawnSeconds * TPS)
  car.rig.vx = 0
  car.rig.vy = 0
  car.rig.w = 0
  // Credit goes to whoever hurt it last, if that was lately.
  const by = car.lastHitBy >= 0 && state.tick - car.lastHitTick < 6 * TPS ? car.lastHitBy : -1
  const killer = by >= 0 ? state.cars[by] : undefined
  if (killer) killer.kills += 1
  state.events.push({ type: 'boom', x: car.rig.x, y: car.rig.y, size: 'car' })
  state.events.push({ type: 'killed', seat: car.seat, by, cause })
  car.lastHitBy = -1
  if (killer) checkWin(state)
}

function settleDeaths(state: State): void {
  for (const car of state.cars) if (car.alive && car.hp <= 0) wreck(state, car, 'weapon')
}

function respawnCar(state: State, car: Car): void {
  const { world, rules } = state
  const other = state.cars.find((c) => c.seat !== car.seat)
  // The starting spot farthest from the other car.
  let best = world.spawns[car.seat % world.spawns.length]!
  let bestDistance = -1
  for (const spawn of world.spawns) {
    const d = other && other.alive ? hypot(spawn.x - other.rig.x, spawn.y - other.rig.y) : 0
    if (d > bestDistance) {
      bestDistance = d
      best = spawn
    }
  }
  seatRacingCar(car.rig, best.x, best.y, (best.angle * Math.PI) / 180)
  car.alive = true
  car.hp = rules.maxHealth
  car.fuel = Math.max(car.fuel, rules.respawnFuel)
  car.shield = 2 * TPS
  car.mod = 'none'
  car.modTicks = 0
  car.special = 'none'
  car.charges = 0
  car.nitroTicks = 0
  car.gunCooldown = 0
  car.spinGuard = 0
  state.events.push({ type: 'respawn', seat: car.seat })
}

function leader(state: State): number {
  const [a, b] = state.cars
  if (!a || !b || a.kills === b.kills) return -1
  return a.kills > b.kills ? a.seat : b.seat
}

function checkWin(state: State): void {
  if (state.over) return
  for (const car of state.cars) {
    if (car.kills >= state.rules.killsToWin) return finish(state, car.seat)
  }
  if (state.overtime) {
    const ahead = leader(state)
    if (ahead >= 0) finish(state, ahead)
  }
}

function finish(state: State, seat: number): void {
  state.over = true
  state.winner = seat
  state.events.push({ type: 'won', seat })
}

function runClock(state: State): void {
  if (state.clock < 0 || state.over) return
  if (state.clock > 0) state.clock -= 1
  if (state.clock === 0 && !state.overtime) {
    const ahead = leader(state)
    if (ahead >= 0) finish(state, ahead)
    else {
      state.overtime = true
      state.events.push({ type: 'overtime' })
    }
  }
}

// -- the session's hooks ------------------------------------------------------------------

export function isFinished(state: State): boolean {
  return state.over
}

export function drainEvents(state: State): GameEvent[] {
  if (state.events.length === 0) return NO_EVENTS
  const out = state.events
  state.events = []
  return out
}
const NO_EVENTS: GameEvent[] = []

export type Snap = Dynamic

/**
 * Everything that changes, deep-copied. The arena, the rules and the car's
 * tune never change during a match and stay shared. `structuredClone` copies
 * every field there is, so a field added to a car later cannot be forgotten
 * here — the one bug a hand-written snapshot reliably grows.
 */
export function snapshot(state: State): Snap {
  return structuredClone({
    tick: state.tick,
    rngState: state.rngState,
    countdown: state.countdown,
    clock: state.clock,
    overtime: state.overtime,
    over: state.over,
    winner: state.winner,
    nextId: state.nextId,
    gasTimer: state.gasTimer,
    powerTimer: state.powerTimer,
    shrineTimer: state.shrineTimer,
    cars: state.cars,
    bullets: state.bullets,
    missiles: state.missiles,
    bombs: state.bombs,
    slicks: state.slicks,
    pickups: state.pickups,
  })
}

export function restore(state: State, snap: Snap): void {
  const copy = structuredClone(snap)
  Object.assign(state, copy)
  state.events = []
}

/**
 * The desync alarm. Floats are rounded by `mixFloat` before mixing, so two
 * machines that agree are never told otherwise by a last-bit difference.
 */
export function fingerprint(state: State): number {
  let h = FINGERPRINT_SEED
  h = mixInt(h, state.tick)
  h = mixInt(h, state.rngState)
  h = mixInt(h, state.bullets.length)
  h = mixInt(h, state.missiles.length)
  h = mixInt(h, state.bombs.length)
  h = mixInt(h, state.slicks.length)
  h = mixInt(h, state.pickups.length)
  h = mixInt(h, state.nextId)
  for (const car of state.cars) {
    h = mixFloat(h, car.rig.x)
    h = mixFloat(h, car.rig.y)
    h = mixFloat(h, car.rig.heading)
    h = mixFloat(h, car.hp)
    h = mixFloat(h, car.fuel)
    h = mixInt(h, car.kills)
    h = mixInt(h, car.alive ? 1 : 0)
    h = mixInt(h, car.charges)
  }
  return h >>> 0
}

/** Where a car is, for anyone who needs to aim at one: the renderer, the computer. */
export function carPose(car: Car): { x: number; y: number; heading: number } {
  return { x: car.rig.x, y: car.rig.y, heading: car.rig.heading }
}
