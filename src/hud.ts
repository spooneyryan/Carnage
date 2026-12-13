// The heads-up display, one per view: GameBase's HUD module, mounted over
// each view and fed from the render pass. It reads the state and writes
// nothing back.

import { mountHud, normalizeHud, type HudDefinition } from '@ccllc/arcade/hud'
import { PICKUP_LABELS } from './render/art.js'
import { TPS, carriedFlag, modeInfo, scoreOf, type State } from './sim/index.js'

function carnageHud(seat: number): HudDefinition {
  const accent = seat === 0 ? '#ff6a5a' : '#5aa8ff'
  return normalizeHud({
    name: 'Carnage',
    fields: [
      { id: 'armour', kind: 'bar', label: 'Armour', showLabel: true, slot: 'top-left', full: 100, low: 30, readout: 'none' },
      { id: 'fuel', kind: 'bar', label: 'Fuel', showLabel: true, slot: 'top-left', full: 100, low: 25, readout: 'percent' },
      { id: 'score', kind: 'text', label: 'Score', showLabel: false, slot: 'top-right', size: 'medium', maxLength: 30 },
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
      color: '#f4f1ea',
      labelColor: '#c9c2b4',
      panel: '#120e0b',
      panelAlpha: 0.6,
      panelBorder: accent,
      borderWidth: 1,
      radius: 6,
      uppercase: true,
      barWidth: 170,
      barHeight: 12,
      low: '#ff3b2f',
    },
  })
}

/** One line on what to do next in this mode, from where this car stands. */
function goalLine(state: State, seat: number): string {
  const car = state.cars[seat]!
  switch (state.mode) {
    case 'collect': {
      const foe = state.cars[1 - seat]!
      return foe.score > 0 ? `Wreck them: they spill ${state.rules.collectDrop}% of their ${foe.score}` : 'Grab the tokens'
    }
    case 'haul':
      if (car.towing >= state.rules.maxTow) return `Towing ${car.towing}, all you can: take them home`
      if (car.towing > 0) return `Towing ${car.towing} · take them home, or hitch another`
      return 'Drive over a crate to hitch it, then tow it home'
    case 'flag': {
      const mine = state.flags[seat]
      if (!mine) return ''
      if (carriedFlag(state, seat)) return mine.home ? 'You have their flag! Take it home' : 'Their flag! Yours is out: get it back to score'
      if (mine.carrier >= 0) return 'They have your flag! Wreck them'
      if (!mine.home) return 'Your flag is down: touch it to send it home'
      return 'Take their flag back to your base'
    }
    case 'bases': {
      const held = state.pads.filter((pad) => pad.owner === seat).length
      const taking = state.pads.find((pad) => pad.by === seat && pad.progress > 0)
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

export interface ViewHud {
  update(state: State, seat: number, note: string): void
  place(x: number, y: number, w: number, h: number): void
  destroy(): void
}

export function createViewHud(parent: HTMLElement, seat: number): ViewHud {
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
    update(state, seat, note) {
      const car = state.cars[seat]
      const foe = state.cars[1 - seat]
      if (!car || !foe) return
      const seconds = car.modTicks / TPS
      const gun = car.mod === 'none' ? 'Machine gun' : `${PICKUP_LABELS[car.mod]} ${Math.ceil(seconds)}s`
      const special = car.special === 'none' ? '—' : `${PICKUP_LABELS[car.special]} ×${car.charges}`
      let message = note
      if (!message) {
        if (state.countdown > 0) message = String(Math.ceil(state.countdown / TPS))
        else if (state.tick - 3 * TPS < 40 && state.tick >= 3 * TPS) message = 'GO!'
        else if (!car.alive) message = `Wrecked · back in ${Math.ceil(car.respawn / TPS)}`
        else if (car.fuel <= 0) message = 'Out of gas! Find a can'
        else if (state.overtime) message = 'Sudden death'
      }
      const info = modeInfo(state.mode)
      view.update({
        armour: { value: Math.max(0, car.hp), max: state.rules.maxHealth },
        fuel: { value: car.fuel, max: 100 },
        score: `${info.unit} ${scoreOf(state, car)} – ${scoreOf(state, foe)} · to ${info.target(state.rules)}`,
        goal: goalLine(state, seat),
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
