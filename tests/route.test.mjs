// The computer driver's routes: round rock, down the middle of a gap, and
// nowhere when there is no way.

import test from 'node:test'
import assert from 'node:assert/strict'
import { TILE, blankArena, buildArena, encodeGround, groundIndex, quarryArena } from '../dist/sim/index.js'
import { distanceField, routeMap, waypoint } from '../dist/route.js'

/** A 40 × 30 dirt arena with a rock wall down column 20, open only at rows `gap`. */
function walled(gap) {
  const doc = blankArena('Wall', 40, 30)
  const cells = new Uint8Array(40 * 30).fill(groundIndex('d'))
  for (let row = 0; row < 30; row += 1) if (!gap.includes(row)) cells[row * 40 + 20] = groundIndex('#')
  return buildArena({ ...doc, ground: encodeGround(cells, 40, 30) })
}

test('a route goes round a wall, through its gap', () => {
  const world = walled([25, 26, 27])
  const map = routeMap(world)
  const field = distanceField(map, 30, 5)
  let x = 10.5 * TILE
  let y = 5.5 * TILE
  let crossed = null
  for (let k = 0; k < 200; k += 1) {
    const next = waypoint(map, field, x, y, 1)
    if (!next || (next.x === x && next.y === y)) break
    if (x < 20 * TILE && next.x > 20 * TILE) crossed = Math.floor(next.y / TILE)
    x = next.x
    y = next.y
  }
  assert.deepEqual([Math.floor(x / TILE), Math.floor(y / TILE)], [30, 5], 'it arrives')
  assert.ok(crossed >= 25 && crossed <= 27, `through the gap (row ${crossed})`)
})

test('a walled-off goal has no route', () => {
  const world = walled([])
  const map = routeMap(world)
  const field = distanceField(map, 30, 5)
  assert.equal(waypoint(map, field, 10.5 * TILE, 5.5 * TILE), null)
})

test('the shrine down the Quarry’s crooked path can be routed to from both starts', () => {
  const world = buildArena(quarryArena())
  const map = routeMap(world)
  const shrine = world.shrines[0]
  const field = distanceField(map, Math.floor(shrine.x / TILE), Math.floor(shrine.y / TILE))
  for (const start of world.spawns) assert.ok(waypoint(map, field, start.x, start.y), 'a way in')
})
