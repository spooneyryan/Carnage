// THE COMPUTER DRIVER, for a match against the machine.
//
// It is a pair of hands, not part of the simulation: it reads the state the
// way a player reads the screen and answers with the same small integer a
// keyboard makes. That keeps the simulation free of it, so a match against
// the computer is an ordinary match with one seat's keys pressed by this.
// It only ever plays on one machine, so it may keep its own memory.

import { PIT, TILE, tileAt, type ArenaWorld } from './sim/arena.js'
import { pack, type Input } from './sim/input.js'
import { distanceField, routeMap, waypoint } from './route.js'
import { PAD_RADIUS, objectiveFor, type Car, type State } from './sim/sim.js'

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

/** How far the way is clear along an angle, up to `reach`. */
function clearance(world: ArenaWorld, car: Car, angle: number, reach: number): number {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  for (let d = 30; d <= reach; d += TILE / 2) {
    if (blocked(world, car.rig.x + c * d, car.rig.y + s * d)) return d
  }
  return reach
}

export function createBot(seat: number, skill = 1): Bot {
  let stuck = 0
  let backing = 0
  let wander = 0
  // The route to the current goal: a distance map from its tile, redone
  // when the goal moves to another tile, at most every few ticks.
  let fieldKey = -1
  let fieldTick = -1000
  let field: Float64Array | null = null

  return {
    input(state) {
      const me = state.cars[seat]
      const foe = state.cars[1 - seat]
      if (!me || !me.alive || state.countdown > 0 || state.over) return 0
      const { world, rules } = state
      const rig = me.rig
      const speed = Math.hypot(rig.vx, rig.vy)

      // What it wants most: fuel when low, repairs when hurt, a weapon when
      // it has none and one is near, and otherwise the other car.
      const nearest = (kinds: readonly string[], within: number) => {
        let best: { x: number; y: number } | null = null
        let bestD = within
        for (const pickup of state.pickups) {
          if (!kinds.includes(pickup.kind)) continue
          const d = Math.hypot(pickup.x - rig.x, pickup.y - rig.y)
          if (d < bestD) {
            bestD = d
            best = pickup
          }
        }
        return best
      }
      let goal: { x: number; y: number } | null = null
      // The arena is big and a dry tank is the end of a car: refuel early.
      if (me.fuel < 50) goal = nearest(['gas'], Infinity)
      if (!goal && me.hp < rules.maxHealth * 0.4) goal = nearest(['repair'], 2500)
      const foeD = foe && foe.alive ? Math.hypot(foe.rig.x - rig.x, foe.rig.y - rig.y) : Infinity
      // The mode's goal, unless the other car is close enough to fight
      // first. A car on its way home with a load keeps going.
      const objective = objectiveFor(state, seat)
      let parking = false
      // Coming in to park: the speed it wants falls with the distance left.
      let easeTo = Infinity
      if (!goal && objective) {
        const left = Math.hypot(objective.x - rig.x, objective.y - rig.y)
        const onIt = objective.park && left < PAD_RADIUS
        const fight = foeD < 420 && !onIt && objective.what !== 'home' && objective.what !== 'car'
        if (!fight) {
          goal = objective.what === 'car' && foe ? foe.rig : objective
          // Anywhere on the pad counts: brake the moment it is under the car.
          parking = objective.park && left < PAD_RADIUS * 0.8
          if (objective.park) easeTo = 40 + left * 0.5
        }
      }
      if (!goal && me.special === 'none' && foeD > 700) goal = nearest(['oil', 'bomb', 'missile', 'nitro', 'spread', 'reverse'], 1600)
      if (!goal && foe && foe.alive) goal = foe.rig
      if (!goal) goal = nearest(['gas', 'repair', 'spread', 'reverse', 'oil', 'bomb', 'missile', 'nitro'], Infinity)
      if (!goal) {
        wander += 1
        goal = { x: world.width / 2 + Math.cos(wander / 200) * world.width * 0.3, y: world.height / 2 + Math.sin(wander / 260) * world.height * 0.3 }
      }

      let want = Math.atan2(goal.y - rig.y, goal.x - rig.x)
      // Round the rock, not into it: steer at a point a few tiles along the route.
      const map = routeMap(world)
      const key = Math.floor(goal.y / TILE) * map.cols + Math.floor(goal.x / TILE)
      if (key !== fieldKey && state.tick - fieldTick >= 12) {
        field = distanceField(map, Math.floor(goal.x / TILE), Math.floor(goal.y / TILE))
        fieldKey = key
        fieldTick = state.tick
      }
      const near = Math.hypot(goal.x - rig.x, goal.y - rig.y) < TILE * 3
      const way = field && !near ? waypoint(map, field, rig.x, rig.y, 4) : null
      if (way) want = Math.atan2(way.y - rig.y, way.x - rig.x)
      // Look ahead and lean away from rock and pits: all of the steering
      // with no route, and a last word close to a wall with one.
      const ahead = clearance(world, me, rig.heading, 220)
      if (ahead < (way ? 100 : 220)) {
        const left = clearance(world, me, rig.heading - 0.6, 220)
        const right = clearance(world, me, rig.heading + 0.6, 220)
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
      if (foe && foe.alive) {
        const toFoe = wrap(Math.atan2(foe.rig.y - rig.y, foe.rig.x - rig.x) - rig.heading)
        const aimed = Math.abs(toFoe) < (me.mod === 'spread' ? 0.3 : 0.14) * skill + 0.02
        fire = aimed && foeD < 1100
        if (me.mod === 'reverse' && Math.abs(toFoe) > Math.PI - 0.2 && foeD < 900) fire = true
        if (me.special === 'missile') special = Math.abs(toFoe) < 0.6 && foeD < 1300
        else if (me.special === 'bomb' || me.special === 'oil') special = Math.abs(toFoe) > 2.4 && foeD < 450
        else if (me.special === 'nitro') special = Math.abs(turn) < 0.15 && ahead >= 220 && foeD > 600 && state.tick % 30 === 0
      }
      // A press is an edge: let go every other tick so the next one counts.
      if (special && state.tick % 2 === 0) special = false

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
