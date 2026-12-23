// The built-in art: the seven car models and the pickup icons, drawn with paths so they
// look right at any zoom. Any of it can be replaced in the workshop with a
// sprite of your own (drawn through `@ccllc/studio/render`, which carries no
// React); what is here is what shows when nothing has been.
//
// This is the classic skin. With the neon skin on (skin.ts) each drawing here
// hands over to its counterpart in art-neon.ts, and the side colours below
// become the neon ones: the arrays are the same arrays, refilled, so
// everything that reads them follows.

import { drawSpriteAsset } from '@ccllc/studio/render'
import type { SpriteAsset } from '@ccllc/arcade/sprite'
import { modelOf, type Car, type GunStyle, type PickupKind } from '../sim/index.js'
import {
  NEON_LIVERIES,
  NEON_LIVERY_DARK,
  drawNeonBarrel,
  drawNeonBody,
  drawNeonCrate,
  drawNeonFlag,
  drawNeonGun,
  drawNeonMine,
  drawNeonNitro,
  drawNeonPickupIcon,
  drawNeonPickupPlate,
  drawNeonRamp,
  drawNeonReverse,
  drawNeonShield,
  drawNeonSpread,
  drawNeonZipper,
  neonLines,
  neonUnderglow,
} from './art-neon.js'
import { neon, onSkin } from './skin.js'

/**
 * A colour for each side: red and blue first (the two players, and the two
 * teams of a team mode), then one for each further car in a free-for-all.
 */
const CLASSIC_LIVERIES = ['#e0453a', '#3a8ee0', '#45b24c', '#e8c23a', '#a35ee0', '#e8730f'] as const
const CLASSIC_LIVERY_DARK = ['#8e221b', '#1d4f86', '#1f6526', '#8c7114', '#5a2a8c', '#8a400a'] as const
/** The side colours of the skin that is on: refilled, in place, when the skin changes. */
export const LIVERIES: string[] = [...(neon() ? NEON_LIVERIES : CLASSIC_LIVERIES)]
export const LIVERY_DARK: string[] = [...(neon() ? NEON_LIVERY_DARK : CLASSIC_LIVERY_DARK)]
onSkin((skin) => {
  LIVERIES.splice(0, LIVERIES.length, ...(skin === 'neon' ? NEON_LIVERIES : CLASSIC_LIVERIES))
  LIVERY_DARK.splice(0, LIVERY_DARK.length, ...(skin === 'neon' ? NEON_LIVERY_DARK : CLASSIC_LIVERY_DARK))
})
/** What each colour is called, for the results and the score line. */
export const LIVERY_NAMES = ['Red', 'Blue', 'Green', 'Yellow', 'Purple', 'Orange'] as const

/** A body's two colours: the panels, and the stripes, wings and trim. */
export interface Colours {
  livery: string
  dark: string
}

/**
 * The paint jobs a driver can pick in the garage, by the index the match
 * carries (sim/cars.ts, PAINT_COUNT). The first is no paint at all: the car
 * wears its side's colour. Any other keeps its side's colour as a glow
 * underneath, so a painted car still shows whose it is.
 */
export const PAINTS: readonly { name: string; colours: Colours | null }[] = [
  { name: 'Team colours', colours: null },
  { name: 'Gunmetal', colours: { livery: '#5b646d', dark: '#e0b43a' } },
  { name: 'Arctic', colours: { livery: '#e6edf2', dark: '#3f86c4' } },
  { name: 'Midnight', colours: { livery: '#20232e', dark: '#c9a23a' } },
  { name: 'Toxic', colours: { livery: '#a6e03a', dark: '#1e2b14' } },
  { name: 'Desert', colours: { livery: '#c2a66c', dark: '#5f5a33' } },
  { name: 'Flamingo', colours: { livery: '#ef5fa7', dark: '#4b1c5c' } },
  { name: 'Lagoon', colours: { livery: '#2aa89c', dark: '#f08a3c' } },
  { name: 'Rust', colours: { livery: '#a8552d', dark: '#3b2a22' } },
]

/** The colours a car is drawn in: its paint job's, or its side's. */
export function coloursOf(seat: number, paint = 0): Colours {
  const scheme = PAINTS[paint]?.colours
  if (scheme) return scheme
  return { livery: LIVERIES[seat % LIVERIES.length]!, dark: LIVERY_DARK[seat % LIVERIES.length]! }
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

export interface CarLook {
  seat: number
  /** Which of CAR_MODELS: its body, its size and its gun. The Buggy when left out. */
  model?: number
  /** Which of PAINTS: its side's colour when 0 or left out. */
  paint?: number
  steer: number
  mod: Car['mod']
  nitro: boolean
  shield: boolean
  brake: boolean
  sprite: SpriteAsset | null
  time: number
}

/**
 * One car at the origin, nose along +x, as long and wide as its model (the
 * Buggy is 68 by 36). Sprites face east too: the workshop says so, and draws
 * its preview the same way; a painted car is stretched to the model's length.
 */
export function drawCar(ctx: CanvasRenderingContext2D, look: CarLook): void {
  const model = modelOf(look.model ?? 0)
  const half = model.length / 2
  const side = model.width / 2
  // A painted car glows its side's colour underneath, so it still reads as red or blue.
  if (look.paint && PAINTS[look.paint]?.colours) {
    const colour = LIVERIES[look.seat % LIVERIES.length]!
    ctx.save()
    ctx.scale(1, (side + 12) / (half + 12))
    const glow = ctx.createRadialGradient(0, 0, half * 0.6, 0, 0, half + 16)
    glow.addColorStop(0, colour)
    glow.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.globalAlpha = 0.85
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(0, 0, half + 16, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
    // And a ring round it, crisp enough to read at a distance.
    ctx.strokeStyle = colour
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.ellipse(0, 0, half + 7, side + 7, 0, 0, Math.PI * 2)
    ctx.stroke()
  }
  if (neon()) {
    drawNeonCar(ctx, look, half, side)
    return
  }
  // Shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.35)'
  roundRect(ctx, -half + 2, -side + 3, model.length + 2, model.width + 2, 9)
  ctx.fill()

  if (look.nitro) {
    const flicker = 0.75 + Math.random() * 0.5
    const g = ctx.createLinearGradient(-half, 0, -half - 40 * flicker, 0)
    g.addColorStop(0, 'rgba(120,200,255,0.95)')
    g.addColorStop(0.5, 'rgba(255,160,40,0.8)')
    g.addColorStop(1, 'rgba(255,80,0,0)')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.moveTo(-half + 2, -8)
    ctx.lineTo(-half - 44 * flicker, 0)
    ctx.lineTo(-half + 2, 8)
    ctx.closePath()
    ctx.fill()
  }

  const drawn = look.sprite ? drawSpriteAsset(ctx, look.sprite, CAR_EXTENT * (model.length / CAR_SPEC_LENGTH)) : false
  if (!drawn) drawModel(ctx, look.model ?? 0, coloursOf(look.seat, look.paint), look.steer, look.brake)

  // The gun on the bonnet: its own, or three barrels for spread, one aft for reverse.
  const mount = half - 24
  if (look.mod === 'spread') {
    ctx.fillStyle = '#2b2b2b'
    ctx.fillRect(mount, -5, 12, 10)
    ctx.fillStyle = '#9aa3ab'
    for (const a of [-0.26, 0, 0.26]) {
      ctx.save()
      ctx.translate(mount + 8, 0)
      ctx.rotate(a)
      ctx.fillRect(0, -1.5, 20, 3)
      ctx.restore()
    }
  } else {
    drawGun(ctx, model.gun, mount, look.time)
  }
  if (look.mod === 'reverse') {
    ctx.fillStyle = '#9aa3ab'
    ctx.fillRect(-half - 6, -2, 18, 4)
  }

  if (look.shield) {
    ctx.strokeStyle = `rgba(140,220,255,${0.5 + 0.3 * Math.sin(look.time * 18)})`
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.ellipse(0, 0, half + 12, side + 14, 0, 0, Math.PI * 2)
    ctx.stroke()
  }
}

/** The rest of a car in the neon skin: its light on the deck, its plasma, its body, its emitters, its shield. */
function drawNeonCar(ctx: CanvasRenderingContext2D, look: CarLook, half: number, side: number): void {
  const model = modelOf(look.model ?? 0)
  const colours = coloursOf(look.seat, look.paint)
  neonUnderglow(ctx, half, side, neonLines(colours).main)
  if (look.nitro) drawNeonNitro(ctx, -half)
  const drawn = look.sprite ? drawSpriteAsset(ctx, look.sprite, CAR_EXTENT * (model.length / CAR_SPEC_LENGTH)) : false
  if (!drawn) drawModel(ctx, look.model ?? 0, colours, look.steer, look.brake)
  const mount = half - 24
  if (look.mod === 'spread') drawNeonSpread(ctx, mount)
  else drawNeonGun(ctx, model.gun, mount, look.time)
  if (look.mod === 'reverse') drawNeonReverse(ctx, -half)
  if (look.shield) drawNeonShield(ctx, half, side, look.time)
}

/** A gun on its mount, barrel forward from `x`. */
function drawGun(ctx: CanvasRenderingContext2D, style: GunStyle, x: number, time: number): void {
  if (style === 'cannon') {
    // A turret and a fat barrel with a muzzle brake.
    ctx.fillStyle = '#26292d'
    ctx.beginPath()
    ctx.arc(x + 4, 0, 10, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#6f7880'
    ctx.fillRect(x + 8, -4, 28, 8)
    ctx.fillStyle = '#4a5157'
    ctx.fillRect(x + 32, -6, 7, 12)
    ctx.fillStyle = '#9aa3ab'
    ctx.beginPath()
    ctx.arc(x + 4, 0, 4, 0, Math.PI * 2)
    ctx.fill()
    return
  }
  if (style === 'rapid') {
    // A rotary: three barrels in a cluster, the middle one flickering round.
    ctx.fillStyle = '#2b2b2b'
    ctx.fillRect(x - 2, -7, 16, 14)
    ctx.fillStyle = '#9aa3ab'
    const turn = Math.floor(time * 30) % 3
    for (let i = 0; i < 3; i += 1) {
      ctx.fillStyle = i === turn ? '#c6ccd2' : '#8a939b'
      ctx.fillRect(x + 12, -5 + i * 4, 24, 2.4)
    }
    ctx.fillStyle = '#3a3f44'
    ctx.fillRect(x + 22, -6, 3, 12)
    return
  }
  ctx.fillStyle = '#2b2b2b'
  ctx.fillRect(x, -5, 12, 10)
  ctx.fillStyle = '#9aa3ab'
  ctx.fillRect(x + 8, -2, 22, 4)
}

/** How long a car sprite is drawn, nose to tail, in world pixels, on a Buggy. */
export const CAR_EXTENT = 72
const CAR_SPEC_LENGTH = 68

/** A model's built-in body, nose along +x, in these colours, without its gun. */
export function drawModel(ctx: CanvasRenderingContext2D, model: number, colours: Colours, steer = 0, brake = false): void {
  const spec = modelOf(model)
  const id = spec.id
  // Each body is drawn at a size of its own; fit it to the model's.
  const drawn = DRAWN_AT[id]
  ctx.save()
  if (drawn) ctx.scale(spec.length / drawn[0], spec.width / drawn[1])
  drawBody(ctx, id, colours, steer, brake)
  ctx.restore()
}

/** Length and width each body below is drawn at, where that is not its model's. */
const DRAWN_AT: Record<string, [number, number]> = { interceptor: [76, 36], tanker: [84, 40] }

function drawBody(ctx: CanvasRenderingContext2D, id: string, colours: Colours, steer: number, brake: boolean): void {
  if (neon()) return drawNeonBody(ctx, id, colours, steer, brake)
  if (id === 'hornet') drawHornet(ctx, colours, steer, brake)
  else if (id === 'brute') drawBrute(ctx, colours, steer, brake)
  else if (id === 'interceptor') drawInterceptor(ctx, colours, steer, brake)
  else if (id === 'rally') drawRally(ctx, colours, steer, brake)
  else if (id === 'tanker') drawTanker(ctx, colours, steer, brake)
  else if (id === 'striker') drawStriker(ctx, colours, steer, brake)
  else buggyBody(ctx, colours, steer, brake)
}

/** Four wheels: the back pair fixed, the front pair turned with the steering. */
function wheels(ctx: CanvasRenderingContext2D, rearX: number, frontX: number, y: number, long: number, wide: number, steer: number): void {
  ctx.fillStyle = '#151515'
  for (const wy of [-y, y]) ctx.fillRect(rearX - long / 2, wy - wide / 2, long, wide)
  for (const wy of [-y, y]) {
    ctx.save()
    ctx.translate(frontX, wy)
    ctx.rotate(steer)
    ctx.fillRect(-long / 2, -wide / 2, long, wide)
    ctx.restore()
  }
}

function lights(ctx: CanvasRenderingContext2D, nose: number, tail: number, y: number, brake: boolean): void {
  ctx.fillStyle = '#fff6c2'
  ctx.fillRect(nose - 3, -y - 3, 3, 6)
  ctx.fillRect(nose - 3, y - 3, 3, 6)
  ctx.fillStyle = brake ? '#ff2a2a' : '#7a1010'
  ctx.fillRect(tail, -y - 3, 3, 6)
  ctx.fillRect(tail, y - 3, 3, 6)
}

/** The built-in buggy, nose along +x: what a car with no art of its own looks like. */
export function drawBuggy(ctx: CanvasRenderingContext2D, seat: number, steer = 0, brake = false): void {
  if (neon()) return drawNeonBody(ctx, 'buggy', coloursOf(seat), steer, brake)
  buggyBody(ctx, coloursOf(seat), steer, brake)
}

function buggyBody(ctx: CanvasRenderingContext2D, colours: Colours, steer: number, brake: boolean): void {
  const { livery, dark } = colours
  wheels(ctx, -17, 17, 18, 16, 10, steer)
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
  lights(ctx, 32, -32, 9, brake)
}

/** A kart: open wheels outside a slim tub, a driver's helmet and a little wing. */
function drawHornet(ctx: CanvasRenderingContext2D, colours: Colours, steer: number, brake: boolean): void {
  const { livery, dark } = colours
  wheels(ctx, -15, 15, 13, 13, 7, steer)
  // Axle bars to the wheels.
  ctx.fillStyle = '#3b3f44'
  ctx.fillRect(-16, -12, 3, 24)
  ctx.fillRect(14, -12, 3, 24)
  // The tub, pointed at the nose.
  ctx.fillStyle = livery
  ctx.beginPath()
  ctx.moveTo(27, 0)
  ctx.lineTo(16, -8)
  ctx.lineTo(-22, -9)
  ctx.lineTo(-25, -6)
  ctx.lineTo(-25, 6)
  ctx.lineTo(-22, 9)
  ctx.lineTo(16, 8)
  ctx.closePath()
  ctx.fill()
  // Stripe and wing.
  ctx.fillStyle = dark
  ctx.fillRect(-24, -2, 48, 4)
  ctx.fillRect(-27, -13, 5, 26)
  // The driver.
  ctx.fillStyle = '#f3f3f3'
  ctx.beginPath()
  ctx.arc(-6, 0, 5.5, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = '#1b2633'
  ctx.fillRect(-3, -3, 3, 6)
  lights(ctx, 26, -25, 4, brake)
}

/** An armoured truck: six fat wheels, plated sides, a bull bar and rivets. */
function drawBrute(ctx: CanvasRenderingContext2D, colours: Colours, steer: number, brake: boolean): void {
  const { livery, dark } = colours
  ctx.fillStyle = '#151515'
  for (const wx of [-28, -10]) for (const wy of [-22, 22]) ctx.fillRect(wx - 9, wy - 6, 18, 12)
  for (const wy of [-22, 22]) {
    ctx.save()
    ctx.translate(24, wy)
    ctx.rotate(steer)
    ctx.fillRect(-9, -6, 18, 12)
    ctx.restore()
  }
  // Hull, plates and the bar.
  ctx.fillStyle = dark
  roundRect(ctx, -41, -20, 82, 40, 5)
  ctx.fill()
  ctx.fillStyle = livery
  roundRect(ctx, -38, -17, 66, 34, 4)
  ctx.fill()
  ctx.fillStyle = '#5c6268'
  ctx.fillRect(36, -19, 5, 38)
  for (const y of [-12, -4, 4, 12]) ctx.fillRect(41, y - 1.5, 3, 3)
  // Armour plates down the sides, riveted.
  ctx.fillStyle = 'rgba(0,0,0,0.22)'
  for (const x of [-34, -18, -2, 14]) {
    ctx.fillRect(x, -17, 13, 6)
    ctx.fillRect(x, 11, 13, 6)
  }
  ctx.fillStyle = '#c9ced3'
  for (const x of [-30, -14, 2, 18]) for (const y of [-14, 14]) ctx.fillRect(x, y - 1, 2, 2)
  // Cab slit.
  ctx.fillStyle = '#1b2633'
  ctx.fillRect(20, -11, 6, 22)
  lights(ctx, 36, -41, 14, brake)
}

/** A long wedge: a sharp nose, a bubble canopy, twin stripes and a high wing. */
function drawInterceptor(ctx: CanvasRenderingContext2D, colours: Colours, steer: number, brake: boolean): void {
  const { livery, dark } = colours
  wheels(ctx, -22, 20, 17, 17, 9, steer)
  ctx.fillStyle = livery
  ctx.beginPath()
  ctx.moveTo(38, 0)
  ctx.lineTo(30, -9)
  ctx.lineTo(4, -15)
  ctx.lineTo(-34, -15)
  ctx.lineTo(-37, -11)
  ctx.lineTo(-37, 11)
  ctx.lineTo(-34, 15)
  ctx.lineTo(4, 15)
  ctx.lineTo(30, 9)
  ctx.closePath()
  ctx.fill()
  // Twin stripes nose to tail.
  ctx.fillStyle = '#f1f1f1'
  ctx.fillRect(-36, -5, 70, 3)
  ctx.fillRect(-36, 2, 70, 3)
  // Canopy.
  ctx.fillStyle = '#1b2633'
  ctx.beginPath()
  ctx.ellipse(-4, 0, 13, 8, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = 'rgba(160,210,255,0.35)'
  ctx.beginPath()
  ctx.ellipse(-1, -2, 7, 3, 0, 0, Math.PI * 2)
  ctx.fill()
  // The wing.
  ctx.fillStyle = dark
  ctx.fillRect(-40, -17, 6, 34)
  lights(ctx, 31, -37, 8, brake)
}

/** A rally hatch: a roof light bar, a door roundel and mud flaps. */
function drawRally(ctx: CanvasRenderingContext2D, colours: Colours, steer: number, brake: boolean): void {
  const { livery, dark } = colours
  wheels(ctx, -18, 17, 15, 14, 9, steer)
  // Mud flaps.
  ctx.fillStyle = '#2a2a2a'
  ctx.fillRect(-28, -18, 3, 7)
  ctx.fillRect(-28, 11, 3, 7)
  ctx.fillStyle = livery
  roundRect(ctx, -30, -15, 60, 30, 9)
  ctx.fill()
  // Bonnet scoop and a stripe over the roof.
  ctx.fillStyle = dark
  ctx.fillRect(12, -6, 12, 12)
  ctx.fillRect(-30, -15, 6, 30)
  // Roof.
  ctx.fillStyle = '#e9ecef'
  roundRect(ctx, -14, -11, 22, 22, 4)
  ctx.fill()
  ctx.fillStyle = '#1b2633'
  ctx.fillRect(6, -10, 4, 20)
  // The light bar.
  ctx.fillStyle = '#2b2b2b'
  ctx.fillRect(2, -12, 3, 24)
  ctx.fillStyle = '#fff6c2'
  for (const y of [-9, -3, 3, 9]) ctx.fillRect(3, y - 1.5, 2, 3)
  // Roundel.
  ctx.fillStyle = '#f7f7f7'
  ctx.beginPath()
  ctx.arc(-4, 0, 5, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = dark
  ctx.fillRect(-5, -3, 2, 6)
  lights(ctx, 30, -30, 9, brake)
}

/** A cab and a big round-ended fuel tank, banded in the livery. */
function drawTanker(ctx: CanvasRenderingContext2D, colours: Colours, steer: number, brake: boolean): void {
  const { livery, dark } = colours
  ctx.fillStyle = '#151515'
  for (const wx of [-30, -14]) for (const wy of [-19, 19]) ctx.fillRect(wx - 8, wy - 5, 16, 10)
  for (const wy of [-19, 19]) {
    ctx.save()
    ctx.translate(28, wy)
    ctx.rotate(steer)
    ctx.fillRect(-8, -5, 16, 10)
    ctx.restore()
  }
  // Chassis rail.
  ctx.fillStyle = '#34383c'
  ctx.fillRect(-42, -6, 84, 12)
  // The tank: brushed steel, livery bands.
  const g = ctx.createLinearGradient(0, -17, 0, 17)
  g.addColorStop(0, '#d9dee2')
  g.addColorStop(0.5, '#a9b1b8')
  g.addColorStop(1, '#7e868d')
  ctx.fillStyle = g
  roundRect(ctx, -42, -17, 58, 34, 15)
  ctx.fill()
  ctx.fillStyle = livery
  for (const x of [-32, -14, 4]) ctx.fillRect(x, -17, 5, 34)
  ctx.fillStyle = '#5c6268'
  ctx.beginPath()
  ctx.arc(-13, 0, 4, 0, Math.PI * 2)
  ctx.fill()
  // The cab.
  ctx.fillStyle = livery
  roundRect(ctx, 18, -16, 24, 32, 5)
  ctx.fill()
  ctx.fillStyle = dark
  ctx.fillRect(18, -16, 4, 32)
  ctx.fillStyle = '#1b2633'
  ctx.fillRect(32, -12, 5, 24)
  lights(ctx, 42, -42, 12, brake)
}

/** A squat gun platform: wide arches, a big mount ringed in hazard stripes. */
function drawStriker(ctx: CanvasRenderingContext2D, colours: Colours, steer: number, brake: boolean): void {
  const { livery, dark } = colours
  wheels(ctx, -18, 17, 17, 15, 10, steer)
  ctx.fillStyle = livery
  ctx.beginPath()
  ctx.moveTo(32, -8)
  ctx.lineTo(24, -15)
  ctx.lineTo(-28, -15)
  ctx.lineTo(-32, -10)
  ctx.lineTo(-32, 10)
  ctx.lineTo(-28, 15)
  ctx.lineTo(24, 15)
  ctx.lineTo(32, 8)
  ctx.closePath()
  ctx.fill()
  // Hazard ring round the mount.
  ctx.fillStyle = '#1e1e1e'
  ctx.beginPath()
  ctx.arc(8, 0, 12, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = '#f2c230'
  ctx.lineWidth = 3
  ctx.setLineDash([4, 4])
  ctx.beginPath()
  ctx.arc(8, 0, 10.5, 0, Math.PI * 2)
  ctx.stroke()
  ctx.setLineDash([])
  // Ammo boxes and a little cockpit at the back.
  ctx.fillStyle = dark
  ctx.fillRect(-26, -13, 12, 8)
  ctx.fillRect(-26, 5, 12, 8)
  ctx.fillStyle = '#1b2633'
  roundRect(ctx, -12, -7, 10, 14, 3)
  ctx.fill()
  lights(ctx, 32, -32, 11, brake)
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
  if (neon()) {
    drawNeonPickupPlate(ctx, kind, time, shrine)
    if (!(sprite && drawSpriteAsset(ctx, sprite, 28))) drawNeonPickupIcon(ctx, kind)
    return
  }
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
  if (neon()) return drawNeonPickupIcon(ctx, kind)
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
  if (neon()) return drawNeonMine(ctx, armed, time, owner >= 0 ? LIVERIES[owner % LIVERIES.length]! : '#ff8d1f')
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

/**
 * An oil drum seen from above, at the origin, 32 across: red, ribbed, a
 * hazard flame on the lid. `wear` is how much it has been shot, 0 to 1;
 * a lit one has flames licking up out of the bung.
 */
export function drawBarrel(ctx: CanvasRenderingContext2D, wear: number, lit: boolean, time: number): void {
  if (neon()) return drawNeonBarrel(ctx, wear, lit, time)
  // Shadow, then the drum.
  ctx.fillStyle = 'rgba(0,0,0,0.35)'
  ctx.beginPath()
  ctx.arc(3, 4, 17, 0, Math.PI * 2)
  ctx.fill()
  if (lit) {
    const glow = ctx.createRadialGradient(0, 0, 8, 0, 0, 40)
    glow.addColorStop(0, `rgba(255,150,40,${0.55 + 0.25 * Math.sin(time * 40)})`)
    glow.addColorStop(1, 'rgba(255,80,0,0)')
    ctx.fillStyle = glow
    ctx.beginPath()
    ctx.arc(0, 0, 40, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.fillStyle = '#7a1c12'
  ctx.beginPath()
  ctx.arc(0, 0, 16, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillStyle = lit && Math.sin(time * 30) > 0 ? '#f0642e' : '#c8321f'
  ctx.beginPath()
  ctx.arc(0, 0, 14, 0, Math.PI * 2)
  ctx.fill()
  // The ribs of the lid.
  ctx.strokeStyle = 'rgba(0,0,0,0.3)'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.arc(0, 0, 11, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(0, 0, 6.5, 0, Math.PI * 2)
  ctx.stroke()
  // The hazard mark: a yellow diamond with a flame in it.
  ctx.fillStyle = '#f2c230'
  ctx.beginPath()
  ctx.moveTo(0, -7)
  ctx.lineTo(7, 0)
  ctx.lineTo(0, 7)
  ctx.lineTo(-7, 0)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#1e1e1e'
  ctx.beginPath()
  ctx.moveTo(0, -4)
  ctx.quadraticCurveTo(3.5, 0, 2, 3.5)
  ctx.lineTo(-2, 3.5)
  ctx.quadraticCurveTo(-3.5, 0, 0, -4)
  ctx.fill()
  // The bung.
  ctx.fillStyle = '#4a4f55'
  ctx.beginPath()
  ctx.arc(8, -8, 2.5, 0, Math.PI * 2)
  ctx.fill()
  // Bullet holes, more the more it has taken.
  const holes = Math.min(4, Math.ceil(wear * 4))
  ctx.fillStyle = '#1a0a06'
  for (let i = 0; i < holes; i += 1) {
    const a = 0.9 + i * 1.7
    ctx.beginPath()
    ctx.arc(Math.cos(a) * 12, Math.sin(a) * 12, 1.8, 0, Math.PI * 2)
    ctx.fill()
  }
  if (lit) {
    // Flames out of the bung, flickering.
    for (let i = 0; i < 3; i += 1) {
      const f = 0.6 + 0.4 * Math.sin(time * 37 + i * 2.1)
      ctx.fillStyle = i === 0 ? '#ffd54a' : i === 1 ? '#ff8a2a' : 'rgba(255,60,20,0.8)'
      ctx.beginPath()
      ctx.ellipse(8 + (i - 1) * 3, -8 - 6 * f, 3 + i, 6 * f + 2, 0.3 * (i - 1), 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

/** A wooden crate at the origin, 40 across, edged in its carrier's colour when towed. */
export function drawCrate(ctx: CanvasRenderingContext2D, carrier: number): void {
  if (neon()) return drawNeonCrate(ctx, carrier >= 0 ? LIVERIES[carrier % LIVERIES.length]! : null)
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
  if (neon()) return drawNeonFlag(ctx, LIVERIES[seat % LIVERIES.length]!, time, scale)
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
  const colour = owner >= 0 ? LIVERIES[owner % LIVERIES.length]! : neon() ? '#7f8fb0' : '#9c968c'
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

// -- zippers, ramps and gates ------------------------------------------------------------

/** A zipper at the origin, throwing along +x: a dark pad with three chevrons that light in turn. */
export function drawZipper(ctx: CanvasRenderingContext2D, time: number): void {
  if (neon()) return drawNeonZipper(ctx, time)
  ctx.save()
  ctx.fillStyle = 'rgba(20, 17, 12, 0.85)'
  roundRect(ctx, -36, -32, 72, 64, 9)
  ctx.fill()
  ctx.strokeStyle = 'rgba(255, 210, 60, 0.75)'
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.lineWidth = 8
  for (let i = 0; i < 3; i += 1) {
    const x = -20 + i * 19
    const lit = 0.4 + 0.6 * Math.max(0, Math.sin(time * 9 - i * 1.5))
    ctx.strokeStyle = `rgba(255, ${Math.round(170 + 70 * lit)}, ${Math.round(40 + 90 * lit)}, ${0.55 + 0.45 * lit})`
    ctx.beginPath()
    ctx.moveTo(x - 8, -20)
    ctx.lineTo(x + 8, 0)
    ctx.lineTo(x - 8, 20)
    ctx.stroke()
  }
  ctx.restore()
}

/** A ramp at the origin, seen from above, rising along +x to its lip: `length` by `width`. */
export function drawRamp(ctx: CanvasRenderingContext2D, length: number, width: number): void {
  if (neon()) return drawNeonRamp(ctx, length, width)
  const x0 = -length / 2
  const y0 = -width / 2
  ctx.save()
  // What it throws past the lip: the drop.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.4)'
  ctx.fillRect(length / 2, y0 + 5, 12, width - 10)
  const slope = ctx.createLinearGradient(x0, 0, length / 2, 0)
  slope.addColorStop(0, '#4a443d')
  slope.addColorStop(1, '#cdbf9f')
  ctx.fillStyle = slope
  ctx.fillRect(x0, y0, length, width)
  // Tread, closer together toward the top.
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.28)'
  ctx.lineWidth = 2
  for (let i = 1; i < 6; i += 1) {
    const x = x0 + length * (1 - (1 - i / 6) ** 1.5)
    ctx.beginPath()
    ctx.moveTo(x, y0 + 6)
    ctx.lineTo(x, -y0 - 6)
    ctx.stroke()
  }
  // The rails, and a hazard stripe along the lip.
  ctx.fillStyle = '#2c2823'
  ctx.fillRect(x0, y0, length, 5)
  ctx.fillRect(x0, -y0 - 5, length, 5)
  const lip = length / 2 - 8
  ctx.fillStyle = '#f2c230'
  ctx.fillRect(lip, y0, 8, width)
  ctx.fillStyle = '#1b1814'
  for (let y = y0; y < -y0; y += 16) ctx.fillRect(lip, y, 8, 8)
  // An arrow, for which way is up.
  ctx.fillStyle = 'rgba(255, 255, 255, 0.5)'
  ctx.beginPath()
  ctx.moveTo(-4, -12)
  ctx.lineTo(10, 0)
  ctx.lineTo(-4, 12)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

/**
 * A gate of a time trial at the origin, `radius` across: the next one to
 * drive through bright and turning, the ones after it faint, the ones done
 * fainter still. The last is the finish, in black and white.
 */
export function drawGate(ctx: CanvasRenderingContext2D, label: string, status: 'next' | 'later' | 'done', last: boolean, radius: number, time: number): void {
  ctx.save()
  const colour = status === 'done' ? '#7cf09a' : last ? '#ffffff' : '#3cd8c8'
  ctx.globalAlpha = status === 'next' ? 0.14 : 0.05
  ctx.fillStyle = colour
  ctx.beginPath()
  ctx.arc(0, 0, radius, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalAlpha = status === 'next' ? 0.95 : status === 'later' ? 0.4 : 0.22
  ctx.lineWidth = status === 'next' ? 7 : 4
  if (last && status !== 'done') {
    // Chequers: the ring in alternating black and white.
    const parts = 24
    for (let i = 0; i < parts; i += 1) {
      ctx.strokeStyle = i % 2 === 0 ? '#ffffff' : '#111111'
      ctx.beginPath()
      ctx.arc(0, 0, radius - 4, (i / parts) * Math.PI * 2 + time * 0.4, ((i + 1) / parts) * Math.PI * 2 + time * 0.4)
      ctx.stroke()
    }
  } else {
    ctx.strokeStyle = colour
    ctx.setLineDash([22, 14])
    ctx.lineDashOffset = status === 'next' ? -time * 40 : 0
    ctx.beginPath()
    ctx.arc(0, 0, radius - 4, 0, Math.PI * 2)
    ctx.stroke()
    ctx.setLineDash([])
  }
  if (status !== 'done') {
    ctx.font = `800 ${status === 'next' ? 40 : 28}px Bahnschrift, "Arial Narrow", sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineWidth = 5
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)'
    ctx.strokeText(label, 0, 2)
    ctx.fillStyle = colour
    ctx.fillText(label, 0, 2)
  }
  ctx.restore()
}
