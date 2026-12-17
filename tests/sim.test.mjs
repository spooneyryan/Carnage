// The simulation against itself: determinism, rewinds, and the rules of a
// match. Runs against the compiled build (`npm test` compiles first), so a
// green run is a statement about the code that ships.

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BUILTIN_ARENAS,
  PIT,
  TILE,
  blankArena,
  buildArena,
  buildMatch,
  decodeGround,
  drainEvents,
  encodeGround,
  fingerprint,
  groundIndex,
  normalizeArena,
  normalizeRules,
  normalizeSetup,
  pack,
  restore,
  snapshot,
  step,
  TPS,
} from '../dist/sim/index.js'
import { createBot } from '../dist/bot.js'

const keys = (over = {}) => pack({ left: false, right: false, gas: false, brake: false, fire: false, special: false, handbrake: false, ...over })

/** Scripted hands: busy, varied, and the same every run. */
const scripted = (seat, tick) => {
  const phase = Math.floor(tick / 40 + seat * 3) % 6
  return keys({
    gas: phase !== 5,
    left: phase === 1 || phase === 4,
    right: phase === 2,
    brake: phase === 5,
    fire: (tick + seat) % 3 === 0,
    special: tick % 50 === 0,
    handbrake: phase === 4,
  })
}

function play(seed, ticks, setup = normalizeSetup({}), inputs = scripted) {
  const state = buildMatch(seed, setup)
  for (let t = 0; t < ticks; t += 1) {
    step(state, [inputs(0, t), inputs(1, t)])
    drainEvents(state)
  }
  return state
}

/** A quiet match: nothing spawns unless a test puts it there. */
function quiet(state) {
  state.countdown = 0
  state.pickups.length = 0
  state.gasTimer = 1e9
  state.powerTimer = 1e9
  state.shrineTimer = 1e9
  return state
}

test('the same seed and inputs give the same match, twice', () => {
  const a = play(77, 1800)
  const b = play(77, 1800)
  assert.equal(fingerprint(a), fingerprint(b))
  assert.ok(a.cars[0].rig.x !== a.world.spawns[0].x, 'the car moved')
})

test('a different seed lays out different pickups', () => {
  const a = buildMatch(1, normalizeSetup({}))
  const b = buildMatch(2, normalizeSetup({}))
  assert.notDeepEqual(a.pickups.map((p) => [p.kind, p.x, p.y]), b.pickups.map((p) => [p.kind, p.x, p.y]))
})

test('a snapshot restores exactly, so a rewind is invisible', () => {
  const state = play(5, 600)
  const snap = snapshot(state)
  const before = fingerprint(state)
  for (let t = 600; t < 900; t += 1) step(state, [scripted(0, t), scripted(1, t)])
  assert.notEqual(fingerprint(state), before)
  restore(state, snap)
  assert.equal(fingerprint(state), before)
  // And playing on from the restore lands where a straight run does.
  const straight = play(5, 900)
  for (let t = 600; t < 900; t += 1) {
    step(state, [scripted(0, t), scripted(1, t)])
    drainEvents(state)
  }
  assert.equal(fingerprint(state), fingerprint(straight))
})

test('a snapshot is deep: playing on does not change it', () => {
  const state = play(9, 400)
  const snap = snapshot(state)
  const frozen = JSON.stringify(snap)
  for (let t = 400; t < 700; t += 1) step(state, [scripted(0, t), scripted(1, t)])
  assert.equal(JSON.stringify(snap), frozen)
})

test('nobody moves during the countdown', () => {
  const state = buildMatch(3, normalizeSetup({}))
  const x = state.cars[0].rig.x
  for (let t = 0; t < 3 * TPS; t += 1) step(state, [keys({ gas: true }), keys({ gas: true })])
  assert.equal(state.cars[0].rig.x, x)
  for (let t = 0; t < 30; t += 1) step(state, [keys({ gas: true }), 0])
  assert.ok(state.cars[0].rig.x !== x)
})

test('a car runs out of gas, rolls to a stop, and a can fills it', () => {
  const state = quiet(buildMatch(4, normalizeSetup({ rules: { startFuel: 10, throttleBurn: 10, idleBurn: 0, fumesSeconds: 0 } })))
  let empty = false
  for (let t = 0; t < 2 * TPS; t += 1) {
    step(state, [keys({ gas: true }), 0])
    if (drainEvents(state).some((e) => e.type === 'dry' && e.seat === 0)) empty = true
  }
  assert.ok(empty, 'the tank ran dry')
  assert.equal(state.cars[0].fuel, 0)
  for (let t = 0; t < 6 * TPS; t += 1) step(state, [keys({ gas: true }), 0])
  const rig = state.cars[0].rig
  assert.ok(Math.hypot(rig.vx, rig.vy) < 5, `with no gas the throttle does nothing (${Math.hypot(rig.vx, rig.vy)})`)
  state.pickups.push({ id: 999, kind: 'gas', x: rig.x, y: rig.y, spot: -1, shrine: false })
  step(state, [0, 0])
  assert.ok(state.cars[0].fuel > 40, 'the can filled the tank')
})

test('low on gas warns, an empty tank coughs along on fumes, then the engine dies', () => {
  // An open field, circling in the middle of it, so no wall stops the car first.
  const state = quiet(buildMatch(4, normalizeSetup({ arena: blankArena('Open', 150, 100), rules: { startFuel: 30, throttleBurn: 10, idleBurn: 0, fumesSeconds: 8 } })))
  Object.assign(state.cars[0].rig, { x: 3000, y: 2000, heading: 0, vx: 0, vy: 0, w: 0 })
  Object.assign(state.cars[1].rig, { x: 5600, y: 3600 })
  const seen = []
  let ticks = 0
  const drive = (until) => {
    for (let t = 0; t < 30 * TPS && !until(); t += 1) {
      step(state, [keys({ gas: true, left: true }), 0])
      ticks += 1
      for (const e of drainEvents(state)) if (e.seat === 0) seen.push(e.type)
    }
  }
  drive(() => seen.includes('lowfuel'))
  assert.ok(state.cars[0].fuel <= 25 && state.cars[0].fuel > 20, 'warned at a quarter of a tank')
  drive(() => seen.includes('empty'))
  assert.equal(state.cars[0].fuel, 0)
  // On fumes: the throttle catches some ticks and misses others, at less power.
  const start = ticks
  let caught = 0
  let missed = 0
  let moved = 0
  for (let t = 0; t < 30 * TPS && !seen.includes('dry'); t += 1) {
    const { x, y } = state.cars[0].rig
    step(state, [keys({ gas: true, left: true }), 0])
    ticks += 1
    for (const e of drainEvents(state)) if (e.seat === 0) seen.push(e.type)
    if (state.cars[0].throttle > 0) caught += 1
    else missed += 1
    moved += Math.hypot(state.cars[0].rig.x - x, state.cars[0].rig.y - y)
  }
  const seconds = (ticks - start) / TPS
  assert.ok(seen.includes('dry'), 'the fumes ran out')
  assert.ok(seconds > 7.5 && seconds < 8.5, `eight seconds on the gas (${seconds})`)
  assert.ok(caught > TPS && missed > TPS, `it stutters (caught ${caught}, missed ${missed})`)
  assert.ok(seen.filter((type) => type === 'cough').length >= 8, 'it coughs')
  assert.ok(moved > 600, `it still gets somewhere (${Math.round(moved)})`)
  // Dry: nothing more from the gas pedal, and a can brings the fumes back too.
  for (let t = 0; t < 30; t += 1) step(state, [keys({ gas: true }), 0])
  assert.equal(state.cars[0].throttle, 0)
  const rig = state.cars[0].rig
  state.pickups.push({ id: 999, kind: 'gas', x: rig.x, y: rig.y, spot: -1, shrine: false })
  step(state, [0, 0])
  assert.equal(state.cars[0].fumes, 8 * TPS)
})

test('fumes are snapshotted and fingerprinted', () => {
  const state = quiet(buildMatch(4, normalizeSetup({ rules: { startFuel: 10, throttleBurn: 10, idleBurn: 0 } })))
  for (let t = 0; t < 4 * TPS; t += 1) step(state, [keys({ gas: true }), keys({ gas: true })])
  assert.equal(state.cars[0].fuel, 0)
  const snap = snapshot(state)
  const a = []
  for (let t = 0; t < 3 * TPS; t += 1) {
    step(state, [keys({ gas: true }), keys({ gas: true, right: true })])
    a.push(fingerprint(state))
  }
  restore(state, snap)
  for (let t = 0; t < 3 * TPS; t += 1) {
    step(state, [keys({ gas: true }), keys({ gas: true, right: true })])
    assert.equal(fingerprint(state), a[t], `tick ${t}`)
  }
  const other = quiet(buildMatch(4, normalizeSetup({ rules: { startFuel: 10, throttleBurn: 10, idleBurn: 0 } })))
  for (let t = 0; t < 4 * TPS; t += 1) step(other, [keys({ gas: true }), keys({ gas: true })])
  const before = fingerprint(other)
  other.cars[0].fumes -= 1
  assert.notEqual(fingerprint(other), before)
})

test('the gun hurts, and enough of it wrecks the other car and wins', () => {
  const state = quiet(buildMatch(6, normalizeSetup({ rules: { killsToWin: 1 } })))
  const [a, b] = state.cars
  Object.assign(a.rig, { x: 1200, y: 1600, heading: 0, vx: 0, vy: 0, w: 0 })
  Object.assign(b.rig, { x: 1500, y: 1600, heading: 0, vx: 0, vy: 0, w: 0 })
  let won = null
  for (let t = 0; t < 30 * TPS && !state.over; t += 1) {
    step(state, [keys({ fire: true }), 0])
    for (const e of drainEvents(state)) if (e.type === 'won') won = e.seat
  }
  assert.equal(won, 0)
  assert.equal(a.kills, 1)
  assert.equal(b.deaths, 1)
})

test('a missile turns onto its target', () => {
  const state = quiet(buildMatch(8, normalizeSetup({})))
  const [a] = state.cars
  Object.assign(a.rig, { x: 1000, y: 1500, heading: 0, vx: 0, vy: 0, w: 0 })
  Object.assign(state.cars[1].rig, { x: 1700, y: 1800, heading: 0, vx: 0, vy: 0, w: 0 })
  a.special = 'missile'
  a.charges = 1
  step(state, [keys({ special: true }), 0])
  let hit = false
  for (let t = 0; t < 2 * TPS; t += 1) {
    step(state, [0, 0])
    for (const e of drainEvents(state)) if (e.type === 'hit' && e.seat === 1) hit = true
  }
  assert.ok(hit, 'the missile found the other car')
  assert.equal(a.special, 'none')
})

test('a bomb left behind goes off when the other car comes near', () => {
  const state = quiet(buildMatch(8, normalizeSetup({})))
  const [a, b] = state.cars
  Object.assign(a.rig, { x: 1000, y: 1500, heading: 0, vx: 0, vy: 0, w: 0 })
  Object.assign(b.rig, { x: 700, y: 1500, heading: 0, vx: 0, vy: 0, w: 0 })
  a.special = 'bomb'
  a.charges = 1
  step(state, [keys({ special: true }), 0])
  assert.equal(state.bombs.length, 1)
  const before = b.hp
  let boom = false
  for (let t = 0; t < 3 * TPS && !boom; t += 1) {
    step(state, [keys({ gas: true }), keys({ gas: true })])
    for (const e of drainEvents(state)) if (e.type === 'boom') boom = true
  }
  assert.ok(boom, 'it went off')
  assert.ok(b.hp < before, 'and hurt the car that drove over it')
})

test('a pit swallows a car, and it comes back after the wait', () => {
  const arena = blankArena('Pit test', 40, 30)
  const cells = decodeGround(arena)
  for (let row = 14; row <= 16; row += 1) for (let col = 14; col <= 16; col += 1) cells[row * 40 + col] = PIT
  arena.ground = encodeGround(cells, 40, 30)
  const state = quiet(buildMatch(2, normalizeSetup({ arena })))
  Object.assign(state.cars[0].rig, { x: 15.5 * TILE, y: 15.5 * TILE })
  step(state, [0, 0])
  assert.equal(state.cars[0].alive, false)
  for (let t = 0; t < 3 * TPS + 1; t += 1) step(state, [0, 0])
  assert.equal(state.cars[0].alive, true)
})

test('rock is solid: a car driven at it stops short of it', () => {
  const arena = blankArena('Wall test', 40, 30)
  const cells = decodeGround(arena)
  for (let row = 0; row < 30; row += 1) cells[row * 40 + 25] = groundIndex('#')
  arena.ground = encodeGround(cells, 40, 30)
  arena.spawns = [{ x: 400, y: 600, angle: 0 }, { x: 400, y: 1000, angle: 0 }]
  const state = buildMatch(2, normalizeSetup({ arena }))
  for (let t = 0; t < 8 * TPS; t += 1) step(state, [keys({ gas: true }), 0])
  assert.ok(state.cars[0].rig.x < 25 * TILE, `the car is at ${state.cars[0].rig.x}`)
  assert.ok(state.cars[0].rig.x > 20 * TILE, 'and it got there')
})

test('the arena rows survive a round trip, and junk normalizes to an arena', () => {
  for (const builtin of BUILTIN_ARENAS) {
    const doc = builtin.make()
    const again = normalizeArena(JSON.parse(JSON.stringify(doc)))
    assert.deepEqual(again, doc)
    const world = buildArena(doc)
    assert.equal(world.dropped, 0, `${doc.name} fits the racing pack's patch budget`)
    assert.ok(world.shrines.length >= 1, `${doc.name} has a shrine`)
  }
  const junk = normalizeArena({ cols: 'wide', ground: [42, '9z9'], spots: [{ kind: 'nope' }] })
  assert.equal(junk.ground.length, junk.rows)
  assert.equal(junk.spawns.length, 2)
  assert.equal(junk.spots.length, 0)
})

test('rules clamp to their ranges and snap to their steps', () => {
  const rules = normalizeRules({ killsToWin: 999, throttleBurn: 2.41, carSpeed: 'fast' })
  assert.equal(rules.killsToWin, 30)
  assert.equal(rules.throttleBurn, 2.4)
  assert.equal(rules.carSpeed, 1)
})

test('the twinned arenas are the same turned half round, cars, bases and all', () => {
  const twinned = ['docks', 'red-canyon', 'speedway']
  for (const builtin of BUILTIN_ARENAS.filter((arena) => twinned.includes(arena.id))) {
    const doc = builtin.make()
    const { cols, rows } = doc
    const cells = decodeGround(doc)
    for (let i = 0; i < cells.length; i += 1) {
      assert.equal(cells[i], cells[cells.length - 1 - i], `${doc.name}: tile ${i % cols},${Math.floor(i / cols)} has no twin`)
    }
    const [one, two] = doc.spawns
    assert.deepEqual([two.x, two.y], [cols * TILE - one.x, rows * TILE - one.y], `${doc.name}: the cars start opposite`)
    assert.equal(((two.angle - one.angle) % 360 + 360) % 360, 180, `${doc.name}: and face opposite ways`)
    const red = doc.spots.find((s) => s.kind === 'base1')
    const blue = doc.spots.find((s) => s.kind === 'base2')
    assert.deepEqual([blue.x, blue.y], [cols * TILE - red.x, rows * TILE - red.y], `${doc.name}: the bases are twins`)
    for (const kind of ['power', 'gas', 'crate', 'pad']) {
      const spots = doc.spots.filter((s) => s.kind === kind)
      for (const s of spots) {
        const twin = spots.some((o) => o.x === cols * TILE - s.x && o.y === rows * TILE - s.y)
        // The pad on the shrine sits in the middle, a tile off true centre on an even grid.
        assert.ok(twin || (kind === 'pad' && doc.spots.some((o) => o.kind === 'shrine' && o.x === s.x && o.y === s.y)), `${doc.name}: a ${kind} at ${s.x},${s.y} has no twin`)
      }
    }
  }
})

test('every shrine at the end of a narrow way can be driven to', () => {
  // A flood from the first spawn over places a car fits (two tiles square of
  // open ground). Every shrine must be reached.
  for (const builtin of BUILTIN_ARENAS) {
    const world = buildArena(builtin.make())
    const { cols, rows } = world
    const open = (c, r) => {
      for (let dr = 0; dr < 2; dr += 1) for (let dc = 0; dc < 2; dc += 1) {
        const cc = c + dc
        const rr = r + dr
        if (cc < 0 || rr < 0 || cc >= cols || rr >= rows) return false
        const at = rr * cols + cc
        if (world.solid[at] || world.cells[at] === PIT) return false
      }
      return true
    }
    const seen = new Uint8Array(cols * rows)
    const start = [Math.floor(world.spawns[0].x / TILE), Math.floor(world.spawns[0].y / TILE)]
    const queue = [start]
    seen[start[1] * cols + start[0]] = 1
    while (queue.length) {
      const [c, r] = queue.pop()
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + dc
        const nr = r + dr
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows || seen[nr * cols + nc] || !open(nc, nr)) continue
        seen[nr * cols + nc] = 1
        queue.push([nc, nr])
      }
    }
    for (const shrine of world.shrines) {
      const c = Math.floor(shrine.x / TILE)
      const r = Math.floor(shrine.y / TILE)
      const near = [[0, 0], [-1, 0], [0, -1], [-1, -1]].some(([dc, dr]) => seen[(r + dr) * cols + (c + dc)])
      assert.ok(near, `${builtin.name}: the shrine is reachable`)
    }
  }
})

test('two computer drivers play a whole match without anything going wrong', () => {
  const state = buildMatch(11, normalizeSetup({ rules: { timeLimit: 2 } }))
  const bots = [createBot(0), createBot(1)]
  let ticks = 0
  while (!state.over && ticks < 5 * 60 * TPS) {
    step(state, [bots[0].input(state), bots[1].input(state)])
    drainEvents(state)
    ticks += 1
    for (const car of state.cars) {
      assert.ok(Number.isFinite(car.rig.x) && Number.isFinite(car.rig.y), 'a car left the numbers')
      assert.ok(car.rig.x > 0 && car.rig.x < state.world.width && car.rig.y > 0 && car.rig.y < state.world.height, 'a car left the arena')
    }
  }
  assert.ok(state.over || state.overtime, 'the clock ended it, or sent it to overtime')
})

test('names are spelled in during the countdown, and only then', async () => {
  const { cleanName, nameBits, NAME_LENGTH } = await import('../dist/sim/index.js')
  assert.equal(cleanName('  Big   Al \u0007!  '), 'Big Al !')
  assert.equal(cleanName('A very long driver name'), 'A very long')
  assert.equal(cleanName('😀Ann'), 'Ann')
  const names = ['Big Al', 'Ann']
  const spelled = (seat, tick) => scripted(seat, tick) + nameBits(names[seat], tick)
  const state = play(5, 3 * TPS + 60, normalizeSetup({}), spelled)
  assert.deepEqual(state.cars.map((car) => car.name), names)
  // The same driving without letters plays out the same: the names change nothing else.
  const plain = play(5, 3 * TPS + 60)
  assert.deepEqual(plain.cars.map((car) => car.name), ['', ''])
  assert.deepEqual(plain.cars.map((car) => [car.rig.x, car.rig.y, car.fuel]), state.cars.map((car) => [car.rig.x, car.rig.y, car.fuel]))
  // A gap ends a name; letters after the countdown's first ticks are ignored.
  const gappy = play(5, NAME_LENGTH + 5, normalizeSetup({}), (seat, tick) => (tick === 2 ? 0 : nameBits('Abcdef', tick)))
  assert.equal(gappy.cars[0].name, 'Ab')
  const late = play(5, 3 * TPS + 20, normalizeSetup({}), (seat, tick) => (tick >= NAME_LENGTH ? nameBits('Zed', tick - NAME_LENGTH) : 0))
  assert.equal(late.cars[0].name, '')
})

test('names are snapshotted and fingerprinted', async () => {
  const { nameBits } = await import('../dist/sim/index.js')
  const state = buildMatch(9, normalizeSetup({}))
  const snap = snapshot(state)
  const before = fingerprint(state)
  for (let t = 0; t < 4; t += 1) step(state, [nameBits('Kit', t), 0])
  assert.equal(state.cars[0].name, 'Kit')
  const named = fingerprint(state)
  restore(state, snap)
  assert.equal(state.cars[0].name, '')
  assert.equal(fingerprint(state), before)
  for (let t = 0; t < 4; t += 1) step(state, [nameBits('Kat', t), 0])
  assert.notEqual(fingerprint(state), named)
})

/** Two cars on an open field, nothing spawning, car 0 at (3000, 2000) facing +x. */
function field(rules = {}) {
  const state = quiet(buildMatch(6, normalizeSetup({ arena: blankArena('Open', 150, 100), rules })))
  Object.assign(state.cars[0].rig, { x: 3000, y: 2000, heading: 0, vx: 0, vy: 0, w: 0 })
  Object.assign(state.cars[1].rig, { x: 5600, y: 3600, heading: Math.PI, vx: 0, vy: 0, w: 0 })
  state.cars[0].shield = 0
  state.cars[1].shield = 0
  return state
}

test('a mine waits, armed, for the other car only', () => {
  const state = field()
  const [me, foe] = state.cars
  me.special = 'mine'
  me.charges = 2
  step(state, [keys({ special: true }), 0])
  assert.equal(state.mines.length, 1)
  assert.equal(me.charges, 1)
  assert.equal(state.mines[0].arm, TPS - 1)
  assert.ok(state.mines[0].x < me.rig.x, 'dropped behind')
  // Its owner can sit on it.
  state.mines[0].arm = 0
  Object.assign(state.mines[0], { x: me.rig.x, y: me.rig.y })
  step(state, [0, 0])
  assert.equal(state.mines.length, 1)
  // The other car sets it off.
  Object.assign(state.mines[0], { x: foe.rig.x, y: foe.rig.y })
  const hp = foe.hp
  step(state, [0, 0])
  const events = drainEvents(state)
  assert.equal(state.mines.length, 0)
  assert.ok(foe.hp < hp - 30, `hurt: ${hp} to ${foe.hp}`)
  assert.ok(events.some((e) => e.type === 'boom'))
})

test('the flamethrower sets the car ahead alight, and the fire burns on', () => {
  const state = field({ flameDamage: 16, burnSeconds: 1.5 })
  const [me, foe] = state.cars
  me.mod = 'flame'
  me.modTicks = 10 * TPS
  Object.assign(foe.rig, { x: 3180, y: 2000 })
  step(state, [keys({ fire: true }), 0])
  assert.ok(foe.burning > 0, 'alight')
  assert.equal(foe.burnBy, 0)
  assert.ok(drainEvents(state).some((e) => e.type === 'flame'))
  const hp = foe.hp
  for (let t = 0; t < 2 * TPS; t += 1) step(state, [0, 0])
  assert.equal(foe.burning, 0)
  assert.ok(Math.abs(hp - foe.hp - 24) < 3, `burned about 24: ${hp - foe.hp}`)
  // Out of reach, or behind, nothing catches.
  Object.assign(foe.rig, { x: 2700, y: 2000 })
  step(state, [keys({ fire: true }), 0])
  assert.equal(foe.burning, 0)
})

test('an EMP stalls a car in reach: no drive while it lasts', () => {
  const state = field({ empSeconds: 1.5, empRadius: 450 })
  const [me, foe] = state.cars
  me.special = 'emp'
  me.charges = 1
  Object.assign(foe.rig, { x: 3300, y: 2000 })
  step(state, [keys({ special: true }), 0])
  // Set, and the stalled car has already sat out this tick of it.
  assert.equal(foe.stalled, Math.round(1.5 * TPS) - 1)
  assert.equal(me.special, 'none')
  for (let t = 0; t < TPS; t += 1) step(state, [0, keys({ gas: true })])
  assert.equal(foe.throttle, 0)
  assert.ok(Math.hypot(foe.rig.vx, foe.rig.vy) < 5, 'still stopped')
  for (let t = 0; t < TPS; t += 1) step(state, [0, keys({ gas: true })])
  assert.equal(foe.throttle, 1)
})

test('a shield picked up keeps all harm off for its time, and puts out a fire', async () => {
  const state = field({ shieldSeconds: 5 })
  const [me] = state.cars
  me.burning = 60
  state.pickups.push({ id: 999, kind: 'shield', x: me.rig.x, y: me.rig.y, spot: -1, shrine: false })
  step(state, [0, 0])
  assert.equal(state.pickups.length, 0)
  assert.equal(me.burning, 0)
  assert.ok(me.shield > 4 * TPS)
  state.mines.push({ x: me.rig.x, y: me.rig.y, arm: 0, owner: 1 })
  const hp = me.hp
  step(state, [0, 0])
  assert.equal(me.hp, hp)
})

test('mines, fires and stalls are snapshotted and fingerprinted', () => {
  const state = field()
  state.mines.push({ x: 100, y: 200, arm: 30, owner: 0 })
  state.cars[1].burning = 40
  state.cars[1].stalled = 20
  const snap = snapshot(state)
  const before = fingerprint(state)
  state.mines[0].x = 300
  assert.notEqual(fingerprint(state), before)
  restore(state, snap)
  assert.equal(fingerprint(state), before)
  state.cars[1].stalled = 19
  assert.notEqual(fingerprint(state), before)
})

test('top speed goes to 3×, and the hard ceiling rises past 2× with it', () => {
  assert.equal(normalizeRules({ carSpeed: 3 }).carSpeed, 3)
  assert.equal(normalizeRules({ carSpeed: 9 }).carSpeed, 3)
  const at = (carSpeed) => buildMatch(1, normalizeSetup({ rules: { carSpeed } }))
  assert.equal(at(1).feel.maxSpeed, 1800, 'up to 2× the ceiling is as it was')
  assert.equal(at(2).feel.maxSpeed, 1800)
  assert.equal(at(3).feel.maxSpeed, 2700)
  assert.ok(at(3).tune.topSpeed > at(2).tune.topSpeed * 1.4)
})
