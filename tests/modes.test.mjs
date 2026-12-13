// The other ways to win: collect, haul, capture the flag, control the bases.
// Each mode's rules staged one at a time, then every mode played whole by
// two computer drivers, twice, and rewound, against the compiled build.

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  GAME_MODES,
  TPS,
  blankArena,
  buildArena,
  buildMatch,
  describeSetup,
  drainEvents,
  fingerprint,
  normalizeArena,
  normalizeSetup,
  objectiveFor,
  pack,
  restore,
  snapshot,
  step,
} from '../dist/sim/index.js'
import { createBot } from '../dist/bot.js'

const keys = (over = {}) => pack({ left: false, right: false, gas: false, brake: false, fire: false, special: false, handbrake: false, ...over })

/** A match in a mode with nothing spawning unless the test puts it there. */
function staged(mode, rules = {}, seed = 21) {
  const state = buildMatch(seed, normalizeSetup({ mode, rules }))
  state.countdown = 0
  state.pickups.length = 0
  state.crates.length = 0
  state.gasTimer = 1e9
  state.powerTimer = 1e9
  state.shrineTimer = 1e9
  state.tokenTimer = 1e9
  state.crateTimer = 1e9
  return state
}

const put = (car, x, y, heading = 0) => Object.assign(car.rig, { x, y, heading, vx: 0, vy: 0, w: 0 })

function run(state, ticks, inputs = () => [0, 0]) {
  const events = []
  for (let t = 0; t < ticks; t += 1) {
    step(state, inputs(t))
    events.push(...drainEvents(state))
  }
  return events
}

test('a setup carries its mode, and anything else is a deathmatch', () => {
  assert.equal(normalizeSetup({ mode: 'flag' }).mode, 'flag')
  assert.equal(normalizeSetup({ mode: 'nonsense' }).mode, 'deathmatch')
  assert.equal(normalizeSetup({}).mode, 'deathmatch')
  assert.match(describeSetup(normalizeSetup({ mode: 'bases' })), /^Control the bases · The Quarry · first to 150 points/)
})

test('an arena without mode spots finds stand-ins, and keeps one of each base', () => {
  const world = buildArena(blankArena('Plain', 60, 40))
  assert.deepEqual(world.bases.map((b) => [b.x, b.y]), world.spawns.map((s) => [s.x, s.y]), 'bases at the starts')
  assert.equal(world.pads.length, 1, 'two weapon spots make one pad, never an even number')
  assert.equal(world.crates.length, 2)
  assert.equal(world.tokens.length, 4, 'tokens use the weapon and gas spots')
  const bare = buildArena({ ...blankArena('Bare', 60, 40), spots: [] })
  assert.equal(bare.pads.length, 1, 'with no spots at all, one pad in the middle')
  assert.deepEqual([bare.pads[0].x, bare.pads[0].y], [bare.width / 2, bare.height / 2])
  const doubled = normalizeArena({ ...blankArena('Two reds', 60, 40), spots: [{ kind: 'base1', x: 100, y: 100 }, { kind: 'base1', x: 900, y: 900 }] })
  assert.equal(doubled.spots.filter((s) => s.kind === 'base1').length, 1)
})

test('collect: a token scores, and a wreck spills its share where it died', () => {
  const state = staged('collect', { collectDrop: 50, collectToWin: 20 })
  const [a, b] = state.cars
  put(a, 1200, 1600)
  put(b, 2600, 1600)
  state.pickups.push({ id: 900, kind: 'token', x: 1200, y: 1600, spot: -1, shrine: false })
  run(state, 1)
  assert.equal(a.score, 1)
  a.score = 5
  a.hp = 0
  const events = run(state, 1)
  assert.ok(events.some((e) => e.type === 'spilled' && e.seat === 0 && e.count === 2), 'half of five, rounded down')
  assert.equal(a.score, 3)
  const spilled = state.pickups.filter((p) => p.kind === 'token')
  assert.equal(spilled.length, 2)
  for (const token of spilled) assert.ok(Math.hypot(token.x - 1200, token.y - 1600) < 260, 'near the wreck')
  put(b, spilled[0].x, spilled[0].y)
  run(state, 1)
  assert.equal(b.score, 1, 'the other car picks it up')
})

test('collect: the first to the target wins', () => {
  const state = staged('collect', { collectToWin: 3 })
  const [a] = state.cars
  put(a, 1200, 1600)
  a.score = 2
  state.pickups.push({ id: 901, kind: 'token', x: 1200, y: 1600, spot: -1, shrine: false })
  const events = run(state, 1)
  assert.ok(state.over && state.winner === 0)
  assert.ok(events.some((e) => e.type === 'won' && e.seat === 0))
})

const crateAt = (id, x, y) => ({ id, x, y, vx: 0, vy: 0, carrier: -1, link: 0, hold: 15, guardSeat: -1, guardTicks: 0 })

test('haul: driving over a crate hitches it, and it trails on its line', () => {
  const state = staged('haul')
  const [a, b] = state.cars
  put(a, 1200, 1600)
  put(b, 4000, 3000)
  state.crates.push(crateAt(500, 1200, 1600))
  run(state, 1)
  assert.equal(state.crates[0].carrier, 0)
  assert.equal(a.towing, 1)
  run(state, 2 * TPS, () => [keys({ gas: true }), 0])
  const crate = state.crates[0]
  const gap = Math.hypot(crate.x - a.rig.x, crate.y - a.rig.y)
  assert.ok(gap > 40 && gap <= 38 + 62 + 1, `a rope's length behind the tail (${gap.toFixed(1)})`)
  assert.ok(crate.x < a.rig.x, 'behind the car, which drove east')
})

test('haul: shooting the line cuts the crate loose, and a blast cuts it too', () => {
  const state = staged('haul', { crateHold: 15, gunDamage: 5 })
  const [a, b] = state.cars
  put(a, 1200, 1600)
  state.crates.push(crateAt(501, 1200, 1600))
  run(state, 1)
  run(state, TPS, () => [keys({ gas: true }), 0])
  Object.assign(a.rig, { vx: 0, vy: 0, w: 0 })
  run(state, TPS)
  const crate = state.crates[0]
  assert.equal(crate.carrier, 0)
  assert.ok(Math.hypot(crate.vx, crate.vy) < 1, 'it drags to a stop with the car')
  put(b, crate.x, crate.y + 320, -Math.PI / 2)
  let loose = null
  for (let t = 0; t < 3 * TPS && !loose; t += 1) {
    step(state, [0, keys({ fire: true })])
    loose = drainEvents(state).find((e) => e.type === 'loose') ?? null
  }
  assert.ok(loose && loose.seat === 0, 'three hits of five cut fifteen')
  assert.equal(crate.carrier, -1)
  assert.equal(a.towing, 0)
  assert.equal(a.hp, state.rules.maxHealth, 'the crate took the bullets, not the car')

  // A bomb's blast cuts a line it reaches.
  const again = staged('haul')
  const [c] = again.cars
  put(c, 1200, 1600)
  put(again.cars[1], 4000, 3000)
  again.crates.push({ ...crateAt(505, 1140, 1600), carrier: 0 })
  c.towing = 1
  again.bombs.push({ x: 1140, y: 1700, fuse: 1, owner: 1 })
  const events = run(again, 1)
  assert.ok(events.some((e) => e.type === 'loose' && e.seat === 0))
  assert.equal(c.towing, 0)
})

test('haul: a crate towed into your base is delivered and scores', () => {
  const state = staged('haul')
  const [a] = state.cars
  const base = state.world.bases[0]
  put(a, base.x + 60, base.y)
  state.crates.push({ ...crateAt(502, base.x, base.y), carrier: 0 })
  a.towing = 1
  const events = run(state, 1)
  assert.ok(events.some((e) => e.type === 'delivered' && e.seat === 0))
  assert.equal(a.score, 1)
  assert.equal(a.towing, 0)
  assert.equal(state.crates.length, 0)
})

test('haul: a wrecked car loses its whole line', () => {
  const state = staged('haul')
  const [a] = state.cars
  put(a, 1200, 1600)
  state.crates.push({ ...crateAt(503, 1140, 1600), carrier: 0, link: 0 }, { ...crateAt(504, 1080, 1600), carrier: 0, link: 1 })
  a.towing = 2
  a.hp = 0
  run(state, 1)
  assert.equal(a.towing, 0)
  assert.ok(state.crates.every((c) => c.carrier === -1))
})

test('flag: take theirs, drop it when shot enough, and they send it home by touching it', () => {
  const state = staged('flag', { flagDrop: 40, gunDamage: 5 })
  const [a, b] = state.cars
  const blue = state.world.bases[1]
  put(a, blue.x, blue.y)
  put(b, blue.x - 260, blue.y)
  let events = run(state, 1)
  assert.ok(events.some((e) => e.type === 'flag' && e.action === 'taken' && e.seat === 0 && e.flag === 1))
  assert.equal(state.flags[1].carrier, 0)
  let dropped = false
  for (let t = 0; t < 4 * TPS && !dropped; t += 1) {
    step(state, [0, keys({ fire: true })])
    dropped = drainEvents(state).some((e) => e.type === 'flag' && e.action === 'dropped')
  }
  assert.ok(dropped, 'forty damage drops it')
  assert.ok(a.alive, 'long before the car is wrecked')
  const flag = state.flags[1]
  assert.equal(flag.carrier, -1)
  assert.equal(flag.home, false)
  run(state, 1)
  assert.equal(flag.carrier, -1, 'the car that dropped it cannot take it straight back')
  put(b, flag.x, flag.y)
  events = run(state, 1)
  assert.ok(events.some((e) => e.type === 'flag' && e.action === 'returned' && e.seat === 1))
  assert.ok(flag.home)
  assert.deepEqual([flag.x, flag.y], [blue.x, blue.y])
})

test('flag: a capture needs your own flag at home', () => {
  const state = staged('flag')
  const [a, b] = state.cars
  const [red, blue] = state.world.bases
  put(b, 3000, 300)
  put(a, blue.x, blue.y)
  run(state, 1)
  assert.equal(state.flags[1].carrier, 0)
  // Red's own flag is out lying somewhere: no capture.
  Object.assign(state.flags[0], { home: false, x: 2000, y: 2000, returnTicks: 1e6 })
  put(a, red.x, red.y)
  run(state, 1)
  assert.equal(a.score, 0)
  Object.assign(state.flags[0], { home: true, x: red.x, y: red.y })
  const events = run(state, 1)
  assert.ok(events.some((e) => e.type === 'flag' && e.action === 'captured' && e.seat === 0))
  assert.equal(a.score, 1)
  assert.ok(state.flags[1].home, 'their flag goes back to their base')
})

test('flag: a dropped flag goes home by itself in time', () => {
  const state = staged('flag', { flagReturn: 3 })
  const [a, b] = state.cars
  put(a, 1200, 1600)
  put(b, 4000, 3000)
  Object.assign(state.flags[1], { home: false, carrier: 0, x: 1200, y: 1600 })
  a.hp = 0
  let events = run(state, 1)
  assert.ok(events.some((e) => e.type === 'flag' && e.action === 'dropped'))
  events = run(state, 3 * TPS + 1)
  assert.ok(events.some((e) => e.type === 'flag' && e.action === 'returned' && e.seat === -1))
  assert.ok(state.flags[1].home)
})

test('bases: parking takes a grey pad, a held pad scores, and theirs takes twice as long', () => {
  const state = staged('bases', { captureSeconds: 3 })
  const [a, b] = state.cars
  const pad = state.pads[1]
  put(a, pad.x, pad.y)
  put(b, 300, 300)
  run(state, 3 * TPS - 1)
  assert.equal(pad.owner, -1)
  let events = run(state, 1)
  assert.ok(events.some((e) => e.type === 'pad' && e.action === 'taken' && e.seat === 0))
  assert.equal(pad.owner, 0)
  run(state, TPS)
  assert.equal(a.score, 1, 'a point a second')
  put(a, 300, 3000)
  put(b, pad.x, pad.y)
  events = run(state, 3 * TPS)
  assert.ok(events.some((e) => e.type === 'pad' && e.action === 'grey' && e.seat === 1))
  assert.equal(pad.owner, -1)
  run(state, 3 * TPS)
  assert.equal(pad.owner, 1)
})

test('bases: two cars on one pad hold it as it is, and driving through does not count', () => {
  const state = staged('bases')
  const [a, b] = state.cars
  const pad = state.pads[2]
  put(a, pad.x - 30, pad.y)
  put(b, pad.x + 40, pad.y)
  run(state, 6 * TPS)
  assert.equal(pad.owner, -1)
  assert.equal(pad.progress, 0)
  const other = state.pads[3]
  put(b, 300, 300)
  put(a, other.x - 300, other.y)
  run(state, 2 * TPS, () => [keys({ gas: true }), 0])
  assert.equal(other.owner, -1, 'a car going through at speed is not parked')
})

test('the objective points at what scores', () => {
  const collect = staged('collect')
  collect.pickups.push({ id: 902, kind: 'token', x: 900, y: 900, spot: -1, shrine: false })
  assert.deepEqual(objectiveFor(collect, 0), { x: 900, y: 900, park: false, what: 'token' })
  const flag = staged('flag')
  assert.equal(objectiveFor(flag, 0).what, 'flag')
  flag.flags[1].carrier = 0
  assert.equal(objectiveFor(flag, 0).what, 'home')
  const bases = staged('bases')
  assert.equal(objectiveFor(bases, 1).park, true)
  assert.equal(objectiveFor(staged('deathmatch'), 0), null)
})

for (const info of GAME_MODES) {
  test(`${info.name}: two computer drivers play it the same way twice, rewind cleanly, and score`, () => {
    const setup = normalizeSetup({ mode: info.id, rules: { timeLimit: 3 } })
    const playOut = (ticks) => {
      const state = buildMatch(31, setup)
      const bots = [createBot(0), createBot(1)]
      const inputs = []
      for (let t = 0; t < ticks && !state.over; t += 1) {
        const pair = [bots[0].input(state), bots[1].input(state)]
        inputs.push(pair)
        step(state, pair)
        drainEvents(state)
        for (const car of state.cars) assert.ok(Number.isFinite(car.rig.x) && Number.isFinite(car.rig.y), 'a car left the numbers')
        for (const crate of state.crates) assert.ok(Number.isFinite(crate.x) && Number.isFinite(crate.y), 'a crate left the numbers')
      }
      return { state, inputs }
    }
    const ticks = 3 * 60 * TPS
    const first = playOut(ticks)
    const second = playOut(ticks)
    assert.equal(fingerprint(first.state), fingerprint(second.state))
    const [a, b] = first.state.cars
    const score = (car) => (info.id === 'deathmatch' ? car.kills : car.score)
    assert.ok(score(a) + score(b) > 0, `somebody scored (${score(a)} – ${score(b)})`)

    // Rewind: replay the second half of the recorded inputs from a snapshot.
    const half = Math.floor(first.inputs.length / 2)
    const state = buildMatch(31, setup)
    for (let t = 0; t < half; t += 1) step(state, first.inputs[t])
    const snap = snapshot(state)
    for (let t = half; t < half + 300 && t < first.inputs.length; t += 1) step(state, first.inputs[t])
    restore(state, snap)
    for (let t = half; t < first.inputs.length; t += 1) step(state, first.inputs[t])
    assert.equal(fingerprint(state), fingerprint(first.state))
  })
}

test('low on gas, every mode points at the nearest can first', () => {
  for (const mode of ['deathmatch', 'collect', 'haul', 'flag', 'bases']) {
    const state = buildMatch(5, normalizeSetup({ mode }))
    const car = state.cars[0]
    state.pickups.push({ id: 900, kind: 'gas', x: car.rig.x + 800, y: car.rig.y, spot: -1, shrine: false })
    state.pickups.push({ id: 901, kind: 'gas', x: car.rig.x + 300, y: car.rig.y, spot: -1, shrine: false })
    car.fuel = 60
    assert.notEqual(objectiveFor(state, 0)?.what, 'gas', `${mode}: not while the tank is fine`)
    car.fuel = 20
    const goal = objectiveFor(state, 0)
    assert.equal(goal?.what, 'gas', mode)
    assert.equal(goal.x, car.rig.x + 300, `${mode}: the nearer can`)
  }
})
