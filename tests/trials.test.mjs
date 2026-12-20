// Zippers, ramps and the time trial: a zipper throws a car along its chevrons
// and harder off the gas; a ramp sends a fast car over rock and pits; and a
// trial is one course for every car, each on its own, against the clock.

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BUILTIN_ARENAS,
  GATE_RADIUS,
  RAMP_LENGTH,
  TILE,
  TPS,
  TRIAL_COURSES,
  WALL_TOP,
  blankArena,
  buildArena,
  buildMatch,
  decodeGround,
  defaultRules,
  drainEvents,
  encodeGround,
  fingerprint,
  groundIndex,
  normalizeArena,
  normalizeCars,
  normalizeSetup,
  objectiveFor,
  pack,
  restore,
  snapshot,
  step,
  trialClock,
  trialNeeds,
  trialProgress,
  trialTicks,
} from '../dist/sim/index.js'
import { createBot } from '../dist/bot.js'
import { arenaProblems } from '../dist/editor/paint.js'
import { RAMP_RISE, rampRise } from '../dist/render/three/ground.js'

const keys = (over = {}) => pack({ left: false, right: false, gas: false, brake: false, fire: false, special: false, handbrake: false, ...over })
const GAS = keys({ gas: true })

/**
 * A strip of tarmac, 60 tiles by 30, with spots and painted ground:
 * `paint` is [col, row, col, row, ground] boxes. Car 1 starts at (300, 600)
 * facing east.
 */
function strip(spots, paint = []) {
  const arena = blankArena('strip', 60, 30, 't')
  const cells = decodeGround(arena)
  for (const [c0, r0, c1, r1, char] of paint) {
    for (let r = r0; r <= r1; r += 1) for (let c = c0; c <= c1; c += 1) cells[r * arena.cols + c] = groundIndex(char)
  }
  arena.ground = encodeGround(cells, arena.cols, arena.rows)
  arena.spawns = [{ x: 300, y: 600, angle: 0 }, { x: 300, y: 1000, angle: 0 }]
  arena.spots = spots
  return normalizeArena(arena)
}

/** A match on an arena with the count over and nothing lying about, so only what a test puts there is there. */
function match(arena, over = {}) {
  const state = buildMatch(5, normalizeSetup({ arena, rules: defaultRules(), ...over }))
  // A trial's time runs from the end of the count, so it keeps its count.
  if (state.mode !== 'trial') {
    state.countdown = 0
    state.pickups.length = 0
    for (const key of ['gasTimer', 'powerTimer', 'shrineTimer', 'tokenTimer', 'crateTimer']) state[key] = 1e9
  }
  drainEvents(state)
  return state
}

function run(state, ticks, input = () => 0) {
  const events = []
  for (let t = 0; t < ticks && !state.over; t += 1) {
    step(state, state.cars.map((car) => input(car.seat, t)))
    events.push(...drainEvents(state))
  }
  return events
}

/** Car 1, already moving east at `speed`, from x. */
function rolling(state, x, speed) {
  const rig = state.cars[0].rig
  rig.x = x
  rig.vx = speed
  return rig
}

// -- zippers ----------------------------------------------------------------------------

/** Drive at a zipper 500 px on, and report how much speed the tick it was met on added. */
function zipped(gasAtIt) {
  const state = match(strip([{ kind: 'zipper', x: 820, y: 620, angle: 0 }]))
  const rig = rolling(state, 300, 300)
  for (let t = 0; t < 400; t += 1) {
    const before = rig.vx
    const coast = !gasAtIt && rig.x > 700
    step(state, [coast ? 0 : GAS, 0])
    const zip = drainEvents(state).find((e) => e.type === 'zip')
    if (zip) return { gain: rig.vx - before, zip, car: state.cars[0], state }
  }
  assert.fail('the car never met the zipper')
}

test('a zipper throws a car along its chevrons, and gives its engine more for a moment', () => {
  const { gain, zip, car, state } = zipped(true)
  assert.equal(zip.strong, false)
  assert.ok(gain > state.rules.zipperKick * 0.9 && gain < state.rules.zipperKick * 1.2, `gained ${gain}`)
  assert.ok(car.zipTicks > TPS, 'the engine runs hot for over a second')
  // One zipper, one kick: sitting on it does not keep kicking.
  const again = run(state, 20, () => GAS).filter((e) => e.type === 'zip')
  assert.equal(again.length, 0)
})

test('met off the gas, a zipper is worth a good half more', () => {
  const on = zipped(true)
  const off = zipped(false)
  assert.equal(off.zip.strong, true)
  assert.ok(off.gain > on.gain * 1.4, `${off.gain} off the gas, ${on.gain} on it`)
  assert.ok(off.car.zipTicks > on.car.zipTicks)
})

test('a zipper points where it was aimed, and a car in the air goes over it', () => {
  const state = match(strip([{ kind: 'zipper', x: 500, y: 620, angle: 90 }]))
  const rig = rolling(state, 500, 0)
  rig.y = 620
  run(state, 1)
  assert.ok(rig.vy > 300, `thrown south at ${rig.vy}`)

  const flying = match(strip([{ kind: 'zipper', x: 500, y: 620, angle: 90 }]))
  const up = rolling(flying, 500, 0)
  up.y = 620
  up.z = 60
  const events = run(flying, 3)
  assert.equal(events.filter((e) => e.type === 'zip').length, 0)
})

test('only a zipper and a ramp keep an angle, in fifteen-degree steps', () => {
  const arena = strip([
    { kind: 'zipper', x: 500, y: 620, angle: 47 },
    { kind: 'ramp', x: 700, y: 620, angle: -90 },
    { kind: 'gas', x: 900, y: 620, angle: 90 },
    { kind: 'gate', x: 1100, y: 620, angle: 30 },
  ])
  const by = Object.fromEntries(arena.spots.map((spot) => [spot.kind, spot]))
  assert.equal(by.zipper.angle, 45)
  assert.equal(by.ramp.angle, 270)
  assert.equal('angle' in by.gas, false)
  assert.equal('angle' in by.gate, false)
  const world = buildArena(arena)
  assert.equal(world.zippers.length, 1)
  assert.equal(world.ramps.length, 1)
  assert.equal(world.gates.length, 1)
})

// -- ramps ------------------------------------------------------------------------------

const RAMP = { kind: 'ramp', x: 900, y: 620, angle: 0 }

test('a fast car leaves a ramp, flies, and comes down', () => {
  const state = match(strip([RAMP]))
  const rig = rolling(state, 700, 700)
  const events = run(state, 90, () => GAS)
  const jump = events.find((e) => e.type === 'jump')
  const land = events.find((e) => e.type === 'land')
  assert.ok(jump && land, 'it jumped and it landed')
  assert.ok(jump.lift > 300 && jump.lift <= 600, `lift ${jump.lift}`)
  assert.ok(land.x - jump.x > 300, `flew ${land.x - jump.x} px`)
  assert.equal(rig.z, 0)
  // Against the ramp's arrow it is only a bump in the road.
  const back = match(strip([RAMP]))
  const other = rolling(back, 1100, -700)
  other.heading = Math.PI
  assert.equal(run(back, 60, () => GAS).filter((e) => e.type === 'jump').length, 0)
})

test('a jump clears a wall that stops a slow car', () => {
  const wall = [[27, 0, 28, 29, 'c']]
  const fast = match(strip([RAMP], wall))
  const rig = rolling(fast, 700, 700)
  run(fast, 90, () => GAS)
  assert.ok(rig.x > 29 * TILE + 40, `the fast car is past the wall at ${rig.x}`)

  const slow = match(strip([RAMP], wall))
  const crawl = rolling(slow, 700, 160)
  run(slow, 240, (seat, t) => (t < 40 ? 0 : 0))
  assert.ok(crawl.x < 27 * TILE, `the slow car is stopped by it at ${crawl.x}`)
})

test('a car that comes down over rock skids across the top and drops off the far side', () => {
  // Rock from just past where a jump is high enough, far further than a jump carries.
  const state = match(strip([RAMP], [[26, 0, 40, 29, '#']]))
  const rig = rolling(state, 700, 700)
  let onTop = 0
  for (let t = 0; t < 400; t += 1) {
    step(state, [GAS, 0])
    if (rig.z === WALL_TOP) onTop += 1
  }
  assert.ok(onTop > 10, `it rode the top for ${onTop} ticks`)
  assert.ok(rig.x > 41 * TILE, `and ran off the far side, to ${rig.x}`)
  assert.equal(rig.z, 0)
  assert.equal(state.cars[0].alive, true)
})

test('a jump carries a car over a pit that swallows a slow one', () => {
  const pit = [[24, 0, 29, 29, 'p']]
  const fast = match(strip([RAMP], pit))
  rolling(fast, 700, 700)
  const events = run(fast, 90, (seat) => (seat === 0 ? GAS : 0))
  assert.equal(events.filter((e) => e.type === 'killed').length, 0)
  assert.ok(fast.cars[0].rig.x > 30 * TILE)

  const slow = match(strip([RAMP], pit))
  rolling(slow, 700, 200)
  const fell = run(slow, 200, (seat) => (seat === 0 ? GAS : 0)).find((e) => e.type === 'killed')
  assert.equal(fell?.cause, 'pit')
})

test('a car in the air is over the cars and the bullets on the ground', () => {
  const state = match(strip([RAMP]))
  const rig = rolling(state, 700, 700)
  // Car 2 parked in the flight path.
  const parked = state.cars[1].rig
  parked.x = 1100
  parked.y = 620
  rig.y = 620
  const hp = state.cars[1].hp
  const events = run(state, 60, () => GAS)
  assert.equal(events.filter((e) => e.type === 'crash').length, 0)
  assert.equal(state.cars[1].hp, hp)
  assert.ok(rig.x > 1200)
})

test('the 3D view stands a car on the slope of a ramp', () => {
  const world = buildArena(strip([RAMP]))
  assert.equal(rampRise(world, RAMP.x - RAMP_LENGTH / 2, RAMP.y), 0)
  assert.equal(rampRise(world, RAMP.x + RAMP_LENGTH / 2, RAMP.y), RAMP_RISE)
  assert.equal(rampRise(world, RAMP.x, RAMP.y), RAMP_RISE / 2)
  assert.equal(rampRise(world, RAMP.x, RAMP.y + 200), 0)
})

// -- the time trial -----------------------------------------------------------------------

const GATES = [
  { kind: 'gate', x: 700, y: 620 },
  { kind: 'gate', x: 1100, y: 620 },
]
const trial = (arena, over = {}) => match(arena, { mode: 'trial', cars: 2, ...over })

test('every car starts on the same spot, and they pass through each other', () => {
  const state = trial(strip(GATES), { cars: 3 })
  assert.equal(state.cars.length, 3)
  for (const car of state.cars) {
    assert.equal(car.rig.x, state.cars[0].rig.x)
    assert.equal(car.rig.y, state.cars[0].rig.y)
  }
  const events = run(state, 5 * TPS, () => GAS)
  assert.ok(state.cars[0].rig.x > 500, 'they drove off')
  assert.equal(events.filter((e) => e.type === 'crash').length, 0)
  // The same car, the same keys, the same road: the same place.
  const same = state.cars.filter((car) => car.model === state.cars[0].model)
  for (const car of same) assert.equal(car.rig.x, state.cars[0].rig.x)
})

test('one car can run a trial alone, and nothing else', () => {
  assert.equal(normalizeCars(1, 'trial'), 1)
  assert.equal(normalizeCars(1, 'deathmatch'), 2)
  const state = trial(strip(GATES), { cars: 1 })
  assert.equal(state.cars.length, 1)
  const events = run(state, 600, () => GAS)
  assert.equal(state.over, true)
  assert.equal(state.winner, 0)
  const done = events.find((e) => e.type === 'finished')
  assert.equal(done.ticks, trialTicks(state, state.cars[0]))
  assert.ok(done.ticks > 0)
})

test('gates count in the order they were laid, and the last is the finish', () => {
  // Laid far one first: driving east goes through the near one too early for it to count.
  const state = trial(strip([GATES[1], GATES[0]]), { cars: 1 })
  const car = state.cars[0]
  assert.equal(objectiveFor(state, 0).x, 1100)
  const events = []
  while (car.rig.x < 900) events.push(...run(state, 1, () => GAS))
  assert.equal(car.gate, 0)
  while (car.gate === 0) events.push(...run(state, 1, () => GAS))
  assert.deepEqual(events.filter((e) => e.type === 'gate').map((e) => [e.gate, e.of]), [[1, 2]])
  assert.equal(state.over, false)
  assert.equal(objectiveFor(state, 0).x, 700)
  assert.deepEqual(trialProgress(state, car).gates, [1, 2])
})

test('the fastest car home wins, and the rest have fifteen seconds after it', () => {
  const state = trial(strip(GATES))
  // Car 2 sits at the start.
  const events = run(state, 600, (seat) => (seat === 0 ? GAS : 0))
  assert.ok(events.some((e) => e.type === 'finished' && e.seat === 0))
  assert.equal(state.over, false)
  assert.ok(state.clock <= 15 * TPS)
  run(state, 16 * TPS, () => 0)
  assert.equal(state.over, true)
  assert.equal(state.winner, 0)
  assert.equal(state.cars[1].finish, -1)
})

test('two cars home on the same tick is a dead heat, and nobody home is nobody', () => {
  const level = trial(strip(GATES), { models: [0, 0] })
  run(level, 900, () => GAS)
  assert.equal(level.over, true)
  assert.equal(level.cars[0].finish, level.cars[1].finish)
  assert.equal(level.winner, -1)

  const rules = { ...defaultRules(), trialLimit: 20 }
  const idle = buildMatch(5, normalizeSetup({ arena: strip(GATES), mode: 'trial', cars: 2, rules }))
  run(idle, 30 * TPS, () => 0)
  assert.equal(idle.over, true)
  assert.equal(idle.winner, -1)
})

test('each car has its own crates and tokens, and takes nobody else\'s', () => {
  const arena = strip([
    { kind: 'token', x: 700, y: 620 },
    { kind: 'crate', x: 1000, y: 620 },
    { kind: 'base1', x: 300, y: 620 },
  ])
  const state = trial(arena)
  assert.deepEqual(state.crates.map((crate) => crate.lane), [0, 1])
  assert.deepEqual(state.pickups.map((pickup) => [pickup.kind, pickup.lane]), [['token', 0], ['token', 1]])
  assert.equal(trialNeeds(state.trial), 2)
  // Car 1 drives through both; car 2 stays at the start.
  const car = state.cars[0]
  while (car.towing === 0) run(state, 1, (seat) => (seat === 0 ? GAS : 0))
  assert.deepEqual(state.pickups.map((pickup) => pickup.lane), [1])
  assert.equal(state.crates.find((crate) => crate.lane === 1).carrier, -1)
  assert.equal(state.crates.find((crate) => crate.lane === 0).carrier, 0)
  assert.equal(car.score, 1)
  assert.equal(state.cars[1].score, 0)
  assert.equal(objectiveFor(state, 0).what, 'home')
  assert.deepEqual(trialProgress(state, car), { gates: [0, 0], crates: [0, 1], tokens: [1, 1] })
})

test('a trial has no shooting and burns no gas', () => {
  const state = trial(strip(GATES))
  const fuel = state.cars[0].fuel
  const events = run(state, 6 * TPS, () => keys({ gas: true, fire: true, special: true }))
  assert.ok(state.cars[0].rig.x > 500, 'it drove off')
  assert.equal(events.filter((e) => e.type === 'shot').length, 0)
  assert.equal(state.bullets.length, 0)
  assert.equal(state.cars[0].fuel, fuel)
  assert.equal(state.barrels.length, 0)
})

test('a car down a pit is back on the last gate it passed, and quickly', () => {
  const state = trial(strip([GATES[0], { kind: 'gate', x: 1900, y: 620 }], [[22, 0, 25, 29, 'p']]), { cars: 1 })
  const car = state.cars[0]
  const events = []
  while (car.alive) events.push(...run(state, 1, () => GAS))
  assert.equal(car.gate, 1)
  const waited = run(state, 2 * TPS, () => 0)
  assert.ok(waited.some((e) => e.type === 'respawn'))
  assert.equal(car.alive, true)
  assert.ok(Math.hypot(car.rig.x - 700, car.rig.y - 620) < GATE_RADIUS, `back at ${car.rig.x}, ${car.rig.y}`)
  assert.equal(car.gate, 1)
  // Facing the next gate: east.
  assert.ok(Math.abs(car.rig.heading) < 0.2)
})

test('an arena made for a fight is a short trial all the same: two crates to bring home', () => {
  for (const arena of BUILTIN_ARENAS) {
    const state = buildMatch(2, normalizeSetup({ arena: arena.make(), mode: 'trial', cars: 2, rules: defaultRules() }))
    assert.deepEqual([state.trial.gates.length, state.trial.crates.length, state.trial.tokens.length], [0, 2, 0], arena.name)
    assert.equal(state.crates.length, 4)
    assert.equal(state.pickups.length, 0)
  }
  // An arena with nothing on it at all: a dash to where the other car would start.
  const bare = buildMatch(2, normalizeSetup({ arena: strip([]), mode: 'trial', cars: 1, rules: defaultRules() }))
  assert.deepEqual(bare.trial.gates, [{ kind: 'gate', x: 300, y: 1000 }])
  assert.equal(trialNeeds(bare.trial), 1)
})

test('a trial time reads in minutes, seconds and hundredths', () => {
  assert.equal(trialClock(0), '0:00.00')
  assert.equal(trialClock(754), '0:12.57')
  assert.equal(trialClock(60 * TPS + 30), '1:00.50')
  assert.equal(trialClock(-5), '0:00.00')
})

// -- the courses that come with the game ------------------------------------------------------

function drive(course, seed = 1) {
  const state = buildMatch(seed, normalizeSetup({ arena: course.make(), mode: 'trial', cars: 1, rules: defaultRules(), models: [0] }))
  const bot = createBot(0)
  for (let t = 0; t < 70 * TPS && !state.over; t += 1) {
    step(state, [bot.input(state)])
    drainEvents(state)
  }
  return state
}

test('every course is well formed, and has something to do on it', () => {
  assert.ok(TRIAL_COURSES.length >= 4)
  const ids = new Set()
  for (const course of TRIAL_COURSES) {
    assert.ok(!ids.has(course.id), `${course.id} is there twice`)
    ids.add(course.id)
    const doc = course.make()
    assert.deepEqual(normalizeArena(doc), doc, `${course.name} is as normalizeArena would have it`)
    const state = buildMatch(1, normalizeSetup({ arena: doc, mode: 'trial', cars: 2, rules: defaultRules() }))
    assert.ok(trialNeeds(state.trial) >= 2, `${course.name} asks for ${trialNeeds(state.trial)} things`)
    const errors = arenaProblems(doc).filter((problem) => problem.level === 'error')
    assert.deepEqual(errors, [], `${course.name}: ${errors.map((e) => e.text).join('; ')}`)
  }
  assert.ok(TRIAL_COURSES.some((course) => course.make().spots.some((spot) => spot.kind === 'ramp')), 'one has a ramp')
  assert.ok(TRIAL_COURSES.some((course) => course.make().spots.some((spot) => spot.kind === 'zipper')), 'one has a zipper')
})

test('the computer drives every course home, in well under a minute', () => {
  for (const course of TRIAL_COURSES) {
    const state = drive(course)
    const car = state.cars[0]
    assert.ok(car.finish >= 0, `${course.name}: did ${car.score} of ${trialNeeds(state.trial)}`)
    assert.ok(trialTicks(state, car) < 45 * TPS, `${course.name} took ${trialClock(trialTicks(state, car))}`)
  }
})

test('a trial is the same every time, and a snapshot in the middle of a jump restores exactly', () => {
  const leap = TRIAL_COURSES.find((course) => course.id === 'leap')
  assert.equal(fingerprint(drive(leap)), fingerprint(drive(leap)))

  const state = buildMatch(1, normalizeSetup({ arena: leap.make(), mode: 'trial', cars: 1, rules: defaultRules(), models: [0] }))
  const bot = createBot(0)
  let snap = null
  let inputs = []
  for (let t = 0; t < 20 * TPS && !state.over; t += 1) {
    if (!snap && state.cars[0].rig.z > 20) {
      snap = snapshot(state)
      inputs = []
    }
    const input = bot.input(state)
    inputs.push(input)
    step(state, [input])
  }
  assert.ok(snap, 'the car jumped')
  const end = fingerprint(state)
  restore(state, snap)
  assert.ok(state.cars[0].rig.z > 20)
  for (const input of inputs) step(state, [input])
  assert.equal(fingerprint(state), end)
})
