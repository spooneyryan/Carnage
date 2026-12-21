// Wraparound: the wall round the arena comes down, and off one edge is on at
// the opposite one. Runs against the compiled dist/ like every other test here.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BUILTIN_ARENAS,
  GROUND,
  RULES_VERSION,
  TILE,
  TPS,
  blankArena,
  buildArena,
  buildMatch,
  decodeGround,
  defaultRules,
  drainEvents,
  encodeGround,
  fingerprint,
  gapX,
  gapY,
  generateArena,
  groundIndex,
  nearestFoe,
  normalizeArena,
  normalizeRules,
  normalizeSetup,
  objectiveFor,
  pack,
  solidAt,
  step,
  tileAt,
  wrapX,
} from '../dist/sim/index.js'
import { createBot } from '../dist/bot.js'
import { RIM_TILES, buildWalls, heightOn, wallsOrigin } from '../dist/render/three/ground.js'

const keys = (over = {}) => pack({ left: false, right: false, gas: false, brake: false, fire: false, special: false, handbrake: false, ...over })
const GAS = keys({ gas: true })
const FIRE = keys({ fire: true })
const WRAP = { ...defaultRules(), wrap: 1 }

/** Open tarmac, 60 tiles by 30 (2400 by 1200), with painted boxes and spots. Car 1 at (300, 600), car 2 at (300, 1000), both facing east. */
function field(paint = [], spots = []) {
  const arena = blankArena('field', 60, 30, 't')
  const cells = decodeGround(arena)
  for (const [c0, r0, c1, r1, char] of paint) {
    for (let r = r0; r <= r1; r += 1) for (let c = c0; c <= c1; c += 1) cells[r * arena.cols + c] = groundIndex(char)
  }
  arena.ground = encodeGround(cells, arena.cols, arena.rows)
  arena.spawns = [{ x: 300, y: 600, angle: 0 }, { x: 300, y: 1000, angle: 0 }]
  arena.spots = spots
  return normalizeArena(arena)
}

function match(arena, over = {}) {
  const state = buildMatch(5, normalizeSetup({ arena, rules: WRAP, ...over }))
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

const place = (car, x, y, heading = 0) => Object.assign(car.rig, { x, y, heading, vx: 0, vy: 0, w: 0 })

test('wraparound is a rule, off unless asked for, and a new rules version', () => {
  assert.equal(defaultRules().wrap, 0)
  assert.equal(normalizeRules({ wrap: 1 }).wrap, 1)
  assert.equal(normalizeRules({ wrap: 7 }).wrap, 3)
  assert.ok(RULES_VERSION >= 12)
  assert.equal(buildMatch(1, normalizeSetup({ arena: field(), rules: defaultRules() })).world.wrap, false)
  assert.equal(buildMatch(1, normalizeSetup({ arena: field(), rules: WRAP })).world.wrap, true)
})

test('the wall round the edge comes down, and only that wall', () => {
  for (const arena of BUILTIN_ARENAS) {
    const doc = arena.make()
    const walled = buildArena(doc)
    const open = buildArena(doc, { wrap: true })
    const solidRing = (world, k) => {
      for (let c = k; c < world.cols - k; c += 1) if (!world.solid[k * world.cols + c] || !world.solid[(world.rows - 1 - k) * world.cols + c]) return false
      for (let r = k; r < world.rows - k; r += 1) if (!world.solid[r * world.cols + k] || !world.solid[r * world.cols + world.cols - 1 - k]) return false
      return true
    }
    assert.ok(solidRing(walled, 0), `${arena.name} has a wall round it`)
    assert.ok(!solidRing(open, 0), `${arena.name}: the wall is down`)
    // The document is as it was: the wall comes down in the world built from it.
    assert.deepEqual(open.doc, walled.doc)
    // Inside the rings that came down, nothing has changed.
    let rings = 0
    while (solidRing(walled, rings)) rings += 1
    for (let r = rings; r < walled.rows - rings; r += 1) {
      for (let c = rings; c < walled.cols - rings; c += 1) assert.equal(open.cells[r * open.cols + c], walled.cells[r * walled.cols + c])
    }
    assert.equal(open.cells[0], groundIndex(doc.base))
  }
  // Rock that only touches the edge is not the wall: it stays, and is met from the far side.
  const lump = buildArena(field([[0, 10, 1, 20, '#']]), { wrap: true })
  assert.equal(lump.solid[15 * lump.cols], 1)
  assert.ok(solidAt(lump, lump.width + 20, 15.5 * TILE), 'past the right edge is the rock on the left')
  assert.ok(!solidAt(lump, -20, 15.5 * TILE), 'past the left edge is the open ground on the right')
  assert.equal(tileAt(lump, -1, -1), lump.cols * lump.rows - 1)
  assert.equal(tileAt(buildArena(field()), -1, -1), -1)
})

test('the short way: differences wrap, and only in a wraparound arena', () => {
  const walled = buildArena(field())
  const open = buildArena(field(), { wrap: true })
  assert.equal(gapX(walled, 2300), 2300)
  assert.equal(gapX(open, 2300), -100)
  assert.equal(gapX(open, -2300), 100)
  assert.equal(gapX(open, 900), 900)
  assert.equal(gapY(open, 1100), -100)
  assert.equal(wrapX(open, -10), 2390)
  assert.equal(wrapX(open, 2400), 0)
  assert.equal(wrapX(walled, -10), -10)
})

test('a car driven off the right edge comes on at the left, as fast and the same way', () => {
  const state = match(field())
  const rig = state.cars[0].rig
  place(state.cars[0], 2200, 600)
  rig.vx = 600
  let crossed = -1
  for (let t = 0; t < 2 * TPS && crossed < 0; t += 1) {
    const before = rig.x
    step(state, [GAS, 0])
    if (rig.x < before - 1000) crossed = t
    assert.ok(rig.x >= 0 && rig.x < state.world.width, `on the arena at tick ${t}: ${rig.x}`)
  }
  assert.ok(crossed >= 0, 'it crossed')
  assert.ok(rig.x < 60, `just inside the left edge: ${rig.x}`)
  assert.ok(rig.vx > 550, `still going: ${rig.vx}`)
  assert.ok(Math.abs(rig.y - 600) < 5 && Math.abs(rig.heading) < 0.01)
  assert.equal(drainEvents(state).filter((e) => e.type === 'wall').length, 0)
})

test('and off the top comes on at the bottom; a walled arena stops it', () => {
  const state = match(field())
  place(state.cars[0], 1200, 80, -Math.PI / 2)
  state.cars[0].rig.vy = -500
  run(state, TPS, (seat) => (seat === 0 ? GAS : 0))
  assert.ok(state.cars[0].rig.y > 600, `came on at the bottom: ${state.cars[0].rig.y}`)

  const walled = match(field(), { rules: defaultRules() })
  place(walled.cars[0], 2200, 600)
  walled.cars[0].rig.vx = 600
  const events = run(walled, 2 * TPS, (seat) => (seat === 0 ? GAS : 0))
  assert.ok(walled.cars[0].rig.x > 2200 && walled.cars[0].rig.x < 2400)
  assert.ok(events.some((e) => e.type === 'wall'))
})

test('rock across the edge still stops a car', () => {
  const state = match(field([[0, 10, 1, 20, '#']]))
  place(state.cars[0], 2200, 600)
  state.cars[0].rig.vx = 500
  const events = run(state, 2 * TPS, (seat) => (seat === 0 ? GAS : 0))
  const rig = state.cars[0].rig
  assert.ok(rig.x > 2250 && rig.x < 2400, `held at the right edge by the rock on the left: ${rig.x}`)
  assert.ok(events.some((e) => e.type === 'wall'))
})

test('a bullet fired across the edge hits the car on the far side', () => {
  const state = match(field())
  place(state.cars[0], 2300, 600)
  place(state.cars[1], 150, 600, Math.PI)
  const before = state.cars[1].hp
  const events = run(state, TPS, (seat) => (seat === 0 ? FIRE : 0))
  assert.ok(state.cars[1].hp < before, 'car 2 was hit')
  assert.ok(events.some((e) => e.type === 'hit' && e.seat === 1))
  // And the nearer car is the one across the edge.
  assert.equal(nearestFoe(state, 0)?.seat, 1)
})

test('two cars meet across the edge, and are pushed apart there', () => {
  const state = match(field())
  place(state.cars[0], 2385, 600)
  place(state.cars[1], 25, 600)
  state.cars[0].rig.vx = 300
  state.cars[1].rig.vx = -300
  const events = run(state, 20)
  const [a, b] = state.cars
  const apart = Math.abs(gapX(state.world, b.rig.x - a.rig.x))
  assert.ok(events.some((e) => e.type === 'crash'), 'they crashed')
  assert.ok(apart > 40, `not through each other: ${apart}`)
  assert.ok(a.rig.vx <= 0 || b.rig.vx >= 0, 'and they are no longer closing')
  for (const car of state.cars) assert.ok(car.rig.x >= 0 && car.rig.x < state.world.width)
})

test('a crate is towed across the edge on a short line, and home the other way round', () => {
  // A trial: the crate is ahead, the edge beyond it, and home is back past the start: reached by carrying on.
  const arena = field([], [
    { kind: 'crate', x: 1800, y: 600 },
    { kind: 'base1', x: 900, y: 600 },
  ])
  const state = buildMatch(5, normalizeSetup({ arena, mode: 'trial', cars: 1, rules: WRAP, models: [0] }))
  let towedAcross = false
  for (let t = 0; t < 30 * TPS && !state.over && state.cars[0].finish < 0; t += 1) {
    step(state, [GAS])
    const car = state.cars[0]
    const crate = state.crates.find((c) => c.carrier === 0)
    if (crate) {
      const d = Math.hypot(gapX(state.world, crate.x - car.rig.x), gapY(state.world, crate.y - car.rig.y))
      assert.ok(d < 260, `the line is short at tick ${t}: ${d}`)
      assert.ok(crate.x >= 0 && crate.x < state.world.width)
      if (Math.abs(crate.x - car.rig.x) > state.world.width / 2) towedAcross = true
    }
  }
  assert.ok(towedAcross, 'the car was on one side of the edge with its crate still on the other')
  assert.ok(state.cars[0].finish >= 0, 'and brought it home by driving on')
})

test('what to drive at is the short way off', () => {
  // Two tokens: one 600 back along the arena, one 200 on across the edge.
  const state = match(field(), { mode: 'collect' })
  place(state.cars[0], 2300, 600)
  const token = (id, x) => ({ id, kind: 'token', x, y: 600, spot: -1, shrine: false, lane: -1 })
  state.pickups.push(token(901, 1700), token(902, 100))
  const goal = objectiveFor(state, 0)
  assert.equal(goal?.what, 'token')
  assert.equal(goal.x, 100)
  assert.equal(gapX(state.world, goal.x - state.cars[0].rig.x), 200)
  // And it is picked up by driving on over the edge.
  const events = run(state, 2 * TPS, (seat) => (seat === 0 ? GAS : 0))
  assert.ok(!state.pickups.some((p) => p.id === 902), 'the token across the edge is taken')
  assert.ok(state.pickups.some((p) => p.id === 901), 'the one behind is still there')
  assert.ok(events.length > 0)
})

test('a computer car takes the short way: over the edge, and round rock to get there', () => {
  // A wall of rock down the arena with one gap, at the far left: from the right-hand side the token just past it is nearest over the edge.
  const state = match(field([[30, 0, 31, 29, '#']]), { mode: 'collect' })
  place(state.cars[0], 2250, 300)
  place(state.cars[1], 1500, 1000)
  state.pickups.push({ id: 902, kind: 'token', x: 200, y: 900, spot: -1, shrine: false, lane: -1 })
  const bot = createBot(0)
  let crossed = false
  let last = state.cars[0].rig.x
  let taken = -1
  for (let t = 0; t < 12 * TPS && taken < 0; t += 1) {
    step(state, [bot.input(state), 0])
    const x = state.cars[0].rig.x
    if (last - x > state.world.width / 2) crossed = true
    last = x
    if (!state.pickups.some((p) => p.id === 902)) taken = t
  }
  assert.ok(crossed, 'it drove off the right edge')
  assert.ok(taken >= 0 && taken < 6 * TPS, `and had the token in ${taken} ticks`)
})

test('computer cars play a wraparound match, stay on the arena, and it is the same every time', () => {
  const play = () => {
    const state = buildMatch(9, normalizeSetup({ arena: generateArena({ seed: 3 }), mode: 'deathmatch', cars: 4, rules: WRAP, models: [0, 1, 2, 3] }))
    const bots = state.cars.map((car) => createBot(car.seat))
    let crossings = 0
    const last = state.cars.map((car) => car.rig.x)
    for (let t = 0; t < 90 * TPS && !state.over; t += 1) {
      step(state, bots.map((bot) => bot.input(state)))
      state.cars.forEach((car, i) => {
        assert.ok(car.rig.x >= 0 && car.rig.x < state.world.width && car.rig.y >= 0 && car.rig.y < state.world.height, `car ${i} on the arena at tick ${t}`)
        if (car.alive && Math.abs(car.rig.x - last[i]) > state.world.width / 2) crossings += 1
        last[i] = car.rig.x
      })
      for (const bullet of state.bullets) assert.ok(bullet.x >= 0 && bullet.x < state.world.width && bullet.y >= 0 && bullet.y < state.world.height)
    }
    return { print: fingerprint(state), crossings }
  }
  const first = play()
  assert.equal(play().print, first.print)
})

test('the 3D view reads the far side past the edge, not a wall of rock', () => {
  const open = buildArena(field([[0, 10, 1, 20, '#']]), { wrap: true })
  assert.ok(heightOn(open, open.width + 20, 15.5 * TILE) > 0, 'rock past the right edge')
  assert.equal(heightOn(open, -20, 15.5 * TILE), 0, 'open ground past the left edge')
  assert.equal(heightOn(open, 1200, -20), 0)
  const walled = buildArena(field())
  assert.ok(heightOn(walled, -20, 600) > 0, 'a walled arena still ends in rock')
  assert.ok(GROUND.length > 0)
  // The rock itself: a walled arena has a rim standing outside it. A wraparound one has none, and is built
  // three times over, so the lump on its left edge stands at the right of the arena before it and of this one.
  const span = (world) => {
    const { positions } = buildWalls(world)
    let min = Infinity
    let max = -Infinity
    const at = new Set()
    for (let i = 0; i < positions.length; i += 3) {
      min = Math.min(min, positions[i])
      max = Math.max(max, positions[i])
      at.add(Math.floor(positions[i] / TILE))
    }
    return { min, max, at }
  }
  assert.ok(span(walled).min < 0, 'the rim')
  const rock = span(open)
  assert.ok(rock.min > -TILE && rock.max < 2 * open.width + 3 * TILE, `no rim: ${rock.min} to ${rock.max}`)
  for (const copy of [0, 1, 2]) assert.ok(rock.at.has(copy * open.cols), `the lump stands in arena ${copy} of the three`)
  assert.deepEqual(wallsOrigin(open), { x: -open.width, y: -open.height })
  assert.deepEqual(wallsOrigin(walled), { x: 0, y: 0 })
})

// -- the wheels at the edge ----------------------------------------------------------

test('a wheel past the edge is on the ground at the far side', () => {
  // Ice down the left edge; a car at the right edge, nose over it.
  const ice = GROUND[groundIndex('i')].surface
  const tarmac = GROUND[groundIndex('t')].surface
  for (const [wrap, expect] of [[WRAP, ice], [{ ...defaultRules(), wrap: 2 }, ice]]) {
    const state = match(field([[0, 5, 2, 25, 'i']]), { rules: wrap })
    place(state.cars[0], state.world.width - 12, 600)
    step(state, [0, 0])
    const rig = state.cars[0].rig
    assert.ok(rig.x > state.world.width - 20, `still this side of the edge: ${rig.x}`)
    assert.ok(rig.ground.includes(expect), `wrap ${wrap.wrap}: a wheel reads ${expect}: ${rig.ground}`)
    assert.ok(rig.ground.includes(tarmac), 'and the back wheels the tarmac they are on')
  }
  // And across the top, and across a corner.
  const state = match(field([[10, 0, 20, 1, 'i'], [0, 0, 1, 1, 'w']]))
  place(state.cars[0], 600, state.world.height - 12, Math.PI / 2)
  step(state, [0, 0])
  assert.ok(state.cars[0].rig.ground.includes(ice), `over the bottom edge: ${state.cars[0].rig.ground}`)
  place(state.cars[0], state.world.width - 4, state.world.height - 4, Math.PI / 4)
  step(state, [0, 0])
  assert.ok(state.cars[0].rig.ground.includes(GROUND[groundIndex('w')].surface), `over the corner: ${state.cars[0].rig.ground}`)
})

test('a ramp at one edge is on the track again past the other', () => {
  const arena = field([], [{ kind: 'ramp', x: 30, y: 600, angle: 0 }])
  const open = buildArena(arena, { wrap: true })
  const walled = buildArena(arena)
  // The ramp is the last patch, and the only one here: the rest of the field is the base tarmac.
  const ramps = (world) => world.track.patches.filter((patch) => patch.surface === world.track.patches.at(-1).surface)
  assert.equal(ramps(walled).length, 1)
  assert.deepEqual(ramps(open).map((patch) => patch.x).sort((a, b) => a - b), [30, 30 + open.width])
})

// -- one way only ---------------------------------------------------------------------

const SIDE = { ...defaultRules(), wrap: 2 }
const UPDOWN = { ...defaultRules(), wrap: 3 }

test('side to side or top to bottom: only those two walls come down', () => {
  for (const arena of BUILTIN_ARENAS) {
    const doc = arena.make()
    const walled = buildArena(doc)
    const side = buildArena(doc, { wrap: 2 })
    const updown = buildArena(doc, { wrap: 3 })
    assert.deepEqual([side.wrap, side.wrapsX, side.wrapsY], [true, true, false])
    assert.deepEqual([updown.wrap, updown.wrapsX, updown.wrapsY], [true, false, true])
    const column = (world, c) => Array.from({ length: world.rows }, (_, r) => world.solid[r * world.cols + c]).every(Boolean)
    const row = (world, r) => Array.from({ length: world.cols }, (_, c) => world.solid[r * world.cols + c]).every(Boolean)
    assert.ok(column(walled, 0) && row(walled, 0), `${arena.name} has a wall round it`)
    assert.ok(!column(side, 0) && !column(side, side.cols - 1), `${arena.name}: the side walls are down`)
    assert.ok(row(side, 0) && row(side, side.rows - 1), `${arena.name}: the top and bottom stand`)
    assert.ok(!row(updown, 0) && !row(updown, updown.rows - 1), `${arena.name}: the top and bottom are down`)
    assert.ok(column(updown, 0) && column(updown, updown.cols - 1), `${arena.name}: the sides stand`)
  }
  const side = buildArena(field(), { wrap: 2 })
  assert.equal(gapX(side, 2300), -100)
  assert.equal(gapY(side, 1100), 1100)
  assert.equal(wrapX(side, -10), 2390)
  assert.equal(tileAt(side, -1, 600), 15 * side.cols + side.cols - 1)
  assert.equal(tileAt(side, 600, -1), -1)
  assert.ok(solidAt(side, 600, -1))
})

test('side to side: off the right is on at the left, and the top is a wall', () => {
  const state = match(field(), { rules: SIDE })
  const rig = state.cars[0].rig
  place(state.cars[0], 2300, 600)
  rig.vx = 600
  run(state, TPS / 2, (seat) => (seat === 0 ? GAS : 0))
  assert.ok(rig.x < 600, `came on at the left: ${rig.x}`)
  place(state.cars[0], 1200, 80, -Math.PI / 2)
  rig.vy = -500
  const events = run(state, TPS, (seat) => (seat === 0 ? GAS : 0))
  assert.ok(rig.y >= 0 && rig.y < 200, `held at the top: ${rig.y}`)
  assert.ok(events.some((e) => e.type === 'wall'))
})

test('top to bottom: off the top is on at the bottom, and the side is a wall', () => {
  const state = match(field(), { rules: UPDOWN })
  const rig = state.cars[0].rig
  place(state.cars[0], 1200, 80, -Math.PI / 2)
  rig.vy = -500
  run(state, TPS, (seat) => (seat === 0 ? GAS : 0))
  assert.ok(rig.y > 600, `came on at the bottom: ${rig.y}`)
  place(state.cars[0], 2200, 600)
  rig.vx = 600
  const events = run(state, 2 * TPS, (seat) => (seat === 0 ? GAS : 0))
  assert.ok(rig.x > 2200 && rig.x < 2400, `held at the right: ${rig.x}`)
  assert.ok(events.some((e) => e.type === 'wall'))
})

test('the short way is only ever across an edge that wraps', () => {
  const state = match(field(), { rules: UPDOWN, mode: 'collect' })
  place(state.cars[0], 2300, 600)
  const token = (id, x, y) => ({ id, kind: 'token', x, y, spot: -1, shrine: false, lane: -1 })
  // 200 across the right edge would be nearest if it wrapped; it does not, so the one 700 away is.
  state.pickups.push(token(901, 100, 600), token(902, 1600, 600))
  const goal = objectiveFor(state, 0)
  assert.equal(goal?.x, 1600)
})

test('computer cars play a match wrapping one way, stay on the arena, and it is the same every time', () => {
  for (const rules of [SIDE, UPDOWN]) {
    const play = () => {
      const state = buildMatch(9, normalizeSetup({ arena: generateArena({ seed: 5 }), mode: 'deathmatch', cars: 4, rules, models: [0, 1, 2, 3] }))
      const bots = state.cars.map((car) => createBot(car.seat))
      for (let t = 0; t < 45 * TPS && !state.over; t += 1) {
        step(state, bots.map((bot) => bot.input(state)))
        state.cars.forEach((car, i) => {
          assert.ok(car.rig.x >= 0 && car.rig.x < state.world.width && car.rig.y >= 0 && car.rig.y < state.world.height, `car ${i} on the arena at tick ${t}`)
        })
      }
      return fingerprint(state)
    }
    assert.equal(play(), play())
  }
})

test('the 3D view wrapping one way: the far side past those edges, rock past the others', () => {
  const lump = [[0, 10, 1, 20, '#']]
  const side = buildArena(field(lump), { wrap: 2 })
  assert.ok(heightOn(side, side.width + 20, 15.5 * TILE) > 0, 'rock past the right edge: the lump on the left')
  assert.equal(heightOn(side, -20, 15.5 * TILE), 0, 'open ground past the left edge')
  assert.ok(heightOn(side, 1200, -20) > 0, 'rock past the top')
  assert.ok(heightOn(side, 1200, side.height + 20) > 0, 'and past the bottom')
  assert.deepEqual(wallsOrigin(side), { x: -side.width, y: -RIM_TILES * TILE })
  const updown = buildArena(field(lump), { wrap: 3 })
  assert.equal(heightOn(updown, 1200, -20), 0, 'open ground past the top')
  assert.ok(heightOn(updown, -20, 600) > 0, 'rock past the left')
  assert.deepEqual(wallsOrigin(updown), { x: -RIM_TILES * TILE, y: -updown.height })
})
