// Explosive barrels: they stand like rock, go up when shot, rammed, burnt or
// caught in a blast, hurt every car in reach, and stand again later.

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BARREL_RADIUS,
  BUILTIN_ARENAS,
  GROUND,
  TILE,
  TPS,
  blankArena,
  buildArena,
  buildMatch,
  drainEvents,
  fingerprint,
  normalizeArena,
  normalizeSetup,
  pack,
  restore,
  snapshot,
  step,
} from '../dist/sim/index.js'

const keys = (over = {}) => pack({ left: false, right: false, gas: false, brake: false, fire: false, special: false, handbrake: false, ...over })

/** An open tarmac strip: car 1 at (400, 1200) facing east, car 2 far off, barrels where asked. */
function yard(barrels, spawns = [{ x: 400, y: 1200, angle: 0 }, { x: 400, y: 2200, angle: 0 }], rules = {}) {
  const arena = blankArena('yard', 120, 70, 't')
  arena.spawns = spawns
  arena.spots = barrels.map(([x, y]) => ({ kind: 'barrel', x, y }))
  const state = buildMatch(3, normalizeSetup({ arena, rules }))
  state.countdown = 0
  state.pickups.length = 0
  for (const key of ['gasTimer', 'powerTimer', 'shrineTimer', 'tokenTimer', 'crateTimer']) state[key] = 1e9
  return state
}

function run(state, ticks, input = () => [0, 0]) {
  const events = []
  for (let t = 0; t < ticks; t += 1) {
    step(state, input(t))
    events.push(...drainEvents(state))
  }
  return events
}

const booms = (events) => events.filter((e) => e.type === 'boom')

test('every arena that comes with the game has barrels, in pairs, on open ground', () => {
  for (const builtin of BUILTIN_ARENAS) {
    const doc = builtin.make()
    const world = buildArena(doc)
    assert.ok(world.barrels.length >= 8, `${builtin.name} has ${world.barrels.length}`)
    assert.equal(world.barrels.length % 2, 0, `${builtin.name}: one for each side`)
    for (const barrel of world.barrels) {
      for (const [dx, dy] of [[0, 0], [-BARREL_RADIUS, 0], [BARREL_RADIUS, 0], [0, -BARREL_RADIUS], [0, BARREL_RADIUS]]) {
        const code = world.cells[Math.floor((barrel.y + dy) / TILE) * world.cols + Math.floor((barrel.x + dx) / TILE)]
        assert.ok(!GROUND[code].solid && GROUND[code].char !== 'p', `${builtin.name}: a barrel at ${barrel.x},${barrel.y} on ${GROUND[code].name}`)
      }
      for (const spawn of doc.spawns) assert.ok(Math.hypot(spawn.x - barrel.x, spawn.y - barrel.y) > 6 * TILE, `${builtin.name}: a barrel by a start`)
    }
  }
  // An arena document keeps its barrels through a save and a load.
  const doc = normalizeArena({ ...blankArena(), spots: [{ kind: 'barrel', x: 400, y: 400 }] })
  assert.deepEqual(doc.spots, [{ kind: 'barrel', x: 400, y: 400 }])
})

test('shot to nothing, a barrel goes up and hurts the car beside it, falling off with distance', () => {
  // Car 2 parked beside the barrel, half the blast away; car 1 shoots from far off.
  const state = yard([[1400, 1200]], [{ x: 400, y: 1200, angle: 0 }, { x: 1400, y: 1290, angle: 90 }])
  const target = state.cars[1]
  const full = target.hp
  const events = run(state, 60, () => [keys({ fire: true }), 0])
  assert.equal(booms(events).length, 1, 'one blast')
  assert.equal(state.barrels[0].down > 0, true, 'the barrel is gone for now')
  const lost = full - target.hp
  const reach = state.rules.barrelRadius + 18
  const expected = state.rules.barrelDamage * (1 - 90 / reach)
  assert.ok(Math.abs(lost - expected) < 6, `lost ${lost}, about ${expected} expected`)
  assert.equal(target.lastHitBy, 0, 'the blast is the shooter\'s')
  // The shooter, far away, is untouched.
  assert.equal(state.cars[0].hp, full)
})

test('a barrel takes barrelHp before it goes, and stops the bullets that hit it', () => {
  const state = yard([[1000, 1200]], undefined, { barrelHp: 100 })
  const events = run(state, 40, () => [keys({ fire: true }), 0])
  assert.equal(booms(events).length, 0)
  const barrel = state.barrels[0]
  assert.ok(barrel.hp < 100 && barrel.hp > 0, `hp ${barrel.hp}`)
  assert.ok(state.bullets.every((b) => b.x < 1000), 'nothing gets through it')
})

test('a blast sets off the barrels it reaches, one after another', () => {
  const state = yard([[1400, 1200], [1520, 1200], [1640, 1200], [2600, 1200]])
  const events = run(state, 120, () => [keys({ fire: true }), 0])
  const blasts = booms(events)
  assert.equal(blasts.length, 3, 'the three in a row go; the far one stands')
  assert.equal(state.barrels[3].down, 0)
  assert.deepEqual(blasts.map((b) => b.x), [1400, 1520, 1640], 'in turn along the row')
})

test('a car bounces off a barrel it nudges, and sets off one it rams', () => {
  const slow = yard([[700, 1200]])
  // A short run up, then coast into it at a couple of hundred px/s.
  const nudged = run(slow, 140, (t) => [keys({ gas: t < 15 }), 0])
  assert.equal(booms(nudged).length, 0)
  assert.equal(slow.barrels[0].down, 0, 'still standing')
  assert.ok(slow.cars[0].rig.x < 700 - BARREL_RADIUS - 20, `stopped short of it at ${slow.cars[0].rig.x}`)

  const fast = yard([[1500, 1200]])
  const full = fast.cars[0].hp
  const events = run(fast, 200, () => [keys({ gas: true }), 0])
  assert.equal(booms(events).length, 1, 'rammed at speed, it goes up')
  assert.ok(fast.cars[0].hp < full, 'and the rammer feels it')
})

test('a blown barrel stands again after barrelReturn, once nobody is in the way', () => {
  const state = yard([[1400, 1200]], undefined, { barrelReturn: 5 })
  run(state, 60, () => [keys({ fire: true }), 0])
  const barrel = state.barrels[0]
  assert.ok(barrel.down > 0)
  // Park car 2 on the spot: it waits.
  const parked = state.cars[1]
  parked.rig.x = 1400
  parked.rig.y = 1200
  parked.rig.vx = parked.rig.vy = 0
  run(state, 5 * TPS + 30, () => {
    parked.rig.x = 1400
    parked.rig.y = 1200
    return [0, 0]
  })
  assert.ok(barrel.down > 0, 'not on top of a car')
  parked.rig.y = 2200
  run(state, TPS)
  assert.equal(barrel.down, 0)
  assert.equal(barrel.hp, state.rules.barrelHp)
  assert.equal(barrel.owner, -1)
})

test('barrels are snapshotted and fingerprinted', () => {
  const state = yard([[1400, 1200]])
  const snap = snapshot(state)
  const before = fingerprint(state)
  state.barrels[0].hp -= 5
  assert.notEqual(fingerprint(state), before)
  restore(state, snap)
  assert.equal(state.barrels[0].hp, state.rules.barrelHp)
  assert.equal(fingerprint(state), before)
})
