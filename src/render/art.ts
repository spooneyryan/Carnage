// The built-in art: the buggy and the pickup icons, drawn with paths so they
// look right at any zoom. Any of it can be replaced in the workshop with a
// sprite of your own (drawn through `@ccllc/studio/render`, which carries no
// React); what is here is what shows when nothing has been.

import { drawSpriteAsset } from '@ccllc/studio/render'
import type { SpriteAsset } from '@ccllc/arcade/sprite'
import type { Car, PickupKind } from '../sim/index.js'

/**
 * A colour for each side: red and blue first (the two players, and the two
 * teams of a team mode), then one for each further car in a free-for-all.
 */
export const LIVERIES = ['#e0453a', '#3a8ee0', '#45b24c', '#e8c23a', '#a35ee0', '#e8730f'] as const
export const LIVERY_DARK = ['#8e221b', '#1d4f86', '#1f6526', '#8c7114', '#5a2a8c', '#8a400a'] as const
/** What each colour is called, for the results and the score line. */
export const LIVERY_NAMES = ['Red', 'Blue', 'Green', 'Yellow', 'Purple', 'Orange'] as const

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

export interface CarLook {
  seat: number
  steer: number
  mod: Car['mod']
  nitro: boolean
  shield: boolean
  brake: boolean
  sprite: SpriteAsset | null
  time: number
}

/**
 * One car at the origin, nose along +x, 68 by 36. Sprites face east too:
 * the workshop says so, and draws its preview the same way.
 */
export function drawCar(ctx: CanvasRenderingContext2D, look: CarLook): void {
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.35)'
  roundRect(ctx, -32, -15, 70, 38, 9)
  ctx.fill()

  if (look.nitro) {
    const flicker = 0.75 + Math.random() * 0.5
    const g = ctx.createLinearGradient(-34, 0, -34 - 40 * flicker, 0)
    g.addColorStop(0, 'rgba(120,200,255,0.95)')
    g.addColorStop(0.5, 'rgba(255,160,40,0.8)')
    g.addColorStop(1, 'rgba(255,80,0,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.moveTo(-32, -8)
    ctx.lineTo(-34 - 44 * flicker, 0)
    ctx.lineTo(-32, 8)
    ctx.closePath()
    ctx.fill()
  }

  const drawn = look.sprite ? drawSpriteAsset(ctx, look.sprite, CAR_EXTENT) : false
  if (!drawn) drawBuggy(ctx, look.seat, look.steer, look.brake)

  // The gun on the bonnet: one barrel, three for spread, one aft for reverse.
  ctx.fillStyle = '#2b2b2b'
  ctx.fillRect(10, -5, 12, 10)
  ctx.fillStyle = '#9aa3ab'
  if (look.mod === 'spread') {
    for (const a of [-0.26, 0, 0.26]) {
      ctx.save()
      ctx.translate(18, 0)
      ctx.rotate(a)
      ctx.fillRect(0, -1.5, 20, 3)
      ctx.restore()
    }
  } else {
    ctx.fillRect(18, -2, 22, 4)
  }
  if (look.mod === 'reverse') ctx.fillRect(-40, -2, 18, 4)

  if (look.shield) {
    ctx.strokeStyle = `rgba(140,220,255,${0.5 + 0.3 * Math.sin(look.time * 18)})`
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.ellipse(0, 0, 46, 32, 0, 0, Math.PI * 2)
    ctx.stroke()
  }
}

/** How long a car sprite is drawn, nose to tail, in world pixels. */
export const CAR_EXTENT = 72

/** The built-in buggy, nose along +x: what a car with no art of its own looks like. */
export function drawBuggy(ctx: CanvasRenderingContext2D, seat: number, steer = 0, brake = false): void {
  const livery = LIVERIES[seat % LIVERIES.length]!
  const dark = LIVERY_DARK[seat % LIVERIES.length]!
  // Wheels, the front pair turned with the steering.
  ctx.fillStyle = '#151515'
  for (const wy of [-18, 18]) ctx.fillRect(-25, wy - 5, 16, 10)
  for (const wy of [-18, 18]) {
    ctx.save()
    ctx.translate(17, wy)
    ctx.rotate(steer)
    ctx.fillRect(-8, -5, 16, 10)
    ctx.restore()
  }
  // Body.
  ctx.fillStyle = livery
  roundRect(ctx, -32, -14, 64, 28, 8)
  ctx.fill()
  ctx.fillStyle = dark
  ctx.fillRect(-30, -3, 60, 6)
  // Cockpit and cage.
  ctx.fillStyle = '#1b2633'
  roundRect(ctx, -12, -10, 20, 20, 4)
  ctx.fill()
  ctx.strokeStyle = '#d7dde3'
  ctx.lineWidth = 2
  ctx.strokeRect(-12, -10, 20, 20)
  ctx.beginPath()
  ctx.moveTo(-12, -10)
  ctx.lineTo(8, 10)
  ctx.stroke()
  // Headlights and tail lights.
  ctx.fillStyle = '#fff6c2'
  ctx.fillRect(29, -12, 3, 6)
  ctx.fillRect(29, 6, 3, 6)
  ctx.fillStyle = brake ? '#ff2a2a' : '#7a1010'
  ctx.fillRect(-32, -12, 3, 6)
  ctx.fillRect(-32, 6, 3, 6)
}

// -- pickups -----------------------------------------------------------------------

export const PICKUP_LABELS: Record<PickupKind, string> = {
  gas: 'Gas',
  repair: 'Repair',
  spread: 'Spread shot',
  reverse: 'Reverse shot',
  oil: 'Oil slick',
  bomb: 'Bomb',
  missile: 'Missile',
  nitro: 'Nitro',
  flame: 'Flamethrower',
  mine: 'Mines',
  emp: 'EMP',
  shield: 'Shield',
  token: 'Token',
}

const GLOW: Record<PickupKind, string> = {
  gas: '#ff5a3c',
  repair: '#55e07a',
  spread: '#ffd23c',
  reverse: '#ffd23c',
  oil: '#b08cff',
  bomb: '#ff8c3c',
  missile: '#ff8c3c',
  nitro: '#4cc8ff',
  flame: '#ff6a1c',
  mine: '#ff8c3c',
  emp: '#7ad8ff',
  shield: '#9fe8ff',
  token: '#ffcf3c',
}

/** A pickup's icon at the origin, about 40 across. */
export function drawPickup(ctx: CanvasRenderingContext2D, kind: PickupKind, time: number, shrine: boolean, sprite?: SpriteAsset): void {
  const pulse = 0.5 + 0.5 * Math.sin(time * 5)
  const glow = shrine ? '#d77cff' : GLOW[kind]
  const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 34)
  g.addColorStop(0, glow)
  g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.globalAlpha = 0.35 + 0.25 * pulse
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(0, 0, 34, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 1
  ctx.fillStyle = 'rgba(10,10,14,0.85)'
  ctx.beginPath()
  ctx.arc(0, 0, 19, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = glow
  ctx.lineWidth = 2.5
  ctx.stroke()
  if (sprite && drawSpriteAsset(ctx, sprite, 28)) return
  drawPickupIcon(ctx, kind)
}

export function drawPickupIcon(ctx: CanvasRenderingContext2D, kind: PickupKind): void {
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  switch (kind) {
    case 'gas': {
      ctx.fillStyle = '#e8402a'
      ctx.fillRect(-8, -9, 16, 19)
      ctx.fillStyle = '#ffd9cf'
      ctx.fillRect(-4, -13, 8, 4)
      ctx.strokeStyle = '#7a1408'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(-6, -6)
      ctx.lineTo(6, 8)
      ctx.moveTo(6, -6)
      ctx.lineTo(-6, 8)
      ctx.stroke()
      break
    }
    case 'repair': {
      ctx.strokeStyle = '#d8e0e6'
      ctx.lineWidth = 5
      ctx.beginPath()
      ctx.moveTo(-8, 8)
      ctx.lineTo(5, -5)
      ctx.stroke()
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(7, -7, 5, 0.6, Math.PI * 1.9)
      ctx.stroke()
      break
    }
    case 'spread': {
      ctx.fillStyle = '#ffe48a'
      for (const a of [-0.6, -0.3, 0, 0.3, 0.6]) {
        ctx.beginPath()
        ctx.arc(Math.cos(a - Math.PI / 2) * 11, Math.sin(a - Math.PI / 2) * 11 + 6, 2.6, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.fillRect(-2, 4, 4, 8)
      break
    }
    case 'reverse': {
      ctx.strokeStyle = '#ffe48a'
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.moveTo(-11, 0)
      ctx.lineTo(11, 0)
      ctx.moveTo(-11, 0)
      ctx.lineTo(-6, -5)
      ctx.moveTo(-11, 0)
      ctx.lineTo(-6, 5)
      ctx.moveTo(11, 0)
      ctx.lineTo(6, -5)
      ctx.moveTo(11, 0)
      ctx.lineTo(6, 5)
      ctx.stroke()
      break
    }
    case 'oil': {
      ctx.fillStyle = '#1a1622'
      ctx.strokeStyle = '#b08cff'
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.moveTo(0, -12)
      ctx.bezierCurveTo(8, -2, 9, 4, 0, 10)
      ctx.bezierCurveTo(-9, 4, -8, -2, 0, -12)
      ctx.fill()
      ctx.stroke()
      break
    }
    case 'bomb': {
      ctx.fillStyle = '#222'
      ctx.beginPath()
      ctx.arc(-1, 2, 9, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#c9a06a'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(4, -5)
      ctx.quadraticCurveTo(8, -12, 12, -10)
      ctx.stroke()
      ctx.fillStyle = '#ffb53c'
      ctx.beginPath()
      ctx.arc(12, -10, 2.5, 0, Math.PI * 2)
      ctx.fill()
      break
    }
    case 'missile': {
      ctx.save()
      ctx.rotate(-Math.PI / 4)
      ctx.fillStyle = '#d9dde2'
      ctx.fillRect(-10, -3.5, 18, 7)
      ctx.fillStyle = '#e0453a'
      ctx.beginPath()
      ctx.moveTo(8, -3.5)
      ctx.lineTo(14, 0)
      ctx.lineTo(8, 3.5)
      ctx.fill()
      ctx.fillRect(-12, -6, 4, 12)
      ctx.restore()
      break
    }
    case 'nitro': {
      ctx.fillStyle = '#4cc8ff'
      ctx.fillRect(-5, -10, 10, 20)
      ctx.fillStyle = '#e9f7ff'
      ctx.fillRect(-3, -13, 6, 3)
      ctx.fillStyle = '#ffb53c'
      ctx.beginPath()
      ctx.moveTo(-2, 0)
      ctx.lineTo(3, -6)
      ctx.lineTo(1, -1)
      ctx.lineTo(4, -1)
      ctx.lineTo(-2, 7)
      ctx.lineTo(0, 1)
      ctx.lineTo(-3, 1)
      ctx.closePath()
      ctx.fill()
      break
    }
    case 'flame': {
      // A nozzle and its tongue of fire.
      ctx.fillStyle = '#6b6f75'
      ctx.fillRect(-12, -3, 12, 6)
      ctx.fillStyle = '#ff6a1c'
      ctx.beginPath()
      ctx.moveTo(0, -4)
      ctx.quadraticCurveTo(10, -11, 13, 0)
      ctx.quadraticCurveTo(10, 11, 0, 4)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = '#ffd04a'
      ctx.beginPath()
      ctx.moveTo(1, -2)
      ctx.quadraticCurveTo(7, -5, 9, 0)
      ctx.quadraticCurveTo(7, 5, 1, 2)
      ctx.closePath()
      ctx.fill()
      break
    }
    case 'mine': {
      drawMine(ctx, true, 0)
      break
    }
    case 'emp': {
      // A spark in two rings.
      ctx.strokeStyle = '#7ad8ff'
      ctx.lineWidth = 2
      for (const r of [6, 11]) {
        ctx.beginPath()
        ctx.arc(0, 0, r, 0, Math.PI * 2)
        ctx.stroke()
      }
      ctx.fillStyle = '#e9f7ff'
      ctx.beginPath()
      ctx.moveTo(-1, -6)
      ctx.lineTo(3, -1)
      ctx.lineTo(0, -1)
      ctx.lineTo(2, 6)
      ctx.lineTo(-3, 0)
      ctx.lineTo(0, 0)
      ctx.closePath()
      ctx.fill()
      break
    }
    case 'shield': {
      ctx.fillStyle = '#2f6f8f'
      ctx.strokeStyle = '#9fe8ff'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(0, -12)
      ctx.lineTo(10, -7)
      ctx.quadraticCurveTo(9, 7, 0, 12)
      ctx.quadraticCurveTo(-9, 7, -10, -7)
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
      break
    }
    case 'token': {
      // A gold coin with a star struck in it.
      ctx.fillStyle = '#e9b52c'
      ctx.beginPath()
      ctx.arc(0, 0, 12, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = '#fff0b0'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(0, 0, 9, 0, Math.PI * 2)
      ctx.stroke()
      ctx.fillStyle = '#8a5a08'
      ctx.beginPath()
      for (let i = 0; i < 10; i += 1) {
        const r = i % 2 === 0 ? 7 : 3
        const a = -Math.PI / 2 + (i * Math.PI) / 5
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r)
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
      }
      ctx.closePath()
      ctx.fill()
      break
    }
  }
}

/** A mine at the origin, about 22 across; armed ones blink in their owner's colour (or orange for the icon). */
export function drawMine(ctx: CanvasRenderingContext2D, armed: boolean, time: number, owner = -1): void {
  ctx.fillStyle = '#2a2a2a'
  ctx.beginPath()
  ctx.arc(0, 0, 10, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#6b6f75'
  ctx.lineWidth = 2
  for (let i = 0; i < 6; i += 1) {
    const a = (i * Math.PI) / 3
    ctx.beginPath()
    ctx.moveTo(Math.cos(a) * 9, Math.sin(a) * 9)
    ctx.lineTo(Math.cos(a) * 13, Math.sin(a) * 13)
    ctx.stroke()
  }
  const on = !armed || Math.floor(time * 3) % 2 === 0
  ctx.fillStyle = armed ? (on ? (owner >= 0 ? LIVERIES[owner % LIVERIES.length]! : '#ff8c3c') : '#552') : '#777'
  ctx.beginPath()
  ctx.arc(0, 0, 4, 0, Math.PI * 2)
  ctx.fill()
}

// -- the other ways to win ----------------------------------------------------------

/** A wooden crate at the origin, 40 across, edged in its carrier's colour when towed. */
export function drawCrate(ctx: CanvasRenderingContext2D, carrier: number): void {
  ctx.fillStyle = 'rgba(0,0,0,0.35)'
  ctx.fillRect(-18, -15, 40, 40)
  ctx.fillStyle = '#a5743f'
  ctx.fillRect(-20, -20, 40, 40)
  ctx.strokeStyle = '#5e3c17'
  ctx.lineWidth = 3
  ctx.strokeRect(-18.5, -18.5, 37, 37)
  ctx.beginPath()
  ctx.moveTo(-18, -18)
  ctx.lineTo(18, 18)
  ctx.moveTo(18, -18)
  ctx.lineTo(-18, 18)
  ctx.stroke()
  if (carrier >= 0) {
    ctx.strokeStyle = LIVERIES[carrier % LIVERIES.length]!
    ctx.lineWidth = 3
    ctx.strokeRect(-22, -22, 44, 44)
  }
}

/** A flag on its pole, the pole's foot at the origin, the cloth waving with time. */
export function drawFlag(ctx: CanvasRenderingContext2D, seat: number, time: number, scale = 1): void {
  ctx.save()
  ctx.scale(scale, scale)
  ctx.fillStyle = 'rgba(0,0,0,0.35)'
  ctx.beginPath()
  ctx.ellipse(4, 2, 10, 4, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#e8e2d6'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(0, -58)
  ctx.stroke()
  ctx.fillStyle = LIVERIES[seat % LIVERIES.length]!
  ctx.strokeStyle = LIVERY_DARK[seat % LIVERIES.length]!
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(0, -58)
  for (let i = 0; i <= 8; i += 1) ctx.lineTo(i * 4.5, -58 + Math.sin(time * 6 + i * 0.7) * 3 * (i / 8))
  for (let i = 8; i >= 0; i -= 1) ctx.lineTo(i * 4.5, -34 + Math.sin(time * 6 + i * 0.7) * 3 * (i / 8))
  ctx.closePath()
  ctx.fill()
  ctx.stroke()
  ctx.restore()
}

/** A side's base: a ring on the ground in its colour, `radius` across. */
export function drawBase(ctx: CanvasRenderingContext2D, seat: number, radius: number, time: number, label: string): void {
  const colour = LIVERIES[seat % LIVERIES.length]!
  ctx.save()
  ctx.globalAlpha = 0.16
  ctx.fillStyle = colour
  ctx.beginPath()
  ctx.arc(0, 0, radius, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 0.85
  ctx.strokeStyle = colour
  ctx.lineWidth = 5
  ctx.setLineDash([18, 12])
  ctx.lineDashOffset = -time * 20
  ctx.beginPath()
  ctx.arc(0, 0, radius, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.globalAlpha = 0.8
  ctx.font = '800 22px Bahnschrift, "Arial Narrow", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = colour
  ctx.fillText(label, 0, radius - 26)
  ctx.restore()
}

/** A control pad: grey or its holder's colour, with an arc for how far someone is through taking it. */
export function drawPad(ctx: CanvasRenderingContext2D, owner: number, by: number, share: number, radius: number, time: number): void {
  const colour = owner >= 0 ? LIVERIES[owner % LIVERIES.length]! : '#9c968c'
  ctx.save()
  ctx.globalAlpha = owner >= 0 ? 0.35 : 0.22
  ctx.fillStyle = colour
  ctx.beginPath()
  ctx.arc(0, 0, radius, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 1
  ctx.lineWidth = 6
  ctx.strokeStyle = colour
  ctx.beginPath()
  ctx.arc(0, 0, radius - 3, 0, Math.PI * 2)
  ctx.stroke()
  // A plate in the middle, so it reads as a thing to park on.
  ctx.fillStyle = 'rgba(20,18,16,0.7)'
  ctx.beginPath()
  ctx.arc(0, 0, radius * 0.42, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = colour
  ctx.globalAlpha = 0.6 + 0.4 * Math.sin(time * 3)
  ctx.beginPath()
  ctx.arc(0, 0, radius * 0.18, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 1
  if (by >= 0 && share > 0) {
    ctx.strokeStyle = LIVERIES[by % LIVERIES.length]!
    ctx.lineWidth = 10
    ctx.lineCap = 'butt'
    ctx.beginPath()
    ctx.arc(0, 0, radius + 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, share))
    ctx.stroke()
  }
  ctx.restore()
}
