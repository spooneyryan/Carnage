// The fixed camera: where the rules stand it in an arena, what it sees from
// there, how the keys fly it about, and that it is saved with the rules
// without being one a match is played by.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BUILTIN_ARENAS, CAMERA_GROUP, CAMERA_KEYS, RULES_VERSION, RULE_SPECS, TPS, TRIAL_COURSES, buildMatch, defaultRules, drainEvents, normalizeRules, normalizeSetup, step } from '../dist/sim/index.js'
import { createBot } from '../dist/bot.js'
import { cameraOf, cameraRules, cameraSees, clampCamera, describeCamera, dragCamera, fixedShot, flyCamera } from '../dist/render/camera.js'
import { VIEW_MODES, VIEW_NAMES, normalizeView } from '../dist/render/renderer.js'
import { deleteRuleset, loadRules, loadRulesets, rulesFor, saveRules, saveRuleset, savedChoice, trialKey } from '../dist/store.js'

const ARENA = { width: 6000, height: 4000 }
const still = { forward: 0, strafe: 0, rise: 0, turn: 0, tilt: 0, lens: 0, fast: false }
const near = (a, b, slack = 1e-6) => assert.ok(Math.abs(a - b) <= slack, `${a} is not ${b}`)

test('the fixed camera is a view, and where it stands is in the rules', () => {
  assert.ok(VIEW_MODES.includes('fixed'))
  assert.equal(VIEW_NAMES.fixed, 'Fixed camera')
  assert.equal(normalizeView('fixed'), 'fixed')
  assert.equal(normalizeView('sideways'), 'top')
  assert.deepEqual([...CAMERA_KEYS], ['camX', 'camY', 'camHeight', 'camTurn', 'camTilt', 'camLens'])
  for (const key of CAMERA_KEYS) assert.equal(RULE_SPECS.find((spec) => spec.key === key).group, CAMERA_GROUP)
  // The table holds more than it did: two builds that disagree about it do not pair.
  assert.ok(RULES_VERSION >= 14)
  // Clamped and on its step like any rule.
  const rules = normalizeRules({ camX: 12.3, camTilt: 200, camLens: 3, camTurn: 400 })
  assert.equal(rules.camX, 12.5)
  assert.equal(rules.camTilt, 89)
  assert.equal(rules.camLens, 20)
  assert.equal(rules.camTurn, 359)
})

test('a camera is the same place in the rules and in the arena, there and back', () => {
  for (const world of [ARENA, { width: 1840, height: 1280 }, { width: 3000, height: 9000 }]) {
    const rules = { ...defaultRules(), camX: -31.5, camY: 62, camHeight: 18.5, camTurn: 213, camTilt: 27, camLens: 71 }
    const back = cameraRules(cameraOf(rules, world), world)
    for (const key of CAMERA_KEYS) near(back[key], rules[key], 1e-9)
    assert.deepEqual(Object.keys(back).sort(), [...CAMERA_KEYS].sort(), 'only the camera rules come back')
  }
  // Measured from the middle, in shares of the longer side.
  const camera = cameraOf({ ...defaultRules(), camX: 10, camY: -50, camHeight: 20, camTurn: 90, camTilt: 30, camLens: 60 }, ARENA)
  near(camera.x, 3000 + 600)
  near(camera.y, 2000 - 3000)
  near(camera.h, 1200)
  near(camera.yaw, 0)
  near(camera.pitch, Math.PI / 6)
  assert.equal(camera.fov, 60)
  // A hair under a full turn is 0, not past the end of the dial.
  assert.equal(cameraRules({ ...camera, yaw: (359.7 - 90) * (Math.PI / 180) }, ARENA).camTurn, 0)
  assert.equal(cameraRules({ ...camera, yaw: -Math.PI }, ARENA).camTurn, 270)
})

test("the game's own camera sees the whole of every built-in arena", () => {
  for (const arena of BUILTIN_ARENAS) {
    const doc = arena.make()
    const world = { width: doc.cols * 40, height: doc.rows * 40 }
    const camera = cameraOf(defaultRules(), world)
    for (const [x, y] of [[0, 0], [world.width, 0], [0, world.height], [world.width, world.height]]) {
      const seen = cameraSees(camera, 16 / 9, x, y)
      assert.ok(seen.ahead && Math.abs(seen.x) < 0.95 && Math.abs(seen.y) < 0.95, `${arena.id}: the corner at ${x}, ${y} lands at ${seen.x.toFixed(2)}, ${seen.y.toFixed(2)}`)
    }
    // And it is the arena it is looking at: the middle is near the middle of the picture.
    const middle = cameraSees(camera, 16 / 9, world.width / 2, world.height / 2)
    assert.ok(Math.abs(middle.x) < 1e-9 && Math.abs(middle.y) < 0.2)
  }
})

test('one place in the rules is the same view of an arena of any size', () => {
  const rules = { ...defaultRules(), camX: 40, camY: 55, camHeight: 35, camTurn: 300, camTilt: 38, camLens: 55 }
  const big = { width: 6800, height: 4160 }
  const small = { width: 3400, height: 2080 }
  for (const [u, v] of [[0, 0], [1, 0], [0.5, 0.5], [0.2, 0.9]]) {
    const a = cameraSees(cameraOf(rules, big), 1.6, u * big.width, v * big.height)
    const b = cameraSees(cameraOf(rules, small), 1.6, u * small.width, v * small.height)
    near(a.x, b.x, 1e-9)
    near(a.y, b.y, 1e-9)
    assert.equal(a.ahead, b.ahead)
  }
})

test('the lens points where the camera looks, and what is behind it is not seen', () => {
  const camera = { x: 1000, y: 2000, h: 500, yaw: Math.PI / 2, pitch: Math.PI / 4, fov: 60 }
  const shot = fixedShot(camera, 100)
  near(shot.x, 1000)
  near(shot.y, 2000)
  near(shot.h, 500)
  near(shot.tx, 1000, 1e-9)
  near(shot.ty, 2000 + Math.SQRT1_2 * 100, 1e-9)
  near(shot.th, 500 - Math.SQRT1_2 * 100, 1e-9)
  // The point it looks straight at is the middle of the picture.
  const centre = cameraSees(camera, 16 / 9, shot.tx, shot.ty, shot.th)
  assert.ok(centre.ahead)
  near(centre.x, 0, 1e-9)
  near(centre.y, 0, 1e-9)
  // Looking down the arena, what is to the camera's right is to the arena's left.
  assert.ok(cameraSees(camera, 16 / 9, 900, 2500).x > 0)
  // Nearer ground is lower in the picture than ground further off.
  assert.ok(cameraSees(camera, 16 / 9, 1000, 2300).y < cameraSees(camera, 16 / 9, 1000, 2900).y)
  assert.equal(cameraSees(camera, 16 / 9, 1000, 1000, 2000).ahead, false)
})

test('the keys fly the camera: level over the ground, up and down, round, and the lens', () => {
  const start = { x: 3000, y: 2000, h: 1000, yaw: 0, pitch: 0.6, fov: 50 }
  const forward = flyCamera(start, { ...still, forward: 1 }, 0.5, ARENA)
  assert.ok(forward.x > start.x + 100)
  near(forward.y, start.y, 1e-9)
  near(forward.h, start.h, 1e-9, 'tilted down or not, forward is over the ground')
  const right = flyCamera(start, { ...still, strafe: 1 }, 0.5, ARENA)
  near(right.x, start.x, 1e-9)
  assert.ok(right.y > start.y + 100, 'looking along +x, its right is down the arena')
  assert.ok(flyCamera(start, { ...still, rise: 1 }, 0.5, ARENA).h > start.h)
  assert.ok(flyCamera(start, { ...still, rise: -1 }, 0.5, ARENA).h < start.h)
  assert.ok(flyCamera(start, { ...still, turn: 1 }, 0.5, ARENA).yaw > start.yaw)
  assert.ok(flyCamera(start, { ...still, tilt: 1 }, 0.5, ARENA).pitch > start.pitch)
  assert.ok(flyCamera(start, { ...still, lens: 1 }, 0.5, ARENA).fov > start.fov)
  assert.deepEqual(flyCamera(start, still, 0.5, ARENA), start, 'no key, no move')
  // Shift is faster, and so is height: the same push covers more of an arena seen from far off.
  const pace = (camera, move) => flyCamera(camera, move, 0.1, ARENA).x - camera.x
  assert.ok(pace(start, { ...still, forward: 1, fast: true }) > pace(start, { ...still, forward: 1 }) * 2)
  assert.ok(pace({ ...start, h: 3000 }, { ...still, forward: 1 }) > pace(start, { ...still, forward: 1 }) * 2)
  assert.ok(pace({ ...start, h: 5 }, { ...still, forward: 1 }) > 20, 'and it still moves from the ground')
})

test('a camera stays where the rules can hold it', () => {
  let camera = { x: 3000, y: 2000, h: 1000, yaw: 0, pitch: 0, fov: 50 }
  for (let i = 0; i < 2000; i += 1) camera = flyCamera(camera, { ...still, forward: 1, rise: 1, tilt: 1, lens: 1, fast: true }, 0.1, ARENA)
  const rules = cameraRules(camera, ARENA)
  assert.equal(rules.camX, 150)
  assert.equal(rules.camHeight, 250)
  assert.equal(rules.camTilt, 89)
  assert.equal(rules.camLens, 110)
  // And what the rules hold is where it is: nothing was lost at the edge.
  const again = cameraOf({ ...defaultRules(), ...rules }, ARENA)
  near(again.x, camera.x, 1e-6)
  near(again.h, camera.h, 1e-6)
  near(again.pitch, camera.pitch, 1e-9)
  for (let i = 0; i < 2000; i += 1) camera = flyCamera(camera, { ...still, rise: -1, tilt: -1, lens: -1, fast: true }, 0.1, ARENA)
  assert.equal(cameraRules(camera, ARENA).camHeight, 0.5)
  assert.equal(cameraRules(camera, ARENA).camTilt, -30)
  assert.equal(cameraRules(camera, ARENA).camLens, 20)
  assert.deepEqual(clampCamera(camera, ARENA), camera)
})

test('a drag pulls the arena round with the pointer', () => {
  const start = { x: 3000, y: 2000, h: 1000, yaw: 1, pitch: 0.5, fov: 60 }
  const dragged = dragCamera(start, 100, 50, 1000, ARENA)
  assert.ok(dragged.yaw < start.yaw, 'dragged right, the camera turns left')
  assert.ok(dragged.pitch < start.pitch, 'dragged down, it looks up')
  // The whole height of the picture is the whole of the lens.
  near(dragCamera(start, 0, -100, 1000, ARENA).pitch - start.pitch, (6 * Math.PI) / 180, 1e-9)
  assert.equal(dragged.x, start.x)
  assert.equal(dragged.fov, start.fov)
})

test('the camera is saved with the rules: Current, and a ruleset under its name', () => {
  for (const set of loadRulesets()) deleteRuleset(set.name)
  const placed = cameraRules({ x: 5200, y: 300, h: 900, yaw: 2.2, pitch: 0.7, fov: 64 }, ARENA)
  saveRules({ ...defaultRules(), ...placed })
  for (const key of CAMERA_KEYS) assert.equal(loadRules()[key], placed[key])
  assert.equal(saveRuleset('From the corner', loadRules()), 'From the corner')
  saveRules(defaultRules())
  const back = rulesFor(savedChoice('From the corner'))
  for (const key of CAMERA_KEYS) assert.equal(back[key], placed[key])
  assert.equal(loadRules().camX, defaultRules().camX, 'and Current is the game’s own again')
  deleteRuleset('From the corner')
})

test('moving the camera changes nothing a match is played by', () => {
  // A time trial's best time is filed under the rules it was driven by: the camera is not one of them.
  const course = TRIAL_COURSES[0].make()
  const key = trialKey(course, defaultRules())
  assert.equal(trialKey(course, { ...defaultRules(), camX: 30, camTilt: 80, camLens: 100 }), key)
  assert.notEqual(trialKey(course, { ...defaultRules(), carSpeed: 2 }), key)

  // And two matches from one seed, seen from two places, are the same match.
  const play = (rules) => {
    const state = buildMatch(77, normalizeSetup({ arena: BUILTIN_ARENAS[0].make(), mode: 'deathmatch', cars: 3, rules, models: [0, 1, 2] }))
    const bots = state.cars.map((car) => createBot(car.seat))
    for (let t = 0; t < 20 * TPS; t += 1) {
      step(state, bots.map((bot) => bot.input(state)))
      drainEvents(state)
    }
    return JSON.stringify(state.cars.map((car) => [car.rig.x, car.rig.y, car.rig.heading, car.hp, car.fuel, car.kills]))
  }
  assert.equal(play({ ...defaultRules(), camX: -90, camY: 20, camHeight: 5, camTurn: 123, camTilt: 10, camLens: 100 }), play(defaultRules()))
})

test('where the camera stands can be said in words', () => {
  const own = describeCamera(defaultRules())
  assert.match(own, /^77% below the middle, 75% high, looking up the arena, tilted 47° down, with a 42° lens$/)
  assert.match(describeCamera({ ...defaultRules(), camX: 0, camY: 0 }), /^Over the middle, /)
  assert.match(describeCamera({ ...defaultRules(), camX: -20, camY: -35, camTurn: 135 }), /^20% left of and 35% above the middle, .* looking down and to the right, /)
  assert.match(describeCamera({ ...defaultRules(), camTurn: 350 }), /looking up the arena/)
})
