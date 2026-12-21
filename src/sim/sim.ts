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
// is this game's, and is here, and so is each way to win (`modes.ts` names
// them): tokens to collect, crates on tow lines, flags, and control pads.
//
// The rig also flies: a ramp (a patch of the track, see arena.ts) turns
// speed into lift, and `rig.z` is how high a car is. What this game adds is
// what height means here: a car high enough passes over rock, one that
// comes down on rock skids across the top of it, and nothing on the ground
// touches a car in the air.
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
import { GATE_RADIUS, PIT, TILE, WALL_CLEAR, WALL_TOP, ZIPPER_RADIUS, buildArena, discClear, gapX, gapY, onArena, solidAt, spotAim, tileAt, wrapX, wrapY, type ArenaDoc, type ArenaWorld, type Spot } from './arena.js'
import { BRAKE, FIRE, GAS, HANDBRAKE, LEFT, RIGHT, SPECIAL, NAME_LENGTH, held, nameCodeOf, nameCodeOk, type Input } from './input.js'
import { CAR_MODELS, GUN_STYLES, PAINT_COUNT, armourFactor, gunFactor, handlingFactor, modelOf, normalizeModel, normalizePaint, speedFactor, tankFactor, type CarModel } from './cars.js'
import { modeInfo, normalizeMode, type GameMode } from './modes.js'
import { normalizeRules, type Rules } from './rules.js'

export const TPS = 60
const DT = 1 / TPS
/** Players online: one machine each. A match played on one machine can add computer cars, up to MAX_CARS. */
export const SEATS = 2
export const MIN_CARS = 2
export const MAX_CARS = 6
/** The countdown before anyone may move, in ticks: a time trial's clock starts when it ends. */
export const START_TICKS = 3 * TPS

/** A car this high is over everything on the ground: bullets, pickups, crates, barrels, and a car still on it. */
export const AIR_OVER = 22
/**
 * The share of the rig's own lift a ramp here gives, and the most lift any
 * launch has. The rig turns half a car's speed along the ramp into lift;
 * with this, and the gravity in `createMatch`, a wall a few tiles past a
 * ramp is cleared from about 580 px/s, and no flight lasts a second.
 */
const RAMP_LIFT = 1.4
const LIFT_MAX = 600
/** A car skidding over the top of a wall never goes slower than this, so none is left up there. */
const TOP_CRAWL = 110
/** What a zipper does to the engine while its kick lasts, and for how long. */
const ZIP_PACE = 1.3
const ZIP_TICKS = Math.round(1.3 * TPS)
/** Ticks before the same car can be thrown again: one pad, one kick. */
const ZIP_GUARD = Math.round(0.4 * TPS)
/** What meeting a zipper off the gas is worth, on the kick and on how long it lasts. */
export const ZIP_COAST = 1.6

/**
 * The modes played as two sides. With more than two cars the even seats
 * drive for red and the odd for blue; in every other mode it is every car
 * for itself.
 */
const TEAM_MODES: readonly GameMode[] = ['haul', 'flag', 'bases']
export const teamPlay = (mode: GameMode): boolean => TEAM_MODES.includes(mode)

/**
 * The side a seat drives for, which is also its colour: red (0) or blue (1)
 * in a team mode, its own seat in a free-for-all. With two cars the two
 * readings agree, so a two-car match plays exactly as it always has.
 */
export function teamOf(state: { mode: GameMode }, seat: number): number {
  return teamPlay(state.mode) ? seat % 2 : seat
}

/** Whether two seats drive for the same side: a car's own shots, blasts and rams pass its teammates by. */
export function sameSide(state: { mode: GameMode }, a: number, b: number): boolean {
  return teamOf(state, a) === teamOf(state, b)
}

/** How many sides there are: two in a team mode, one per car otherwise. */
export function sideCount(state: State): number {
  return teamPlay(state.mode) ? 2 : state.cars.length
}

/** A side's score: its cars' scores added up. */
export function sideScore(state: State, side: number): number {
  let total = 0
  for (const car of state.cars) if (teamOf(state, car.seat) === side) total += scoreOf(state, car)
  return total
}

/** The nearest car on another side, living ones only unless `any`. */
export function nearestFoe(state: State, seat: number, any = false): Car | undefined {
  const me = state.cars[seat]
  if (!me) return undefined
  let best: Car | undefined
  let bestD = Infinity
  for (const car of state.cars) {
    if (sameSide(state, car.seat, seat) || (!any && !car.alive)) continue
    const dx = gapX(state.world, car.rig.x - me.rig.x)
    const dy = gapY(state.world, car.rig.y - me.rig.y)
    const d = dx * dx + dy * dy
    if (d < bestD) {
      bestD = d
      best = car
    }
  }
  return best
}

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

export type GunMod = 'none' | 'spread' | 'reverse' | 'flame'
export type Special = 'none' | 'oil' | 'bomb' | 'missile' | 'nitro' | 'mine' | 'emp'
export type PickupKind = 'gas' | 'repair' | 'spread' | 'reverse' | 'oil' | 'bomb' | 'missile' | 'nitro' | 'flame' | 'mine' | 'emp' | 'shield' | 'token'

export const PICKUP_KINDS: readonly PickupKind[] = ['gas', 'repair', 'spread', 'reverse', 'flame', 'oil', 'bomb', 'mine', 'missile', 'nitro', 'emp', 'shield', 'token']

export interface Car {
  seat: number
  /** Which of CAR_MODELS it is. Online, each driver's choice is spelled in during the countdown, after the name. */
  model: number
  /** Its paint job: 0 for its side's colour, else one of the schemes (PAINT_COUNT). Spelled in online, the tick after the model. */
  paint: number
  /** The driver's name, spelled in during the countdown (see input.ts); empty when nobody sent one. */
  name: string
  rig: RacingCarState
  hp: number
  /** Percent of a tank. */
  fuel: number
  /** Ticks of driving left on fumes once the tank is empty (idling burns them at a quarter). */
  fumes: number
  alive: boolean
  /** Ticks until a wrecked car comes back. */
  respawn: number
  /** Ticks this car cannot be hurt: fresh from a respawn, or a shield picked up. */
  shield: number
  /** Ticks left alight from a flamethrower, and whose flame it was. */
  burning: number
  burnBy: number
  /** Ticks the engine stays dead from an EMP. */
  stalled: number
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
  /** Ticks into the drift this car is in, or 0 when it is not drifting. See `driftPower`. */
  drift: number
  /** Ticks the drift outlasts the slide, so a wobble does not end it. */
  driftGrace: number
  /** This drift has hit someone already: one drift, one hit. */
  driftSpent: boolean
  /** How fast the car was going, px/s, as it went into the drift: what a drift hit is worth. */
  driftSpeed: number
  /** Who hurt this car last, and when, for credit when it dies some other way. */
  lastHitBy: number
  lastHitTick: number
  /** The special button last tick, so a press fires once. */
  specialWas: boolean
  /** Throttle this tick, 0 or 1, for the renderer's exhaust and sound. */
  throttle: number
  /** The mode's score: tokens held, crates delivered, flags captured, points. */
  score: number
  /** Ticks of pad-holding not yet a whole point (bases). */
  scoreTicks: number
  /** Crates on this car's tow line (haul). */
  towing: number
  /** Damage taken since this car took the flag it carries (flag). */
  carryDamage: number
  /** Ticks left of a zipper's kick, and ticks before the next one can take. */
  zipTicks: number
  zipGuard: number
  /** Gates passed (trial): the next to drive through is `state.trial.gates[gate]`. */
  gate: number
  /** The tick this car finished its trial, or -1 while it is still driving. */
  finish: number
}

/** A crate (haul): loose on the ground, or on a car's tow line, `link` places along it. */
export interface Crate {
  id: number
  x: number
  y: number
  vx: number
  vy: number
  /** The seat towing it, or -1 when loose. */
  carrier: number
  /** 0 is hitched to the car, 1 to that crate, and so on. */
  link: number
  /** Damage its line takes before it is cut. */
  hold: number
  /** The seat that just lost it, which cannot hitch it again for a moment. */
  guardSeat: number
  guardTicks: number
  /** The one seat it is there for (trial), or -1 for anyone. */
  lane: number
}

/** One side's flag (flag): at its base, carried by the other car, or dropped. */
export interface Flag {
  /** Whose flag it is. */
  seat: number
  x: number
  y: number
  carrier: number
  home: boolean
  /** Ticks until a dropped flag goes home by itself. */
  returnTicks: number
  guardSeat: number
  guardTicks: number
}

/** A control pad (bases). */
export interface Pad {
  x: number
  y: number
  /** Who holds it, or -1 for grey. */
  owner: number
  /** Who is parked on it, taking it, and how far they have got, in ticks. */
  by: number
  progress: number
}

export interface Bullet {
  x: number
  y: number
  vx: number
  vy: number
  life: number
  owner: number
  /** What a hit takes off, from the firing car's gun. */
  damage: number
  /** How hard a hit shoves, from the gun's style. */
  shove: number
  /** Drawn size, from the gun's style: a cannon shell is big. */
  size: number
}

export interface Missile {
  x: number
  y: number
  heading: number
  life: number
  owner: number
}

/** A mine: armed once `arm` runs out, it waits for the other car to drive over it. */
export interface Mine {
  x: number
  y: number
  arm: number
  owner: number
}

export interface Bomb {
  x: number
  y: number
  fuse: number
  owner: number
}

/**
 * An explosive barrel, standing where the arena put it. Shot to nothing, rammed
 * hard, caught by the flamethrower or by another blast, it goes up; it stands
 * again `barrelReturn` seconds later.
 */
export interface Barrel {
  x: number
  y: number
  /** Damage it can still take before it goes up. */
  hp: number
  /** Ticks until a lit barrel goes up; 0 when it is not lit. */
  fuse: number
  /** The seat that set it off: theirs is the blast, and the kill. -1 until somebody does. */
  owner: number
  /** Ticks until a blown barrel stands again; 0 while it is standing. */
  down: number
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
  /** The one seat it is there for (trial), or -1 for anyone. */
  lane: number
}

export type GameEvent =
  | { type: 'count'; n: number }
  | { type: 'shot'; seat: number; x: number; y: number; angle: number; mod: GunMod }
  /** A gout of the flamethrower, from the nose. */
  | { type: 'flame'; seat: number; x: number; y: number; angle: number }
  | { type: 'hit'; seat: number; by: number; x: number; y: number; damage: number }
  /** `seat`'s drift caught `on`: `power` is how well it was timed, 0 to 1 (see `driftPower`). */
  | { type: 'drift'; seat: number; on: number; x: number; y: number; damage: number; power: number }
  | { type: 'wall'; seat: number; x: number; y: number; speed: number }
  | { type: 'crash'; x: number; y: number; speed: number }
  | { type: 'boom'; x: number; y: number; size: 'small' | 'big' | 'car' }
  /** A barrel caught: it goes up in a moment. */
  | { type: 'lit'; x: number; y: number }
  | { type: 'pickup'; seat: number; kind: PickupKind; x: number; y: number }
  | { type: 'spawned'; kind: PickupKind; x: number; y: number }
  | { type: 'special'; seat: number; kind: Special; x: number; y: number }
  | { type: 'spin'; seat: number }
  | { type: 'lowfuel'; seat: number }
  /** The tank is empty: the car is on fumes now, coughing. */
  | { type: 'empty'; seat: number }
  /** The engine missed: a backfire on fumes. */
  | { type: 'cough'; seat: number; x: number; y: number }
  /** The fumes are gone and the engine with them. */
  | { type: 'dry'; seat: number }
  | { type: 'killed'; seat: number; by: number; cause: 'weapon' | 'pit' }
  | { type: 'respawn'; seat: number }
  | { type: 'overtime' }
  | { type: 'won'; seat: number }
  | { type: 'spilled'; seat: number; count: number; x: number; y: number }
  | { type: 'hitched'; seat: number; x: number; y: number }
  | { type: 'loose'; seat: number; x: number; y: number }
  | { type: 'delivered'; seat: number; x: number; y: number }
  | { type: 'flag'; seat: number; flag: number; action: 'taken' | 'dropped' | 'returned' | 'captured'; x: number; y: number }
  | { type: 'pad'; seat: number; pad: number; action: 'grey' | 'taken'; x: number; y: number }
  /** A zipper threw a car; `strong` when it met it off the gas. */
  | { type: 'zip'; seat: number; x: number; y: number; strong: boolean }
  /** A ramp launched a car, at `lift` px/s upward. */
  | { type: 'jump'; seat: number; x: number; y: number; lift: number }
  /** A car came down, at `speed` px/s. */
  | { type: 'land'; seat: number; x: number; y: number; speed: number }
  /** A car went through its next gate (trial): the `gate`th of `of`. */
  | { type: 'gate'; seat: number; gate: number; of: number; x: number; y: number }
  /** A car finished its trial, `ticks` after the start. */
  | { type: 'finished'; seat: number; ticks: number }

export interface Dynamic extends RandomState {
  tick: number
  rngState: number
  /** Ticks of countdown left before anyone may move. */
  countdown: number
  /** Ticks left on the clock, or -1 for no limit. */
  clock: number
  overtime: boolean
  over: boolean
  /** The winning side once over (see `teamOf`): a seat in a free-for-all, red 0 or blue 1 in a team mode. */
  winner: number
  nextId: number
  gasTimer: number
  powerTimer: number
  shrineTimer: number
  cars: Car[]
  bullets: Bullet[]
  missiles: Missile[]
  bombs: Bomb[]
  mines: Mine[]
  slicks: Slick[]
  pickups: Pickup[]
  tokenTimer: number
  crateTimer: number
  crates: Crate[]
  flags: Flag[]
  pads: Pad[]
  barrels: Barrel[]
}

/** A match: what never changes during it, and what does. */
export interface State extends Dynamic {
  world: ArenaWorld
  mode: GameMode
  rules: Rules
  /** The Buggy's tune: what is the same for every car (and what a size-blind caller reads). */
  tune: RacingTune
  /** Every model's tune, by model: fixed for a match, read through `tuneOf`. */
  tunes: RacingTune[]
  feel: RacingFeel
  events: GameEvent[]
  /** What a time trial on this arena asks of each car; null in every other mode. */
  trial: TrialPlan | null
}

/** A time trial's course: the gates in order, and the crates and tokens every car gets a set of. */
export interface TrialPlan {
  gates: Spot[]
  crates: Spot[]
  tokens: Spot[]
}

export interface MatchSetupLike {
  arena: ArenaDoc | unknown
  mode?: GameMode | unknown
  rules: Rules | unknown
  /** How many cars, MIN_CARS to MAX_CARS (one will do for a time trial); two when left out. */
  cars?: number | unknown
  /** Each seat's model (see CAR_MODELS); the Buggy for any left out. */
  models?: unknown
  /** Each seat's paint job (see PAINT_COUNT); its side's colour for any left out. */
  paints?: unknown
}

/** Clamp anything to a car count. A time trial can be driven alone; everything else takes two. */
export function normalizeCars(value: unknown, mode?: GameMode | unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : MIN_CARS
  return Math.min(MAX_CARS, Math.max(mode === 'trial' ? 1 : MIN_CARS, n))
}

/**
 * What a time trial on an arena is. On a course, which is an arena with
 * gates or with no weapon spots: its gates, in the order they were laid; its
 * crates, to be towed to the red base; its tokens, to be driven over. An
 * arena made for a fight has crates and tokens all over it for its other
 * modes, and a trial there is short all the same: two crates, home. So is a
 * course with nothing on it, or a dash to the other car's start when there
 * is nowhere for a crate to stand.
 */
export function trialPlan(world: ArenaWorld): TrialPlan {
  const gates = world.gates
  const course = gates.length > 0 || !world.doc.spots.some((spot) => spot.kind === 'power')
  if (!course) return { gates, crates: world.crates.slice(0, 2), tokens: [] }
  let crates = world.doc.spots.filter((spot) => spot.kind === 'crate')
  const tokens = world.doc.spots.filter((spot) => spot.kind === 'token').slice(0, 24)
  if (gates.length === 0 && crates.length === 0 && tokens.length === 0) crates = world.crates.slice(0, 2)
  // Nothing anywhere, not even somewhere a crate could stand: a dash to the other car's start.
  const far = world.doc.spawns[1]
  if (gates.length === 0 && crates.length === 0 && tokens.length === 0 && far) return { gates: [{ kind: 'gate', x: far.x, y: far.y }], crates, tokens }
  return { gates, crates: crates.slice(0, 5), tokens }
}

/** How many things a trial asks of a car: gates, crates and tokens together. */
export const trialNeeds = (plan: TrialPlan): number => plan.gates.length + plan.crates.length + plan.tokens.length

/** A car's time in a trial so far, or its finishing time, in ticks from the start. */
export function trialTicks(state: State, car: Car): number {
  return Math.max(0, (car.finish >= 0 ? car.finish : state.tick) - START_TICKS)
}

/** A trial time in words, from ticks: 0:12.34. */
export function trialClock(ticks: number): string {
  const hundredths = Math.round((Math.max(0, ticks) * 100) / TPS)
  const minutes = Math.floor(hundredths / 6000)
  const seconds = Math.floor(hundredths / 100) % 60
  const pad = (n: number) => (n < 10 ? `0${n}` : String(n))
  return `${minutes}:${pad(seconds)}.${pad(hundredths % 100)}`
}

/** How far through a trial a car is: of each kind of thing, how many it has done and how many there are. */
export function trialProgress(state: State, car: Car): { gates: [number, number]; crates: [number, number]; tokens: [number, number] } {
  const plan = state.trial ?? { gates: [], crates: [], tokens: [] }
  let left = 0
  for (const pickup of state.pickups) if (pickup.lane === car.seat && pickup.kind === 'token') left += 1
  const tokens = Math.max(0, plan.tokens.length - left)
  const crates = Math.max(0, Math.min(plan.crates.length, car.score - car.gate - tokens))
  return { gates: [car.gate, plan.gates.length], crates: [crates, plan.crates.length], tokens: [tokens, plan.tokens.length] }
}

/**
 * Where a car starts: on its side's starting spot, or beside it when a car
 * is already there, in rows across the way the spot faces. A place on rock,
 * a pit or another car is passed over; if every one is, the spot itself.
 */
function startPlace(state: State, spawn: { x: number; y: number; angle: number }, seat: number): { x: number; y: number } {
  const heading = (spawn.angle * Math.PI) / 180
  const ax = -sin(heading)
  const ay = cos(heading)
  const bx = -cos(heading)
  const by = -sin(heading)
  const gap = 150
  const offsets: Array<[number, number]> = [[0, 0], [1, 0], [-1, 0], [0, 1], [1, 1], [-1, 1], [2, 0], [-2, 0], [0, 2], [2, 1], [-2, 1], [1, 2], [-1, 2]]
  for (const [across, back] of offsets) {
    const x = wrapX(state.world, spawn.x + (ax * across + bx * back) * gap)
    const y = wrapY(state.world, spawn.y + (ay * across + by * back) * gap)
    // The spot itself is the arena maker's choice; beside it has to be open ground.
    if ((across !== 0 || back !== 0) && !discClear(state.world, x, y, 60)) continue
    let taken = false
    for (const car of state.cars) {
      if (car.seat === seat || !car.alive) continue
      const dx = gapX(state.world, car.rig.x - x)
      const dy = gapY(state.world, car.rig.y - y)
      if (dx * dx + dy * dy < 120 * 120) taken = true
    }
    if (!taken) return { x, y }
  }
  return { x: spawn.x, y: spawn.y }
}

// -- building a match ----------------------------------------------------------

/**
 * A model's tune under these rules. The rig reads power, braking and grip as
 * accelerations, so a heavier body keeps its pace and its grip and only
 * tells in a crash; speed and handling are the ratings' doing.
 */
export function carTune(rules: Rules, model: CarModel = CAR_MODELS[0]!): RacingTune {
  const pace = speedFactor(model)
  const hold = handlingFactor(model)
  const scale = model.length / CAR_SPEC.length
  return racingTune(normalizeRacingCar({
    ...CAR_SPEC,
    name: model.name,
    length: model.length,
    width: model.width,
    wheelbase: CAR_SPEC.wheelbase * scale,
    mass: model.mass,
    topSpeed: CAR_SPEC.topSpeed * rules.carSpeed * pace,
    power: CAR_SPEC.power * rules.carSpeed * pace,
    braking: CAR_SPEC.braking * hold,
    grip: CAR_SPEC.grip * rules.carGrip * hold,
    steer: CAR_SPEC.steer * hold,
    steerRate: CAR_SPEC.steerRate * hold,
  }))
}

/** This car's tune: its model's. */
export const tuneOf = (state: State, car: Car): RacingTune => state.tunes[car.model] ?? state.tune

/** The most armour this car holds. */
export const maxHp = (state: { rules: Rules }, car: Car): number => state.rules.maxHealth * armourFactor(modelOf(car.model))

/** Put a car in a model: its tune comes with it, and a fresh car is at full armour. */
function takeModel(state: State, car: Car, model: number): void {
  car.model = normalizeModel(model)
  car.hp = maxHp(state, car)
}

export function createMatch(seed: number, setup: MatchSetupLike, world?: ArenaWorld): State {
  const rules = normalizeRules(setup.rules)
  const arena = world ?? buildArena(setup.arena, { wrap: rules.wrap })
  // The hard ceiling on any car's speed, nitro and all: 1800 up to a top speed of 2×, rising with it past that.
  const maxSpeed = Math.max(1800, 900 * rules.carSpeed)
  const feel = normalizeRacingFeel({ preset: 'stadium', maxSpeed, maxYaw: 12, wallBounce: 0.35, wallFriction: 0.25, carBounce: 0.4, spinTicks: 60, gravity: 1400 })
  const mode = normalizeMode(setup.mode)
  const trial = mode === 'trial'
  const carCount = normalizeCars(setup.cars, mode)
  const setupModels = Array.isArray(setup.models) ? setup.models : []
  const setupPaints = Array.isArray(setup.paints) ? setup.paints : []
  const state: State = {
    world: arena,
    mode,
    rules,
    tune: carTune(rules),
    tunes: CAR_MODELS.map((model) => carTune(rules, model)),
    feel,
    events: [],
    trial: trial ? trialPlan(arena) : null,
    tick: 0,
    rngState: seed | 0,
    countdown: START_TICKS,
    clock: trial ? Math.round(rules.trialLimit * TPS) : rules.timeLimit > 0 ? Math.round(rules.timeLimit * 60 * TPS) : -1,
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
    mines: [],
    slicks: [],
    pickups: [],
    tokenTimer: Math.round(rules.tokenEvery * TPS),
    crateTimer: Math.round(rules.crateEvery * TPS),
    crates: [],
    flags: [],
    pads: [],
    // A trial has no barrels: one car setting one off would change the course for the rest.
    barrels: trial ? [] : arena.barrels.map((spot) => ({ x: spot.x, y: spot.y, hp: rules.barrelHp, fuse: 0, owner: -1, down: 0 })),
  }
  for (let seat = 0; seat < carCount; seat += 1) {
    // A trial starts every car on the same spot: they pass through each other.
    const spawn = trial ? arena.spawns[0]! : arena.spawns[seat % arena.spawns.length]!
    const place = trial ? spawn : startPlace(state, spawn, seat)
    state.cars.push({
      seat,
      model: 0,
      paint: normalizePaint(setupPaints[seat]),
      name: '',
      rig: createRacingCar(place.x, place.y, (spawn.angle * Math.PI) / 180),
      hp: rules.maxHealth,
      fuel: rules.startFuel,
      fumes: rules.fumesSeconds * TPS,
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
      drift: 0,
      driftGrace: 0,
      driftSpent: false,
      driftSpeed: 0,
      lastHitBy: -1,
      lastHitTick: -10000,
      specialWas: false,
      throttle: 0,
      score: 0,
      scoreTicks: 0,
      towing: 0,
      carryDamage: 0,
      burning: 0,
      burnBy: -1,
      stalled: 0,
      zipTicks: 0,
      zipGuard: 0,
      gate: 0,
      finish: -1,
    })
    takeModel(state, state.cars[seat]!, setupModels[seat] ?? 0)
  }
  if (state.trial) {
    // Every car's own set of crates and tokens, on the same spots: the same course for each.
    for (let seat = 0; seat < carCount; seat += 1) {
      for (const spot of state.trial.crates) {
        state.crates.push({ id: state.nextId, x: spot.x, y: spot.y, vx: 0, vy: 0, carrier: -1, link: 0, hold: rules.crateHold, guardSeat: -1, guardTicks: 0, lane: seat })
        state.nextId += 1
      }
      state.trial.tokens.forEach((spot, index) => {
        state.pickups.push({ id: state.nextId, kind: 'token', x: spot.x, y: spot.y, spot: index, shrine: false, lane: seat })
        state.nextId += 1
      })
    }
    state.events.push({ type: 'count', n: 3 })
    return state
  }
  if (mode === 'flag') {
    for (let seat = 0; seat < SEATS; seat += 1) {
      const base = arena.bases[seat]!
      state.flags.push({ seat, x: base.x, y: base.y, carrier: -1, home: true, returnTicks: 0, guardSeat: -1, guardTicks: 0 })
    }
  }
  if (mode === 'bases') for (const pad of arena.pads) state.pads.push({ x: pad.x, y: pad.y, owner: -1, by: -1, progress: 0 })
  if (mode === 'collect') for (let i = 0; i < 3; i += 1) spawnToken(state)
  if (mode === 'haul') for (let i = 0; i < Math.min(2, rules.maxCrates); i += 1) spawnCrate(state)
  // Something to fight over from the first second.
  for (let i = 0; i < Math.min(3, arena.gas.length); i += 1) spawnGas(state)
  for (let i = 0; i < Math.min(4, arena.power.length + 2); i += 1) spawnPower(state)
  for (let i = 0; i < arena.shrines.length; i += 1) spawnShrine(state, i)
  state.events.push({ type: 'count', n: 3 })
  return state
}

// -- the step ------------------------------------------------------------------

/** One letter of each name, from the bits above the controls. A gap ends the name. */
function spellNames(state: State, inputs: readonly Input[], at: number): void {
  for (const car of state.cars) {
    if (car.name.length !== at) continue
    const code = nameCodeOf(inputs[car.seat] ?? 0)
    if (code !== 0 && nameCodeOk(code)) car.name += String.fromCharCode(code)
  }
}

/**
 * Online, the tick after the name carries the driver's model, as a code one
 * past its index (see `modelBits`); no code keeps the model the setup gave.
 */
function pickModels(state: State, inputs: readonly Input[]): void {
  for (const car of state.cars) {
    const code = nameCodeOf(inputs[car.seat] ?? 0)
    if (code > 0 && code <= CAR_MODELS.length) takeModel(state, car, code - 1)
  }
}

/** And the tick after that, its paint job, the same way (see `paintBits`). */
function pickPaints(state: State, inputs: readonly Input[]): void {
  for (const car of state.cars) {
    const code = nameCodeOf(inputs[car.seat] ?? 0)
    if (code > 0 && code <= PAINT_COUNT) car.paint = code - 1
  }
}

const CONTROL = { throttle: 0, brake: 0, steer: 0, handbrake: false, pace: 1 }

export function step(state: State, inputs: readonly Input[]): void {
  const at = state.tick
  state.tick += 1
  if (state.over) return

  if (state.countdown > 0) {
    if (at < NAME_LENGTH) spellNames(state, inputs, at)
    else if (at === NAME_LENGTH) pickModels(state, inputs)
    else if (at === NAME_LENGTH + 1) pickPaints(state, inputs)
    state.countdown -= 1
    if (state.countdown > 0 && state.countdown % TPS === 0) state.events.push({ type: 'count', n: state.countdown / TPS })
    if (state.countdown === 0) state.events.push({ type: 'count', n: 0 })
    return
  }

  const trial = state.mode === 'trial'
  for (const car of state.cars) driveCar(state, car, inputs[car.seat] ?? 0)
  // In a trial the cars are ghosts to each other, and nothing new turns up.
  if (!trial) collideCars(state)
  moveBullets(state)
  moveMissiles(state)
  tickBombs(state)
  tickMines(state)
  tickSlicks(state)
  if (state.barrels.length > 0) tickBarrels(state)
  collectPickups(state)
  if (!trial) spawnPickups(state)
  if (state.mode === 'haul' || trial) runCrates(state)
  else if (state.mode === 'flag') runFlags(state)
  else if (state.mode === 'bases') runPads(state)
  if (trial) runTrial(state)
  settleDeaths(state)
  runClock(state)
}

function driveCar(state: State, car: Car, input: Input): void {
  const { rules, feel, world } = state
  const tune = tuneOf(state, car)
  const tank = tankFactor(modelOf(car.model))
  if (!car.alive) {
    car.throttle = 0
    if (car.respawn > 0) car.respawn -= 1
    if (car.respawn === 0) respawnCar(state, car)
    return
  }
  const rig = car.rig
  if (car.shield > 0) car.shield -= 1
  // Alight: armour goes in small bites, credited to whoever lit it.
  if (car.burning > 0) {
    car.burning -= 1
    if (car.burning % BURN_BEAT === 0) hurt(state, car, (rules.flameDamage * BURN_BEAT) / TPS, car.burnBy, rig.x, rig.y)
  }
  if (car.gunCooldown > 0) car.gunCooldown -= 1
  if (car.specialCooldown > 0) car.specialCooldown -= 1
  if (car.spinGuard > 0) car.spinGuard -= 1
  if (rig.spinTicks > 0) rig.spinTicks -= 1
  if (car.modTicks > 0) {
    car.modTicks -= 1
    if (car.modTicks === 0) car.mod = 'none'
  }

  const forward = rig.vx * cos(rig.heading) + rig.vy * sin(rig.heading)
  const onFumes = car.fuel <= 0 && car.fumes > 0
  const hasFuel = car.fuel > 0 || onFumes
  const gas = held(input, GAS)
  const brake = held(input, BRAKE)
  // On fumes the engine catches only some of the time, less as they run out.
  const firing = !onFumes || engineCatches(state, car, rules)
  if (onFumes && gas && !firing && engineCatchesAt(state.tick - 1, car, rules)) {
    state.events.push({ type: 'cough', seat: car.seat, x: car.rig.x - cos(car.rig.heading) * 36, y: car.rig.y - sin(car.rig.heading) * 36 })
  }
  CONTROL.steer = (held(input, RIGHT) ? 1 : 0) - (held(input, LEFT) ? 1 : 0)
  CONTROL.throttle = gas && hasFuel && firing ? 1 : 0
  // Out of gas, "back" still brakes a rolling car; it cannot drive it backwards.
  CONTROL.brake = brake && (hasFuel || forward > 5) ? 1 : 0
  // A missed beat is a stalling engine dragging the car back: a jerk, not a coast.
  if (onFumes && gas && !firing && forward > 30) CONTROL.brake = Math.max(CONTROL.brake, FUMES_DRAG)
  CONTROL.handbrake = held(input, HANDBRAKE)
  CONTROL.pace = Math.max(car.nitroTicks > 0 ? rules.nitroBoost : 1, car.zipTicks > 0 ? ZIP_PACE : 1) * loadPace(state, car) * (onFumes ? FUMES_PACE : 1)
  if (car.nitroTicks > 0) car.nitroTicks -= 1
  if (car.zipTicks > 0) car.zipTicks -= 1
  if (car.zipGuard > 0) car.zipGuard -= 1
  // An EMP kills the engine outright for a moment: no drive, no nitro.
  if (car.stalled > 0) {
    car.stalled -= 1
    CONTROL.throttle = 0
    CONTROL.pace = loadPace(state, car)
  }
  // Its trial driven, a car is nobody's any more: it rolls to a stop.
  if (car.finish >= 0) {
    CONTROL.steer = 0
    CONTROL.throttle = 0
    CONTROL.brake = forward > 5 ? 1 : 0
    CONTROL.handbrake = false
  }
  car.throttle = CONTROL.throttle

  const working = CONTROL.throttle > 0 || (CONTROL.brake > 0 && forward <= 5)
  // A trial is too short to run dry in: the tank stays as it was filled.
  if (state.mode === 'trial') {
    // Nothing burns.
  } else if (car.fuel > 0) {
    const before = car.fuel
    // A bigger tank: the same burn is a smaller share of it.
    car.fuel -= (rules.idleBurn + (working ? rules.throttleBurn : 0)) / TPS / tank
    if (before > LOW_FUEL && car.fuel <= LOW_FUEL) state.events.push({ type: 'lowfuel', seat: car.seat })
    if (car.fuel <= 0) {
      car.fuel = 0
      state.events.push({ type: car.fumes > 0 ? 'empty' : 'dry', seat: car.seat })
    }
  } else if (onFumes) {
    // Held on the gas, coughing or not, the fumes go a tick at a time.
    car.fumes -= gas || working ? 1 : 0.25
    if (car.fumes <= 0) {
      car.fumes = 0
      state.events.push({ type: 'dry', seat: car.seat })
    }
  }

  const substeps = feel.substeps
  const h = DT / substeps
  let wall = 0
  let lift = 0
  let landed = 0
  for (let k = 0; k < substeps; k += 1) {
    const report = stepRacingCar(rig, tune, world.track, feel, CONTROL, h)
    if (report.wall > wall) wall = report.wall
    if (report.launched > 0) {
      // The rig's own ramp is a gentle one; this game's throw harder.
      rig.vz = Math.min(LIFT_MAX, report.launched * RAMP_LIFT)
      rig.z = rig.vz * h
      lift = rig.vz
    }
    if (report.landed > landed) landed = report.landed
    if (rig.z > 0) rideWalls(rig, world)
    // A car high enough is over the rock; one lower flies into it as it would drive into it.
    if (rig.z < WALL_CLEAR) {
      const hit = collideSolids(rig, tune, world, feel)
      if (hit > wall) wall = hit
    }
    if (state.barrels.length > 0 && rig.z <= AIR_OVER) {
      const bump = collideBarrels(state, car, tune)
      if (bump > wall) wall = bump
    }
  }
  // Off one edge of a wraparound arena is on at the other.
  onArena(world, rig)
  if (wall > 260) state.events.push({ type: 'wall', seat: car.seat, x: rig.x, y: rig.y, speed: wall })
  if (lift > 0) state.events.push({ type: 'jump', seat: car.seat, x: rig.x, y: rig.y, lift })
  if (landed > 0) state.events.push({ type: 'land', seat: car.seat, x: rig.x, y: rig.y, speed: landed })
  // Everything from here on happens on the ground.
  const flying = rig.z > 0
  trackDrift(car, flying)

  // Oil, the spilled kind and the dropped kind, spins a car that meets it at speed.
  const speed = hypot(rig.vx, rig.vy)
  if (!flying && car.spinGuard === 0 && speed > 220) {
    let oiled = false
    for (let wheel = 0; wheel < 4 && !oiled; wheel += 1) if (rig.ground[wheel] === RACING_OIL) oiled = true
    for (const slick of state.slicks) {
      if (oiled) break
      if (slick.owner === car.seat && slick.life > (rules.oilSeconds - 1) * TPS) continue
      const dx = gapX(state.world, rig.x - slick.x)
      const dy = gapY(state.world, rig.y - slick.y)
      if (dx * dx + dy * dy < SLICK_RADIUS * SLICK_RADIUS) oiled = true
    }
    if (oiled) {
      rig.spinTicks = feel.spinTicks
      rig.spinDir = rig.w >= 0 ? 1 : -1
      car.spinGuard = feel.spinTicks + TPS
      state.events.push({ type: 'spin', seat: car.seat })
    }
  }

  // A pit swallows a car whose middle goes over it, unless it is flying over.
  const under = tileAt(world, rig.x, rig.y)
  if (!flying && under >= 0 && world.cells[under] === PIT) {
    wreck(state, car, 'pit')
    return
  }

  if (!flying && car.zipGuard === 0 && world.zippers.length > 0) meetZippers(state, car, gas)

  // A trial is driven, not fought.
  if (state.mode === 'trial') return
  if (held(input, FIRE) && car.gunCooldown === 0) fireGun(state, car)
  const special = held(input, SPECIAL)
  if (special && !car.specialWas) useSpecial(state, car)
  car.specialWas = special
}

/**
 * A zipper throws a car that drives onto it along its chevrons, and gives
 * the engine more to work with for a moment after. A driver who has lifted
 * off the gas as the car meets it gets more of both: the pad is worth the
 * most to whoever dares coast into it.
 */
function meetZippers(state: State, car: Car, gas: boolean): void {
  const rig = car.rig
  for (const zipper of state.world.zippers) {
    const dx = gapX(state.world, rig.x - zipper.x)
    const dy = gapY(state.world, rig.y - zipper.y)
    if (dx * dx + dy * dy >= ZIPPER_RADIUS * ZIPPER_RADIUS) continue
    const strong = !gas
    const worth = strong ? ZIP_COAST : 1
    const aim = spotAim(zipper)
    rig.vx += aim.x * state.rules.zipperKick * worth
    rig.vy += aim.y * state.rules.zipperKick * worth
    car.zipTicks = Math.round(ZIP_TICKS * worth)
    car.zipGuard = ZIP_GUARD
    state.events.push({ type: 'zip', seat: car.seat, x: zipper.x, y: zipper.y, strong })
    return
  }
}

/**
 * A car in the air that comes down over rock does not fall into it: it
 * skids across the top, as fast as it was going, until it runs off the far
 * side and drops. Only a car already high enough gets up there; a lower one
 * meets the wall's face (`collideSolids`).
 */
function rideWalls(rig: RacingCarState, world: ArenaWorld): void {
  if (rig.z >= WALL_TOP || rig.z < WALL_CLEAR || rig.vz > 0) return
  if (!solidAt(world, rig.x, rig.y)) return
  rig.z = WALL_TOP
  rig.vz = 0
  const speed = hypot(rig.vx, rig.vy)
  if (speed >= TOP_CRAWL) return
  if (speed > 1) {
    rig.vx *= TOP_CRAWL / speed
    rig.vy *= TOP_CRAWL / speed
  } else {
    rig.vx = cos(rig.heading) * TOP_CRAWL
    rig.vy = sin(rig.heading) * TOP_CRAWL
  }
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
          // Across an edge that wraps, the tile is the one on the far side; where it stands is still beside the car.
          // Past an edge that does not, there is none: the track's own wall is there.
          const at = tileAt(world, (col + 0.5) * TILE, (row + 0.5) * TILE)
          if (at < 0 || world.solid[at] !== 1) continue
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
  const cars = state.cars
  for (let i = 0; i < cars.length; i += 1) {
    for (let j = i + 1; j < cars.length; j += 1) collidePair(state, cars[i]!, cars[j]!)
  }
}

function collidePair(state: State, a: Car, b: Car): void {
  if (!a.alive || !b.alive) return
  // One flying over the other.
  if (a.rig.z - b.rig.z > AIR_OVER || b.rig.z - a.rig.z > AIR_OVER) return
  const { feel, rules } = state
  const ta = tuneOf(state, a)
  const tb = tuneOf(state, b)
  const touch = ta.radius + tb.radius
  let hardest = 0
  let hx = 0
  let hy = 0
  // Across an edge of a wraparound arena, b is met where it is nearest a, and put back after.
  const { world } = state
  const shiftX = world.wrap ? gapX(world, b.rig.x - a.rig.x) - (b.rig.x - a.rig.x) : 0
  const shiftY = world.wrap ? gapY(world, b.rig.y - a.rig.y) - (b.rig.y - a.rig.y) : 0
  b.rig.x += shiftX
  b.rig.y += shiftY
  for (let i = 0; i < 2; i += 1) {
    for (let j = 0; j < 2; j += 1) {
      const ra = i === 0 ? ta.reach : -ta.reach
      const rb = j === 0 ? tb.reach : -tb.reach
      const ax = a.rig.x + cos(a.rig.heading) * ra
      const ay = a.rig.y + sin(a.rig.heading) * ra
      const bx = b.rig.x + cos(b.rig.heading) * rb
      const by = b.rig.y + sin(b.rig.heading) * rb
      const dx = ax - bx
      const dy = ay - by
      const d2 = dx * dx + dy * dy
      if (d2 >= touch * touch || d2 < 1e-9) continue
      const d = Math.sqrt(d2)
      const nx = dx / d
      const ny = dy / d
      const depth = touch - d
      // The contact: on the line between the discs, where they meet.
      const px = bx + nx * (tb.radius - depth / 2)
      const py = by + ny * (tb.radius - depth / 2)
      const closing = resolvePair(a.rig, b.rig, ta, tb, px, py, nx, ny, depth, feel.carBounce)
      if (closing > hardest) {
        hardest = closing
        hx = px
        hy = py
      }
    }
  }
  b.rig.x -= shiftX
  b.rig.y -= shiftY
  if (world.wrap) {
    onArena(world, a.rig)
    onArena(world, b.rig)
  }
  if (hardest > 200) state.events.push({ type: 'crash', x: hx, y: hy, speed: hardest })
  if (hardest <= 0 || sameSide(state, a.seat, b.seat)) return
  // A drift that catches a car is an attack of its own, and takes the place of the ram.
  // Both worked out before either lands: two cars drifting into each other both hit.
  const aDrift = hardest > DRIFT_TOUCH ? driftHit(state, a, b) : 0
  const bDrift = hardest > DRIFT_TOUCH ? driftHit(state, b, a) : 0
  // A car not drifting when they met, knocked into a slide by it, is not drifting on purpose.
  if (hardest > DRIFT_TOUCH) {
    knocked(a)
    knocked(b)
  }
  if (aDrift > 0 || bDrift > 0) {
    if (aDrift > 0) landDrift(state, a, b, aDrift, hx, hy)
    if (bDrift > 0) landDrift(state, b, a, bDrift, hx, hy)
    return
  }
  if (hardest > 320 && rules.ramDamage > 0) {
    const damage = (hardest - 320) * 0.05 * rules.ramDamage
    // The faster car does the ramming and takes less of it; weight tells,
    // so a truck hurts a kart more than the kart hurts it.
    const aFast = hypot(a.rig.vx, a.rig.vy) >= hypot(b.rig.vx, b.rig.vy)
    const rammer = aFast ? a : b
    const rammed = aFast ? b : a
    const heft = Math.sqrt(tuneOf(state, rammer).mass / tuneOf(state, rammed).mass)
    hurt(state, rammed, damage * heft, rammer.seat, hx, hy)
    hurt(state, rammer, (damage * 0.4) / heft, rammed.seat, hx, hy)
  }
}

// -- drifting ------------------------------------------------------------------------
//
// A car is drifting while its tail slides out: sideways faster than
// DRIFT_SLIDE, on the ground, not spun out by oil. That is when the renderer
// lays skid marks, so a drift is what the players see as one. Caught by it, a
// car on another side takes a drift hit: how hard is the drift's swing at the
// moment of contact (driftPower) times how fast the drifter went into it: a
// drift sheds speed all the way through, so the speed it is going by the
// best moment is mostly the speed it started at, already counted.

/** Sideways speed, px/s, past which a car is sliding: the same line the skid marks start at. */
export const DRIFT_SLIDE = 170
/** The least closing speed, px/s, that is a drift catching a car rather than brushing it. */
const DRIFT_TOUCH = 80
/** Ticks a drift outlasts its slide. */
const DRIFT_GRACE = 8
/** A drift younger than this is only a twitch. */
export const DRIFT_MIN = 3
/**
 * The swing, in ticks from the start of the slide: it builds to full by
 * DRIFT_WOUND, holds to DRIFT_PEAK, and fades to DRIFT_FLOOR by DRIFT_SPENT.
 * A handbrake drift here lasts a quarter to half a second, and sheds speed
 * all the way, so the best moment is early and short: about a sixth of a
 * second, a fifth of a second in.
 */
export const DRIFT_WOUND = 10
export const DRIFT_PEAK = 20
export const DRIFT_SPENT = 36
const DRIFT_EARLY = 0.3
const DRIFT_FLOOR = 0.35
/**
 * Into a drift slower than this, px/s, a drift hit is nothing; at DRIFT_FULL
 * of the base top speed, it is all of it. The handbrake sheds a fifth of the
 * speed before the tail is out, so a buggy flat out goes in at about this.
 */
const DRIFT_CRAWL = 150
const DRIFT_FULL = 0.65
/** Flat out on nitro or a zipper, a drift hits harder than flat out, up to this. */
const DRIFT_OVER = 1.3

/** How well timed a hit would be, `ticks` into a drift: 0 for none, 1 at the peak. */
export function driftPower(ticks: number): number {
  if (ticks < DRIFT_MIN) return 0
  if (ticks < DRIFT_WOUND) return DRIFT_EARLY + ((1 - DRIFT_EARLY) * (ticks - DRIFT_MIN)) / (DRIFT_WOUND - DRIFT_MIN)
  if (ticks <= DRIFT_PEAK) return 1
  if (ticks < DRIFT_SPENT) return 1 - ((1 - DRIFT_FLOOR) * (ticks - DRIFT_PEAK)) / (DRIFT_SPENT - DRIFT_PEAK)
  return DRIFT_FLOOR
}

/** How much a drift at `speed` px/s is worth, 0 to DRIFT_OVER, under these rules. */
export function driftSpeedShare(rules: Rules, speed: number): number {
  const full = CAR_SPEC.topSpeed * rules.carSpeed * DRIFT_FULL
  return Math.min(DRIFT_OVER, Math.max(0, (speed - DRIFT_CRAWL) / (full - DRIFT_CRAWL)))
}

/** What a hit from this car's drift would take off right now, before the other car's weight: 0 when it would not be one. */
export function driftThreat(state: State, car: Car): number {
  if (!car.alive || car.driftSpent || state.rules.driftDamage <= 0) return 0
  const power = driftPower(car.drift)
  if (power <= 0) return 0
  // Nitro or a zipper mid-drift: going faster now than when it started counts.
  const speed = Math.max(car.driftSpeed, hypot(car.rig.vx, car.rig.vy))
  return state.rules.driftDamage * power * driftSpeedShare(state.rules, speed)
}

function trackDrift(car: Car, flying: boolean): void {
  const rig = car.rig
  const sideways = -rig.vx * sin(rig.heading) + rig.vy * cos(rig.heading)
  const sliding = !flying && rig.spinTicks === 0 && car.finish < 0 && (sideways > DRIFT_SLIDE || sideways < -DRIFT_SLIDE)
  if (sliding) {
    car.drift += 1
    car.driftGrace = DRIFT_GRACE
  } else if (car.driftGrace > 0) {
    car.driftGrace -= 1
    if (car.driftGrace <= 0) endDrift(car)
    else if (car.drift > 0) car.drift += 1
  } else if (car.drift > 0 || car.driftSpent) {
    endDrift(car)
  }
  // Not drifting, the speed it would go into one at.
  if (car.drift === 0) car.driftSpeed = hypot(rig.vx, rig.vy)
}

function endDrift(car: Car): void {
  car.drift = 0
  car.driftGrace = 0
  car.driftSpent = false
}

/** The damage `drifter`'s drift does to `other`, weight told as a ram tells it, or 0. */
function driftHit(state: State, drifter: Car, other: Car): number {
  const threat = driftThreat(state, drifter)
  if (threat <= 0) return 0
  const damage = threat * Math.sqrt(tuneOf(state, drifter).mass / tuneOf(state, other).mass)
  return damage >= 1 ? damage : 0
}

/** A car knocked into a slide: no drift it is in now, or slides into for a moment, is one it can hit with. */
function knocked(car: Car): void {
  if (car.drift > 0) return
  car.driftGrace = DRIFT_GRACE
  car.driftSpent = true
}

function landDrift(state: State, drifter: Car, other: Car, damage: number, x: number, y: number): void {
  const power = driftPower(drifter.drift)
  drifter.driftSpent = true
  // Knocked sideways is not a drift of its own: the car caught cannot hit back with it.
  other.drift = 0
  other.driftGrace = DRIFT_GRACE
  other.driftSpent = true
  state.events.push({ type: 'drift', seat: drifter.seat, on: other.seat, x, y, damage, power })
  hurt(state, other, damage, drifter.seat, x, y)
}

function resolvePair(a: RacingCarState, b: RacingCarState, ta: RacingTune, tb: RacingTune, px: number, py: number, nx: number, ny: number, depth: number, bounce: number): number {
  const invA = 1 / ta.mass
  const invB = 1 / tb.mass
  const spinA = 1 / ta.inertia
  const spinB = 1 / tb.inertia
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
    const impulse = (-(1 + bounce) * vn) / (invA + invB + arn * arn * spinA + brn * brn * spinB)
    a.vx += impulse * nx * invA
    a.vy += impulse * ny * invA
    a.w += arn * impulse * spinA
    b.vx -= impulse * nx * invB
    b.vy -= impulse * ny * invB
    b.w -= brn * impulse * spinB
  }
  // Apart again, the lighter car moved the more.
  const shareA = invA / (invA + invB)
  a.x += nx * depth * shareA
  a.y += ny * depth * shareA
  b.x -= nx * depth * (1 - shareA)
  b.y -= ny * depth * (1 - shareA)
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
const FLAME_BEAT = 4
const FLAME_CONE = 0.4
const BURN_BEAT = 6
const MINE_ARM = TPS
const MINE_REACH = 10
const MINE_BLAST = 105
/** Mines lying at once, both cars together; the oldest goes when another is laid. */
const MAX_MINES = 10

function addBullet(state: State, car: Car, angle: number, back: boolean): void {
  const rig = car.rig
  const c = cos(angle)
  const s = sin(angle)
  const model = modelOf(car.model)
  const gun = GUN_STYLES[model.gun]
  const out = model.length / 2 + 4
  const speed = state.rules.gunSpeed * gun.speed
  state.bullets.push({
    x: rig.x + c * out,
    y: rig.y + s * out,
    vx: c * speed + rig.vx,
    vy: s * speed + rig.vy,
    life: BULLET_LIFE,
    owner: car.seat,
    damage: state.rules.gunDamage * gun.damage,
    shove: gun.shove,
    size: gun.size,
  })
}

/** Whether nothing solid lies on the straight line between two points. */
function lineOpen(world: ArenaWorld, x0: number, y0: number, x1: number, y1: number): boolean {
  const steps = Math.ceil(hypot(x1 - x0, y1 - y0) / (TILE / 2))
  for (let i = 1; i < steps; i += 1) if (solidAt(world, x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps)) return false
  return true
}

/** The flamethrower: a short cone ahead that sets alight whatever it reaches round no rock. */
function fireFlame(state: State, car: Car): void {
  const { rules } = state
  const rig = car.rig
  const tune = tuneOf(state, car)
  car.gunCooldown = FLAME_BEAT
  for (const other of state.cars) {
    if (!other.alive || sameSide(state, other.seat, car.seat) || other.shield > 0) continue
    const dx = gapX(state.world, other.rig.x - rig.x)
    const dy = gapY(state.world, other.rig.y - rig.y)
    const d = hypot(dx, dy)
    const theirs = tuneOf(state, other)
    if (d > rules.flameRange + theirs.radius) continue
    const off = normalizeAngle(atan2(dy, dx) - rig.heading)
    // Inside the cone, or nose to door: close enough the flame cannot miss.
    if (Math.abs(off) > FLAME_CONE && d > tune.reach + theirs.radius) continue
    if (!lineOpen(state.world, rig.x, rig.y, rig.x + dx, rig.y + dy)) continue
    other.burning = Math.max(other.burning, Math.round(rules.burnSeconds * TPS))
    other.burnBy = car.seat
    other.lastHitBy = car.seat
    other.lastHitTick = state.tick
  }
  // A barrel in the flame catches, and goes up a moment later.
  for (const barrel of state.barrels) {
    if (barrel.down > 0 || barrel.fuse > 0) continue
    const dx = gapX(state.world, barrel.x - rig.x)
    const dy = gapY(state.world, barrel.y - rig.y)
    const d = hypot(dx, dy)
    if (d > rules.flameRange + BARREL_RADIUS) continue
    if (Math.abs(normalizeAngle(atan2(dy, dx) - rig.heading)) > FLAME_CONE && d > tune.reach + BARREL_RADIUS) continue
    if (!lineOpen(state.world, rig.x, rig.y, rig.x + dx, rig.y + dy)) continue
    light(state, barrel, car.seat, BARREL_CATCH)
  }
  const c = cos(rig.heading)
  const s = sin(rig.heading)
  state.events.push({ type: 'flame', seat: car.seat, x: rig.x + c * NOSE, y: rig.y + s * NOSE, angle: rig.heading })
}

function fireGun(state: State, car: Car): void {
  if (car.mod === 'flame') {
    fireFlame(state, car)
    return
  }
  const heading = car.rig.heading
  const model = modelOf(car.model)
  // The gun rating sets the rate; the style, the round.
  car.gunCooldown = Math.max(2, Math.round((state.rules.gunCooldown * GUN_STYLES[model.gun].cooldown) / gunFactor(model)))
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
    state.slicks.push(onArena(state.world, { x: rig.x - c * (TAIL + 30), y: rig.y - s * (TAIL + 30), life: Math.round(state.rules.oilSeconds * TPS), owner: car.seat }))
    car.specialCooldown = Math.round(0.4 * TPS)
  } else if (kind === 'bomb') {
    state.bombs.push(onArena(state.world, { x: rig.x - c * (TAIL + 16), y: rig.y - s * (TAIL + 16), fuse: BOMB_FUSE, owner: car.seat }))
    car.specialCooldown = Math.round(0.5 * TPS)
  } else if (kind === 'missile') {
    state.missiles.push(onArena(state.world, { x: rig.x + c * (NOSE + 10), y: rig.y + s * (NOSE + 10), heading: rig.heading, life: MISSILE_LIFE, owner: car.seat }))
    car.specialCooldown = Math.round(0.6 * TPS)
  } else if (kind === 'nitro') {
    car.nitroTicks = Math.round(state.rules.nitroSeconds * TPS)
    car.specialCooldown = car.nitroTicks
  } else if (kind === 'mine') {
    if (state.mines.length >= MAX_MINES) state.mines.shift()
    state.mines.push(onArena(state.world, { x: rig.x - c * (TAIL + 22), y: rig.y - s * (TAIL + 22), arm: MINE_ARM, owner: car.seat }))
    car.specialCooldown = Math.round(0.5 * TPS)
  } else if (kind === 'emp') {
    // Everyone else in reach stalls, shield or no: it is the engine, not the armour.
    for (const other of state.cars) {
      if (!other.alive || sameSide(state, other.seat, car.seat)) continue
      if (hypot(gapX(state.world, other.rig.x - rig.x), gapY(state.world, other.rig.y - rig.y)) > state.rules.empRadius) continue
      other.stalled = Math.round(state.rules.empSeconds * TPS)
      other.nitroTicks = 0
    }
    car.specialCooldown = Math.round(0.8 * TPS)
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
  const tune = tuneOf(state, car)
  const rig = car.rig
  // Everything this is asked about is on the ground: a car in the air is over it.
  if (rig.z > AIR_OVER) return false
  const c = cos(rig.heading)
  const s = sin(rig.heading)
  const dx = gapX(state.world, x - rig.x)
  const dy = gapY(state.world, y - rig.y)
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
      onArena(world, bullet)
      if (solidAt(world, bullet.x, bullet.y)) {
        state.events.push({ type: 'hit', seat: -1, by: bullet.owner, x: bullet.x, y: bullet.y, damage: 0 })
        continue outer
      }
      if (state.crates.length > 0 && shootCrate(state, bullet)) continue outer
      if (state.barrels.length > 0 && shootBarrel(state, bullet)) continue outer
      for (const car of state.cars) {
        if (!car.alive || sameSide(state, car.seat, bullet.owner)) continue
        if (inCar(state, car, bullet.x, bullet.y, 3)) {
          hurt(state, car, bullet.damage, bullet.owner, bullet.x, bullet.y)
          // A shove along the bullet's way: a little, or a cannon's worth, less on a heavy car.
          const push = (0.012 * bullet.shove) / tuneOf(state, car).mass
          car.rig.vx += bullet.vx * push
          car.rig.vy += bullet.vy * push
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
    let target: Car | undefined
    let targetD = Infinity
    for (const car of state.cars) {
      if (!car.alive || sameSide(state, car.seat, missile.owner)) continue
      const dx = gapX(state.world, car.rig.x - missile.x)
      const dy = gapY(state.world, car.rig.y - missile.y)
      if (dx * dx + dy * dy < targetD) {
        targetD = dx * dx + dy * dy
        target = car
      }
    }
    if (target && missile.life < MISSILE_LIFE - 8) {
      const want = atan2(gapY(state.world, target.rig.y - missile.y), gapX(state.world, target.rig.x - missile.x))
      const turn = normalizeAngle(want - missile.heading)
      const most = MISSILE_TURN * DT
      missile.heading = normalizeAngle(missile.heading + (turn > most ? most : turn < -most ? -most : turn))
    }
    missile.x += cos(missile.heading) * MISSILE_SPEED * DT
    missile.y += sin(missile.heading) * MISSILE_SPEED * DT
    onArena(state.world, missile)
    missile.life -= 1
    let burst = missile.life <= 0 || solidAt(state.world, missile.x, missile.y)
    for (const car of state.cars) if (!burst && car.alive && !sameSide(state, car.seat, missile.owner) && inCar(state, car, missile.x, missile.y, 6)) burst = true
    if (!burst && barrelAt(state, missile.x, missile.y, 6)) burst = true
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
        if (!car.alive || sameSide(state, car.seat, bomb.owner)) continue
        const dx = gapX(state.world, car.rig.x - bomb.x)
        const dy = gapY(state.world, car.rig.y - bomb.y)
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

function tickMines(state: State): void {
  const list = state.mines
  let kept = 0
  for (let i = 0; i < list.length; i += 1) {
    const mine = list[i]!
    if (mine.arm > 0) mine.arm -= 1
    let go = false
    if (mine.arm === 0) {
      for (const car of state.cars) if (car.alive && !sameSide(state, car.seat, mine.owner) && inCar(state, car, mine.x, mine.y, MINE_REACH)) go = true
    }
    if (go) {
      explode(state, mine.x, mine.y, MINE_BLAST, state.rules.mineDamage, mine.owner, 'small')
      continue
    }
    list[kept] = mine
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
  // A blast sets off every barrel it reaches, a beat later, so a row of them goes up in turn.
  for (const barrel of state.barrels) {
    if (barrel.down > 0 || barrel.fuse > 0) continue
    if (hypot(gapX(state.world, barrel.x - x), gapY(state.world, barrel.y - y)) < radius + BARREL_RADIUS) light(state, barrel, owner, BARREL_CHAIN)
  }
  // A blast cuts every line it reaches that is not its owner's.
  for (const crate of state.crates) {
    if (crate.carrier < 0 || sameSide(state, crate.carrier, owner)) continue
    if (hypot(gapX(state.world, crate.x - x), gapY(state.world, crate.y - y)) < radius + CRATE_RADIUS) cutLine(state, crate.carrier, crate.link)
  }
  for (const car of state.cars) {
    if (!car.alive) continue
    const dx = gapX(state.world, car.rig.x - x)
    const dy = gapY(state.world, car.rig.y - y)
    const d = hypot(dx, dy)
    const reach = radius + tuneOf(state, car).radius
    if (d >= reach) continue
    const share = 1 - d / reach
    // Its owner takes half; the owner's teammates take none.
    if (car.seat === owner || !sameSide(state, car.seat, owner)) hurt(state, car, damage * share * (car.seat === owner ? 0.5 : 1), owner, car.rig.x, car.rig.y)
    const push = 700 * share
    const nx = d > 1e-6 ? dx / d : 1
    const ny = d > 1e-6 ? dy / d : 0
    car.rig.vx += nx * push
    car.rig.vy += ny * push
    car.rig.w += (car.seat % 2 === 0 ? 1 : -1) * 6 * share
  }
}

// -- barrels -----------------------------------------------------------------------

/** A barrel's size: 32 across. */
export const BARREL_RADIUS = 16
/** Ticks between one barrel's blast and the next one along going up. */
const BARREL_CHAIN = 9
/** Ticks a barrel burns once the flamethrower or a ram has caught it. */
const BARREL_CATCH = 40
/** How hard a car must hit a barrel, in px/s, to set it off. */
const BARREL_RAM = 380

/** Set a standing barrel burning: it goes up in `fuse` ticks, for `owner`. */
function light(state: State, barrel: Barrel, owner: number, fuse: number): void {
  if (barrel.down > 0 || barrel.fuse > 0) return
  barrel.fuse = fuse
  if (owner >= 0) barrel.owner = owner
  state.events.push({ type: 'lit', x: barrel.x, y: barrel.y })
}

/** A standing barrel within `pad` of a point, if there is one. */
function barrelAt(state: State, x: number, y: number, pad: number): Barrel | undefined {
  const reach = BARREL_RADIUS + pad
  for (const barrel of state.barrels) {
    if (barrel.down > 0) continue
    const dx = gapX(state.world, x - barrel.x)
    const dy = gapY(state.world, y - barrel.y)
    if (dx * dx + dy * dy <= reach * reach) return barrel
  }
  return undefined
}

/** A bullet that meets a barrel stops in it and takes its damage off. */
function shootBarrel(state: State, bullet: Bullet): boolean {
  const barrel = barrelAt(state, bullet.x, bullet.y, 2)
  if (!barrel) return false
  state.events.push({ type: 'hit', seat: -1, by: bullet.owner, x: bullet.x, y: bullet.y, damage: 0 })
  if (barrel.fuse > 0) return true
  barrel.hp -= bullet.damage
  barrel.owner = bullet.owner
  if (barrel.hp <= 0) light(state, barrel, bullet.owner, 1)
  return true
}

/**
 * Barrels stand like rock: a car bounces off one. Hit hard enough, the
 * barrel catches, and whoever hit it owns the blast it is about to make.
 */
function collideBarrels(state: State, car: Car, tune: RacingTune): number {
  const rig = car.rig
  let hardest = 0
  for (const barrel of state.barrels) {
    if (barrel.down > 0) continue
    for (let disc = 0; disc < 2; disc += 1) {
      const along = disc === 0 ? tune.reach : -tune.reach
      const cx = rig.x + cos(rig.heading) * along
      const cy = rig.y + sin(rig.heading) * along
      const dx = gapX(state.world, cx - barrel.x)
      const dy = gapY(state.world, cy - barrel.y)
      // Where the barrel stands beside the car: across an edge, in a wraparound arena.
      const bx = cx - dx
      const by = cy - dy
      const touch = tune.radius + BARREL_RADIUS
      const d2 = dx * dx + dy * dy
      if (d2 >= touch * touch) continue
      const d = Math.sqrt(d2)
      const nx = d > 1e-6 ? dx / d : 1
      const ny = d > 1e-6 ? dy / d : 0
      const hit = resolveFixed(rig, tune, bx + nx * BARREL_RADIUS, by + ny * BARREL_RADIUS, nx, ny, touch - d, state.feel.wallBounce, state.feel.wallFriction)
      if (hit > hardest) hardest = hit
      if (hit > BARREL_RAM) light(state, barrel, car.seat, BARREL_CATCH / 2)
    }
  }
  return hardest
}

/** Burn down lit fuses, blow up those that run out, and stand blown barrels up again. */
function tickBarrels(state: State): void {
  const { rules } = state
  for (const barrel of state.barrels) {
    if (barrel.down > 0) {
      barrel.down -= 1
      // Not on top of a car: it waits for the spot to clear.
      if (barrel.down === 0) {
        for (const car of state.cars) if (car.alive && inCar(state, car, barrel.x, barrel.y, BARREL_RADIUS + 6)) barrel.down = TPS / 2
        if (barrel.down === 0) {
          barrel.hp = rules.barrelHp
          barrel.owner = -1
        }
      }
      continue
    }
    if (barrel.fuse === 0) continue
    barrel.fuse -= 1
    if (barrel.fuse > 0) continue
    barrel.down = Math.round(rules.barrelReturn * TPS)
    explode(state, barrel.x, barrel.y, rules.barrelRadius, rules.barrelDamage, barrel.owner, 'big')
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
  if (state.mode === 'flag' && carriedFlag(state, car.seat)) {
    car.carryDamage += damage
    if (car.carryDamage >= state.rules.flagDrop) dropFlag(state, car)
  }
}

// -- pickups --------------------------------------------------------------------------

const PICKUP_REACH = 54

const POWER_TABLE: ReadonlyArray<[PickupKind, number]> = [
  ['spread', 18], ['reverse', 13], ['flame', 12], ['oil', 15], ['bomb', 13], ['mine', 12], ['missile', 11], ['nitro', 16], ['emp', 8], ['shield', 9], ['repair', 14],
]
const SHRINE_TABLE: ReadonlyArray<[PickupKind, number]> = [
  ['missile', 30], ['bomb', 24], ['spread', 16], ['flame', 12], ['nitro', 14], ['shield', 10], ['repair', 16],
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
    const dx = gapX(state.world, pickup.x - x)
    const dy = gapY(state.world, pickup.y - y)
    if (dx * dx + dy * dy < 80 * 80) return true
  }
  for (const crate of state.crates) {
    const dx = gapX(state.world, crate.x - x)
    const dy = gapY(state.world, crate.y - y)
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
  state.pickups.push({ id: state.nextId, kind, x, y, spot, shrine, lane: -1 })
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

function spawnToken(state: State): void {
  const place = placeFor(state, state.world.tokens, nextInt(state, 10) < 3)
  if (place) addPickup(state, 'token', place.x, place.y, place.spot, false)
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
  let tokens = 0
  for (const pickup of state.pickups) {
    if (pickup.shrine) continue
    if (pickup.kind === 'gas') gas += 1
    else if (pickup.kind === 'token') tokens += 1
    else power += 1
  }
  if (state.mode === 'collect') {
    state.tokenTimer -= 1
    if (state.tokenTimer <= 0) {
      state.tokenTimer = Math.round(rules.tokenEvery * TPS)
      if (tokens < rules.maxTokens) spawnToken(state)
    }
  }
  if (state.mode === 'haul') {
    state.crateTimer -= 1
    if (state.crateTimer <= 0) {
      state.crateTimer = Math.round(rules.crateEvery * TPS)
      let loose = 0
      for (const crate of state.crates) if (crate.carrier < 0) loose += 1
      if (state.crates.length < rules.maxCrates + state.cars.length * rules.maxTow && loose < rules.maxCrates) spawnCrate(state)
    }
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
      if (!car.alive || (pickup.lane >= 0 && pickup.lane !== car.seat)) continue
      if (inCar(state, car, pickup.x, pickup.y, PICKUP_REACH - tuneOf(state, car).radius)) {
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

/** Below this much of a tank (percent) the driver is warned. */
export const LOW_FUEL = 25
/** How much of its power a car on fumes has. */
const FUMES_PACE = 0.6
/** How hard a missed beat on fumes drags, as a share of the brake. */
const FUMES_DRAG = 0.12
/** Ticks in one beat of a coughing engine: it catches for part of each beat. */
const COUGH_BEAT = 20

/**
 * Whether an engine on fumes catches on a tick: for a share of each beat
 * that shrinks as the fumes run out (from about three quarters to a fifth),
 * and jitters from beat to beat so it stutters rather than ticks. Integer
 * arithmetic on the tick only, so both machines agree.
 */
function engineCatchesAt(tick: number, car: Car, rules: Rules): boolean {
  const full = rules.fumesSeconds * TPS
  const share = full > 0 ? Math.max(0, Math.min(1, car.fumes / full)) : 0
  const beat = Math.floor(tick / COUGH_BEAT)
  const jitter = (Math.imul(beat + 1, 0x9e3779b1) ^ Math.imul(car.seat + 7, 0x85ebca6b)) >>> 0
  const wobble = ((jitter >>> 8) % 1000) / 1000
  const on = Math.round(COUGH_BEAT * (0.2 + 0.55 * share) * (0.7 + 0.6 * wobble))
  return tick - beat * COUGH_BEAT < on
}

function engineCatches(state: State, car: Car, rules: Rules): boolean {
  return engineCatchesAt(state.tick, car, rules)
}

/** Give a pickup to a car. False when the car has no use for it, so it stays for the other one. */
function grant(state: State, car: Car, kind: PickupKind, rules: Rules): boolean {
  switch (kind) {
    case 'gas':
      if (car.fuel >= 100) return false
      // A can is so much gas: a smaller share of a bigger tank.
      car.fuel = Math.min(100, car.fuel + rules.canFuel / tankFactor(modelOf(car.model)))
      car.fumes = rules.fumesSeconds * TPS
      return true
    case 'repair':
      if (car.hp >= maxHp(state, car)) return false
      car.hp = Math.min(maxHp(state, car), car.hp + rules.repairAmount)
      return true
    case 'token':
      car.score += 1
      checkWin(state)
      return true
    case 'shield':
      car.shield = Math.max(car.shield, Math.round(rules.shieldSeconds * TPS))
      car.burning = 0
      return true
    case 'spread':
    case 'reverse':
    case 'flame':
      car.mod = kind
      car.modTicks = Math.round(rules.modSeconds * TPS)
      return true
    default: {
      const charges = kind === 'oil' ? rules.oilCharges : kind === 'bomb' ? rules.bombCharges : kind === 'missile' ? rules.missileCharges : kind === 'mine' ? rules.mineCharges : kind === 'emp' ? rules.empCharges : rules.nitroCharges
      // The same again tops up; something new replaces what is held.
      car.charges = car.special === kind ? Math.min(car.charges + charges, charges * 2) : charges
      car.special = kind
      return true
    }
  }
}

// -- the other ways to win ----------------------------------------------------------------

/** How near a crate is to be hitched or hit, a flag to be taken, a pad to count. */
export const CRATE_RADIUS = 20
const CRATE_GRAB = 64
/** The tow line: from the car's tail to the first crate, and crate to crate. */
export const ROPE = 62
/** A line pulled past this many ropes' length by a snag breaks. */
const SNAG = 2.4
/** The ring round each side's base where crates are delivered and flags captured. */
export const BASE_RADIUS = 140
const FLAG_REACH = 62
/** How near a towed crate may come to the middle of the car towing it. */
const KEEP_OFF_CAR = 62
const CRATE_TOP_SPEED = 1400
/** A car is on a pad when its middle is this near the pad's. */
export const PAD_RADIUS = 90
/** And it is parked when slower than this. */
export const PARK_SPEED = 170

/** What a car's load leaves of its speed: each crate on the line, or the flag. */
function loadPace(state: State, car: Car): number {
  if (state.mode === 'haul' || state.mode === 'trial') {
    let pace = 1
    for (let i = 0; i < car.towing; i += 1) pace *= state.rules.towSlow
    return pace
  }
  if (state.mode === 'flag' && carriedFlag(state, car.seat)) return state.rules.flagSlow
  return 1
}

// Collect.

/** A wrecked car spills its share of tokens round where it died, for anyone to take. */
function spillTokens(state: State, car: Car): void {
  const share = state.rules.collectDrop / 100
  if (car.score <= 0 || share <= 0) return
  const count = Math.max(1, Math.floor(car.score * share))
  car.score -= count
  const { world } = state
  for (let i = 0; i < count; i += 1) {
    const angle = nextRandom(state) * Math.PI * 2
    const reach = 70 + nextRandom(state) * 150
    let x = wrapX(world, Math.round(car.rig.x + cos(angle) * reach))
    let y = wrapY(world, Math.round(car.rig.y + sin(angle) * reach))
    if (!discClear(world, x, y, 18)) {
      const place = placeFor(state, world.tokens, true)
      if (!place) continue
      x = place.x
      y = place.y
    }
    addPickup(state, 'token', x, y, -1, false)
  }
  state.events.push({ type: 'spilled', seat: car.seat, count, x: car.rig.x, y: car.rig.y })
}

// Haul.

function spawnCrate(state: State): void {
  const place = placeFor(state, state.world.crates, nextInt(state, 10) < 2)
  if (!place) return
  state.crates.push({ id: state.nextId, x: place.x, y: place.y, vx: 0, vy: 0, carrier: -1, link: 0, hold: state.rules.crateHold, guardSeat: -1, guardTicks: 0, lane: -1 })
  state.nextId += 1
}

/** Where a towed crate's line is tied: the car's tail, or the crate ahead of it. */
function anchorOf(state: State, crate: Crate): { x: number; y: number } | null {
  if (crate.link === 0) {
    const rig = state.cars[crate.carrier]!.rig
    return { x: rig.x - cos(rig.heading) * TAIL, y: rig.y - sin(rig.heading) * TAIL }
  }
  for (const other of state.crates) if (other.carrier === crate.carrier && other.link === crate.link - 1) return other
  return null
}

const crateFits = (world: ArenaWorld, x: number, y: number) => discClear(world, x, y, CRATE_RADIUS)

/**
 * One tick of a crate, by where it ends up: it coasts on what it had, the
 * line pulls it back to a rope's length from its anchor, it is kept clear of
 * the car and the crate ahead, rock stops it on one axis or both, and its
 * speed is then whatever that move came to. So a towed crate trails, swings
 * wide on a turn, and drags to a stop when the car does; a loose one slides
 * to a halt.
 */
function stepCrate(state: State, crate: Crate, anchor: { x: number; y: number } | null): void {
  const { world } = state
  const x0 = crate.x
  const y0 = crate.y
  let x = x0 + crate.vx * DT
  let y = y0 + crate.vy * DT
  // Across an edge of a wraparound arena the line is the short one: the anchor is taken where it is nearest the crate.
  if (anchor && world.wrap) anchor = { x: x + gapX(world, anchor.x - x), y: y + gapY(world, anchor.y - y) }
  if (anchor) {
    const dx = x - anchor.x
    const dy = y - anchor.y
    const d = hypot(dx, dy)
    if (d > ROPE) {
      x = anchor.x + (dx * ROPE) / d
      y = anchor.y + (dy * ROPE) / d
    }
    // Never through what it is tied to: the car's body, or the crate ahead.
    const rig = state.cars[crate.carrier]!.rig
    const from = crate.link === 0 ? rig : anchor
    const gap = crate.link === 0 ? KEEP_OFF_CAR : CRATE_RADIUS * 2
    const fx = x - gapX(world, x - from.x)
    const fy = y - gapY(world, y - from.y)
    const ox = x - fx
    const oy = y - fy
    const o = hypot(ox, oy)
    if (o < gap) {
      const nx = o > 1e-6 ? ox / o : -cos(rig.heading)
      const ny = o > 1e-6 ? oy / o : -sin(rig.heading)
      x = fx + nx * gap
      y = fy + ny * gap
    }
  }
  if (!crateFits(world, x, y)) {
    if (crateFits(world, x, y0)) y = y0
    else if (crateFits(world, x0, y)) x = x0
    else {
      x = x0
      y = y0
    }
  }
  // Dragged over the ground: what it carries on fades fast. A crate pushed
  // clear of the car in one go is not thrown by it.
  const damp = anchor ? 0.94 : 0.9
  crate.vx = ((x - x0) / DT) * damp
  crate.vy = ((y - y0) / DT) * damp
  const speed = hypot(crate.vx, crate.vy)
  if (speed > CRATE_TOP_SPEED) {
    crate.vx *= CRATE_TOP_SPEED / speed
    crate.vy *= CRATE_TOP_SPEED / speed
  }
  crate.x = wrapX(world, x)
  crate.y = wrapY(world, y)
  if (anchor && hypot(x - anchor.x, y - anchor.y) > ROPE * SNAG) cutLine(state, crate.carrier, crate.link)
}

/** Cut a car's line at a link: that crate and every one behind it come loose. */
function cutLine(state: State, seat: number, from: number): void {
  let first: Crate | null = null
  for (const crate of state.crates) {
    if (crate.carrier !== seat || crate.link < from) continue
    if (!first || crate.link < first.link) first = crate
    crate.carrier = -1
    crate.link = 0
    crate.hold = state.rules.crateHold
    crate.guardSeat = seat
    crate.guardTicks = TPS
  }
  const car = state.cars[seat]
  if (car) car.towing = Math.min(car.towing, from)
  if (first) state.events.push({ type: 'loose', seat, x: first.x, y: first.y })
}

/** A bullet meeting a crate: it stops there, and wears down the line of a crate someone else is towing. */
function shootCrate(state: State, bullet: Bullet): boolean {
  const reach = CRATE_RADIUS + 4
  for (const crate of state.crates) {
    // Your own crates let your bullets through: a reverse gun fires over them.
    if (crate.carrier >= 0 && sameSide(state, crate.carrier, bullet.owner)) continue
    const dx = gapX(state.world, bullet.x - crate.x)
    const dy = gapY(state.world, bullet.y - crate.y)
    if (dx * dx + dy * dy >= reach * reach) continue
    if (crate.carrier >= 0) {
      crate.hold -= bullet.damage
      if (crate.hold <= 0) cutLine(state, crate.carrier, crate.link)
    } else {
      crate.vx += bullet.vx * 0.04
      crate.vy += bullet.vy * 0.04
    }
    state.events.push({ type: 'hit', seat: -1, by: bullet.owner, x: bullet.x, y: bullet.y, damage: 0 })
    return true
  }
  return false
}

function runCrates(state: State): void {
  const { rules, world } = state
  // Driving over a loose crate hitches it, at the front of the line.
  for (const crate of state.crates) {
    if (crate.guardTicks > 0) {
      crate.guardTicks -= 1
      if (crate.guardTicks === 0) crate.guardSeat = -1
    }
    if (crate.carrier >= 0) continue
    for (const car of state.cars) {
      if (!car.alive || car.towing >= rules.maxTow || crate.guardSeat === car.seat) continue
      if ((crate.lane >= 0 && crate.lane !== car.seat) || car.rig.z > AIR_OVER) continue
      const dx = gapX(state.world, crate.x - car.rig.x)
      const dy = gapY(state.world, crate.y - car.rig.y)
      if (dx * dx + dy * dy >= CRATE_GRAB * CRATE_GRAB) continue
      for (const other of state.crates) if (other.carrier === car.seat) other.link += 1
      crate.carrier = car.seat
      crate.link = 0
      crate.hold = rules.crateHold
      car.towing += 1
      state.events.push({ type: 'hitched', seat: car.seat, x: crate.x, y: crate.y })
      break
    }
  }
  // Towed crates move link by link, so each follows where the one ahead now is.
  for (let link = 0; link < rules.maxTow; link += 1) {
    for (const crate of state.crates) {
      if (crate.carrier < 0 || crate.link !== link) continue
      stepCrate(state, crate, anchorOf(state, crate))
    }
  }
  for (const crate of state.crates) if (crate.carrier < 0 && (crate.vx !== 0 || crate.vy !== 0)) stepCrate(state, crate, null)

  // A towed crate inside its car's base is delivered; the line closes up behind it.
  for (let i = 0; i < state.crates.length; ) {
    const crate = state.crates[i]!
    // In a trial every car hauls to the one base, the red one: the same course for each.
    const base = crate.carrier >= 0 ? world.bases[state.trial ? 0 : teamOf(state, crate.carrier)] : undefined
    if (!base || hypot(gapX(state.world, crate.x - base.x), gapY(state.world, crate.y - base.y)) >= BASE_RADIUS) {
      i += 1
      continue
    }
    state.crates.splice(i, 1)
    const car = state.cars[crate.carrier]!
    for (const other of state.crates) if (other.carrier === car.seat && other.link > crate.link) other.link -= 1
    car.towing -= 1
    car.score += 1
    state.events.push({ type: 'delivered', seat: car.seat, x: crate.x, y: crate.y })
    checkWin(state)
  }
}

// Capture the flag.

export function carriedFlag(state: State, seat: number): Flag | undefined {
  return state.flags.find((flag) => flag.carrier === seat)
}

function sendHome(state: State, flag: Flag): void {
  const base = state.world.bases[flag.seat]!
  flag.x = base.x
  flag.y = base.y
  flag.home = true
  flag.carrier = -1
  flag.returnTicks = 0
}

function dropFlag(state: State, car: Car): void {
  const flag = carriedFlag(state, car.seat)
  if (!flag) return
  car.carryDamage = 0
  flag.carrier = -1
  flag.x = car.rig.x
  flag.y = car.rig.y
  flag.guardSeat = car.seat
  flag.guardTicks = TPS
  // Down a pit or against rock nobody could reach it: it goes straight home.
  if (!discClear(state.world, flag.x, flag.y, 10)) {
    sendHome(state, flag)
    state.events.push({ type: 'flag', seat: -1, flag: flag.seat, action: 'returned', x: flag.x, y: flag.y })
    return
  }
  flag.returnTicks = Math.round(state.rules.flagReturn * TPS)
  state.events.push({ type: 'flag', seat: car.seat, flag: flag.seat, action: 'dropped', x: flag.x, y: flag.y })
}

function runFlags(state: State): void {
  const { world } = state
  for (const flag of state.flags) {
    if (flag.guardTicks > 0) {
      flag.guardTicks -= 1
      if (flag.guardTicks === 0) flag.guardSeat = -1
    }
    if (flag.carrier >= 0) {
      const car = state.cars[flag.carrier]!
      flag.x = car.rig.x
      flag.y = car.rig.y
      // Home with their flag, while your own is home too: a capture.
      const own = state.flags[teamOf(state, car.seat)]
      const base = world.bases[teamOf(state, car.seat)]!
      if (own && own.home && hypot(gapX(state.world, car.rig.x - base.x), gapY(state.world, car.rig.y - base.y)) < BASE_RADIUS) {
        car.score += 1
        car.carryDamage = 0
        sendHome(state, flag)
        state.events.push({ type: 'flag', seat: car.seat, flag: flag.seat, action: 'captured', x: car.rig.x, y: car.rig.y })
        checkWin(state)
      }
      continue
    }
    if (!flag.home) {
      flag.returnTicks -= 1
      if (flag.returnTicks <= 0) {
        sendHome(state, flag)
        state.events.push({ type: 'flag', seat: -1, flag: flag.seat, action: 'returned', x: flag.x, y: flag.y })
        continue
      }
    }
    for (const car of state.cars) {
      if (!car.alive || hypot(gapX(state.world, car.rig.x - flag.x), gapY(state.world, car.rig.y - flag.y)) >= FLAG_REACH) continue
      if (teamOf(state, car.seat) === flag.seat) {
        // Your own side's flag, dropped: touching it sends it home.
        if (flag.home) continue
        sendHome(state, flag)
        state.events.push({ type: 'flag', seat: car.seat, flag: flag.seat, action: 'returned', x: car.rig.x, y: car.rig.y })
        break
      }
      if (flag.guardSeat === car.seat || carriedFlag(state, car.seat)) continue
      flag.carrier = car.seat
      flag.home = false
      car.carryDamage = 0
      state.events.push({ type: 'flag', seat: car.seat, flag: flag.seat, action: 'taken', x: flag.x, y: flag.y })
      break
    }
  }
}

// Control the bases.

function runPads(state: State): void {
  const need = Math.max(1, Math.round(state.rules.captureSeconds * TPS))
  state.pads.forEach((pad, index) => {
    // The side parked on it, and how many sides are: teammates together count once.
    let on = -1
    let count = 0
    for (const car of state.cars) {
      if (!car.alive) continue
      if (hypot(gapX(state.world, car.rig.x - pad.x), gapY(state.world, car.rig.y - pad.y)) >= PAD_RADIUS) continue
      if (hypot(car.rig.vx, car.rig.vy) >= PARK_SPEED) continue
      const side = teamOf(state, car.seat)
      if (side === on) continue
      on = side
      count += 1
    }
    if (count === 1 && pad.owner !== on) {
      if (pad.by !== on) {
        pad.by = on
        pad.progress = 0
      }
      pad.progress += 1
      if (pad.progress >= need) {
        pad.progress = 0
        // The other car's pad goes grey first; a grey one becomes yours.
        if (pad.owner >= 0) {
          pad.owner = -1
          state.events.push({ type: 'pad', seat: on, pad: index, action: 'grey', x: pad.x, y: pad.y })
        } else {
          pad.owner = on
          state.events.push({ type: 'pad', seat: on, pad: index, action: 'taken', x: pad.x, y: pad.y })
        }
      }
    } else if (count === 0 || (count === 1 && pad.owner === on)) {
      // Nobody taking it: what was done drains away. Two cars on it: it holds.
      pad.progress = Math.max(0, pad.progress - 2)
      if (pad.progress === 0) pad.by = -1
    }
  })
  // A held pad scores for its side, kept on the side's first car (seat 0 is red, 1 blue).
  for (const pad of state.pads) {
    if (pad.owner < 0) continue
    const car = state.cars[pad.owner]!
    car.scoreTicks += 1
    if (car.scoreTicks >= TPS) {
      car.scoreTicks -= TPS
      car.score += 1
      checkWin(state)
    }
  }
}

// Where to go.

export interface Objective {
  x: number
  y: number
  /** Stop there, rather than drive through. */
  park: boolean
  what: 'gas' | 'token' | 'crate' | 'home' | 'flag' | 'pad' | 'car' | 'gate'
}

/**
 * Where a car should be heading to score in this mode, or null when the
 * mode has nothing to go to (a deathmatch, or every pad already held). The
 * computer driver steers by it, and each player's view points at it.
 */
export function objectiveFor(state: State, seat: number): Objective | null {
  const car = state.cars[seat]
  const foe = nearestFoe(state, seat)
  if (!car) return null
  const { x, y } = car.rig
  const far = (px: number, py: number) => hypot(gapX(state.world, px - x), gapY(state.world, py - y))
  const side = teamOf(state, seat)
  const home = state.world.bases[side % state.world.bases.length]!
  // Low on gas, in any mode, the nearest can comes first: a dry car scores nothing.
  if (car.alive && car.fuel <= LOW_FUEL) {
    let best: Objective | null = null
    let bestD = Infinity
    for (const pickup of state.pickups) {
      if (pickup.kind !== 'gas') continue
      const d = far(pickup.x, pickup.y)
      if (d < bestD) {
        bestD = d
        best = { x: pickup.x, y: pickup.y, park: false, what: 'gas' }
      }
    }
    if (best) return best
  }
  switch (state.mode) {
    case 'trial': {
      const plan = state.trial
      if (!plan || car.finish >= 0) return null
      // The nearest of what is left to do: the next gate, a token, a crate; home once the line is full or nothing else is left.
      let best: Objective | null = null
      let bestD = Infinity
      const gate = plan.gates[car.gate]
      if (gate) {
        best = { x: gate.x, y: gate.y, park: false, what: 'gate' }
        bestD = far(gate.x, gate.y)
      }
      for (const pickup of state.pickups) {
        if (pickup.lane !== seat) continue
        const d = far(pickup.x, pickup.y)
        if (d < bestD) {
          bestD = d
          best = { x: pickup.x, y: pickup.y, park: false, what: 'token' }
        }
      }
      if (car.towing < state.rules.maxTow) {
        for (const crate of state.crates) {
          if (crate.lane !== seat || crate.carrier >= 0 || crate.guardSeat === seat) continue
          const d = far(crate.x, crate.y)
          if (d < bestD) {
            bestD = d
            best = { x: crate.x, y: crate.y, park: false, what: 'crate' }
          }
        }
      }
      const base = state.world.bases[0]!
      if (car.towing > 0 && (!best || car.towing >= state.rules.maxTow)) return { x: base.x, y: base.y, park: false, what: 'home' }
      return best
    }
    case 'collect': {
      let best: Objective | null = null
      let bestD = Infinity
      for (const pickup of state.pickups) {
        if (pickup.kind !== 'token') continue
        const d = far(pickup.x, pickup.y)
        if (d < bestD) {
          bestD = d
          best = { x: pickup.x, y: pickup.y, park: false, what: 'token' }
        }
      }
      return best
    }
    case 'haul': {
      if (car.towing >= state.rules.maxTow) return { x: home.x, y: home.y, park: false, what: 'home' }
      let crate: Crate | null = null
      let crateD = Infinity
      for (const c of state.crates) {
        if (c.carrier >= 0 || c.guardSeat === seat) continue
        const d = far(c.x, c.y)
        if (d < crateD) {
          crateD = d
          crate = c
        }
      }
      if (car.towing > 0 && (!crate || crateD > 900)) return { x: home.x, y: home.y, park: false, what: 'home' }
      if (crate) return { x: crate.x, y: crate.y, park: false, what: 'crate' }
      // Nothing loose: go after the nearest car towing something away.
      let tower: Car | undefined
      let towerD = Infinity
      for (const other of state.cars) {
        if (!other.alive || other.towing === 0 || sameSide(state, other.seat, seat)) continue
        const d = far(other.rig.x, other.rig.y)
        if (d < towerD) {
          towerD = d
          tower = other
        }
      }
      if (tower) return { x: tower.rig.x, y: tower.rig.y, park: false, what: 'car' }
      return null
    }
    case 'flag': {
      const mine = state.flags[side]
      const theirs = state.flags[1 - side]
      if (!mine || !theirs) return null
      if (theirs.carrier === seat) return { x: home.x, y: home.y, park: false, what: 'home' }
      const thief = mine.carrier >= 0 ? state.cars[mine.carrier] : undefined
      if (thief) return { x: thief.rig.x, y: thief.rig.y, park: false, what: 'car' }
      if (!mine.home) return { x: mine.x, y: mine.y, park: false, what: 'flag' }
      if (theirs.carrier < 0) return { x: theirs.x, y: theirs.y, park: false, what: 'flag' }
      return null
    }
    case 'bases': {
      let best: Objective | null = null
      let bestD = Infinity
      for (const pad of state.pads) {
        if (pad.owner === side) continue
        // A pad already part-taken is worth finishing.
        const d = far(pad.x, pad.y) * (pad.by === side ? 0.5 : 1)
        if (d < bestD) {
          bestD = d
          best = { x: pad.x, y: pad.y, park: true, what: 'pad' }
        }
      }
      return best
    }
    default:
      return null
  }
}

// -- death, respawn and the end ---------------------------------------------------------

function wreck(state: State, car: Car, cause: 'weapon' | 'pit'): void {
  car.alive = false
  car.hp = 0
  car.deaths += 1
  // A trial does not make a driver wait long: the clock is punishment enough.
  car.respawn = Math.round((state.mode === 'trial' ? Math.min(1, state.rules.respawnSeconds) : state.rules.respawnSeconds) * TPS)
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
  if (state.mode === 'collect') spillTokens(state, car)
  if ((state.mode === 'haul' || state.mode === 'trial') && car.towing > 0) cutLine(state, car.seat, 0)
  if (state.mode === 'flag') dropFlag(state, car)
  if (killer) checkWin(state)
}

function settleDeaths(state: State): void {
  for (const car of state.cars) if (car.alive && car.hp <= 0) wreck(state, car, 'weapon')
}

/** Where a wrecked car comes back in a trial: on the last gate it went through, facing the next, or at the start. */
function trialPlace(state: State, car: Car): { x: number; y: number; heading: number } {
  const start = state.world.spawns[0]!
  const plan = state.trial
  const last = plan?.gates[car.gate - 1]
  if (!plan || !last || !discClear(state.world, last.x, last.y, 30)) return { x: start.x, y: start.y, heading: (start.angle * Math.PI) / 180 }
  const next = plan.gates[car.gate] ?? state.world.bases[0]!
  return { x: last.x, y: last.y, heading: atan2(next.y - last.y, next.x - last.x) }
}

function respawnCar(state: State, car: Car): void {
  const { world, rules } = state
  if (state.mode === 'trial') {
    const place = trialPlace(state, car)
    seatRacingCar(car.rig, place.x, place.y, place.heading)
    car.alive = true
    car.hp = maxHp(state, car)
    car.spinGuard = 0
    endDrift(car)
    car.zipTicks = 0
    car.zipGuard = 0
    state.events.push({ type: 'respawn', seat: car.seat })
    return
  }
  // The starting spot whose nearest car on another side is farthest off.
  let best = world.spawns[car.seat % world.spawns.length]!
  let bestDistance = -1
  for (const spawn of world.spawns) {
    let d = Infinity
    for (const other of state.cars) {
      if (!other.alive || sameSide(state, other.seat, car.seat)) continue
      d = Math.min(d, hypot(gapX(state.world, spawn.x - other.rig.x), gapY(state.world, spawn.y - other.rig.y)))
    }
    if (d === Infinity) d = 0
    if (d > bestDistance) {
      bestDistance = d
      best = spawn
    }
  }
  const place = startPlace(state, best, car.seat)
  seatRacingCar(car.rig, place.x, place.y, (best.angle * Math.PI) / 180)
  car.alive = true
  car.hp = maxHp(state, car)
  car.fuel = Math.max(car.fuel, rules.respawnFuel)
  car.fumes = rules.fumesSeconds * TPS
  car.shield = 2 * TPS
  car.mod = 'none'
  car.modTicks = 0
  car.special = 'none'
  car.charges = 0
  car.nitroTicks = 0
  car.gunCooldown = 0
  car.spinGuard = 0
  endDrift(car)
  car.carryDamage = 0
  car.burning = 0
  car.burnBy = -1
  car.stalled = 0
  car.zipTicks = 0
  car.zipGuard = 0
  state.events.push({ type: 'respawn', seat: car.seat })
}

/** What wins this match: kills in a deathmatch, the mode's score otherwise. */
export function scoreOf(state: State, car: Car): number {
  return state.mode === 'deathmatch' ? car.kills : car.score
}

/** The side alone in front, or -1 when the best are level. */
function leader(state: State): number {
  let best = -1
  let bestScore = -Infinity
  let level = false
  for (let side = 0; side < sideCount(state); side += 1) {
    const score = sideScore(state, side)
    if (score > bestScore) {
      bestScore = score
      best = side
      level = false
    } else if (score === bestScore) level = true
  }
  return level ? -1 : best
}

function checkWin(state: State): void {
  // A trial is not won on points: `runTrial` ends it.
  if (state.over || state.mode === 'trial') return
  const target = modeInfo(state.mode).target(state.rules)
  for (let side = 0; side < sideCount(state); side += 1) {
    if (sideScore(state, side) >= target) return finish(state, side)
  }
  if (state.overtime) {
    const ahead = leader(state)
    if (ahead >= 0) finish(state, ahead)
  }
}

/** `side` is the winning side: a seat in a free-for-all, red (0) or blue (1) in a team mode; -1 for a trial nobody won. */
function finish(state: State, side: number): void {
  state.over = true
  state.winner = side
  state.events.push({ type: 'won', seat: side })
}

// The time trial.

/** After the first car is home the rest have this long, and no longer. */
const TRIAL_GRACE = 15 * TPS

/**
 * One tick of a trial: each car still driving goes through its next gate if
 * it is on it, and is home the moment nothing is left for it to do. The
 * trial is over when every car is home, or the clock says so.
 */
function runTrial(state: State): void {
  const plan = state.trial
  if (!plan || state.over) return
  const needs = trialNeeds(plan)
  let driving = 0
  for (const car of state.cars) {
    if (car.finish >= 0) continue
    const gate = car.alive ? plan.gates[car.gate] : undefined
    if (gate) {
      const dx = gapX(state.world, car.rig.x - gate.x)
      const dy = gapY(state.world, car.rig.y - gate.y)
      if (dx * dx + dy * dy < GATE_RADIUS * GATE_RADIUS) {
        car.gate += 1
        car.score += 1
        state.events.push({ type: 'gate', seat: car.seat, gate: car.gate, of: plan.gates.length, x: gate.x, y: gate.y })
      }
    }
    if (car.score < needs) {
      driving += 1
      continue
    }
    car.finish = state.tick
    state.events.push({ type: 'finished', seat: car.seat, ticks: trialTicks(state, car) })
    if (state.clock > TRIAL_GRACE) state.clock = TRIAL_GRACE
  }
  if (driving === 0) endTrial(state)
}

/** The fastest car home wins; two home on the same tick, or none home at all, and nobody does. */
function endTrial(state: State): void {
  if (state.over) return
  let best = -1
  let bestTick = Infinity
  let level = false
  for (const car of state.cars) {
    if (car.finish < 0) continue
    if (car.finish < bestTick) {
      bestTick = car.finish
      best = car.seat
      level = false
    } else if (car.finish === bestTick) level = true
  }
  finish(state, level ? -1 : best)
}

function runClock(state: State): void {
  if (state.clock < 0 || state.over) return
  if (state.clock > 0) state.clock -= 1
  if (state.mode === 'trial') {
    if (state.clock === 0) endTrial(state)
    return
  }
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
    mines: state.mines,
    slicks: state.slicks,
    pickups: state.pickups,
    tokenTimer: state.tokenTimer,
    crateTimer: state.crateTimer,
    crates: state.crates,
    flags: state.flags,
    pads: state.pads,
    barrels: state.barrels,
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
  h = mixInt(h, state.mines.length)
  for (const mine of state.mines) {
    h = mixFloat(h, mine.x)
    h = mixFloat(h, mine.y)
    h = mixInt(h, mine.arm)
  }
  h = mixInt(h, state.slicks.length)
  h = mixInt(h, state.pickups.length)
  h = mixInt(h, state.nextId)
  for (const car of state.cars) {
    h = mixInt(h, car.model)
    h = mixInt(h, car.paint)
    h = mixFloat(h, car.rig.x)
    h = mixFloat(h, car.rig.y)
    h = mixFloat(h, car.rig.heading)
    h = mixFloat(h, car.hp)
    h = mixFloat(h, car.fuel)
    h = mixFloat(h, car.fumes)
    h = mixInt(h, car.kills)
    h = mixInt(h, car.alive ? 1 : 0)
    h = mixInt(h, car.charges)
    h = mixInt(h, car.score)
    h = mixInt(h, car.scoreTicks)
    h = mixInt(h, car.towing)
    h = mixInt(h, car.burning)
    h = mixInt(h, car.stalled)
    h = mixInt(h, car.shield)
    h = mixFloat(h, car.rig.z)
    h = mixInt(h, car.zipTicks)
    h = mixInt(h, car.gate)
    h = mixInt(h, car.finish)
    h = mixInt(h, car.name.length)
    for (let i = 0; i < car.name.length; i += 1) h = mixInt(h, car.name.charCodeAt(i))
  }
  for (const crate of state.crates) {
    h = mixFloat(h, crate.x)
    h = mixFloat(h, crate.y)
    h = mixInt(h, crate.carrier)
    h = mixInt(h, crate.link)
  }
  for (const flag of state.flags) {
    h = mixFloat(h, flag.x)
    h = mixFloat(h, flag.y)
    h = mixInt(h, flag.carrier)
    h = mixInt(h, flag.home ? 1 : 0)
  }
  for (const pad of state.pads) {
    h = mixInt(h, pad.owner)
    h = mixInt(h, pad.by)
    h = mixInt(h, pad.progress)
  }
  for (const barrel of state.barrels) {
    h = mixFloat(h, barrel.hp)
    h = mixInt(h, barrel.fuse)
    h = mixInt(h, barrel.owner)
    h = mixInt(h, barrel.down)
  }
  return h >>> 0
}

/** Where a car is, for anyone who needs to aim at one: the renderer, the computer. */
export function carPose(car: Car): { x: number; y: number; heading: number } {
  return { x: car.rig.x, y: car.rig.y, heading: car.rig.heading }
}
