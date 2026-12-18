// More than two cars: computer cars on one machine. Online stays two; a
// match of two plays exactly as before, which the rest of the tests hold.

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BUILTIN_ARENAS,
  MAX_CARS,
  TPS,
  buildMatch,
  discClear,
  drainEvents,
  normalizeCars,
  normalizeSetup,
  pack,
  sameSide,
  sideScore,
  step,
  teamOf,
} from '../dist/sim/index.js'
import { createBot } from '../dist/bot.js'

const keys = (over = {}) => pack({ left: false, right: false, gas: false, brake: false, fire: false, special: false, handbrake: false, ...over })
const put = (car, x, y, heading = 0) => Object.assign(car.rig, { x, y, heading, vx: 0, vy: 0, w: 0 })

/** A match with nothing spawning, past its countdown. */
function staged(mode, cars, rules = {}) {
  const state = buildMatch(31, normalizeSetup({ mode, cars, rules }))
  state.countdown = 0
  state.pickups.length = 0
  state.crates.length = 0
  for (const key of ['gasTimer', 'powerTimer', 'shrineTimer', 'tokenTimer', 'crateTimer']) state[key] = 1e9
  return state
}

function run(state, ticks, inputs = () => []) {
  const events = []
  for (let t = 0; t < ticks; t += 1) {
    step(state, inputs(t))
    events.push(...drainEvents(state))
  }
  return events
}

test('the car count clamps to two through six, and two is the default', () => {
  assert.equal(normalizeCars(undefined), 2)
  assert.equal(normalizeCars('lots'), 2)
  assert.equal(normalizeCars(1), 2)
  assert.equal(normalizeCars(4.4), 4)
  assert.equal(normalizeCars(99), MAX_CARS)
  assert.equal(normalizeSetup({}).cars, 2)
  assert.equal(buildMatch(1, normalizeSetup({})).cars.length, 2)
})

test('every arena seats six cars apart, on open ground, at their sides\' starts', () => {
  for (const builtin of BUILTIN_ARENAS) {
    for (const mode of ['deathmatch', 'flag']) {
      const state = buildMatch(2, normalizeSetup({ arena: builtin.make(), mode, cars: 6 }))
      assert.equal(state.cars.length, 6)
      for (const car of state.cars) {
        // The first two take the arena's own spots, wherever its maker put them; the rest are placed beside.
        if (car.seat >= 2) assert.ok(discClear(state.world, car.rig.x, car.rig.y, 30), `${builtin.name}: car ${car.seat} starts on open ground`)
        for (const other of state.cars) {
          if (other.seat <= car.seat) continue
          const d = Math.hypot(other.rig.x - car.rig.x, other.rig.y - car.rig.y)
          assert.ok(d >= 100, `${builtin.name}: cars ${car.seat} and ${other.seat} start ${Math.round(d)} apart`)
        }
        const spawn = state.world.spawns[car.seat % 2]
        assert.ok(Math.hypot(spawn.x - car.rig.x, spawn.y - car.rig.y) < 450, `${builtin.name}: car ${car.seat} starts by its spot`)
      }
    }
  }
})

test('sides: each car for itself in a deathmatch, red and blue in the team modes', () => {
  const free = staged('deathmatch', 4)
  assert.deepEqual(free.cars.map((car) => teamOf(free, car.seat)), [0, 1, 2, 3])
  const teams = staged('haul', 5)
  assert.deepEqual(teams.cars.map((car) => teamOf(teams, car.seat)), [0, 1, 0, 1, 0])
  assert.ok(sameSide(teams, 0, 2) && !sameSide(teams, 0, 1))
})

test('a teammate\'s bullets pass by; a foe\'s hurt', () => {
  const state = staged('haul', 4)
  const [shooter, foe, mate] = state.cars
  for (const car of state.cars) put(car, 400, 4000)
  put(shooter, 1200, 1600)
  put(mate, 1400, 1600)
  put(foe, 1700, 1600)
  const hits = run(state, 2 * TPS, () => [keys({ fire: true }), 0, 0, 0]).filter((e) => e.type === 'hit' && e.seat >= 0)
  assert.equal(mate.hp, state.rules.maxHealth, 'the teammate in the line of fire is unhurt')
  assert.ok(hits.some((e) => e.seat === foe.seat), 'the foe behind it is hit')
  assert.ok(foe.hp < state.rules.maxHealth)
})

test('in a free-for-all the third car can win, on its own kills', () => {
  const state = staged('deathmatch', 3, { killsToWin: 1 })
  const [a, b, c] = state.cars
  put(a, 400, 4000)
  put(c, 1200, 1600)
  put(b, 1500, 1600)
  let won = -1
  for (let t = 0; t < 30 * TPS && !state.over; t += 1) {
    step(state, [0, 0, keys({ fire: true })])
    for (const e of drainEvents(state)) if (e.type === 'won') won = e.seat
  }
  assert.equal(won, 2)
  assert.equal(c.kills, 1)
  assert.equal(state.winner, 2)
})

test('a team scores together: blue\'s second car delivers for blue', () => {
  const state = staged('haul', 4)
  const blue2 = state.cars[3]
  const base = state.world.bases[1]
  put(blue2, base.x + 60, base.y)
  state.crates.push({ id: 900, x: base.x, y: base.y, vx: 0, vy: 0, carrier: 3, link: 0, hold: 15, guardSeat: -1, guardTicks: 0 })
  blue2.towing = 1
  const events = run(state, 1, () => [0, 0, 0, 0])
  assert.ok(events.some((e) => e.type === 'delivered' && e.seat === 3))
  assert.equal(sideScore(state, 1), 1)
  assert.equal(sideScore(state, 0), 0)
})

test('flags belong to sides: red\'s second car takes blue\'s flag home', () => {
  const state = staged('flag', 4)
  const red2 = state.cars[2]
  const [redFlag, blueFlag] = state.flags
  for (const car of state.cars) put(car, 400 + car.seat * 200, 4000)
  put(red2, blueFlag.x, blueFlag.y)
  run(state, 2, () => [0, 0, 0, 0])
  assert.equal(blueFlag.carrier, 2, 'it takes the other side\'s flag')
  assert.ok(redFlag.home)
  const home = state.world.bases[0]
  put(red2, home.x, home.y)
  const events = run(state, 2, () => [0, 0, 0, 0])
  assert.ok(events.some((e) => e.type === 'flag' && e.action === 'captured' && e.seat === 2))
  assert.equal(sideScore(state, 0), 1)
})

test('pads: two cars of one side on a pad take it; a foe there too holds it', () => {
  const state = staged('bases', 4, { captureSeconds: 1 })
  const pad = state.pads[0]
  for (const car of state.cars) put(car, 400 + car.seat * 200, 4000)
  put(state.cars[0], pad.x - 20, pad.y)
  put(state.cars[2], pad.x + 20, pad.y)
  run(state, 2 * TPS, () => [0, 0, 0, 0])
  assert.equal(pad.owner, 0, 'red took it, two cars counting as one side')
  put(state.cars[1], pad.x, pad.y + 25)
  const before = pad.progress
  run(state, TPS, () => [0, 0, 0, 0])
  assert.equal(pad.owner, 0, 'with blue on it too, it holds')
  assert.equal(pad.progress, before)
})

test('six computer cars play every mode to the end without trouble', () => {
  for (const mode of ['deathmatch', 'collect', 'haul', 'flag', 'bases']) {
    const state = buildMatch(9, normalizeSetup({ mode, cars: 6, rules: { killsToWin: 4, timeLimit: 3 } }))
    const bots = state.cars.map((car) => createBot(car.seat))
    let t = 0
    // Three minutes, then sudden death if level: allow it time to settle.
    for (; t < 420 * TPS && !state.over; t += 1) {
      step(state, bots.map((bot) => bot.input(state)))
      drainEvents(state)
    }
    const moved = state.cars.filter((car) => car.kills + car.deaths > 0 || car.score > 0).length
    assert.ok(state.over, `${mode}: the match ended (${Math.round(t / TPS)} s)`)
    assert.ok(moved >= 3, `${mode}: the cars got into it (${moved} of 6 scored, killed or died)`)
  }
})
