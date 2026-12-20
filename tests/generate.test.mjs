// The arena generator: an arena from a number, twinned by a mirror.
// Runs against the compiled dist/ like every other test here.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  GENERATED_COLS,
  GENERATED_LAYOUTS,
  GENERATED_ROWS,
  MAX_PATCHES,
  PIT,
  GROUND,
  TILE,
  TPS,
  buildArena,
  buildMatch,
  decodeGround,
  defaultRules,
  fingerprint,
  generateArena,
  generatedName,
  mirrorCells,
  mirrorSpots,
  mirrorStart,
  normalizeArena,
  normalizeSetup,
  step,
} from '../dist/sim/index.js'
import { arenaProblems } from '../dist/editor/paint.js'
import { createBot } from '../dist/bot.js'

const MIRRORS = ['point', 'x', 'y', 'both', 'none']
const SIZES = [
  [GENERATED_COLS, GENERATED_ROWS],
  [60, 40],
  [200, 140],
]

const key = (spot) => `${spot.kind}@${spot.x},${spot.y}${spot.angle === undefined ? '' : `>${spot.angle}`}`

test('a generated arena is the default size, has two starts and passes the editor\'s checks', () => {
  for (let seed = 1; seed <= 30; seed += 1) {
    for (const mirror of MIRRORS) {
      const doc = generateArena({ seed, mirror })
      assert.equal(doc.cols, GENERATED_COLS)
      assert.equal(doc.rows, GENERATED_ROWS)
      assert.equal(doc.spawns.length, 2)
      // A ramp excuses whatever cannot be driven to, so judge the arena without them.
      const flat = { ...doc, spots: doc.spots.filter((spot) => spot.kind !== 'ramp') }
      const problems = arenaProblems(flat)
      assert.deepEqual(problems, [], `${mirror} ${seed}: ${problems.map((p) => p.text).join('; ')}`)
      assert.deepEqual(arenaProblems(doc), [], `${mirror} ${seed} with its ramps`)
    }
  }
})

test('under a mirror every tile has its twins, at every size', () => {
  for (const [cols, rows] of SIZES) {
    for (const mirror of MIRRORS) {
      for (let seed = 1; seed <= 8; seed += 1) {
        const doc = generateArena({ seed, mirror, cols, rows })
        const cells = decodeGround(doc)
        for (let row = 0; row < rows; row += 1) {
          for (let col = 0; col < cols; col += 1) {
            for (const [c, r] of mirrorCells(col, row, cols, rows, mirror)) {
              if (cells[r * cols + c] !== cells[row * cols + col]) assert.fail(`${mirror} ${seed} ${cols}x${rows}: tile ${col},${row} and its twin ${c},${r} differ`)
            }
          }
        }
      }
    }
  }
})

test('under a mirror every spot has its twins, aimed the mirrored way, and car 2 starts as car 1\'s twin', () => {
  for (const mirror of MIRRORS.filter((m) => m !== 'none')) {
    for (let seed = 1; seed <= 30; seed += 1) {
      const doc = generateArena({ seed, mirror })
      const width = doc.cols * TILE
      const height = doc.rows * TILE
      const have = new Set(doc.spots.map(key))
      for (const spot of doc.spots) {
        for (const twin of mirrorSpots(spot, width, height, mirror)) assert.ok(have.has(key(twin)), `${mirror} ${seed}: ${key(spot)} has no twin ${key(twin)}`)
      }
      const [first, second] = doc.spawns
      assert.deepEqual(second, mirrorStart(first.x, first.y, first.angle, width, height, mirror), `${mirror} ${seed}: the starts`)
    }
  }
})

test('turned half round, both cars have the same arena: the same ground and spots at the same place from each start', () => {
  for (let seed = 1; seed <= 20; seed += 1) {
    const doc = generateArena({ seed })
    const world = buildArena(doc)
    const [a, b] = doc.spawns
    // What car 2 finds `dx, dy` from its start, turned half round, is what car 1 finds from its own.
    // Whole tiles, so neither point lies on the line between two.
    let looked = 0
    for (let dy = -40; dy <= 40; dy += 4) {
      for (let dx = -8; dx <= 110; dx += 6) {
        const mine = [Math.floor(a.x / TILE) + dx, Math.floor(a.y / TILE) + dy]
        const theirs = [Math.floor(b.x / TILE) - dx, Math.floor(b.y / TILE) - dy]
        if (mine[0] < 0 || mine[1] < 0 || mine[0] >= world.cols || mine[1] >= world.rows) continue
        assert.equal(world.cells[mine[1] * world.cols + mine[0]], world.cells[theirs[1] * world.cols + theirs[0]], `seed ${seed}: ${dx},${dy} tiles from each start`)
        looked += 1
      }
    }
    assert.ok(looked > 100)
    // And the same things to drive to, the same way off.
    const from = (start, sign) => doc.spots.map((spot) => `${spot.kind}:${sign * (spot.x - start.x)},${sign * (spot.y - start.y)}`).sort()
    assert.deepEqual(from(a, 1), from(b, -1), `seed ${seed}: the spots from each start`)
    assert.equal((b.angle - a.angle + 360) % 360, 180)
  }
})

test('the same seed is the same arena, and another seed is another', () => {
  for (const mirror of MIRRORS) {
    assert.deepEqual(generateArena({ seed: 77, mirror }), generateArena({ seed: 77, mirror }))
    assert.notDeepEqual(generateArena({ seed: 77, mirror }).ground, generateArena({ seed: 78, mirror }).ground)
  }
  // A document like any other: normalizing it again changes nothing.
  const doc = generateArena({ seed: 5 })
  assert.deepEqual(normalizeArena(doc), doc)
  assert.equal(doc.name, generatedName(5))
  assert.equal(generateArena({ seed: 5, name: 'Mine' }).name, 'Mine')
})

test('every layout the menu offers builds, and none is more ground than the cars can feel', () => {
  for (let seed = 1; seed <= GENERATED_LAYOUTS; seed += 37) {
    for (const mirror of ['point', 'none']) {
      const world = buildArena(generateArena({ seed, mirror }))
      assert.equal(world.dropped, 0, `${mirror} ${seed}`)
      assert.ok(world.power.length >= 8 && world.gas.length >= 8, `${mirror} ${seed}: enough to pick up`)
      assert.equal(world.shrines.length, 1)
      assert.equal(world.pads.length % 2, 1, 'an odd number of pads')
    }
  }
  for (const [cols, rows] of [[24, 16], [300, 300], [300, 16], [24, 300]]) {
    for (const mirror of MIRRORS) {
      const doc = generateArena({ seed: 3, mirror, cols, rows })
      const world = buildArena(doc)
      assert.equal(world.dropped, 0, `${cols}x${rows} ${mirror}`)
      assert.ok(world.patches <= MAX_PATCHES)
      assert.ok(!arenaProblems(doc).some((p) => p.level === 'error'), `${cols}x${rows} ${mirror}: ${arenaProblems(doc).map((p) => p.text).join('; ')}`)
    }
  }
})

test('the ground it is made of can be chosen, and one no car can drive on is not taken', () => {
  assert.equal(generateArena({ seed: 9, base: 'g' }).base, 'g')
  assert.equal(generateArena({ seed: 9, base: 'i' }).base, 'i')
  for (const base of ['#', 'c', 'p', 'o', 'nonsense']) {
    const doc = generateArena({ seed: 9, base })
    const kind = GROUND.find((ground) => ground.char === doc.base)
    assert.ok(kind && !kind.solid && GROUND.indexOf(kind) !== PIT && doc.base !== 'o', `${base} gave ${doc.base}`)
  }
})

test('computer cars find each other on a generated arena, and the match is the same every time', () => {
  const play = (seed, mirror) => {
    const state = buildMatch(11, normalizeSetup({ arena: generateArena({ seed, mirror }), mode: 'deathmatch', cars: 2, rules: defaultRules(), models: [0, 0] }))
    const bots = [createBot(0), createBot(1)]
    let nearest = Infinity
    for (let t = 0; t < 60 * TPS && !state.over; t += 1) {
      step(state, bots.map((bot) => bot.input(state)))
      const [a, b] = state.cars
      nearest = Math.min(nearest, Math.hypot(a.rig.x - b.rig.x, a.rig.y - b.rig.y))
    }
    return { nearest, print: fingerprint(state) }
  }
  for (const [seed, mirror] of [[1, 'point'], [2, 'point'], [3, 'x'], [4, 'none'], [5, 'both']]) {
    const first = play(seed, mirror)
    assert.ok(first.nearest < 400, `${mirror} ${seed}: the cars came within ${Math.round(first.nearest)} of each other`)
    if (seed === 1) assert.equal(play(seed, mirror).print, first.print)
  }
})
