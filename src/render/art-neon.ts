// THE ART, NEON: every car, gun, pickup and thing on the ground again, as
// dark shapes drawn in light.
//
// Class for class with art.ts, at the same sizes and with the same outlines,
// so a Brute is still plainly a Brute and a mine is still a mine: what
// changes is the dress. A body is a near-black hull with its edge lit in the
// car's colour, panel lines in a paler second colour, dark glass and bars of
// light for lamps. art.ts hands over to these when the neon skin is on
// (skin.ts); nothing else calls them. Colours come in as arguments, so this
// file needs nothing from art.ts.

import type { GunStyle, PickupKind } from '../sim/index.js'
import { NEON } from './skin.js'

export const NEON_LIVERIES = ['#ff2e5f', '#1fc4ff', '#3dff8a', '#fff03c', '#c56bff', '#ff8d1f'] as const
export const NEON_LIVERY_DARK = ['#5c0f24', '#0a4a66', '#0f5c2e', '#6b6410', '#47207a', '#6b3a08'] as const

interface Colours {
  livery: string
  dark: string
}

// -- light ------------------------------------------------------------------------------

/** How bright a '#rrggbb' is, 0 to 1. */
function lum(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16)
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
}

/** A colour mixed toward white by `t`. */
function lighten(hex: string, t: number): string {
  const n = Number.parseInt(hex.slice(1), 16)
  const mix = (v: number) => Math.round(v + (255 - v) * t)
  return `rgb(${mix((n >> 16) & 255)},${mix((n >> 8) & 255)},${mix(n & 255)})`
}

/**
 * The two lights a body is drawn in: its edge, and its panel lines. A paint
 * job gives two colours, either of which may be too dark to be a light, so:
 * the edge is whichever of them is bright, and the lines are the other if
 * that is bright too, or else a pale tint of the edge.
 */
export function neonLines(colours: Colours): { main: string; second: string } {
  const a = colours.livery
  const b = colours.dark
  const main = lum(a) >= 0.32 ? a : lum(b) >= 0.32 ? b : lighten(a, 0.6)
  const other = main === a ? b : a
  return { main, second: lum(other) >= 0.42 && other !== main ? other : lighten(main.startsWith('#') ? main : a, 0.62) }
}

/** Stroke the current path as a line of light: a wide faint band, a closer one, and the line. Keeps the alpha it was called with. */
function glow(ctx: CanvasRenderingContext2D, colour: string, width = 2, strength = 1): void {
  const alpha = ctx.globalAlpha
  ctx.strokeStyle = colour
  ctx.lineWidth = width + 6
  ctx.globalAlpha = alpha * 0.14 * strength
  ctx.stroke()
  ctx.lineWidth = width + 2.5
  ctx.globalAlpha = alpha * 0.34 * strength
  ctx.stroke()
  ctx.lineWidth = width
  ctx.globalAlpha = alpha
  ctx.stroke()
}

/** A straight line of light. */
function beam(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, colour: string, width = 1.5, strength = 1): void {
  ctx.beginPath()
  ctx.moveTo(x0, y0)
  ctx.lineTo(x1, y1)
  glow(ctx, colour, width, strength)
}

/** A plain thin line, no glow: panel lines, and anything there is a lot of. */
function thin(ctx: CanvasRenderingContext2D, colour: string, width = 1.2, alpha = 0.85): void {
  const before = ctx.globalAlpha
  ctx.strokeStyle = colour
  ctx.lineWidth = width
  ctx.globalAlpha = before * alpha
  ctx.stroke()
  ctx.globalAlpha = before
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function poly(ctx: CanvasRenderingContext2D, points: ReadonlyArray<readonly [number, number]>): void {
  ctx.beginPath()
  points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)))
  ctx.closePath()
}

function hexagon(ctx: CanvasRenderingContext2D, r: number, turn = 0): void {
  ctx.beginPath()
  for (let i = 0; i < 6; i += 1) {
    const a = turn + (i * Math.PI) / 3
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r)
    else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  ctx.closePath()
}

/** Fill the current path as dark hull and light its edge. */
function hull(ctx: CanvasRenderingContext2D, colour: string, fill: string = NEON.hull, width = 2): void {
  ctx.fillStyle = fill
  ctx.fill()
  glow(ctx, colour, width)
}

/** Fill the current path as dark glass, edged thinly. */
function glass(ctx: CanvasRenderingContext2D, colour: string): void {
  ctx.fillStyle = NEON.glass
  ctx.fill()
  thin(ctx, colour, 1.2, 0.9)
}

// -- cars -------------------------------------------------------------------------------

/** What a neon car has in place of a shadow: its own light on the deck under it. */
export function neonUnderglow(ctx: CanvasRenderingContext2D, half: number, side: number, colour: string): void {
  const alpha = ctx.globalAlpha
  ctx.save()
  ctx.scale(1, (side + 14) / (half + 14))
  const g = ctx.createRadialGradient(0, 0, half * 0.3, 0, 0, half + 18)
  g.addColorStop(0, colour)
  g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.globalAlpha = alpha * 0.4
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(0, 0, half + 18, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
}

function wheel(ctx: CanvasRenderingContext2D, x: number, y: number, long: number, wide: number, turn: number, colour: string): void {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(turn)
  ctx.fillStyle = '#04050a'
  ctx.fillRect(-long / 2, -wide / 2, long, wide)
  // A ring of light round the tyre, and a hub line.
  ctx.beginPath()
  ctx.rect(-long / 2 + 0.6, -wide / 2 + 0.6, long - 1.2, wide - 1.2)
  thin(ctx, colour, 1.2, 0.75)
  ctx.beginPath()
  ctx.moveTo(-long / 2 + 3, 0)
  ctx.lineTo(long / 2 - 3, 0)
  thin(ctx, colour, 1, 0.45)
  ctx.restore()
}

/** Four wheels: the back pair fixed, the front pair turned with the steering. */
function wheels(ctx: CanvasRenderingContext2D, rearX: number, frontX: number, y: number, long: number, wide: number, steer: number, colour: string): void {
  for (const wy of [-y, y]) wheel(ctx, rearX, wy, long, wide, 0, colour)
  for (const wy of [-y, y]) wheel(ctx, frontX, wy, long, wide, steer, colour)
}

/** Lamps: two white bars at the nose, two red at the tail that flare under braking. */
function lamps(ctx: CanvasRenderingContext2D, nose: number, tail: number, y: number, brake: boolean): void {
  for (const ly of [-y, y]) beam(ctx, nose - 1.5, ly - 3, nose - 1.5, ly + 3, NEON.white, 2, 1.2)
  const alpha = ctx.globalAlpha
  if (!brake) ctx.globalAlpha = alpha * 0.6
  for (const ly of [-y, y]) beam(ctx, tail + 1.5, ly - 3, tail + 1.5, ly + 3, NEON.hot, brake ? 2.6 : 1.6, brake ? 2 : 0.7)
  ctx.globalAlpha = alpha
}

const BODIES: Record<string, (ctx: CanvasRenderingContext2D, main: string, second: string, steer: number, brake: boolean) => void> = {
  /** The buggy: a rounded tub, a glass cockpit under a cage, a strip of light down each flank. */
  buggy(ctx, main, second, steer, brake) {
    wheels(ctx, -17, 17, 18, 16, 10, steer, main)
    roundRect(ctx, -32, -14, 64, 28, 8)
    hull(ctx, main)
    for (const y of [-10.5, 10.5]) {
      ctx.beginPath()
      ctx.moveTo(-24, y)
      ctx.lineTo(24, y)
      thin(ctx, main, 1.4, 0.8)
    }
    beam(ctx, 10, 0, 28, 0, second, 1.4, 0.8)
    roundRect(ctx, -12, -10, 20, 20, 4)
    glass(ctx, second)
    ctx.beginPath()
    ctx.moveTo(-12, -10)
    ctx.lineTo(8, 10)
    ctx.moveTo(-12, 10)
    ctx.lineTo(8, -10)
    thin(ctx, second, 1, 0.55)
    lamps(ctx, 32, -32, 9, brake)
  },

  /** The hornet, a kart: open wheels on bars of light, a pointed tub, a helmet, a little wing. */
  hornet(ctx, main, second, steer, brake) {
    wheels(ctx, -15, 15, 13, 13, 7, steer, main)
    for (const x of [-14.5, 15.5]) {
      ctx.beginPath()
      ctx.moveTo(x, -12)
      ctx.lineTo(x, 12)
      thin(ctx, second, 1.6, 0.6)
    }
    poly(ctx, [[27, 0], [16, -8], [-22, -9], [-25, -6], [-25, 6], [-22, 9], [16, 8]])
    hull(ctx, main)
    beam(ctx, -2, 0, 22, 0, second, 1.3, 0.8)
    // The wing.
    ctx.beginPath()
    ctx.rect(-27, -13, 5, 26)
    hull(ctx, main, NEON.hull, 1.6)
    // The driver.
    ctx.beginPath()
    ctx.arc(-6, 0, 5.5, 0, Math.PI * 2)
    glass(ctx, second)
    beam(ctx, -3, -3, -3, 3, NEON.cyan, 1.4, 0.8)
    lamps(ctx, 26, -25, 4, brake)
  },

  /** The brute, an armoured truck: six wheels, a double hull, plates of light down its sides, a bull bar. */
  brute(ctx, main, second, steer, brake) {
    for (const wx of [-28, -10]) for (const wy of [-22, 22]) wheel(ctx, wx, wy, 18, 12, 0, main)
    for (const wy of [-22, 22]) wheel(ctx, 24, wy, 18, 12, steer, main)
    roundRect(ctx, -41, -20, 82, 40, 5)
    hull(ctx, main, NEON.hull, 2.4)
    roundRect(ctx, -37, -16, 64, 32, 3)
    thin(ctx, second, 1.2, 0.55)
    // Armour plates.
    for (const x of [-34, -18, -2, 14]) {
      for (const y of [-13, 13]) {
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x + 12, y)
        thin(ctx, main, 2, 0.8)
      }
    }
    // The bar and its studs.
    ctx.beginPath()
    ctx.rect(36, -19, 5, 38)
    hull(ctx, second, '#101728', 1.4)
    ctx.fillStyle = NEON.white
    for (const y of [-12, -4, 4, 12]) ctx.fillRect(41.5, y - 1, 2, 2)
    // The slit the driver looks through.
    ctx.beginPath()
    ctx.rect(20, -11, 6, 22)
    glass(ctx, NEON.cyan)
    lamps(ctx, 36, -41, 14, brake)
  },

  /** The interceptor, a long wedge: a sharp nose, twin lines nose to tail, a bubble of glass, a high wing. */
  interceptor(ctx, main, second, steer, brake) {
    wheels(ctx, -22, 20, 17, 17, 9, steer, main)
    poly(ctx, [[38, 0], [30, -9], [4, -15], [-34, -15], [-37, -11], [-37, 11], [-34, 15], [4, 15], [30, 9]])
    hull(ctx, main)
    for (const y of [-3.5, 3.5]) beam(ctx, -34, y, 31, y * 0.5, second, 1.2, 0.7)
    ctx.beginPath()
    ctx.ellipse(-4, 0, 13, 8, 0, 0, Math.PI * 2)
    glass(ctx, second)
    ctx.beginPath()
    ctx.ellipse(-1, -2, 7, 3, 0, Math.PI, Math.PI * 2)
    thin(ctx, NEON.cyan, 1, 0.6)
    // The wing.
    ctx.beginPath()
    ctx.rect(-40, -17, 6, 34)
    hull(ctx, main, NEON.hull, 1.6)
    lamps(ctx, 31, -37, 8, brake)
  },

  /** The rally hatch: a round body, a scoop, a glass roof, a bar of four lamps, a ring on the door. */
  rally(ctx, main, second, steer, brake) {
    wheels(ctx, -18, 17, 15, 14, 9, steer, main)
    for (const y of [-18, 11]) {
      ctx.beginPath()
      ctx.rect(-28, y, 3, 7)
      thin(ctx, second, 1, 0.6)
    }
    roundRect(ctx, -30, -15, 60, 30, 9)
    hull(ctx, main)
    // The scoop, and a band over the tail.
    ctx.beginPath()
    ctx.rect(12, -6, 12, 12)
    thin(ctx, second, 1.3, 0.85)
    beam(ctx, -25, -11, -25, 11, main, 1.6, 0.9)
    roundRect(ctx, -14, -11, 22, 22, 4)
    glass(ctx, second)
    // The light bar.
    ctx.fillStyle = NEON.white
    for (const y of [-9, -3, 3, 9]) ctx.fillRect(3, y - 1.5, 2.2, 3)
    ctx.beginPath()
    ctx.arc(-4, 0, 5, 0, Math.PI * 2)
    thin(ctx, main, 1.5, 0.95)
    lamps(ctx, 30, -30, 9, brake)
  },

  /** The tanker: a cab and a round-ended tank, banded in light. */
  tanker(ctx, main, second, steer, brake) {
    for (const wx of [-30, -14]) for (const wy of [-19, 19]) wheel(ctx, wx, wy, 16, 10, 0, main)
    for (const wy of [-19, 19]) wheel(ctx, 28, wy, 16, 10, steer, main)
    ctx.fillStyle = '#101728'
    ctx.fillRect(-42, -6, 84, 12)
    roundRect(ctx, -42, -17, 58, 34, 15)
    hull(ctx, second, '#0c1322', 1.8)
    for (const x of [-30, -12, 6]) beam(ctx, x, -15.5, x, 15.5, main, 2.4)
    ctx.beginPath()
    ctx.arc(-21, 0, 4, 0, Math.PI * 2)
    thin(ctx, second, 1.2, 0.8)
    // The cab.
    roundRect(ctx, 18, -16, 24, 32, 5)
    hull(ctx, main)
    ctx.beginPath()
    ctx.rect(32, -12, 5, 24)
    glass(ctx, NEON.cyan)
    lamps(ctx, 42, -42, 12, brake)
  },

  /** The striker, a gun platform: wide arches, the mount in a ring of yellow dashes, ammo boxes aft. */
  striker(ctx, main, second, steer, brake) {
    wheels(ctx, -18, 17, 17, 15, 10, steer, main)
    poly(ctx, [[32, -8], [24, -15], [-28, -15], [-32, -10], [-32, 10], [-28, 15], [24, 15], [32, 8]])
    hull(ctx, main)
    ctx.fillStyle = '#04050a'
    ctx.beginPath()
    ctx.arc(8, 0, 12, 0, Math.PI * 2)
    ctx.fill()
    ctx.setLineDash([4, 4])
    ctx.beginPath()
    ctx.arc(8, 0, 10.5, 0, Math.PI * 2)
    glow(ctx, NEON.yellow, 2.4, 0.8)
    ctx.setLineDash([])
    for (const y of [-13, 5]) {
      ctx.beginPath()
      ctx.rect(-26, y, 12, 8)
      thin(ctx, second, 1.3, 0.85)
    }
    roundRect(ctx, -12, -7, 10, 14, 3)
    glass(ctx, second)
    lamps(ctx, 32, -32, 11, brake)
  },
}

/** A model's neon body, nose along +x, at the size art.ts draws that model at. */
export function drawNeonBody(ctx: CanvasRenderingContext2D, id: string, colours: Colours, steer: number, brake: boolean): void {
  const { main, second } = neonLines(colours)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'butt'
  ;(BODIES[id] ?? BODIES.buggy!)(ctx, main, second, steer, brake)
}

/** A gun on its mount, barrel forward from `x`: emitters, not barrels. */
export function drawNeonGun(ctx: CanvasRenderingContext2D, style: GunStyle, x: number, time: number): void {
  if (style === 'cannon') {
    ctx.beginPath()
    ctx.arc(x + 4, 0, 10, 0, Math.PI * 2)
    hull(ctx, NEON.cyan, '#0d1220', 1.4)
    ctx.beginPath()
    ctx.rect(x + 8, -4, 28, 8)
    hull(ctx, NEON.cyan, '#101728', 1.2)
    beam(ctx, x + 37.5, -6, x + 37.5, 6, NEON.magenta, 2.4, 1.4)
    ctx.fillStyle = NEON.white
    ctx.beginPath()
    ctx.arc(x + 4, 0, 3, 0, Math.PI * 2)
    ctx.fill()
    return
  }
  if (style === 'rapid') {
    ctx.beginPath()
    ctx.rect(x - 2, -7, 16, 14)
    hull(ctx, NEON.cyan, '#0d1220', 1.2)
    const turn = Math.floor(time * 30) % 3
    for (let i = 0; i < 3; i += 1) beam(ctx, x + 12, -4 + i * 4, x + 36, -4 + i * 4, i === turn ? NEON.white : NEON.cyan, 1.6, i === turn ? 1.4 : 0.5)
    return
  }
  ctx.beginPath()
  ctx.rect(x, -5, 12, 10)
  hull(ctx, NEON.cyan, '#0d1220', 1.2)
  beam(ctx, x + 8, 0, x + 30, 0, NEON.cyan, 2.4)
  ctx.fillStyle = NEON.white
  ctx.fillRect(x + 28, -1.5, 3, 3)
}

/** Three emitters fanned out: the spread shot. */
export function drawNeonSpread(ctx: CanvasRenderingContext2D, x: number): void {
  ctx.beginPath()
  ctx.rect(x, -5, 12, 10)
  hull(ctx, NEON.yellow, '#0d1220', 1.2)
  for (const a of [-0.26, 0, 0.26]) beam(ctx, x + 8, 0, x + 8 + Math.cos(a) * 20, Math.sin(a) * 20, NEON.yellow, 2)
}

/** One more emitter aft: the reverse shot. */
export function drawNeonReverse(ctx: CanvasRenderingContext2D, tail: number): void {
  beam(ctx, tail + 12, 0, tail - 6, 0, NEON.yellow, 2.4)
}

/** Nitro, or a zipper's kick: a tongue of plasma out of the tail. */
export function drawNeonNitro(ctx: CanvasRenderingContext2D, tail: number): void {
  const flicker = 0.75 + Math.random() * 0.5
  const g = ctx.createLinearGradient(tail, 0, tail - 46 * flicker, 0)
  g.addColorStop(0, 'rgba(232,251,255,0.95)')
  g.addColorStop(0.3, 'rgba(34,211,238,0.9)')
  g.addColorStop(0.7, 'rgba(255,61,240,0.6)')
  g.addColorStop(1, 'rgba(255,61,240,0)')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.moveTo(tail + 2, -7)
  ctx.lineTo(tail - 50 * flicker, 0)
  ctx.lineTo(tail + 2, 7)
  ctx.closePath()
  ctx.fill()
}

/** A shield: two rings, one dashed and turning. */
export function drawNeonShield(ctx: CanvasRenderingContext2D, half: number, side: number, time: number): void {
  const alpha = ctx.globalAlpha
  ctx.globalAlpha = alpha * (0.6 + 0.3 * Math.sin(time * 18))
  ctx.beginPath()
  ctx.ellipse(0, 0, half + 12, side + 14, 0, 0, Math.PI * 2)
  glow(ctx, NEON.cyan, 2)
  ctx.setLineDash([10, 8])
  ctx.lineDashOffset = -time * 60
  ctx.beginPath()
  ctx.ellipse(0, 0, half + 17, side + 19, 0, 0, Math.PI * 2)
  thin(ctx, NEON.magenta, 1.6, 0.9)
  ctx.setLineDash([])
  ctx.globalAlpha = alpha
}

// -- pickups ----------------------------------------------------------------------------

export const NEON_PICKUP_GLOW: Record<PickupKind, string> = {
  gas: '#ff4a3c',
  repair: '#3dff8a',
  spread: '#ffe93c',
  reverse: '#ffe93c',
  oil: '#c56bff',
  bomb: '#ff8d1f',
  missile: '#ff8d1f',
  nitro: '#22d3ee',
  flame: '#ff5a1f',
  mine: '#ff8d1f',
  emp: '#7ad8ff',
  shield: '#9ff3ff',
  token: '#ffd23c',
}

/** The plate a neon pickup's icon sits on: a hexagon of light, slowly turning, on a pool of its colour. */
export function drawNeonPickupPlate(ctx: CanvasRenderingContext2D, kind: PickupKind, time: number, shrine: boolean): string {
  const pulse = 0.5 + 0.5 * Math.sin(time * 5)
  const colour = shrine ? NEON.magenta : NEON_PICKUP_GLOW[kind]
  const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 36)
  g.addColorStop(0, colour)
  g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.globalAlpha = 0.28 + 0.22 * pulse
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(0, 0, 36, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 1
  hexagon(ctx, 21, Math.PI / 6)
  hull(ctx, colour, 'rgba(5,6,12,0.9)', 2)
  ctx.setLineDash([6, 16])
  ctx.lineDashOffset = -time * 14
  hexagon(ctx, 26, Math.PI / 6)
  thin(ctx, colour, 1.4, 0.55 + 0.3 * pulse)
  ctx.setLineDash([])
  return colour
}

/** A pickup's icon in line art, in its own colour with white for what is hot. */
export function drawNeonPickupIcon(ctx: CanvasRenderingContext2D, kind: PickupKind): void {
  const k = NEON_PICKUP_GLOW[kind]
  const w = NEON.white
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  switch (kind) {
    case 'gas': {
      // A power cell with a charge mark.
      ctx.beginPath()
      ctx.rect(-7, -8, 14, 18)
      glow(ctx, k, 2)
      ctx.beginPath()
      ctx.rect(-3, -12, 6, 4)
      thin(ctx, k, 2, 1)
      poly(ctx, [[1, -5], [-4, 2], [-0.5, 2], [-1, 7], [4, 0], [0.5, 0]])
      ctx.fillStyle = w
      ctx.fill()
      break
    }
    case 'repair': {
      // A cross.
      ctx.beginPath()
      ctx.moveTo(0, -10)
      ctx.lineTo(0, 10)
      ctx.moveTo(-10, 0)
      ctx.lineTo(10, 0)
      glow(ctx, k, 5)
      thin(ctx, w, 1.5, 0.9)
      break
    }
    case 'spread': {
      for (const a of [-0.6, -0.3, 0, 0.3, 0.6]) {
        const tx = Math.cos(a - Math.PI / 2) * 13
        const ty = Math.sin(a - Math.PI / 2) * 13 + 8
        beam(ctx, 0, 8, tx, ty, k, 1.5, 0.7)
        ctx.fillStyle = w
        ctx.beginPath()
        ctx.arc(tx, ty, 1.8, 0, Math.PI * 2)
        ctx.fill()
      }
      break
    }
    case 'reverse': {
      ctx.beginPath()
      ctx.moveTo(-11, 0)
      ctx.lineTo(11, 0)
      ctx.moveTo(-6, -5)
      ctx.lineTo(-11, 0)
      ctx.lineTo(-6, 5)
      ctx.moveTo(6, -5)
      ctx.lineTo(11, 0)
      ctx.lineTo(6, 5)
      glow(ctx, k, 2.4)
      break
    }
    case 'oil': {
      ctx.beginPath()
      ctx.moveTo(0, -12)
      ctx.bezierCurveTo(8, -2, 9, 4, 0, 10)
      ctx.bezierCurveTo(-9, 4, -8, -2, 0, -12)
      ctx.fillStyle = '#0c0714'
      ctx.fill()
      glow(ctx, k, 2)
      ctx.beginPath()
      ctx.arc(-1, 2, 4, 0.4, 1.9)
      thin(ctx, NEON.cyan, 1.4, 0.9)
      break
    }
    case 'bomb': {
      ctx.beginPath()
      ctx.arc(-1, 2, 9, 0, Math.PI * 2)
      ctx.fillStyle = '#0c0a08'
      ctx.fill()
      glow(ctx, k, 2)
      ctx.beginPath()
      ctx.moveTo(-5, 2)
      ctx.lineTo(3, 2)
      ctx.moveTo(-1, -2)
      ctx.lineTo(-1, 6)
      thin(ctx, k, 1.4, 0.7)
      ctx.beginPath()
      ctx.moveTo(5, -5)
      ctx.quadraticCurveTo(8, -12, 12, -10)
      thin(ctx, w, 1.4, 0.9)
      ctx.fillStyle = w
      ctx.beginPath()
      ctx.arc(12, -10, 2.2, 0, Math.PI * 2)
      ctx.fill()
      break
    }
    case 'missile': {
      ctx.save()
      ctx.rotate(-Math.PI / 4)
      poly(ctx, [[14, 0], [8, -3.5], [-10, -3.5], [-10, 3.5], [8, 3.5]])
      ctx.fillStyle = '#0c0a08'
      ctx.fill()
      glow(ctx, k, 1.8)
      ctx.beginPath()
      ctx.moveTo(-8, -3.5)
      ctx.lineTo(-13, -7)
      ctx.moveTo(-8, 3.5)
      ctx.lineTo(-13, 7)
      thin(ctx, k, 1.8, 1)
      ctx.fillStyle = w
      ctx.fillRect(9, -1.2, 3, 2.4)
      ctx.restore()
      break
    }
    case 'nitro': {
      // Two chevrons and a bolt of white.
      for (const y of [4, -4]) {
        ctx.beginPath()
        ctx.moveTo(-9, y + 6)
        ctx.lineTo(0, y - 3)
        ctx.lineTo(9, y + 6)
        glow(ctx, k, 2.4)
      }
      ctx.fillStyle = w
      ctx.beginPath()
      ctx.arc(0, -10, 1.8, 0, Math.PI * 2)
      ctx.fill()
      break
    }
    case 'flame': {
      // An emitter and its tongue of plasma.
      ctx.beginPath()
      ctx.rect(-12, -3, 11, 6)
      thin(ctx, '#8fa3c7', 1.6, 1)
      ctx.beginPath()
      ctx.moveTo(0, -4)
      ctx.quadraticCurveTo(10, -11, 13, 0)
      ctx.quadraticCurveTo(10, 11, 0, 4)
      ctx.closePath()
      glow(ctx, k, 2)
      ctx.beginPath()
      ctx.moveTo(1, -2)
      ctx.quadraticCurveTo(7, -5, 9, 0)
      ctx.quadraticCurveTo(7, 5, 1, 2)
      ctx.closePath()
      thin(ctx, w, 1.3, 0.95)
      break
    }
    case 'mine': {
      drawNeonMine(ctx, true, 0, k)
      break
    }
    case 'emp': {
      for (const r of [6, 11]) {
        ctx.beginPath()
        ctx.arc(0, 0, r, 0, Math.PI * 2)
        if (r === 11) glow(ctx, k, 1.8)
        else thin(ctx, k, 1.4, 0.8)
      }
      poly(ctx, [[-1, -6], [3, -1], [0, -1], [2, 6], [-3, 0], [0, 0]])
      ctx.fillStyle = w
      ctx.fill()
      break
    }
    case 'shield': {
      ctx.beginPath()
      ctx.moveTo(0, -12)
      ctx.lineTo(10, -7)
      ctx.quadraticCurveTo(9, 7, 0, 12)
      ctx.quadraticCurveTo(-9, 7, -10, -7)
      ctx.closePath()
      ctx.fillStyle = '#0b1c26'
      ctx.fill()
      glow(ctx, k, 2)
      ctx.beginPath()
      ctx.moveTo(0, -7)
      ctx.lineTo(0, 7)
      thin(ctx, w, 1.2, 0.7)
      break
    }
    case 'token': {
      // A chip: a hexagon with a diamond struck in it.
      hexagon(ctx, 12, 0)
      ctx.fillStyle = '#1a1304'
      ctx.fill()
      glow(ctx, k, 2.2)
      poly(ctx, [[0, -6], [6, 0], [0, 6], [-6, 0]])
      thin(ctx, w, 1.5, 0.95)
      break
    }
  }
}

/** A mine at the origin, about 22 across: a dark hexagon with spikes, its core blinking in `colour` when armed. */
export function drawNeonMine(ctx: CanvasRenderingContext2D, armed: boolean, time: number, colour: string): void {
  ctx.beginPath()
  for (let i = 0; i < 6; i += 1) {
    const a = (i * Math.PI) / 3 + Math.PI / 6
    ctx.moveTo(Math.cos(a) * 8, Math.sin(a) * 8)
    ctx.lineTo(Math.cos(a) * 13, Math.sin(a) * 13)
  }
  thin(ctx, '#8fa3c7', 1.8, 0.9)
  hexagon(ctx, 10)
  ctx.fillStyle = NEON.hull
  ctx.fill()
  const on = !armed || Math.floor(time * 3) % 2 === 0
  thin(ctx, armed && on ? colour : '#5b6a8f', 1.6, 1)
  if (armed && on) {
    ctx.beginPath()
    ctx.arc(0, 0, 4, 0, Math.PI * 2)
    ctx.fillStyle = colour
    ctx.fill()
    glow(ctx, colour, 1.2, 1.5)
  } else {
    ctx.fillStyle = armed ? '#3a1d10' : '#5b6a8f'
    ctx.beginPath()
    ctx.arc(0, 0, 3, 0, Math.PI * 2)
    ctx.fill()
  }
}

// -- the other things on the ground --------------------------------------------------------

/**
 * A reactor cell seen from above, at the origin, 32 across: what a barrel is
 * here. Dark, ringed in orange, a three-bladed hazard mark on its lid.
 * `wear` is how much it has been shot, 0 to 1; a lit one is about to go.
 */
export function drawNeonBarrel(ctx: CanvasRenderingContext2D, wear: number, lit: boolean, time: number): void {
  const orange = '#ff5a1f'
  const flare = lit ? 0.6 + 0.4 * Math.sin(time * 40) : 0
  const g = ctx.createRadialGradient(0, 0, 6, 0, 0, lit ? 44 : 26)
  g.addColorStop(0, lit ? `rgba(255,140,60,${0.55 + 0.3 * flare})` : 'rgba(255,90,31,0.28)')
  g.addColorStop(1, 'rgba(255,90,31,0)')
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(0, 0, lit ? 44 : 26, 0, Math.PI * 2)
  ctx.fill()
  ctx.beginPath()
  ctx.arc(0, 0, 15, 0, Math.PI * 2)
  hull(ctx, lit && flare > 0.7 ? NEON.white : orange, lit ? '#3a1206' : '#12060a', 2.2)
  ctx.beginPath()
  ctx.arc(0, 0, 10.5, 0, Math.PI * 2)
  thin(ctx, '#ff8d1f', 1.2, 0.6)
  // The hazard mark: three blades round a hub.
  ctx.fillStyle = NEON.yellow
  ctx.globalAlpha = 0.9
  for (let i = 0; i < 3; i += 1) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 3
    ctx.beginPath()
    ctx.moveTo(Math.cos(a - 0.5) * 3.5, Math.sin(a - 0.5) * 3.5)
    ctx.arc(0, 0, 9, a - 0.5, a + 0.5)
    ctx.lineTo(Math.cos(a + 0.5) * 3.5, Math.sin(a + 0.5) * 3.5)
    ctx.closePath()
    ctx.fill()
  }
  ctx.globalAlpha = 1
  ctx.beginPath()
  ctx.arc(0, 0, 2, 0, Math.PI * 2)
  ctx.fill()
  // Breaches, more the more it has taken: light leaking out.
  const holes = Math.min(4, Math.ceil(wear * 4))
  for (let i = 0; i < holes; i += 1) {
    const a = 0.9 + i * 1.7
    beam(ctx, Math.cos(a) * 10, Math.sin(a) * 10, Math.cos(a) * 16, Math.sin(a) * 16, NEON.white, 1.4, 1.5)
  }
}

/** A data cube at the origin, 40 across: what a crate is here. Edged in `carrier` when towed. */
export function drawNeonCrate(ctx: CanvasRenderingContext2D, carrier: string | null): void {
  ctx.beginPath()
  ctx.rect(-19, -19, 38, 38)
  hull(ctx, NEON.cyan, '#08101c', 2)
  ctx.beginPath()
  ctx.rect(-12, -12, 24, 24)
  thin(ctx, NEON.cyan, 1.2, 0.5)
  ctx.beginPath()
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    ctx.moveTo(sx * 19, sy * 19)
    ctx.lineTo(sx * 12, sy * 12)
  }
  thin(ctx, NEON.cyan, 1.2, 0.5)
  ctx.fillStyle = NEON.yellow
  ctx.fillRect(-4, -4, 8, 8)
  if (carrier) {
    ctx.beginPath()
    ctx.rect(-23, -23, 46, 46)
    glow(ctx, carrier, 2.4)
  }
}

/** A flag on its pole, the pole's foot at the origin: a beam of light with a pane of `colour` flying from it. */
export function drawNeonFlag(ctx: CanvasRenderingContext2D, colour: string, time: number, scale: number): void {
  ctx.save()
  ctx.scale(scale, scale)
  // Its light on the deck.
  const g = ctx.createRadialGradient(0, 0, 1, 0, 0, 16)
  g.addColorStop(0, colour)
  g.addColorStop(1, 'rgba(0,0,0,0)')
  ctx.globalAlpha = 0.5
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(0, 0, 16, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = 1
  beam(ctx, 0, 0, 0, -58, NEON.white, 2)
  const wave = (i: number) => Math.sin(time * 6 + i * 0.7) * 3 * (i / 8)
  ctx.beginPath()
  ctx.moveTo(0, -58)
  for (let i = 0; i <= 8; i += 1) ctx.lineTo(i * 4.5, -58 + wave(i))
  for (let i = 8; i >= 0; i -= 1) ctx.lineTo(i * 4.5, -34 + wave(i))
  ctx.closePath()
  ctx.globalAlpha = 0.32
  ctx.fillStyle = colour
  ctx.fill()
  ctx.globalAlpha = 1
  glow(ctx, colour, 2)
  // Scan lines across the pane.
  ctx.beginPath()
  for (const y of [-52, -46, -40]) {
    ctx.moveTo(2, y)
    for (let i = 1; i <= 8; i += 1) ctx.lineTo(i * 4.5 - 1, y + wave(i))
  }
  thin(ctx, colour, 1, 0.7)
  ctx.restore()
}

/** A zipper at the origin, throwing along +x: a dark pad with three chevrons that light in turn, cyan through to magenta. */
export function drawNeonZipper(ctx: CanvasRenderingContext2D, time: number): void {
  ctx.save()
  roundRect(ctx, -36, -32, 72, 64, 9)
  hull(ctx, NEON.cyan, 'rgba(5,6,12,0.9)', 1.6)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const colours = [NEON.cyan, NEON.violet, NEON.magenta]
  for (let i = 0; i < 3; i += 1) {
    const x = -20 + i * 19
    const lit = 0.3 + 0.7 * Math.max(0, Math.sin(time * 9 - i * 1.5))
    ctx.globalAlpha = 0.35 + 0.65 * lit
    ctx.beginPath()
    ctx.moveTo(x - 8, -20)
    ctx.lineTo(x + 8, 0)
    ctx.lineTo(x - 8, 20)
    glow(ctx, lit > 0.85 ? NEON.white : colours[i]!, 5, lit)
  }
  ctx.restore()
}

/** A ramp at the origin, seen from above, rising along +x to its lip: `length` by `width`. */
export function drawNeonRamp(ctx: CanvasRenderingContext2D, length: number, width: number): void {
  const x0 = -length / 2
  const y0 = -width / 2
  ctx.save()
  ctx.fillStyle = 'rgba(0, 0, 0, 0.5)'
  ctx.fillRect(length / 2, y0 + 5, 12, width - 10)
  const slope = ctx.createLinearGradient(x0, 0, length / 2, 0)
  slope.addColorStop(0, '#0a0c16')
  slope.addColorStop(1, '#232a66')
  ctx.fillStyle = slope
  ctx.fillRect(x0, y0, length, width)
  // Treads of light, closer together and brighter toward the top.
  for (let i = 1; i < 6; i += 1) {
    const x = x0 + length * (1 - (1 - i / 6) ** 1.5)
    ctx.beginPath()
    ctx.moveTo(x, y0 + 6)
    ctx.lineTo(x, -y0 - 6)
    thin(ctx, NEON.cyan, 1.5, 0.2 + 0.11 * i)
  }
  // The rails, and the lip.
  beam(ctx, x0, y0 + 2, length / 2, y0 + 2, NEON.violet, 2)
  beam(ctx, x0, -y0 - 2, length / 2, -y0 - 2, NEON.violet, 2)
  beam(ctx, length / 2 - 4, y0, length / 2 - 4, -y0, NEON.magenta, 5, 1.3)
  ctx.fillStyle = NEON.yellow
  for (let y = y0 + 4; y < -y0; y += 16) ctx.fillRect(length / 2 - 6, y, 4, 6)
  // An arrow, for which way is up.
  ctx.beginPath()
  ctx.moveTo(-4, -12)
  ctx.lineTo(10, 0)
  ctx.lineTo(-4, 12)
  thin(ctx, NEON.white, 2.4, 0.7)
  ctx.restore()
}
