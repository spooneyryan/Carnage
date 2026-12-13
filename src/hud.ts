// The heads-up display, one per view: GameBase's HUD module, mounted over
// each view and fed from the render pass. It reads the state and writes
// nothing back.

import { mountHud, normalizeHud, type HudDefinition } from '@ccllc/arcade/hud'
import { PICKUP_LABELS } from './render/art.js'
import { TPS, type State } from './sim/index.js'

function carnageHud(seat: number): HudDefinition {
  const accent = seat === 0 ? '#ff6a5a' : '#5aa8ff'
  return normalizeHud({
    name: 'Carnage',
    fields: [
      { id: 'armour', kind: 'bar', label: 'Armour', showLabel: true, slot: 'top-left', full: 100, low: 30, readout: 'none' },
      { id: 'fuel', kind: 'bar', label: 'Fuel', showLabel: true, slot: 'top-left', full: 100, low: 25, readout: 'percent' },
      { id: 'score', kind: 'text', label: 'Kills', showLabel: true, slot: 'top-right', size: 'medium', maxLength: 20 },
      { id: 'clock', kind: 'time', label: 'Time', showLabel: false, slot: 'top-center', format: 'm:ss' },
      { id: 'gun', kind: 'text', label: 'Gun', showLabel: true, slot: 'bottom-left', maxLength: 30 },
      { id: 'special', kind: 'text', label: 'Special', showLabel: true, slot: 'bottom-left', maxLength: 30 },
      { id: 'message', kind: 'text', label: 'Message', showLabel: false, slot: 'center', size: 'large', maxLength: 40 },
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
      view.update({
        armour: { value: Math.max(0, car.hp), max: state.rules.maxHealth },
        fuel: { value: car.fuel, max: 100 },
        score: `${car.kills} – ${foe.kills} · to ${state.rules.killsToWin}`,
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
