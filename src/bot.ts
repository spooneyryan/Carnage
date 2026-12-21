// THE COMPUTER DRIVER, for a match against the machine.
//
// It is a pair of hands, not part of the simulation: it reads the state the
// way a player reads the screen and answers with the same small integer a
// keyboard makes. That keeps the simulation free of it, so a match against
// the computer is an ordinary match with one seat's keys pressed by this.
// It only ever plays on one machine, so it may keep its own memory.

import { PIT, TILE, gapX, gapY, spotAim, tileAt, wrapX, wrapY, type ArenaWorld } from './sim/arena.js'
import { pack, type Input } from './sim/input.js'
import { distanceField, routeMap, waypoint } from './route.js'
import { BARREL_RADIUS, CAR_SPEC, PAD_RADIUS, maxHp, nearestFoe, objectiveFor, tuneOf, type Barrel, type Car, type State } from './sim/sim.js'
import { GUN_STYLES, modelOf } from './sim/cars.js'

export interface Bot {
  input(state: State): Input
}

const wrap = (angle: number): number => {
  let a = angle
  while (a > Math.PI) a -= Math.PI * 2
  while (a < -Math.PI) a += Math.PI * 2
  return a
}

function blocked(world: ArenaWorld, x: number, y: number): boolean {
  const at = tileAt(world, x, y)
  return at < 0 || world.solid[at] === 1 || world.cells[at] === PIT
}

/** Whether a shot from (x0, y0) to (x1, y1) clears the rock. Pits do not stop shots. */
function lineClear(world: ArenaWorld, x0: number, y0: number, x1: number, y1: number): boolean {
  const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / (TILE / 2))
  for (let i = 1; i < steps; i += 1) {
    const at = tileAt(world, x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps)
    if (at < 0 || world.solid[at] === 1) return false
  }
  return true
}

/**
 * Where to point the gun to meet something moving: its place when a bullet
 * would get there. A bullet carries the shooter's own speed, so the sum is in
 * the shooter's frame: the target's velocity less ours.
 */
function leadPoint(me: Car, x: number, y: number, vx: number, vy: number, bulletSpeed: number): { x: number; y: number } {
  const rx = x - me.rig.x
  const ry = y - me.rig.y
  const rvx = vx - me.rig.vx
  const rvy = vy - me.rig.vy
  let t = Math.hypot(rx, ry) / bulletSpeed
  for (let i = 0; i < 3; i += 1) t = Math.min(1.2, Math.hypot(rx + rvx * t, ry + rvy * t) / bulletSpeed)
  return { x: x + rvx * t, y: y + rvy * t }
}

/** A point to drive at, unless it is in rock or a pit: then the fallback. */
function openOr(world: ArenaWorld, point: { x: number; y: number }, fallback: { x: number; y: number }): { x: number; y: number } {
  return blocked(world, point.x, point.y) ? fallback : point
}

/** How far the way is clear along an angle, up to `reach`. */
function clearance(world: ArenaWorld, barrels: readonly Barrel[], car: Car, angle: number, reach: number): number {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  for (let d = 30; d <= reach; d += TILE / 2) {
    const x = car.rig.x + c * d
    const y = car.rig.y + s * d
    if (blocked(world, x, y)) return d
    // A barrel is rock you can blow up on: give it room.
    for (const barrel of barrels) if (barrel.down === 0 && Math.hypot(gapX(world, barrel.x - x), gapY(world, barrel.y - y)) < BARREL_RADIUS + 26) return d
  }
  return reach
}

/**
 * Whether a ramp lies just ahead, pointing the way the car is going: what
 * is beyond it (a pit, a wall) is then something to fly over, not to steer
 * round.
 */
function rampAhead(world: ArenaWorld, car: Car, reach: number): boolean {
  const c = Math.cos(car.rig.heading)
  const s = Math.sin(car.rig.heading)
  for (const ramp of world.ramps) {
    const dx = gapX(world, ramp.x - car.rig.x)
    const dy = gapY(world, ramp.y - car.rig.y)
    const along = dx * c + dy * s
    const across = -dx * s + dy * c
    if (along < -40 || along > reach || Math.abs(across) > 46) continue
    const aim = spotAim(ramp)
    if (aim.x * c + aim.y * s > 0.8) return true
  }
  return false
}

export function createBot(seat: number, skill = 1): Bot {
  let stuck = 0
  let backing = 0
  /** A drift thrown at the other car: ticks left of it, which way, and ticks before the next. */
  let swing = 0
  let swingDir = 0
  let swingRest = 0
  let wander = 0
  // The route to the current goal: a distance map from its tile, redone
  // when the goal moves to another tile, at most every few ticks.
  let fieldKey = -1
  let fieldTick = -1000
  let field: Float64Array | null = null

  return {
    input(state) {
      const me = state.cars[seat]
      // The car to fight: the nearest on another side, of however many there are. Nobody, in a time trial.
      const found = state.mode === 'trial' ? undefined : nearestFoe(state, seat)
      if (!me || !me.alive || state.countdown > 0 || state.over) return 0
      // In the air there is nothing to steer with: keep the foot down for the landing.
      if (me.rig.z > 0) return pack({ left: false, right: false, gas: true, brake: false, fire: false, special: false, handbrake: false })
      const { world, rules } = state
      const rig = me.rig
      // In a wraparound arena everything is where it is nearest this car: past an edge, if that is the short way.
      // The rest of this then reads as it does in a walled one: aim at it, drive at it, look along the line to it.
      const beside = (p: { x: number; y: number }): { x: number; y: number } => (world.wrap ? { x: rig.x + gapX(world, p.x - rig.x), y: rig.y + gapY(world, p.y - rig.y) } : p)
      const foe: Car | undefined = found && world.wrap ? { ...found, rig: { ...found.rig, ...beside(found.rig) } } : found
      const speed = Math.hypot(rig.vx, rig.vy)
      // Its own gun's bullets: a cannon shell is slower to arrive, so it leads more.
      const bulletSpeed = rules.gunSpeed * GUN_STYLES[modelOf(me.model).gun].speed

      // What it wants most: fuel when low, repairs when hurt, a weapon when
      // it has none and one is near, and otherwise the other car.
      const nearest = (kinds: readonly string[], within: number) => {
        let best: { x: number; y: number } | null = null
        let bestD = within
        for (const pickup of state.pickups) {
          if (!kinds.includes(pickup.kind)) continue
          const at = beside(pickup)
          const d = Math.hypot(at.x - rig.x, at.y - rig.y)
          if (d < bestD) {
            bestD = d
            best = at
          }
        }
        return best
      }
      let goal: { x: number; y: number } | null = null
      // The arena is big and a dry tank is the end of a car: refuel early.
      if (me.fuel < 50) goal = nearest(['gas'], Infinity)
      if (!goal && me.hp < maxHp(state, me) * 0.4) goal = nearest(['repair'], 2500)
      const foeD = foe && foe.alive ? Math.hypot(foe.rig.x - rig.x, foe.rig.y - rig.y) : Infinity
      // The mode's goal, unless the other car is close enough to fight
      // first. A car on its way home with a load keeps going.
      const aimed = objectiveFor(state, seat)
      const objective = aimed && world.wrap ? { ...aimed, ...beside(aimed) } : aimed
      let parking = false
      // Coming in to park: the speed it wants falls with the distance left.
      let easeTo = Infinity
      if (!goal && objective) {
        const left = Math.hypot(objective.x - rig.x, objective.y - rig.y)
        const onIt = objective.park && left < PAD_RADIUS
        const fight = foeD < 420 && !onIt && objective.what !== 'home' && objective.what !== 'car'
        if (!fight) {
          // Chasing a car: drive at where it is going, not where it was.
          goal = objective.what === 'car' && foe ? openOr(world, leadPoint(me, foe.rig.x, foe.rig.y, foe.rig.vx, foe.rig.vy, Math.max(300, speed)), foe.rig) : objective
          // Anywhere on the pad counts: brake the moment it is under the car.
          parking = objective.park && left < PAD_RADIUS * 0.8
          if (objective.park) easeTo = 40 + left * 0.5
        }
      }
      if (!goal && me.special === 'none' && foeD > 700) goal = nearest(['oil', 'bomb', 'mine', 'missile', 'nitro', 'emp', 'spread', 'reverse', 'flame', 'shield'], 1600)
      // A fight: close in on its lead when the way is clear, so the gun is already on it.
      if (!goal && foe && foe.alive) goal = foeD < 1100 && lineClear(world, rig.x, rig.y, foe.rig.x, foe.rig.y) ? openOr(world, leadPoint(me, foe.rig.x, foe.rig.y, foe.rig.vx, foe.rig.vy, bulletSpeed), foe.rig) : foe.rig
      if (!goal) goal = nearest(['gas', 'repair', 'spread', 'reverse', 'flame', 'oil', 'bomb', 'mine', 'missile', 'nitro', 'emp', 'shield'], Infinity)
      if (!goal) {
        wander += 1
        goal = { x: world.width / 2 + Math.cos(wander / 200) * world.width * 0.3, y: world.height / 2 + Math.sin(wander / 260) * world.height * 0.3 }
      }

      let want = Math.atan2(goal.y - rig.y, goal.x - rig.x)
      // Round the rock, not into it: steer at a point a few tiles along the route.
      const map = routeMap(world)
      // The goal may be past an edge: its tile is where that comes round to.
      const goalCol = Math.floor(wrapX(world, goal.x) / TILE)
      const goalRow = Math.floor(wrapY(world, goal.y) / TILE)
      const key = goalRow * map.cols + goalCol
      if (key !== fieldKey && state.tick - fieldTick >= 12) {
        field = distanceField(map, goalCol, goalRow)
        fieldKey = key
        fieldTick = state.tick
      }
      const near = Math.hypot(goal.x - rig.x, goal.y - rig.y) < TILE * 3
      const way = field && !near ? waypoint(map, field, rig.x, rig.y, 4) : null
      if (way) want = Math.atan2(way.y - rig.y, way.x - rig.x)
      // Look ahead and lean away from rock and pits: all of the steering
      // with no route, and a last word close to a wall with one.
      // A faster car looks further ahead for walls: it is on them sooner.
      const look = Math.round(220 * Math.max(1, tuneOf(state, me).topSpeed / (CAR_SPEC.topSpeed * rules.carSpeed)))
      const ahead = clearance(world, state.barrels, me, rig.heading, look)
      // Lined up on a ramp, what lies past it is the point of the ramp: hold the line and the speed.
      const jumping = world.ramps.length > 0 && rampAhead(world, me, look + 120)
      if (!jumping && ahead < (way ? 100 : look)) {
        const left = clearance(world, state.barrels, me, rig.heading - 0.6, look)
        const right = clearance(world, state.barrels, me, rig.heading + 0.6, look)
        want = rig.heading + (right >= left ? 0.9 : -0.9)
      }
      const turn = wrap(want - rig.heading)

      // Wedged against something: back out for a moment, wheel the other way.
      if (me.throttle > 0 && speed < 40) stuck += 1
      else stuck = Math.max(0, stuck - 2)
      if (stuck > 45) {
        backing = 50
        stuck = 0
      }
      const reversing = backing > 0
      if (backing > 0) backing -= 1

      const steerLeft = reversing ? turn > 0.1 : turn < -0.08
      const steerRight = reversing ? turn < -0.1 : turn > 0.08
      const sharp = Math.abs(turn) > 1.4 && speed > 300

      let fire = false
      let special = false
      const tolerance = (me.mod === 'spread' ? 0.3 : 0.12) * skill + 0.02
      // Shoot where a target will be, and only with a clear line to it.
      const shootAt = (px: number, py: number, vx: number, vy: number, range: number): boolean => {
        const { x, y } = beside({ x: px, y: py })
        if (Math.hypot(x - rig.x, y - rig.y) > range) return false
        const at = leadPoint(me, x, y, vx, vy, bulletSpeed)
        if (!lineClear(world, rig.x, rig.y, at.x, at.y)) return false
        const off = wrap(Math.atan2(at.y - rig.y, at.x - rig.x) - rig.heading)
        if (me.mod === 'reverse' && Math.abs(off) > Math.PI - tolerance) return true
        return Math.abs(off) < tolerance
      }
      if (foe && foe.alive) {
        const toFoe = wrap(Math.atan2(foe.rig.y - rig.y, foe.rig.x - rig.x) - rig.heading)
        const clear = lineClear(world, rig.x, rig.y, foe.rig.x, foe.rig.y)
        // The flamethrower: only up close, roughly at them, round no rock.
        if (me.mod === 'flame') fire = clear && foeD < rules.flameRange + 30 && Math.abs(toFoe) < 0.45
        else fire = shootAt(foe.rig.x, foe.rig.y, foe.rig.vx, foe.rig.vy, 1100)
        // Their tow line: a crate behind them takes the shot for the car and cuts loose.
        if (!fire && foe.towing > 0) {
          for (const crate of state.crates) {
            if (crate.carrier !== foe.seat) continue
            if (shootAt(crate.x, crate.y, crate.vx, crate.vy, 900)) fire = true
          }
        }
        // A barrel by them, and far enough from us: shoot it instead.
        if (!fire && me.mod !== 'flame') {
          for (const barrel of state.barrels) {
            if (barrel.down > 0 || barrel.fuse > 0) continue
            if (Math.hypot(gapX(world, barrel.x - foe.rig.x), gapY(world, barrel.y - foe.rig.y)) > rules.barrelRadius * 0.6) continue
            if (Math.hypot(gapX(world, barrel.x - rig.x), gapY(world, barrel.y - rig.y)) < rules.barrelRadius + 80) continue
            if (shootAt(barrel.x, barrel.y, 0, 0, 1000)) fire = true
          }
        }
        // Missiles steer themselves but not through rock: keep them for a clear line.
        if (me.special === 'missile') special = clear && Math.abs(toFoe) < 0.7 && foeD < 1300
        else if (me.special === 'bomb' || me.special === 'oil') special = Math.abs(toFoe) > 2.4 && foeD < 450
        // Mines wait, so lay them freely: with the other car anywhere behind, every few seconds on the move, by a pad.
        else if (me.special === 'mine') special = (Math.abs(toFoe) > 1.6 && foeD < 1000) || (speed > 200 && foeD < 1600 && state.tick % 240 === 1) || (objective !== null && objective.park && Math.hypot(objective.x - rig.x, objective.y - rig.y) < PAD_RADIUS * 1.5 && state.tick % 90 === 1)
        // An EMP: when they are in reach, and best when they are chasing or running with something.
        else if (me.special === 'emp') special = foeD < rules.empRadius * 0.85 && (foe.nitroTicks > 0 || foe.towing > 0 || objective?.what === 'car' || foeD < rules.empRadius * 0.5)
        else if (me.special === 'nitro') {
          // A burst down a clear straight: to close on a car running with something of ours, or to get somewhere.
          const chasing = objective?.what === 'car' && foeD > 350
          special = Math.abs(turn) < 0.15 && ahead >= 220 && (chasing || foeD > 600) && state.tick % 30 === 0
        }
      }
      // A press is an edge: let go every other tick so the next one counts.
      if (special && state.tick % 2 === 0) special = false

      // A drift hit: fast, and close ahead of them to one side, throw the tail at them.
      // The car turns towards them on the handbrake and its side sweeps through where they are.
      // Only when the other car is the business: with something to take home, the business is home.
      if (swingRest > 0) swingRest -= 1
      const hunting = !objective || objective.what === 'car'
      if (hunting && swing === 0 && swingRest === 0 && foe && foe.alive && rules.driftDamage > 0 && !reversing && !parking && speed > 330 && foeD > 80 && foeD < 260) {
        const side = wrap(Math.atan2(foe.rig.y - rig.y, foe.rig.x - rig.x) - rig.heading)
        // Not every chance, and fewer for a weaker driver; worked out, not rolled, so a match against the computer plays the same each time.
        const chance = (((state.tick * 2654435761 + seat * 40503) >>> 0) % 1000) / 1000
        if (Math.abs(side) > 0.25 && Math.abs(side) < 1.5 && chance < 0.1 + 0.4 * skill) {
          swing = 18
          swingDir = side > 0 ? 1 : -1
          swingRest = 150
        }
      }
      if (swing > 0) {
        swing -= 1
        return pack({ left: swingDir < 0, right: swingDir > 0, gas: true, brake: false, fire, special, handbrake: swing > 2 })
      }

      if (parking) {
        // On the pad: stop and stay. Braking a stopped car would reverse it.
        return pack({ left: false, right: false, gas: false, brake: speed > 50, fire, special, handbrake: false })
      }
      if (speed > easeTo) {
        return pack({ left: steerLeft, right: steerRight, gas: false, brake: !reversing && speed > easeTo + 60, fire, special, handbrake: false })
      }
      return pack({
        left: steerLeft,
        right: steerRight,
        gas: !reversing && !sharp,
        brake: reversing || sharp,
        fire,
        special,
        handbrake: Math.abs(turn) > 1.1 && speed > 420,
      })
    },
  }
}
