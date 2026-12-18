// THE GARAGE: where each player picks a car.
//
// Seven models, each with the same fifteen points spread over speed, gun,
// armour, tank and handling (sim/cars.ts). Player 1's pick is the car they
// drive everywhere: two players, against the computer, and online. Player
// 2's is for two players on one screen. Computer cars draw a model at random
// each match.

import { CAR_MODELS, GUN_STYLES, STAT_KEYS, STAT_LABELS, normalizeModel } from './sim/index.js'
import { LIVERIES, drawCar } from './render/art.js'
import { preferences } from './store.js'

const KEYS = ['model', 'model2'] as const

/** A seat's chosen model: player 1's or player 2's. */
export const chosenModel = (seat: number): number => normalizeModel(preferences.get(KEYS[seat === 1 ? 1 : 0]))

/**
 * Every seat's model for a match on this machine: the players' picks, then a
 * random model for each computer car.
 */
export function matchModels(players: number, cars: number): number[] {
  const models: number[] = []
  for (let seat = 0; seat < cars; seat += 1) {
    models.push(seat < players ? chosenModel(seat) : Math.floor(Math.random() * CAR_MODELS.length))
  }
  return models
}

/** Fill the garage screen's two seats; call again to redraw after a change. */
export function buildGarage(root: HTMLElement, onChange: () => void): void {
  root.replaceChildren()
  for (const seat of [0, 1]) root.append(seatPanel(seat, onChange))
}

function seatPanel(seat: number, onChange: () => void): HTMLElement {
  const panel = document.createElement('div')
  panel.className = 'garage-seat'
  panel.style.setProperty('--livery', LIVERIES[seat]!)

  const head = document.createElement('h3')
  head.textContent = seat === 0 ? 'Player 1' : 'Player 2'
  const who = document.createElement('span')
  who.className = 'garage-who'
  who.textContent = seat === 0 ? 'you, everywhere' : 'two players'
  head.append(who)

  const canvas = document.createElement('canvas')
  canvas.className = 'garage-car'
  canvas.width = 360
  canvas.height = 190
  canvas.setAttribute('role', 'img')

  const nav = document.createElement('div')
  nav.className = 'garage-nav'
  const prev = document.createElement('button')
  prev.type = 'button'
  prev.className = 'picker-arrow prev'
  prev.setAttribute('aria-label', `Player ${seat + 1}: previous car`)
  const name = document.createElement('span')
  name.className = 'garage-name'
  name.setAttribute('aria-live', 'polite')
  const next = document.createElement('button')
  next.type = 'button'
  next.className = 'picker-arrow next'
  next.setAttribute('aria-label', `Player ${seat + 1}: next car`)
  nav.append(prev, name, next)

  const gun = document.createElement('p')
  gun.className = 'garage-gun'
  const blurb = document.createElement('p')
  blurb.className = 'garage-blurb muted'
  const stats = document.createElement('div')
  stats.className = 'garage-stats'

  const show = () => {
    const index = chosenModel(seat)
    const model = CAR_MODELS[index]!
    name.textContent = model.name
    canvas.setAttribute('aria-label', `${model.name}, in ${seat === 0 ? 'red' : 'blue'}`)
    gun.textContent = GUN_STYLES[model.gun].name
    blurb.textContent = model.blurb
    stats.replaceChildren()
    for (const key of STAT_KEYS) {
      const row = document.createElement('div')
      row.className = 'garage-stat'
      const label = document.createElement('span')
      label.textContent = STAT_LABELS[key]
      const bar = document.createElement('span')
      bar.className = 'garage-pips'
      bar.setAttribute('aria-label', `${STAT_LABELS[key]} ${model.stats[key]} of 5`)
      for (let i = 1; i <= 5; i += 1) {
        const pip = document.createElement('i')
        if (i <= model.stats[key]) pip.className = 'on'
        bar.append(pip)
      }
      row.append(label, bar)
      stats.append(row)
    }
    paintCar(canvas, index, seat)
  }
  const step = (by: number) => {
    const count = CAR_MODELS.length
    preferences.set(KEYS[seat]!, (chosenModel(seat) + by + count) % count)
    show()
    onChange()
  }
  prev.addEventListener('click', () => step(-1))
  next.addEventListener('click', () => step(1))
  show()

  panel.append(head, canvas, nav, gun, stats, blurb)
  return panel
}

/** A model on the workshop floor, three-quarters on, twice size. */
function paintCar(canvas: HTMLCanvasElement, model: number, seat: number): void {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  const floor = ctx.createRadialGradient(canvas.width / 2, canvas.height / 2, 10, canvas.width / 2, canvas.height / 2, canvas.width / 2)
  floor.addColorStop(0, '#4a3d31')
  floor.addColorStop(1, '#241b14')
  ctx.fillStyle = floor
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.rotate(-0.32)
  ctx.scale(2, 2)
  // Every model at the same scale, so a Hornet looks small beside a Brute.
  drawCar(ctx, { seat, model, steer: 0.25, mod: 'none', nitro: false, shield: false, brake: false, sprite: null, time: 0 })
}
