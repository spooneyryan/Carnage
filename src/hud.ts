// The heads-up display, one per view: GameBase's HUD module, mounted over
// each view and fed from the render pass. It reads the state and writes
// nothing back.

import { mountHud, normalizeHud, type HudDefinition } from '@ccllc/arcade/hud'
import { LIVERIES, PICKUP_LABELS } from './render/art.js'
import { neon } from './render/skin.js'
import { LOW_FUEL, TPS, GUN_STYLES, carriedFlag, maxHp, modeInfo, modelOf, objectiveFor, sameSide, scoreOf, sideCount, sideScore, teamOf, trialClock, trialProgress, trialTicks, type Car, type State } from './sim/index.js'

function carnageHud(seat: number): HudDefinition {
  // The neon skin's HUD is its own side colours on the night; mounted afresh when the skin changes.
  const lit = neon()
  const accent = lit ? LIVERIES[seat % 2]! : seat === 0 ? '#ff6a5a' : '#5aa8ff'
  return normalizeHud({
    name: 'Carnage',
    fields: [
      { id: 'armour', kind: 'bar', label: 'Armour', showLabel: true, slot: 'top-left', full: 100, low: 30, readout: 'none' },
      { id: 'fuel', kind: 'bar', label: 'Fuel', showLabel: true, slot: 'top-left', full: 100, low: LOW_FUEL, readout: 'percent' },
      { id: 'score', kind: 'text', label: 'Score', showLabel: false, slot: 'top-right', size: 'medium', maxLength: 48 },
      { id: 'clock', kind: 'time', label: 'Time', showLabel: false, slot: 'top-center', format: 'm:ss' },
      { id: 'gun', kind: 'text', label: 'Gun', showLabel: true, slot: 'bottom-left', maxLength: 30 },
      { id: 'special', kind: 'text', label: 'Special', showLabel: true, slot: 'bottom-left', maxLength: 30 },
      { id: 'message', kind: 'text', label: 'Message', showLabel: false, slot: 'center', size: 'large', maxLength: 40 },
      { id: 'goal', kind: 'text', label: 'Goal', showLabel: false, slot: 'bottom-center', maxLength: 60 },
    ],
    style: {
      font: '"Bahnschrift", "Arial Narrow", system-ui, sans-serif',
      labelFont: '"Bahnschrift", "Arial Narrow", system-ui, sans-serif',
      accent,
      color: lit ? '#e8f6ff' : '#f4f1ea',
      labelColor: lit ? '#8fa3c7' : '#c9c2b4',
      panel: lit ? '#05060c' : '#120e0b',
      panelAlpha: 0.6,
      panelBorder: accent,
      borderWidth: 1,
      radius: 6,
      uppercase: true,
      barWidth: 170,
      barHeight: 12,
      low: lit ? '#ff2e5f' : '#ff3b2f',
    },
  })
}

/** One line on what to do next in this mode, from where this car stands. */
/** While the tank is low the bottom line is about gas, whatever the mode. */
function fuelLine(car: Car): string | null {
  if (!car.alive) return null
  if (car.fuel <= 0 && car.fumes <= 0) return 'Out of gas: the engine is dead'
  if (car.fuel <= 0) return 'Running on fumes! Get to a gas can, quick'
  if (car.fuel <= LOW_FUEL) return `Low on gas (${Math.ceil(car.fuel)}%): get to a can`
  return null
}

function goalLine(state: State, seat: number): string {
  const car = state.cars[seat]!
  switch (state.mode) {
    case 'collect': {
      // The richest car on another side: the one worth wrecking.
      let foe: Car | undefined
      for (const other of state.cars) if (!sameSide(state, other.seat, seat) && (!foe || other.score > foe.score)) foe = other
      return foe && foe.score > 0 ? `Wreck them: they spill ${state.rules.collectDrop}% of their ${foe.score}` : 'Grab the tokens'
    }
    case 'haul':
      if (car.towing >= state.rules.maxTow) return `Towing ${car.towing}, all you can: take them home`
      if (car.towing > 0) return `Towing ${car.towing} · take them home, or hitch another`
      return 'Drive over a crate to hitch it, then tow it home'
    case 'flag': {
      const mine = state.flags[teamOf(state, seat)]
      if (!mine) return ''
      if (carriedFlag(state, seat)) return mine.home ? 'You have their flag! Take it home' : 'Their flag! Yours is out: get it back to score'
      if (mine.carrier >= 0) return 'They have your flag! Wreck them'
      if (!mine.home) return 'Your flag is down: touch it to send it home'
      return 'Take their flag back to your base'
    }
    case 'trial': {
      if (car.finish >= 0) return state.cars.length > 1 ? 'Home! Waiting for the others' : 'Home!'
      const goal = objectiveFor(state, seat)
      const done = trialProgress(state, car)
      if (!goal) return ''
      if (goal.what === 'gate') return done.gates[0] + 1 >= done.gates[1] ? 'To the finish!' : `Through gate ${done.gates[0] + 1} of ${done.gates[1]}`
      if (goal.what === 'token') return `Grab the tokens · ${done.tokens[1] - done.tokens[0]} left`
      if (goal.what === 'home') return `Towing ${car.towing} · take ${car.towing > 1 ? 'them' : 'it'} home`
      return car.towing > 0 ? `Towing ${car.towing} · hitch the next crate` : 'Drive over a crate to hitch it'
    }
    case 'bases': {
      const side = teamOf(state, seat)
      const held = state.pads.filter((pad) => pad.owner === side).length
      const taking = state.pads.find((pad) => pad.by === side && pad.progress > 0)
      if (taking) {
        const need = Math.max(1, state.rules.captureSeconds * TPS)
        return `Taking the pad · ${Math.min(99, Math.floor((taking.progress / need) * 100))}%`
      }
      return `You hold ${held} of ${state.pads.length} pads · park on one to take it`
    }
    default:
      return ''
  }
}

/**
 * The score in one line. Two cars: this one's against the other's. More, in
 * a team mode: this side's against the other side's. More, every car for
 * itself: this car's against the best of the rest.
 */
function scoreLine(state: State, seat: number, foeName: string): string {
  const info = modeInfo(state.mode)
  const to = `to ${info.target(state.rules)}`
  const car = state.cars[seat]!
  if (state.mode === 'trial') {
    // The running time, then how far through each kind of thing the course asks for.
    const done = trialProgress(state, car)
    const parts = [trialClock(trialTicks(state, car))]
    if (done.gates[1] > 0) parts.push(`Gate ${done.gates[0]}/${done.gates[1]}`)
    if (done.crates[1] > 0) parts.push(`Crates ${done.crates[0]}/${done.crates[1]}`)
    if (done.tokens[1] > 0) parts.push(`Tokens ${done.tokens[0]}/${done.tokens[1]}`)
    return parts.join(' · ')
  }
  if (state.cars.length < 2) return `${info.unit} ${scoreOf(state, car)} · ${to}`
  if (state.cars.length === 2) {
    const foe = state.cars[1 - seat]!
    return foeName
      ? `${info.unit} · You ${scoreOf(state, car)} – ${scoreOf(state, foe)} ${foeName} · ${to}`
      : `${info.unit} ${scoreOf(state, car)} – ${scoreOf(state, foe)} · ${to}`
  }
  const side = teamOf(state, seat)
  // Off line (no names) short, as two cars are: half a split screen has little room.
  const brief = !foeName
  if (sideCount(state) === 2) {
    const ours = sideScore(state, side)
    const theirs = sideScore(state, 1 - side)
    return brief ? `${info.unit} ${ours} – ${theirs} · ${to}` : `${info.unit} · Your side ${ours} – ${theirs} · ${to}`
  }
  let best = 0
  for (const other of state.cars) if (other.seat !== seat) best = Math.max(best, scoreOf(state, other))
  const mine = scoreOf(state, car)
  // Short, it reads as two cars do: this one against the best of the others.
  return brief ? `${info.unit} ${mine} – ${best} · ${to}` : `${info.unit} · You ${mine} · best of the rest ${best} · ${to}`
}

export interface ViewHud {
  /** `foeName`: what to call the other driver in the score, or empty for the plain score. */
  update(state: State, seat: number, note: string, foeName?: string): void
  place(x: number, y: number, w: number, h: number): void
  destroy(): void
}

export function createViewHud(parent: HTMLElement, seat: number): ViewHud {
  const lowSince = [-1, -1]
  const box = document.createElement('div')
  box.className = 'view-hud'
  parent.append(box)
  const view = mountHud(box, carnageHud(seat))
  return {
    place(x, y, w, h) {
      box.style.left = `${x}px`
      box.style.top = `${y}px`
      box.style.width = `${w}px`
      box.style.height = `${h}px`
    },
    update(state, seat, note, foeName = '') {
      const tank = state.cars[seat]
      // When this car first went low, so the big warning shows only for a moment.
      if (tank && tank.fuel > LOW_FUEL) lowSince[seat] = -1
      else if (tank && tank.fuel > 0 && lowSince[seat]! < 0) lowSince[seat] = state.tick
      const car = state.cars[seat]
      if (!car) return
      const trial = state.mode === 'trial'
      const seconds = car.modTicks / TPS
      // A trial has no shooting in it.
      const gun = trial ? '—' : car.mod === 'none' ? GUN_STYLES[modelOf(car.model).gun].name : `${PICKUP_LABELS[car.mod]} ${Math.ceil(seconds)}s`
      const special = car.special === 'none' ? '—' : `${PICKUP_LABELS[car.special]} ×${car.charges}`
      let message = note
      if (!message) {
        if (state.countdown > 0) message = String(Math.ceil(state.countdown / TPS))
        else if (state.tick - 3 * TPS < 40 && state.tick >= 3 * TPS) message = 'GO!'
        else if (trial && car.finish >= 0) message = `Home in ${trialClock(trialTicks(state, car))}`
        else if (!car.alive) message = trial ? 'Wrecked' : `Wrecked · back in ${Math.ceil(car.respawn / TPS)}`
        else if (car.fuel <= 0 && car.fumes <= 0) message = 'Out of gas!'
        else if (car.fuel <= 0 && car.fumes > (state.rules.fumesSeconds - 2.5) * TPS) message = 'Running on fumes!'
        else if (car.fuel > 0 && car.fuel <= LOW_FUEL && state.tick - lowSince[seat]! < 2.5 * TPS) message = 'Low on gas!'
        else if (state.overtime) message = 'Sudden death'
      }
      const info = modeInfo(state.mode)
      view.update({
        armour: { value: Math.max(0, car.hp), max: maxHp(state, car) },
        fuel: { value: car.fuel, max: 100 },
        score: scoreLine(state, seat, foeName),
        goal: fuelLine(car) ?? goalLine(state, seat),
        clock: state.clock >= 0 ? state.clock / TPS : null,
        gun,
        special,
        message,
      })
    },
    destroy() {
      view.dispose()
      box.remove()
    },
  }
}
