// The 3D view's sums: the arena stood up into triangles (render/three/ground)
// and where the two cameras go (render/three/rig). Neither touches a drawing
// library, so they can be held to account here; what three.js makes of them
// is checked in a browser.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BUILTIN_ARENAS, TILE, blankArena, buildArena, decodeGround, encodeGround, groundIndex } from '../dist/sim/index.js'
import { CONCRETE_TOP, PIT_DEPTH, ROCK_RIM, buildHeights, buildWalls, heightAt } from '../dist/render/three/ground.js'
import { CHASE_NEAREST, chaseShot, cockpitShot, turnToward } from '../dist/render/three/rig.js'

const COLS = 30
const ROWS = 20

/** A dirt arena with the given tiles painted on it: [char, col, row, wide, high]. */
function arenaWith(...patches) {
  const doc = blankArena('3D test', COLS, ROWS, 'd')
  const cells = decodeGround(doc)
  for (const [char, col, row, wide = 1, high = 1] of patches) {
    for (let r = row; r < row + high; r += 1) for (let c = col; c < col + wide; c += 1) cells[r * COLS + c] = groundIndex(char)
  }
  doc.ground = encodeGround(cells, COLS, ROWS)
  return buildArena(doc)
}

/** Every triangle of a mesh whose corners all lie inside a box on the ground. */
function trianglesIn(mesh, x0, z0, x1, z1) {
  const out = []
  for (let i = 0; i < mesh.positions.length; i += 9) {
    const corners = [0, 3, 6].map((o) => [mesh.positions[i + o], mesh.positions[i + o + 1], mesh.positions[i + o + 2]])
    if (corners.every(([x, , z]) => x >= x0 - 0.01 && x <= x1 + 0.01 && z >= z0 - 0.01 && z <= z1 + 0.01)) {
      out.push({ corners, normal: [mesh.normals[i], mesh.normals[i + 1], mesh.normals[i + 2]] })
    }
  }
  return out
}

const facing = (triangles, nx, ny, nz) => triangles.filter((t) => Math.abs(t.normal[0] - nx) < 0.01 && Math.abs(t.normal[1] - ny) < 0.01 && Math.abs(t.normal[2] - nz) < 0.01)

test('a concrete block stands on its tile: a flat top and four sides facing out', () => {
  const world = arenaWith(['c', 10, 8])
  const mesh = buildWalls(world)
  const x0 = 10 * TILE
  const z0 = 8 * TILE
  const block = trianglesIn(mesh, x0, z0, x0 + TILE, z0 + TILE)
  const top = facing(block, 0, 1, 0)
  assert.ok(top.length >= 2, 'it has a top')
  assert.ok(top.some((t) => t.corners.every(([, y]) => Math.abs(y - CONCRETE_TOP) < 0.01)), 'the top is at concrete height')
  for (const [nx, nz, axis, at] of [[-1, 0, 0, x0], [1, 0, 0, x0 + TILE], [0, -1, 2, z0], [0, 1, 2, z0 + TILE]]) {
    const side = facing(block, nx, 0, nz)
    assert.equal(side.length, 2, `two triangles face (${nx}, ${nz})`)
    for (const t of side) for (const corner of t.corners) assert.ok(Math.abs(corner[axis] - at) < 0.01, 'the side is on the tile edge')
  }
})

test('a rock tapers as it rises, and its foot stays on the edge of its tile', () => {
  // Five tiles a side: a corner is as high as the lowest tile round it, so anything smaller is all rim.
  const SIDE = 5
  const world = arenaWith(['#', 12, 9, SIDE, SIDE])
  const mesh = buildWalls(world)
  const x0 = 12 * TILE
  const z0 = 9 * TILE
  const rock = trianglesIn(mesh, x0, z0, x0 + TILE * SIDE, z0 + TILE * SIDE)
  assert.ok(rock.length > 20)
  let highest = 0
  for (const t of rock) {
    for (const [x, y, z] of t.corners) {
      highest = Math.max(highest, y)
      if (y > 0.01) continue
      const onEdge = Math.abs(x - x0) < 0.01 || Math.abs(x - (x0 + TILE * SIDE)) < 0.01 || Math.abs(z - z0) < 0.01 || Math.abs(z - (z0 + TILE * SIDE)) < 0.01
      assert.ok(onEdge, 'a corner on the ground is on the rock\'s outline')
    }
  }
  assert.ok(highest > ROCK_RIM + 20, 'the middle stands higher than the rim')
  // No side leans outward past its foot: nothing overhangs the ground a car drives on.
  for (const t of rock) assert.ok(t.normal[1] > -0.01, 'no face looks down')
})

test('a pit is a hole: a floor below the ground and walls facing into it', () => {
  const world = arenaWith(['p', 6, 6, 2, 2])
  const mesh = buildWalls(world)
  const x0 = 6 * TILE
  const z0 = 6 * TILE
  const pit = trianglesIn(mesh, x0, z0, x0 + TILE * 2, z0 + TILE * 2)
  const floor = facing(pit, 0, 1, 0)
  assert.equal(floor.length, 8, 'two triangles of floor a tile')
  for (const t of floor) for (const [, y] of t.corners) assert.equal(y, -PIT_DEPTH)
  // The west wall of the pit is seen from inside it: it faces east.
  const west = facing(pit, 1, 0, 0)
  assert.equal(west.length, 4)
  for (const t of west) for (const [x] of t.corners) assert.ok(Math.abs(x - x0) < 0.01)
  assert.equal(facing(pit, -1, 0, 0).filter((t) => t.corners.every(([x]) => Math.abs(x - x0) < 0.01)).length, 0, 'and not out of it')
})

test('every built-in arena stands up into a sound mesh', () => {
  for (const arena of BUILTIN_ARENAS) {
    const world = buildArena(arena.make())
    const mesh = buildWalls(world)
    assert.equal(mesh.positions.length % 9, 0, `${arena.name}: whole triangles`)
    assert.equal(mesh.normals.length, mesh.positions.length)
    assert.equal(mesh.colors.length, mesh.positions.length)
    assert.equal(mesh.uvs.length, (mesh.positions.length / 3) * 2)
    assert.ok(mesh.positions.length > 0, `${arena.name}: it has walls`)
    assert.ok(mesh.positions.length / 9 < 400_000, `${arena.name}: ${mesh.positions.length / 9} triangles is too many`)
    for (const list of [mesh.positions, mesh.normals, mesh.colors, mesh.uvs]) {
      for (let i = 0; i < list.length; i += 1) assert.ok(Number.isFinite(list[i]), `${arena.name}: a number that is not one`)
    }
    for (let i = 0; i < mesh.normals.length; i += 3) {
      const length = Math.hypot(mesh.normals[i], mesh.normals[i + 1], mesh.normals[i + 2])
      assert.ok(Math.abs(length - 1) < 0.001, `${arena.name}: a normal of length ${length}`)
    }
  }
})

test('heights: nothing on open ground, a block where there is one, a wall past the edge', () => {
  const world = arenaWith(['c', 10, 8], ['#', 14, 8])
  const heights = buildHeights(world)
  assert.equal(heightAt(world, heights, 5 * TILE + 3, 5 * TILE + 3), 0)
  assert.equal(heightAt(world, heights, 10 * TILE + 20, 8 * TILE + 20), CONCRETE_TOP)
  assert.ok(heightAt(world, heights, 14 * TILE + 20, 8 * TILE + 20) >= ROCK_RIM)
  assert.ok(heightAt(world, heights, -50, 100) > ROCK_RIM, 'past the edge is rock')
})

test('the chase camera sits behind the car, and a wall behind pulls it in', () => {
  const open = arenaWith()
  const openHeights = buildHeights(open)
  const pose = { x: 15 * TILE, y: 10 * TILE, heading: 0 }
  const far = chaseShot(open, openHeights, pose, 0, 190)
  assert.ok(Math.abs(far.x - (pose.x - 190)) < 0.01, 'the full distance back')
  assert.ok(Math.abs(far.y - pose.y) < 0.01)
  assert.ok(far.h > 60, 'and well above the roof')
  assert.ok(far.tx > pose.x, 'looking ahead of the car')

  // A rock three tiles behind the car.
  const walled = arenaWith(['#', 9, 8, 3, 5])
  const heights = buildHeights(walled)
  const near = chaseShot(walled, heights, pose, 0, 190)
  const back = pose.x - near.x
  assert.ok(back < 190, 'pulled in')
  assert.ok(back >= CHASE_NEAREST)
  assert.ok(heightAt(walled, heights, near.x, near.y) < near.h, 'not inside the rock')

  // Turned to look along another heading, it swings round the car.
  const swung = chaseShot(open, openHeights, pose, Math.PI / 2, 190)
  assert.ok(Math.abs(swung.x - pose.x) < 0.01)
  assert.ok(Math.abs(swung.y - (pose.y - 190)) < 0.01)
})

test('the cockpit camera rides in the car and looks where it points', () => {
  const shot = cockpitShot({ x: 400, y: 300, heading: Math.PI / 2 }, 10, 24)
  assert.ok(Math.abs(shot.x - 400) < 0.01)
  assert.ok(Math.abs(shot.y - 310) < 0.01, 'forward of the middle, along the heading')
  assert.equal(shot.h, 24)
  assert.ok(shot.ty > shot.y + 100, 'looking down the heading')
  assert.ok(Math.abs(shot.tx - shot.x) < 0.01)
  // Looking round turns the view, not the seat.
  const turned = cockpitShot({ x: 400, y: 300, heading: Math.PI / 2 }, 10, 24, Math.PI / 2)
  assert.ok(Math.abs(turned.x - shot.x) < 0.01)
  assert.ok(turned.tx < turned.x - 100)
})

test('turning toward an angle goes the short way round', () => {
  assert.ok(Math.abs(turnToward(3, -3, 1) - (-3 + Math.PI * 2)) < 1e-9)
  assert.ok(Math.abs(turnToward(0, 1, 0.5) - 0.5) < 1e-9)
  assert.ok(turnToward(-3, 3, 0.5) < -3, 'through pi, not through zero')
})
