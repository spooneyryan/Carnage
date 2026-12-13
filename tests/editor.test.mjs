// The arena editor's arithmetic: shapes, mirrors, fills and the checks.
// Runs against the compiled dist/ like every other test here.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  arenaProblems,
  brushCells,
  ellipseCells,
  fillCells,
  lineCells,
  mirrorCells,
  mirrorPoint,
  mirrorStart,
  rectCells,
} from '../dist/editor/paint.js'
import { BUILTIN_ARENAS, TILE, blankArena, decodeGround, encodeGround, groundIndex, normalizeArena } from '../dist/sim/index.js'

test('every built-in arena passes its own checks', () => {
  for (const arena of BUILTIN_ARENAS) {
    const problems = arenaProblems(arena.make())
    assert.deepEqual(problems, [], `${arena.name}: ${problems.map((p) => p.text).join('; ')}`)
  }
})

test('a line covers both ends and has no gaps', () => {
  const cells = lineCells(0, 0, 7, 3)
  assert.deepEqual(cells[0], [0, 0])
  assert.deepEqual(cells.at(-1), [7, 3])
  for (let i = 1; i < cells.length; i += 1) {
    const [a, b] = cells[i - 1]
    const [c, d] = cells[i]
    assert.ok(Math.abs(a - c) <= 1 && Math.abs(b - d) <= 1, 'steps one tile at a time')
  }
})

test('brushes, rectangles and ellipses cover what they should', () => {
  assert.equal(brushCells(5, 5, 1).length, 1)
  assert.equal(brushCells(5, 5, 3).length, 9)
  assert.equal(rectCells(0, 0, 3, 2, true).length, 12)
  assert.equal(rectCells(3, 2, 0, 0, false).length, 10, 'an outline, either way round')
  const solid = ellipseCells(0, 0, 9, 9, true)
  const ring = ellipseCells(0, 0, 9, 9, false)
  assert.ok(ring.length < solid.length)
  assert.ok(solid.some(([c, r]) => c === 5 && r === 5), 'the middle is in')
  assert.ok(!solid.some(([c, r]) => c === 0 && r === 0), 'the corner is out')
})

test('mirrors give each tile its twins, once each', () => {
  assert.deepEqual(mirrorCells(1, 2, 10, 8, 'none'), [[1, 2]])
  assert.deepEqual(mirrorCells(1, 2, 10, 8, 'x'), [[1, 2], [8, 2]])
  assert.deepEqual(mirrorCells(1, 2, 10, 8, 'point'), [[1, 2], [8, 5]])
  assert.equal(mirrorCells(1, 2, 10, 8, 'both').length, 4)
  assert.equal(mirrorCells(4, 3, 9, 7, 'both').length, 1, 'the middle tile is its own twin')
  assert.deepEqual(mirrorPoint(100, 50, 400, 200, 'y'), [[100, 50], [100, 150]])
})

test('a mirrored start faces the mirrored way', () => {
  assert.deepEqual(mirrorStart(100, 100, 30, 1000, 800, 'x'), { x: 900, y: 100, angle: 150 })
  assert.deepEqual(mirrorStart(100, 100, 30, 1000, 800, 'y'), { x: 100, y: 700, angle: 330 })
  assert.deepEqual(mirrorStart(100, 100, 30, 1000, 800, 'point'), { x: 900, y: 700, angle: 210 })
  assert.equal(mirrorStart(100, 100, 30, 1000, 800, 'none'), null)
})

test('fill stops at a different ground', () => {
  const cols = 6
  const rows = 4
  const cells = new Uint8Array(cols * rows)
  for (let r = 0; r < rows; r += 1) cells[r * cols + 3] = 8 // a wall down column 3
  assert.equal(fillCells(cells, cols, rows, 0, 0).length, 12)
  assert.equal(fillCells(cells, cols, rows, 3, 1).length, 4)
  assert.equal(fillCells(cells, cols, rows, -1, 0).length, 0)
})

test('the checks find a start in rock, a walled-off car and an unreachable shrine', () => {
  const doc = blankArena('Test', 40, 30)
  const cells = decodeGround(doc)
  const rock = groundIndex('#')
  // A wall right across, with car 2 and a shrine beyond it.
  for (let r = 0; r < doc.rows; r += 1) cells[r * doc.cols + 20] = rock
  const walled = normalizeArena({
    ...doc,
    ground: encodeGround(cells, doc.cols, doc.rows),
    spawns: [
      { x: 5 * TILE, y: 15 * TILE, angle: 0 },
      { x: 30 * TILE, y: 15 * TILE, angle: 180 },
    ],
    spots: [...doc.spots, { kind: 'shrine', x: 35 * TILE, y: 5 * TILE }],
  })
  const texts = arenaProblems(walled).map((p) => p.text)
  assert.ok(texts.includes('The two cars cannot drive to each other'), texts.join('; '))
  assert.ok(texts.some((t) => t.startsWith('A shrine cannot be reached')), texts.join('; '))

  const onRock = normalizeArena({ ...walled, spawns: [{ x: 20 * TILE + 20, y: 15 * TILE, angle: 0 }, walled.spawns[1]] })
  assert.ok(arenaProblems(onRock).some((p) => p.level === 'error' && p.text === 'Car 1 starts on rock'))
})
