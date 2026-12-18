// Car models: seven bodies with the same fifteen points spread over speed,
// gun, armour, tank and handling, and each rating doing what it says.

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CAR_MODELS,
  GUN_STYLES,
  NAME_LENGTH,
  PAINT_COUNT,
  STAT_BUDGET,
  STAT_KEYS,
  TPS,
  blankArena,
  buildMatch,
  drainEvents,
  fingerprint,
  maxHp,
  modelBits,
  nameBits,
  normalizeModel,
  normalizePaint,
  normalizeSetup,
  pack,
  paintBits,
  restore,
  snapshot,
  step,
  tuneOf,
} from '../dist/sim/index.js'
import { PAINTS, coloursOf } from '../dist/render/art.js'

const keys = (over = {}) => pack({ left: false, right: false, gas: false, brake: false, fire: false, special: false, handbrake: false, ...over })
const index = (id) => CAR_MODELS.findIndex((m) => m.id === id)

/** Two cars on an open tarmac strip, past the countdown, nothing lying about. */
function strip(models, rules = {}, paints = []) {
  const arena = blankArena('strip', 600, 60, 't')
  arena.spawns = [{ x: 400, y: 1200, angle: 0 }, { x: 400, y: 2200, angle: 0 }]
  const state = buildMatch(3, normalizeSetup({ arena, models, rules, paints }))
  state.countdown = 0
  state.pickups.length = 0
  for (const key of ['gasTimer', 'powerTimer', 'shrineTimer', 'tokenTimer', 'crateTimer']) state[key] = 1e9
  return state
}

function drive(state, ticks, input) {
  for (let t = 0; t < ticks; t += 1) {
    step(state, [input(t), 0])
    drainEvents(state)
  }
}

test('every model spends the same points, each rating 1 to 5, no two alike', () => {
  assert.equal(CAR_MODELS.length, 7)
  const seen = new Set()
  for (const model of CAR_MODELS) {
    const ratings = STAT_KEYS.map((key) => model.stats[key])
    assert.equal(ratings.reduce((a, b) => a + b, 0), STAT_BUDGET, model.name)
    for (const r of ratings) assert.ok(Number.isInteger(r) && r >= 1 && r <= 5, `${model.name} ${r}`)
    assert.ok(GUN_STYLES[model.gun], model.name)
    const key = ratings.join('') + model.gun
    assert.ok(!seen.has(key), `${model.name} repeats another model`)
    seen.add(key)
  }
  assert.equal(CAR_MODELS[0].id, 'buggy', 'the Buggy stays first: a car with no model is one')
  assert.equal(normalizeModel(99), 0)
  assert.equal(normalizeModel(-1), 0)
  assert.equal(normalizeModel('3'), 0)
  assert.equal(normalizeModel(4), 4)
})

test('a match puts each seat in its model, the Buggy for any left out', () => {
  const state = buildMatch(1, normalizeSetup({ cars: 4, models: [index('brute'), index('hornet')] }))
  assert.deepEqual(state.cars.map((car) => car.model), [index('brute'), index('hornet'), 0, 0])
  assert.ok(state.cars[0].hp > state.cars[2].hp && state.cars[2].hp > state.cars[1].hp, 'armour follows the model')
  for (const car of state.cars) assert.equal(car.hp, maxHp(state, car))
  assert.ok(tuneOf(state, state.cars[0]).radius > tuneOf(state, state.cars[1]).radius, 'a Brute is bigger than a Hornet')
  // No models at all is two Buggies, exactly as a match was before them.
  const plain = buildMatch(1, normalizeSetup({}))
  assert.deepEqual(plain.cars.map((car) => car.model), [0, 0])
})

test('speed: a fast model outruns a slow one, flat out on tarmac', () => {
  const top = (id) => {
    const state = strip([index(id), 0], { idleBurn: 0, throttleBurn: 0 })
    let best = 0
    drive(state, 10 * TPS, () => {
      best = Math.max(best, Math.hypot(state.cars[0].rig.vx, state.cars[0].rig.vy))
      return keys({ gas: true })
    })
    return best
  }
  const hornet = top('hornet')
  const buggy = top('buggy')
  const brute = top('brute')
  assert.ok(hornet > buggy * 1.15 && buggy > brute * 1.15, `${hornet} ${buggy} ${brute}`)
})

test('handling: a nimble model turns round sooner', () => {
  const turnTicks = (id) => {
    const state = strip([index(id), 0], { idleBurn: 0, throttleBurn: 0 })
    const car = state.cars[0]
    drive(state, TPS, () => keys({ gas: true }))
    let turned = 0
    let last = car.rig.heading
    for (let t = 1; t < 5 * TPS; t += 1) {
      step(state, [keys({ gas: true, right: true }), 0])
      drainEvents(state)
      let d = car.rig.heading - last
      while (d > Math.PI) d -= 2 * Math.PI
      while (d < -Math.PI) d += 2 * Math.PI
      turned += d
      last = car.rig.heading
      if (Math.abs(turned) >= Math.PI) return t
    }
    return Infinity
  }
  assert.ok(turnTicks('hornet') < turnTicks('buggy'), 'the Hornet turns quicker than the Buggy')
  assert.ok(turnTicks('buggy') < turnTicks('brute'), 'the Buggy turns quicker than the Brute')
})

test('tank: a bigger tank lasts longer on the same driving', () => {
  const left = (id) => {
    const state = strip([index(id), 0])
    drive(state, 8 * TPS, () => keys({ gas: true, left: true }))
    return state.cars[0].fuel
  }
  assert.ok(left('tanker') > left('buggy') && left('buggy') > left('hornet'))
})

/** Shots from seat 0's gun until seat 1, parked in front, is wrecked; and the ticks it took. */
function shootOut(shooter, target) {
  const state = strip([index(shooter), index(target)])
  const [gun, mark] = state.cars
  Object.assign(gun.rig, { x: 1000, y: 1700, heading: 0 })
  Object.assign(mark.rig, { x: 1220, y: 1700, heading: Math.PI / 2 })
  let t = 0
  for (; t < 30 * TPS && mark.alive; t += 1) {
    // Held still in front of the gun, so every shot lands.
    Object.assign(mark.rig, { x: 1220, y: 1700, vx: 0, vy: 0, w: 0 })
    Object.assign(gun.rig, { x: 1000, y: 1700, vx: 0, vy: 0, w: 0, heading: 0 })
    step(state, [keys({ fire: true }), 0])
    drainEvents(state)
  }
  return t
}

test('guns and armour: a harder gun kills sooner, thicker armour takes longer', () => {
  const buggyOnBuggy = shootOut('buggy', 'buggy')
  assert.ok(shootOut('striker', 'buggy') < buggyOnBuggy * 0.8, 'a Striker shreds a Buggy faster than a Buggy does')
  assert.ok(shootOut('brute', 'buggy') < buggyOnBuggy, 'so does a Brute\'s cannon')
  assert.ok(shootOut('buggy', 'brute') > buggyOnBuggy * 1.2, 'a Brute takes longer to wreck')
  assert.ok(shootOut('buggy', 'hornet') < buggyOnBuggy * 0.8, 'a Hornet folds sooner')
})

test('a cannon shell is slow, heavy and shoves; rapid fire is light and quick', () => {
  const state = strip([index('brute'), index('striker')])
  for (const car of state.cars) Object.assign(car.rig, { vx: 0, vy: 0 })
  state.cars[1].rig.y = 2200
  step(state, [keys({ fire: true }), keys({ fire: true })])
  drainEvents(state)
  const [shell, round] = [0, 1].map((seat) => state.bullets.find((b) => b.owner === seat))
  assert.ok(shell && round)
  assert.ok(Math.hypot(shell.vx, shell.vy) < Math.hypot(round.vx, round.vy))
  assert.ok(shell.damage > round.damage * 3)
  assert.ok(shell.shove > round.shove && shell.size > round.size)
  assert.ok(state.cars[0].gunCooldown > state.cars[1].gunCooldown * 3)
})

test('in a crash the heavy car shoves the light one more', () => {
  const state = strip([index('brute'), index('hornet')])
  const [brute, hornet] = state.cars
  Object.assign(brute.rig, { x: 1000, y: 1700, heading: 0, vx: 400, vy: 0, w: 0 })
  Object.assign(hornet.rig, { x: 1110, y: 1700, heading: Math.PI, vx: -400, vy: 0, w: 0 })
  for (let t = 0; t < 12; t += 1) {
    step(state, [0, 0])
    drainEvents(state)
  }
  // Equal and opposite speeds in, the Brute keeps going its way and the Hornet is thrown back.
  assert.ok(brute.rig.vx > 0, `brute ${brute.rig.vx}`)
  assert.ok(hornet.rig.vx > 0, `hornet ${hornet.rig.vx}`)
})

test('online, each driver\'s model rides in the tick after the name', () => {
  const models = [index('tanker'), index('rally')]
  const send = (seat, tick) => nameBits(['Al', 'Bo'][seat], tick) + modelBits(models[seat], tick)
  const play = (sender) => {
    const state = buildMatch(5, normalizeSetup({}))
    for (let t = 0; t < 3 * TPS + 30; t += 1) {
      step(state, [0, 1].map((seat) => sender(seat, t)))
      drainEvents(state)
    }
    return state
  }
  const state = play(send)
  assert.deepEqual(state.cars.map((car) => car.model), models)
  assert.deepEqual(state.cars.map((car) => car.name), ['Al', 'Bo'])
  assert.equal(state.cars[0].hp, maxHp(state, state.cars[0]))
  // Nothing sent keeps the setup's cars; a model sent late is ignored.
  assert.deepEqual(play(() => 0).cars.map((car) => car.model), [0, 0])
  const late = play((seat, t) => (t === NAME_LENGTH + 1 ? modelBits(3, NAME_LENGTH) : 0))
  assert.deepEqual(late.cars.map((car) => car.model), [0, 0])
  assert.equal(modelBits(2, NAME_LENGTH - 1), 0)
})

test('the model is snapshotted and fingerprinted', () => {
  const state = buildMatch(9, normalizeSetup({ models: [index('hornet'), 0] }))
  const snap = snapshot(state)
  const before = fingerprint(state)
  state.cars[0].model = index('brute')
  assert.notEqual(fingerprint(state), before)
  restore(state, snap)
  assert.equal(state.cars[0].model, index('hornet'))
  assert.equal(fingerprint(state), before)
})

test('paint: eight schemes and the side\'s own colour, carried by the match, changing nothing', () => {
  assert.equal(PAINTS.length, PAINT_COUNT, 'the renderer names every paint job the match carries')
  assert.equal(PAINT_COUNT, 9)
  assert.equal(PAINTS[0].colours, null, 'paint 0 is the side\'s own colour')
  const looks = new Set(PAINTS.slice(1).map((p) => `${p.colours.livery}/${p.colours.dark}`))
  assert.equal(looks.size, 8, 'no two schemes alike')
  assert.deepEqual(coloursOf(1, 0), coloursOf(1), 'unpainted is the side\'s colour')
  assert.deepEqual(coloursOf(0, 3), coloursOf(1, 3), 'a scheme looks the same on either side')
  for (const bad of [-1, 9, 2.6e9, 'x', null]) assert.ok(normalizePaint(bad) >= 0 && normalizePaint(bad) < PAINT_COUNT)

  // A setup's paints land on the cars; any left out wear their side's colour.
  const set = buildMatch(1, normalizeSetup({ cars: 3, paints: [4, 7] }))
  assert.deepEqual(set.cars.map((car) => car.paint), [4, 7, 0])

  // Paint is looks only: two matches that differ only in paint play out the same.
  const a = strip([0, 0])
  const b = strip([0, 0], {}, [5, 2])
  assert.deepEqual(b.cars.map((car) => car.paint), [5, 2])
  const gas = () => keys({ gas: true, fire: true })
  drive(a, 120, gas)
  drive(b, 120, gas)
  assert.equal(b.cars[0].rig.x, a.cars[0].rig.x)
  assert.equal(b.cars[1].hp, a.cars[1].hp)
})

test('online, each driver\'s paint rides in the tick after the model', () => {
  const play = (sender) => {
    const state = buildMatch(5, normalizeSetup({}))
    for (let t = 0; t < 3 * TPS + 30; t += 1) {
      step(state, [0, 1].map((seat) => sender(seat, t)))
      drainEvents(state)
    }
    return state
  }
  const paints = [6, 0]
  const models = [index('striker'), index('hornet')]
  const state = play((seat, t) => nameBits('Al', t) + modelBits(models[seat], t) + paintBits(paints[seat], t))
  assert.deepEqual(state.cars.map((car) => car.paint), paints)
  assert.deepEqual(state.cars.map((car) => car.model), models, 'the model still arrives')
  assert.deepEqual(play(() => 0).cars.map((car) => car.paint), [0, 0])
  assert.equal(paintBits(3, NAME_LENGTH), 0)
  assert.equal(paintBits(3, NAME_LENGTH + 2), 0)

  // Snapshotted and fingerprinted, like the model.
  const snap = snapshot(state)
  const before = fingerprint(state)
  state.cars[0].paint = 2
  assert.notEqual(fingerprint(state), before)
  restore(state, snap)
  assert.equal(state.cars[0].paint, 6)
  assert.equal(fingerprint(state), before)
})
