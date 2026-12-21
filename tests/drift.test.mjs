// Drift hits: a car sliding sideways into another is an attack, worth more
// at the right moment of the drift and the faster it went in. Runs against
// the compiled dist/ like every other test here.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DRIFT_MIN,
  DRIFT_PEAK,
  DRIFT_SPENT,
  DRIFT_WOUND,
  RULES_VERSION,
  blankArena,
  buildMatch,
  decodeGround,
  defaultRules,
  drainEvents,
  driftPower,
  driftSpeedShare,
  encodeGround,
  normalizeArena,
  normalizeRules,
  normalizeSetup,
  pack,
  snapshot,
  step,
} from '../dist/sim/index.js'

const keys = (over = {}) => pack({ left: false, right: false, gas: false, brake: false, fire: false, special: false, handbrake: false, ...over })
const GAS = keys({ gas: true })

/** Open tarmac, 120 tiles by 60. Car 1 at (300, 1200) facing east; car 2 well out of the way. */
function match(rules = defaultRules()) {
  const arena = blankArena('field', 120, 60, 't')
  arena.ground = encodeGround(decodeGround(arena), arena.cols, arena.rows)
  arena.spawns = [{ x: 300, y: 1200, angle: 0 }, { x: 300, y: 2000, angle: 0 }]
  const state = buildMatch(5, normalizeSetup({ arena: normalizeArena(arena), rules }))
  state.countdown = 0
  state.pickups.length = 0
  for (const key of ['gasTimer', 'powerTimer', 'shrineTimer', 'tokenTimer', 'crateTimer']) state[key] = 1e9
  drainEvents(state)
  return state
}

const park = (car, x, y, heading = Math.PI / 2) => Object.assign(car.rig, { x, y, heading, vx: 0, vy: 0, w: 0 })

/**
 * Car 1 drives flat out for a second, then throws a drift: right on the
 * handbrake for 16 ticks, still on the gas. Car 2 is parked at (x, y), where
 * the swing goes through.
 */
function swingInto(x, y, rules) {
  const state = match(rules)
  park(state.cars[1], x, y)
  const events = []
  for (let t = 0; t < 140; t += 1) {
    const k = t - 60
    step(state, [k < 0 ? GAS : keys({ gas: true, right: true, handbrake: k < 16 }), 0])
    events.push(...drainEvents(state))
  }
  return { state, events, drifts: events.filter((e) => e.type === 'drift') }
}

test('the drift hit is a rule, and a new rules version', () => {
  assert.equal(defaultRules().driftDamage, 50)
  assert.equal(normalizeRules({ driftDamage: 999 }).driftDamage, 150)
  assert.equal(normalizeRules({ driftDamage: -5 }).driftDamage, 0)
  assert.ok(RULES_VERSION >= 13)
})

test('a drift swings: weak at first, full at its best moment, fading after', () => {
  assert.equal(driftPower(0), 0)
  assert.equal(driftPower(DRIFT_MIN - 1), 0)
  assert.ok(driftPower(DRIFT_MIN) > 0 && driftPower(DRIFT_MIN) < 0.5)
  for (let t = DRIFT_MIN + 1; t <= DRIFT_WOUND; t += 1) assert.ok(driftPower(t) > driftPower(t - 1), `builds at ${t}`)
  for (let t = DRIFT_WOUND; t <= DRIFT_PEAK; t += 1) assert.equal(driftPower(t), 1)
  for (let t = DRIFT_PEAK + 1; t <= DRIFT_SPENT; t += 1) assert.ok(driftPower(t) < driftPower(t - 1), `fades at ${t}`)
  assert.ok(driftPower(DRIFT_SPENT + 100) > 0 && driftPower(DRIFT_SPENT + 100) < 0.5)
})

test('a drift is worth more the faster it went in, up to a cap', () => {
  const rules = defaultRules()
  assert.equal(driftSpeedShare(rules, 100), 0)
  assert.ok(driftSpeedShare(rules, 300) < driftSpeedShare(rules, 450))
  assert.ok(driftSpeedShare(rules, 450) < driftSpeedShare(rules, 520))
  assert.ok(driftSpeedShare(rules, 3000) <= 1.3)
  // The car-speed rule moves the scale with it.
  assert.ok(driftSpeedShare({ ...rules, carSpeed: 2 }, 520) < driftSpeedShare(rules, 520))
})

test('cornering hard on the gas alone is no drift', () => {
  const state = match()
  let most = 0
  for (let t = 0; t < 200; t += 1) {
    step(state, [t < 90 ? GAS : keys({ gas: true, right: true }), 0])
    most = Math.max(most, state.cars[0].drift)
  }
  assert.equal(most, 0)
})

test('a drift swung into a car at its best moment hits hard, and the drifter takes nothing', () => {
  const { state, drifts, events } = swingInto(900, 1270)
  assert.equal(drifts.length, 1)
  const [hit] = drifts
  assert.equal(hit.seat, 0)
  assert.equal(hit.on, 1)
  assert.equal(hit.power, 1)
  assert.ok(hit.damage > 35, `damage ${hit.damage}`)
  assert.ok(Math.abs(state.cars[1].hp - (100 - hit.damage)) < 1e-9)
  assert.equal(state.cars[0].hp, 100)
  // Credited to the drifter, as a shot would be.
  assert.equal(state.cars[1].lastHitBy, 0)
  assert.ok(!events.some((e) => e.type === 'hit' && e.seat === 0))
})

test('caught early in the swing, a drift hits for less', () => {
  const peak = swingInto(900, 1270).drifts[0]
  const early = swingInto(870, 1210).drifts[0]
  assert.ok(early, 'the early swing still hits')
  assert.ok(early.power < 0.5, `power ${early.power}`)
  assert.ok(early.damage < peak.damage / 2)
})

test('a drift thrown slower hits for less', () => {
  const fast = swingInto(900, 1270).drifts[0]
  const slow = swingInto(900, 1270, { ...defaultRules(), carSpeed: 0.75 }).drifts
  // Slower, the swing is a different shape: what it meets, if anything, is worth less.
  const damage = slow.length > 0 ? slow[0].damage : 0
  assert.ok(damage < fast.damage, `slow ${damage} vs fast ${fast.damage}`)
})

/** Car 1 sliding sideways at `slide` px/s into car 2 just below it, `ticks` into a drift that went in at `speed`. */
function slideInto(ticks, speed, slide = 420, rules) {
  const state = match(rules)
  const [a, b] = state.cars
  Object.assign(a.rig, { x: 1000, y: 1000, heading: 0, vx: 0, vy: slide, w: 0 })
  Object.assign(a, { drift: ticks, driftGrace: 8, driftSpeed: speed })
  park(b, 1000, 1066, 0)
  const events = []
  for (let t = 0; t < 30; t += 1) {
    step(state, [0, 0])
    events.push(...drainEvents(state))
  }
  return { state, drifts: events.filter((e) => e.type === 'drift'), hits: events.filter((e) => e.type === 'hit') }
}

test('one drift, one hit, however long the cars stay in touch', () => {
  const { drifts, state } = slideInto(DRIFT_WOUND + 2, 500)
  assert.equal(drifts.length, 1)
  assert.equal(drifts[0].power, 1)
  assert.equal(state.cars[0].hp, 100)
})

test('the speed a drift went in at, not the speed it has left, sets the hit', () => {
  const quick = slideInto(DRIFT_WOUND + 2, 520).drifts[0]
  const slow = slideInto(DRIFT_WOUND + 2, 330).drifts[0]
  assert.ok(quick && slow)
  assert.ok(slow.damage < quick.damage * 0.7, `slow ${slow.damage} vs quick ${quick.damage}`)
})

test('with the drift hit off, a slide in is only a ram', () => {
  const { drifts } = swingInto(900, 1270, { ...defaultRules(), driftDamage: 0 })
  assert.equal(drifts.length, 0)
  const slid = slideInto(DRIFT_WOUND + 2, 520, 900, { ...defaultRules(), driftDamage: 0 })
  assert.equal(slid.drifts.length, 0)
  assert.ok(slid.hits.some((e) => e.seat === 1), 'still a ram')
})

test('a car knocked into a slide cannot hit back with it', () => {
  const state = match()
  const [a, b] = state.cars
  // Car 1 rams car 2 side-on, hard, with no drift of its own: car 2 is thrown sideways.
  Object.assign(a.rig, { x: 1000, y: 1000, heading: Math.PI / 2, vx: 0, vy: 700, w: 0 })
  park(b, 1000, 1080, 0)
  const events = []
  for (let t = 0; t < 60; t += 1) {
    step(state, [t < 20 ? GAS : 0, 0])
    events.push(...drainEvents(state))
  }
  assert.equal(events.filter((e) => e.type === 'drift').length, 0)
  assert.ok(events.some((e) => e.type === 'hit' && e.seat === 1), 'the ram itself hurts')
})

test('a drift is part of the match state: snapshotted, and the same each time', () => {
  const one = swingInto(900, 1270)
  const two = swingInto(900, 1270)
  assert.equal(one.state.cars[1].hp, two.state.cars[1].hp)
  const snap = snapshot(one.state)
  assert.ok('drift' in snap.cars[0] && 'driftSpeed' in snap.cars[0] && 'driftSpent' in snap.cars[0])
})
