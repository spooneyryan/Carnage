// THE 3D VIEW: the same match, seen from a car.
//
// This draws exactly what the top-down renderer draws, from the same state,
// with three.js: the arena stood up into rock and concrete (ground.ts), the
// seven cars as models (cars.ts), and a camera riding behind or inside each
// view's car (rig.ts), or one standing where the rules put it (../camera.ts). Like the canvas renderer it reads the simulation and
// writes nothing back, so a player can change views in the middle of a match,
// and two players online can each be in a different one.
//
// One WebGL canvas sits under the game's own canvas, which stays on top for
// everything flat: the minimap, the arrows, the names. `render` hands back a
// projector per view so those can be put where the 3D picture has things.
//
// Coordinates are the simulation's pixels: its x is x, its y is z, and y is up.
//
// The neon skin (skin.ts) is the same scene at night: a ground that is dark
// with its lines alight, rock and concrete lit from inside, and everything
// small repainted. `render` sees the skin change and dresses the scene again.

import * as THREE from 'three'
import { burstFrame } from '@ccllc/arcade/burst'
import type { SpriteAsset } from '@ccllc/arcade/sprite'
import { BASE_RADIUS, GATE_RADIUS, GROUND, PAD_RADIUS, RAMP_LENGTH, RAMP_WIDTH, TILE, TPS, gapX, gapY, modelOf, teamOf, type ArenaWorld, type Car, type PickupKind, type State } from '../../sim/index.js'
import { LIVERIES, PAINTS, coloursOf, drawBase, drawGate, drawPad, drawPickup, drawZipper } from '../art.js'
import type { Effects } from '../effects.js'
import type { View } from '../renderer.js'
import {
  createFollowCamera,
  createGroundPicture,
  createPool,
  createStage3d,
  gritTexture,
  meshFromData,
  rgb,
  seededStream,
  type FollowCamera,
  type GroundPicture,
} from '@ccllc/arcade/view3d'
import { buildCar, setGun, type CarRig } from './cars.js'
import { PIT_DEPTH, PIT_KIND, RAMP_RISE, buildHeights, buildWalls, heightOn, rampRise, wallsOrigin } from './ground.js'
import { CHASE_DISTANCE, type Pose } from './rig.js'
import { NEON, neon, skinId, skinVersion } from '../skin.js'
import { NEON_LOOKS } from '../terrain-neon.js'
import { TRAIL_LIFE } from '../effects.js'
import { fixedShot, type FixedCamera } from '../camera.js'

export type View3d = 'chase' | 'cockpit' | 'fixed'

export interface Frame3d {
  state: State
  views: readonly View[]
  dt: number
  time: number
  view: View3d
  /** Where the fixed camera stands (camera.ts): what the 'fixed' view is seen from. */
  fixed: FixedCamera
  /** The Display zoom: nearer is bigger. */
  zoom: number
  shadows: boolean
  /** Where a car is drawn this frame, part-way between two ticks. */
  poseAt(seat: number): Pose
  /** How far a bullet is through its tick. */
  alpha: number
  effects: Effects
  pulses: readonly { x: number; y: number; r: number; age: number }[]
  /** A view's own zoom from the keys and the wheel, as a factor. */
  lookOf(seat: number): number
  /** Art the workshop (or the other machine) has for a car, or null for its model. */
  spriteFor(car: Car): SpriteAsset | null
  pickupArt(kind: PickupKind): SpriteAsset | undefined
}

/** A view's camera, for putting flat things over the 3D picture. */
export interface Projector {
  view: View
  /** Where a point `h` above the ground at (x, y) lands in the view, and whether it is in front of the camera. */
  toScreen(x: number, y: number, h: number): { x: number; y: number; ahead: boolean }
  /** Where the camera is on the ground, and which way it faces. */
  x: number
  y: number
  yaw: number
  /** A difference in x or y made the short way: across an edge, in a wraparound arena. */
  gapX(d: number): number
  gapY(d: number): number
}

export interface Scene3d {
  resize(width: number, height: number, dpr: number): void
  /** A new match: every camera starts again on its car. */
  reset(): void
  render(frame: Frame3d): Projector[]
  kick(seat: number, amount: number): void
  /** A blast lights what is round it for a moment. */
  flash(x: number, y: number, power: number): void
  panView(seat: number, dx: number, dy: number): void
  holdView(seat: number, holding: boolean): void
  resetView(seat: number): void
  /** The workshop's art has changed: draw the cars and pickups again. */
  refreshArt(): void
  dispose(): void
}

// -- small things ---------------------------------------------------------------------

/** '#rrggbb' as three numbers 0..1, as written: for the shaders here that put colours straight out. */
const rgbOf = (text: string): [number, number, number] => rgb(text)

const side = (state: State, seat: number): string => LIVERIES[teamOf(state, seat) % LIVERIES.length]!

// -- the ground -----------------------------------------------------------------------

const DETAIL = 512
/** World pixels one copy of a ground texture covers: eight tiles. */
const DETAIL_SPAN = 320

const LOOKS: Record<string, [string, string, string]> = {
  d: ['#80603d', '#6b4f31', '#9a7a52'],
  g: ['#4b7a35', '#3c652a', '#65953f'],
  t: ['#46494f', '#3a3d42', '#55585f'],
  s: ['#cdb17a', '#b89a62', '#e0c793'],
  i: ['#bfe3f0', '#9fcde0', '#e8f8ff'],
  w: ['#55432d', '#433422', '#6d5a40'],
  o: ['#16151a', '#0c0b0f', '#2a2833'],
  p: ['#060607', '#000000', '#141416'],
  '#': ['#80603d', '#6b4f31', '#9a7a52'],
  c: ['#80603d', '#6b4f31', '#9a7a52'],
}

/** One kind of ground as a picture that repeats: the same specks the map from above has, without a seam. */
function paintDetail(char: string, index: number): Uint8ClampedArray {
  if (neon()) return paintNeonDetail(char, index)
  const canvas = document.createElement('canvas')
  canvas.width = DETAIL
  canvas.height = DETAIL
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const [base, dark, light] = LOOKS[char] ?? LOOKS.d!
  ctx.fillStyle = base
  ctx.fillRect(0, 0, DETAIL, DETAIL)
  const k = DETAIL / DETAIL_SPAN
  // A mark, drawn again across the edge it falls off, so the picture tiles.
  const mark = (x: number, y: number, w: number, h: number): void => {
    for (const ox of x + w > DETAIL_SPAN ? [0, -DETAIL_SPAN] : [0]) {
      for (const oy of y + h > DETAIL_SPAN ? [0, -DETAIL_SPAN] : [0]) ctx.fillRect((x + ox) * k, (y + oy) * k, w * k, h * k)
    }
  }
  const next = seededStream(977 + index * 7919)
  // Broad, faint patches first, so a big stretch of one ground is not one flat colour.
  for (let n = 0; n < 46; n += 1) {
    ctx.globalAlpha = 0.09
    ctx.fillStyle = next() < 0.5 ? dark : light
    const size = 26 + next() * 60
    ctx.beginPath()
    const x = next() * DETAIL_SPAN
    const y = next() * DETAIL_SPAN
    for (const ox of [0, -DETAIL_SPAN, DETAIL_SPAN]) for (const oy of [0, -DETAIL_SPAN, DETAIL_SPAN]) ctx.ellipse((x + ox) * k, (y + oy) * k, size * k, size * k * (0.5 + next() * 0.5), 0, 0, Math.PI * 2)
    ctx.fill()
  }
  ctx.globalAlpha = 1
  const count = char === 't' ? 1700 : char === 'i' ? 380 : 1150
  for (let n = 0; n < count; n += 1) {
    const x = next() * DETAIL_SPAN
    const y = next() * DETAIL_SPAN
    const pick = next()
    ctx.fillStyle = pick < 0.5 ? dark : light
    if (char === 'g') mark(x, y, 1.5, 4 + pick * 3)
    else if (char === 's') mark(x, y, 5 + pick * 6, 1)
    else if (char === 'i') {
      ctx.globalAlpha = 0.6
      mark(x, y, 10 + pick * 14, 1.5)
      ctx.globalAlpha = 1
    } else {
      const r = char === 't' ? 1 : 1 + pick * 2
      mark(x, y, r, r)
    }
  }
  if (char === 'd') {
    ctx.fillStyle = '#5e4a35'
    for (let n = 0; n < 9; n += 1) mark(next() * (DETAIL_SPAN - 8), next() * (DETAIL_SPAN - 8), 5, 3.5)
  }
  if (char === 'o' || char === 'w') {
    ctx.globalAlpha = char === 'o' ? 0.16 : 0.1
    ctx.fillStyle = char === 'o' ? '#7a5cff' : '#c9d6e0'
    for (let n = 0; n < 26; n += 1) {
      ctx.beginPath()
      ctx.ellipse(next() * DETAIL, next() * DETAIL, 22 * k, 9 * k, next() * 3, 0, Math.PI * 2)
      ctx.fill()
    }
    ctx.globalAlpha = 1
  }
  return ctx.getImageData(0, 0, DETAIL, DETAIL).data
}

/**
 * The same for the neon skin: the kind's dark base, what marks it out from
 * the others in its own light, and a line along every tile's edge. The
 * ground's shader lights these from inside, so the lines show at night.
 */
function paintNeonDetail(char: string, index: number): Uint8ClampedArray {
  const canvas = document.createElement('canvas')
  canvas.width = DETAIL
  canvas.height = DETAIL
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  // Under rock and concrete it is deck, as in the classic skin it is dirt.
  const look = NEON_LOOKS[char === '#' || char === 'c' ? 'd' : char] ?? NEON_LOOKS.d!
  ctx.fillStyle = look.base
  ctx.fillRect(0, 0, DETAIL, DETAIL)
  const k = DETAIL / DETAIL_SPAN
  const next = seededStream(4099 + index * 7919)
  const line = (x0: number, y0: number, x1: number, y1: number, colour: string, wide: number, alpha: number): void => {
    ctx.globalAlpha = alpha
    ctx.strokeStyle = colour
    ctx.lineWidth = wide * k
    ctx.beginPath()
    ctx.moveTo(x0 * k, y0 * k)
    ctx.lineTo(x1 * k, y1 * k)
    ctx.stroke()
  }
  const dot = (x: number, y: number, r: number, colour: string, alpha: number): void => {
    ctx.globalAlpha = alpha
    ctx.fillStyle = colour
    ctx.fillRect((x - r) * k, (y - r) * k, r * 2 * k, r * 2 * k)
  }
  // Everything is kept inside the picture, or drawn along whole rows of it, so it repeats without a seam.
  if (char === 'g') {
    for (let n = 0; n < 520; n += 1) {
      const x = 2 + next() * (DETAIL_SPAN - 4)
      const y = 2 + next() * (DETAIL_SPAN - 10)
      line(x, y, x, y + 4 + next() * 3, look.line, 1.3, 0.3 + next() * 0.35)
    }
  } else if (char === 't') {
    for (let y = 4; y < DETAIL_SPAN; y += 8) line(0, y, DETAIL_SPAN, y, look.dim, 1, 0.6)
  } else if (char === 's') {
    for (let y = 5; y < DETAIL_SPAN; y += 10) for (let x = 5; x < DETAIL_SPAN; x += 10) dot(x, y, 0.9, look.line, 0.5)
  } else if (char === 'i') {
    for (let n = 0; n < 70; n += 1) {
      const long = 8 + next() * 16
      const x = 2 + next() * (DETAIL_SPAN - long - 4)
      const y = long + 2 + next() * (DETAIL_SPAN - long - 4)
      line(x, y, x + long, y - long, look.line, 1.2, 0.3 + next() * 0.3)
    }
  } else if (char === 'w') {
    for (let y = 10; y < DETAIL_SPAN; y += 20) {
      ctx.globalAlpha = 0.5
      ctx.strokeStyle = look.line
      ctx.lineWidth = 1.4 * k
      ctx.beginPath()
      for (let x = 0; x <= DETAIL_SPAN; x += 4) ctx.lineTo(x * k, (y + 4 * Math.sin((x / DETAIL_SPAN) * Math.PI * 8 + y)) * k)
      ctx.stroke()
    }
  } else if (char === 'o') {
    for (let n = 0; n < 26; n += 1) {
      ctx.globalAlpha = 0.2
      ctx.fillStyle = n % 3 === 0 ? NEON.cyan : look.line
      ctx.beginPath()
      ctx.ellipse((30 + next() * (DETAIL_SPAN - 60)) * k, (30 + next() * (DETAIL_SPAN - 60)) * k, 22 * k, 9 * k, next() * 3, 0, Math.PI * 2)
      ctx.fill()
    }
  } else if (char !== 'p') {
    // Deck: a few traces along the half-tile lines, each ending in a node.
    for (let n = 0; n < 12; n += 1) {
      const x = 20 + Math.floor(next() * 6) * 40
      const y = 20 + Math.floor(next() * 7) * 40
      const long = 40 + Math.floor(next() * 2) * 40
      const flat = next() < 0.5
      line(x, y, flat ? x + long : x, flat ? y : Math.min(DETAIL_SPAN - 20, y + long), look.line, 1.2, 0.35)
      dot(x, y, 1.8, look.line, 0.7)
    }
  }
  // The grid: a line on every tile's edge, which at this size is every 40 across and down.
  if (char !== 'p') {
    for (let v = 0; v <= DETAIL_SPAN; v += TILE) {
      line(v, 0, v, DETAIL_SPAN, look.dim, 2, 1)
      line(0, v, DETAIL_SPAN, v, look.dim, 2, 1)
    }
  }
  ctx.globalAlpha = 1
  return ctx.getImageData(0, 0, DETAIL, DETAIL).data
}

const detailTextures = new Map<string, THREE.DataArrayTexture>()
/** Every kind of ground, one layer each. Made once for each skin: every arena uses the same ten. */
function groundDetail(anisotropy: number): THREE.DataArrayTexture {
  const made = detailTextures.get(skinId())
  if (made) return made
  const data = new Uint8Array(DETAIL * DETAIL * 4 * GROUND.length)
  GROUND.forEach((kind, index) => data.set(paintDetail(kind.char, index), index * DETAIL * DETAIL * 4))
  const texture = new THREE.DataArrayTexture(data, DETAIL, DETAIL, GROUND.length)
  texture.format = THREE.RGBAFormat
  texture.type = THREE.UnsignedByteType
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.generateMipmaps = true
  texture.anisotropy = anisotropy
  texture.needsUpdate = true
  detailTextures.set(skinId(), texture)
  return texture
}

/**
 * The ground: one flat sheet the size of the arena. Its shader looks up which
 * kind of ground each point is from a one-byte-a-tile map and paints that
 * kind's texture, blending into the neighbouring tile near the join, darkening
 * at the foot of a wall, and leaving a hole where there is a pit.
 */
function groundMaterial(world: ArenaWorld, anisotropy: number): { material: THREE.Material; kinds: THREE.DataTexture } {
  const data = new Uint8Array(world.cols * world.rows * 4)
  for (let i = 0; i < world.cells.length; i += 1) {
    data[i * 4] = world.cells[i]!
    data[i * 4 + 1] = GROUND[world.cells[i]!]!.solid ? 255 : 0
    data[i * 4 + 3] = 255
  }
  const kinds = new THREE.DataTexture(data, world.cols, world.rows, THREE.RGBAFormat, THREE.UnsignedByteType)
  kinds.minFilter = THREE.NearestFilter
  kinds.magFilter = THREE.NearestFilter
  kinds.needsUpdate = true
  const material = new THREE.MeshLambertMaterial({ color: 0xffffff })
  // The neon skin's ground is another program: where grounds meet it draws a line of light, and it glows.
  const lit = neon()
  const lines = new Float32Array(GROUND.length * 3)
  GROUND.forEach((kind, index) => {
    const colour = new THREE.Color(NEON_LOOKS[kind.char]?.line ?? NEON.cyan)
    lines.set([colour.r, colour.g, colour.b], index * 3)
  })
  material.customProgramCacheKey = () => (lit ? 'carnage-ground-neon' : 'carnage-ground')
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uLine = { value: lines }
    shader.uniforms.uKinds = { value: kinds }
    shader.uniforms.uDetail = { value: groundDetail(anisotropy) }
    shader.uniforms.uGrid = { value: new THREE.Vector2(world.cols, world.rows) }
    shader.uniforms.uWrap = { value: new THREE.Vector2(world.wrap && world.wrapsX ? 1 : 0, world.wrap && world.wrapsY ? 1 : 0) }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;')
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uKinds;
        uniform highp sampler2DArray uDetail;
        uniform vec2 uGrid;
        uniform vec2 uWrap;
        uniform vec3 uLine[${GROUND.length}];
        varying vec2 vGround;
        // x: which kind of ground a tile is. y: above a half where it is solid.
        vec2 kindAt(ivec2 cell) {
          // A wraparound arena's ground goes on past its edge as its far side.
          if (uWrap.x > 0.5) cell.x = int(mod(float(cell.x), uGrid.x));
          if (uWrap.y > 0.5) cell.y = int(mod(float(cell.y), uGrid.y));
          vec4 t = texelFetch(uKinds, clamp(cell, ivec2(0), ivec2(uGrid) - 1), 0);
          return vec2(floor(t.r * 255.0 + 0.5), t.g);
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `{
          vec2 tile = vGround / ${TILE.toFixed(1)};
          ivec2 cell = ivec2(floor(tile));
          vec2 here = kindAt(cell);
          if (here.x == ${PIT_KIND.toFixed(1)}) discard;
          vec2 uv = vGround / ${DETAIL_SPAN.toFixed(1)};
          vec3 col = texture(uDetail, vec3(uv, here.x)).rgb;
          vec2 e = fract(tile) - 0.5;
          vec2 beside = kindAt(cell + ivec2(e.x > 0.0 ? 1 : -1, 0));
          vec2 beyond = kindAt(cell + ivec2(0, e.y > 0.0 ? 1 : -1));
          vec3 colBeside = texture(uDetail, vec3(uv, beside.x)).rgb;
          vec3 colBeyond = texture(uDetail, vec3(uv, beyond.x)).rgb;
          float wx = smoothstep(0.3, 0.5, abs(e.x));
          float wy = smoothstep(0.3, 0.5, abs(e.y));
          ${lit ? `
          // Neon: no blending and no shade. A line of light where this ground ends: its own colour
          // against another ground, the wall's against a wall, red at the lip of a pit.
          float lx = smoothstep(0.43, 0.5, abs(e.x));
          float ly = smoothstep(0.43, 0.5, abs(e.y));
          vec3 glow = col * 0.9;
          vec3 own = uLine[int(here.x)];
          if (beside.x == ${PIT_KIND.toFixed(1)}) glow += vec3(1.0, 0.03, 0.11) * lx;
          else if (beside.y > 0.5) glow += uLine[int(beside.x)] * lx;
          else if (beside.x != here.x) glow += own * lx * 0.7;
          if (beyond.x == ${PIT_KIND.toFixed(1)}) glow += vec3(1.0, 0.03, 0.11) * ly;
          else if (beyond.y > 0.5) glow += uLine[int(beyond.x)] * ly;
          else if (beyond.x != here.x) glow += own * ly * 0.7;
          diffuseColor.rgb = col;
          totalEmissiveRadiance += glow;
          ` : `
          float lit = 1.0;
          if (beside.y > 0.5 || beside.x == ${PIT_KIND.toFixed(1)}) lit *= 1.0 - 0.4 * wx; else col = mix(col, colBeside, wx * 0.5);
          if (beyond.y > 0.5 || beyond.x == ${PIT_KIND.toFixed(1)}) lit *= 1.0 - 0.4 * wy; else col = mix(col, colBeyond, wy * 0.5);
          diffuseColor.rgb = col * lit;
          `}
        }`,
      )
  }
  return { material, kinds }
}

/** The sky and the light for an arena, from the ground it is mostly made of. */
function weather(world: ArenaWorld): { zenith: string; horizon: string; ground?: string; sun: string; sunPower: number; skyPower: number } {
  if (neon()) {
    // Night, under a cold moon, with the glow of a city low on the sky: its colour is the arena's ground's.
    const night = { zenith: '#02030a', ground: '#0a0c22', sun: '#a9b8ff', sunPower: 1.15, skyPower: 0.95 }
    switch (world.doc.base) {
      case 'i': return { ...night, horizon: '#0f4a66' }
      case 's': return { ...night, horizon: '#66300f' }
      case 't': return { ...night, horizon: '#12356a' }
      case 'g': return { ...night, horizon: '#0f5a3a' }
      default: return { ...night, horizon: '#3a1260' }
    }
  }
  switch (world.doc.base) {
    case 'i': return { zenith: '#5f8fc0', horizon: '#dcebf2', sun: '#fff8ee', sunPower: 2.5, skyPower: 1.7 }
    case 's': return { zenith: '#3f8fd6', horizon: '#f2d9a8', sun: '#fff1d0', sunPower: 3, skyPower: 1.4 }
    case 't': return { zenith: '#51667c', horizon: '#b9c2c8', sun: '#fff4e2', sunPower: 2.4, skyPower: 1.5 }
    case 'g': return { zenith: '#3d86cf', horizon: '#cfe6ee', sun: '#fff6e0', sunPower: 2.8, skyPower: 1.5 }
    default: return { zenith: '#4a82b8', horizon: '#e6cfa6', sun: '#ffeccc', sunPower: 2.8, skyPower: 1.4 }
  }
}

// -- the scene -------------------------------------------------------------------------

/** In a time trial, how close another car has to be to a view's own before it is left out of that view. */
const GHOST_CLEAR = 130

interface CarEntry {
  rig: CarRig
  key: string
  /** How far off the ground it is drawn, and how far its nose is up: both eased, so a landing is not a snap. */
  lift: number
  pitch: number
}

/** A ramp at the origin, rising along +x: the slope, the drop behind its lip and its two sides. */
function rampGeometry(): THREE.BufferGeometry {
  const l = RAMP_LENGTH / 2
  const w = RAMP_WIDTH / 2
  const h = RAMP_RISE
  const corners = {
    a: [-l, 0, -w], b: [-l, 0, w], c: [l, 0, -w], d: [l, 0, w], e: [l, h, -w], f: [l, h, w],
  } as const
  const faces: (keyof typeof corners)[][] = [
    ['a', 'b', 'f'], ['a', 'f', 'e'], // the slope
    ['c', 'e', 'f'], ['c', 'f', 'd'], // the drop
    ['a', 'e', 'c'], ['b', 'd', 'f'], // the sides
  ]
  const points: number[] = []
  for (const face of faces) for (const corner of face) points.push(...corners[corner])
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
  geometry.computeVertexNormals()
  return geometry
}

/** How far past the arena round a view's car shadows are still cast, in a wraparound arena; and past its edge, effects still drawn. */
const WRAP_SHADOW = 1400
const WRAP_SEEN = 1800
/** How far a view's car goes before the shadow map round it is fitted again. */
const SHADOW_STEP = 400

export function createScene3d(canvas: HTMLCanvasElement): Scene3d {
  // GameBase's stage (@ccllc/arcade/view3d): the renderer, the sky, the sun and
  // its one shadow map, three lamps kept ready for blasts, the particles and
  // the marks on the ground, and a camera per view.
  const stage = createStage3d(THREE, canvas)
  const { scene, billboards, decals, anisotropy } = stage

  // What an arena is built of, rebuilt when the arena changes.
  const arena = new THREE.Group()
  scene.add(arena)
  let builtFor: ArenaWorld | null = null
  let heights: Float32Array = new Float32Array(0)
  const arenaOwned: { dispose(): void }[] = []

  // What moves.
  const things = new THREE.Group()
  scene.add(things)

  const cars = new Map<number, CarEntry>()
  /** Each view's camera riding with its car: GameBase's createFollowCamera. */
  const follows = new Map<number, FollowCamera>()
  const followOf = (seat: number): FollowCamera => {
    let found = follows.get(seat)
    if (!found) {
      found = createFollowCamera()
      follows.set(seat, found)
    }
    return found
  }
  let artVersion = 0

  // Shared shapes and paints for the small things.
  const unit = {
    box: new THREE.BoxGeometry(1, 1, 1),
    ball: new THREE.SphereGeometry(1, 14, 10),
    drum: new THREE.CylinderGeometry(1, 1, 1, 16),
    cone: new THREE.ConeGeometry(1, 1, 12).rotateZ(-Math.PI / 2),
    ring: new THREE.RingGeometry(0.93, 1, 56).rotateX(-Math.PI / 2),
    beam: new THREE.CylinderGeometry(1, 1, 1, 14, 1, true),
    cloth: new THREE.PlaneGeometry(36, 24, 6, 1).translate(18, 0, 0),
  }
  const basic = (colour: THREE.ColorRepresentation, extra: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color: colour, ...extra })
  const solid = (colour: THREE.ColorRepresentation, extra: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: colour, roughness: 0.6, metalness: 0.1, ...extra })
  const paints = {
    tracerRed: basic(0xffd2a0),
    tracerBlue: basic(0xbfe4ff),
    shell: basic(0xffcf7a),
    missile: solid(0xe8ecef),
    flame: basic(0xffb53c, { transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
    dark: solid(0x1b1b1b, { roughness: 0.4, metalness: 0.5 }),
    mine: solid(0x2a2a2a, { metalness: 0.5 }),
    lampOn: basic(0xff3a2a),
    lampOff: basic(0x3a1512),
    crate: solid(0xa5743f, { roughness: 0.85 }),
    crateEdge: solid(0x5e3c17, { roughness: 0.85 }),
    pole: solid(0xe8e2d6),
    barrelRib: solid(0x7a1c12, { roughness: 0.5, metalness: 0.4 }),
    barrelBand: solid(0xf2c230, { roughness: 0.6 }),
    pulse: basic(0x7ad8ff, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    rope: new THREE.LineBasicMaterial({ color: 0x2a1d10 }),
    ramp: solid(0xb9ab8c, { roughness: 0.9, side: THREE.DoubleSide }),
    rampLip: basic(0xf2c230),
  }
  const rampShape = rampGeometry()

  /** Paint the small things for the skin that is on. The pools hold these same materials, so they are changed where they are. */
  const dress = (): void => {
    const lit = neon()
    const glow = (material: THREE.MeshStandardMaterial, colour: number, power: number): void => {
      material.emissive.set(lit ? colour : 0x000000)
      material.emissiveIntensity = lit ? power : 1
    }
    paints.shell.color.set(lit ? 0xe8fbff : 0xffcf7a)
    paints.missile.color.set(lit ? 0x0a0c16 : 0xe8ecef)
    glow(paints.missile, 0x22d3ee, 0.6)
    paints.flame.color.set(lit ? 0x22d3ee : 0xffb53c)
    paints.mine.color.set(lit ? 0x10142a : 0x2a2a2a)
    glow(paints.mine, 0x8b5cff, 0.35)
    paints.dark.color.set(lit ? 0x0a0c16 : 0x1b1b1b)
    paints.lampOn.color.set(lit ? 0xff2e5f : 0xff3a2a)
    paints.lampOff.color.set(lit ? 0x2a0a18 : 0x3a1512)
    paints.crate.color.set(lit ? 0x08101c : 0xa5743f)
    glow(paints.crate, 0x22d3ee, 0.14)
    paints.crateEdge.color.set(lit ? 0x22d3ee : 0x5e3c17)
    glow(paints.crateEdge, 0x22d3ee, 1.1)
    glow(paints.pole, 0xe8fbff, 0.9)
    paints.barrelRib.color.set(lit ? 0xff5a1f : 0x7a1c12)
    glow(paints.barrelRib, 0xff5a1f, 1.1)
    paints.barrelBand.color.set(lit ? 0xffe93c : 0xf2c230)
    glow(paints.barrelBand, 0xffe93c, 0.9)
    paints.rope.color.set(lit ? 0x22d3ee : 0x2a1d10)
    paints.ramp.color.set(lit ? 0x1a1f4a : 0xb9ab8c)
    glow(paints.ramp, 0x8b5cff, 0.3)
    paints.rampLip.color.set(lit ? 0xff3df0 : 0xf2c230)
  }
  dress()
  let skinSeen = skinVersion()

  // Things a time trial gives one car each, hidden from the views of the others: see showFor.
  const laned: { thing: THREE.Object3D; lane: number }[] = []
  const ropeRuns: { lane: number; start: number; count: number }[] = []
  /** A trial's gates: one faint ring each, painted once, and a bright one with a beam on each view's next. */
  const gateMarks: GroundPicture[] = []
  let gatesFor: State['trial'] = null
  const nextMarks = new Map<number, { picture: GroundPicture; beam: THREE.Mesh }>()
  const sideCache = new Map<string, THREE.MeshBasicMaterial>()
  const sidePaint = (colour: string): THREE.MeshBasicMaterial => {
    let found = sideCache.get(colour)
    if (!found) {
      found = basic(colour)
      sideCache.set(colour, found)
    }
    return found
  }
  const beamCache = new Map<string, THREE.MeshBasicMaterial>()
  const beamPaint = (colour: string): THREE.MeshBasicMaterial => {
    let found = beamCache.get(colour)
    if (!found) {
      found = basic(colour, { transparent: true, opacity: 0.1, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })
      beamCache.set(colour, found)
    }
    return found
  }
  const clothCache = new Map<string, THREE.MeshStandardMaterial>()
  const clothPaint = (colour: string): THREE.MeshStandardMaterial => {
    let found = clothCache.get(colour)
    if (!found) {
      found = solid(colour, { side: THREE.DoubleSide, roughness: 0.8 })
      clothCache.set(colour, found)
    }
    return found
  }

  const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material, shadow = false): THREE.Mesh => {
    const made = new THREE.Mesh(geometry, material)
    made.castShadow = shadow
    return made
  }

  const bullets = createPool(things, () => mesh(unit.box, paints.tracerRed))
  const shells = createPool(things, () => mesh(unit.ball, paints.shell))
  const missiles = createPool(things, () => {
    const group = new THREE.Group()
    const body = mesh(unit.drum, paints.missile, true)
    body.rotation.z = Math.PI / 2
    body.scale.set(4, 22, 4)
    const nose = mesh(unit.cone, paints.tracerRed)
    nose.name = 'nose'
    nose.position.x = 15
    nose.scale.set(8, 4, 4)
    const flame = mesh(unit.cone, paints.flame)
    flame.name = 'flame'
    flame.rotation.y = Math.PI
    flame.position.x = -18
    flame.scale.set(14, 3.5, 3.5)
    group.add(body, nose, flame)
    return group
  })
  const mines = createPool(things, () => {
    const group = new THREE.Group()
    const plate = mesh(unit.drum, paints.mine, true)
    plate.scale.set(10, 5, 10)
    plate.position.y = 2.5
    const lamp = mesh(unit.ball, paints.lampOff)
    lamp.name = 'lamp'
    lamp.scale.setScalar(2.6)
    lamp.position.y = 6
    group.add(plate, lamp)
    return group
  })
  const bombs = createPool(things, () => {
    const group = new THREE.Group()
    const ball = mesh(unit.ball, paints.dark, true)
    ball.scale.setScalar(13)
    ball.position.y = 13
    const band = mesh(unit.ring, paints.lampOff)
    band.name = 'band'
    band.scale.setScalar(17)
    band.position.y = 0.6
    const lamp = mesh(unit.ball, paints.lampOn)
    lamp.name = 'lamp'
    lamp.scale.setScalar(3.5)
    lamp.position.y = 26
    group.add(ball, band, lamp)
    return group
  })
  const crates = createPool(things, () => {
    const group = new THREE.Group()
    const box = mesh(unit.box, paints.crate, true)
    box.scale.set(38, 30, 38)
    box.position.y = 15
    const lid = mesh(unit.box, paints.crateEdge, true)
    lid.scale.set(40, 3, 40)
    lid.position.y = 30
    const skirt = mesh(unit.box, paints.crateEdge)
    skirt.name = 'skirt'
    skirt.scale.set(44, 4, 44)
    skirt.position.y = 2
    group.add(box, lid, skirt)
    return group
  })
  const flags = createPool(things, () => {
    const group = new THREE.Group()
    const pole = mesh(unit.drum, paints.pole, true)
    pole.scale.set(1.5, 58, 1.5)
    pole.position.y = 29
    const cloth = mesh(unit.cloth, clothPaint('#ffffff'), true)
    cloth.name = 'cloth'
    cloth.position.y = 46
    const beam = mesh(unit.beam, beamPaint('#ffffff'))
    beam.name = 'beam'
    beam.scale.set(7, 320, 7)
    beam.position.y = 160
    group.add(pole, cloth, beam)
    return group
  })
  const pulses = createPool(things, () => mesh(unit.ring, paints.pulse.clone()))
  const beams = createPool(things, () => mesh(unit.beam, beamPaint('#ffffff')))
  const pickups = createPool(things, () => new THREE.Sprite())
  const pictures: GroundPicture[] = []
  let pictureUse = 0
  const pictureFor = (span: number): GroundPicture => {
    let found = pictures[pictureUse]
    if (!found || found.span !== span) {
      found = createGroundPicture(THREE, span)
      pictures.splice(pictureUse, 0, found)
      things.add(found.mesh)
    }
    found.mesh.visible = true
    pictureUse += 1
    return found
  }
  const barrels: { group: THREE.Group; body: THREE.MeshStandardMaterial }[] = []
  const ropeGeometry = new THREE.BufferGeometry()
  const ropePoints = new Float32Array(64 * 6)
  /** The lines where the simulation has them, before a view of a wraparound arena moves them beside itself. */
  const ropeHome = new Float32Array(64 * 6)
  let ropeCount = 0
  ropeGeometry.setAttribute('position', new THREE.BufferAttribute(ropePoints, 3).setUsage(THREE.DynamicDrawUsage))
  const ropes = new THREE.LineSegments(ropeGeometry, paints.rope)
  ropes.frustumCulled = false
  things.add(ropes)

  // Pickup icons: the same drawing the top-down view uses, on a card that faces the camera.
  const iconCache = new Map<string, THREE.SpriteMaterial>()
  function iconFor(kind: PickupKind, shrine: boolean, art: SpriteAsset | undefined): THREE.SpriteMaterial {
    const key = `${kind}|${shrine}|${artVersion}`
    let found = iconCache.get(key)
    if (!found) {
      const icon = document.createElement('canvas')
      icon.width = 128
      icon.height = 128
      const ctx = icon.getContext('2d')!
      ctx.translate(64, 64)
      ctx.scale(1.75, 1.75)
      drawPickup(ctx, kind, 0.3, shrine, art)
      const texture = new THREE.CanvasTexture(icon)
      texture.colorSpace = THREE.SRGBColorSpace
      found = new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false })
      iconCache.set(key, found)
    }
    return found
  }

  /** The art has changed: every car is built again, and every pickup's card drawn again. */
  function refreshArt(): void {
    artVersion += 1
    for (const material of iconCache.values()) {
      material.map?.dispose()
      material.dispose()
    }
    iconCache.clear()
  }

  function buildArena(world: ArenaWorld): void {
    for (const thing of arenaOwned.splice(0)) thing.dispose()
    arena.clear()
    builtFor = world
    heights = buildHeights(world)

    const { material, kinds } = groundMaterial(world, anisotropy)
    // A wraparound arena is seen past the edges that wrap: the floor is three arenas that way, and the shader repeats the ground on it.
    const reachX = world.wrapsX ? 3 : 1
    const reachY = world.wrapsY ? 3 : 1
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(world.width * reachX, world.height * reachY).rotateX(-Math.PI / 2), material)
    floor.position.set(world.width / 2, 0, world.height / 2)
    floor.receiveShadow = true
    arena.add(floor)
    arenaOwned.push(material, kinds, floor.geometry)

    const wallMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, map: gritTexture(THREE) })
    if (neon()) {
      // Lit from inside: rock and concrete show their own colours at night.
      wallMaterial.customProgramCacheKey = () => 'carnage-walls-neon'
      wallMaterial.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.7;')
      }
    }
    const walls = meshFromData(THREE, buildWalls(world), wallMaterial)
    walls.castShadow = true
    walls.receiveShadow = true
    // A wraparound arena's rock is built three arenas each way, as the floor is: it starts one arena before this one.
    walls.position.set(wallsOrigin(world).x, 0, wallsOrigin(world).y)
    arena.add(walls)
    arenaOwned.push(walls.geometry, wallMaterial)

    // Ramps: a wedge each, with a yellow lip to see it by.
    const ramps = new THREE.Group()
    for (const ramp of world.ramps) {
      const group = new THREE.Group()
      const wedge = mesh(rampShape, paints.ramp, true)
      wedge.receiveShadow = true
      const lip = mesh(unit.box, paints.rampLip)
      lip.scale.set(5, 2.5, RAMP_WIDTH)
      lip.position.set(RAMP_LENGTH / 2 - 2.5, RAMP_RISE + 0.4, 0)
      lip.rotation.z = Math.atan2(RAMP_RISE, RAMP_LENGTH)
      group.add(wedge, lip)
      group.position.set(ramp.x, 0, ramp.y)
      group.rotation.y = -((ramp.angle ?? 0) * Math.PI) / 180
      ramps.add(group)
    }
    arena.add(ramps)

    // And the ramps again on each arena round this one, the ways it wraps: the same meshes, moved.
    if (world.wrap) {
      for (const j of world.wrapsY ? [-1, 0, 1] : [0]) {
        for (const i of world.wrapsX ? [-1, 0, 1] : [0]) {
          if (i === 0 && j === 0) continue
          const twin = new THREE.Group()
          twin.add(ramps.clone())
          twin.position.set(i * world.width, 0, j * world.height)
          arena.add(twin)
        }
      }
    }

    stage.weather(weather(world))
    // One shadow map over the whole arena, and far enough past the edge of a wraparound one for what is seen across it.
    const past = world.wrap ? WRAP_SHADOW : 0
    stage.fitShadow(-past, -past, world.width + past * 2, world.height + past * 2, 300)
  }

  function barrelAt(index: number): { group: THREE.Group; body: THREE.MeshStandardMaterial } {
    let found = barrels[index]
    if (!found) {
      const group = new THREE.Group()
      const body = solid(0xc8321f, { roughness: 0.45, metalness: 0.35 })
      const drum = mesh(unit.drum, body, true)
      drum.scale.set(15, 34, 15)
      drum.position.y = 17
      group.add(drum)
      for (const y of [9, 25]) {
        const rib = mesh(unit.drum, paints.barrelRib)
        rib.scale.set(16, 2.5, 16)
        rib.position.y = y
        group.add(rib)
      }
      const band = mesh(unit.drum, paints.barrelBand)
      band.scale.set(15.4, 6, 15.4)
      band.position.y = 17
      group.add(band)
      found = { group, body }
      barrels[index] = found
      things.add(group)
    }
    return found
  }

  function syncCars(frame: Frame3d): void {
    const { state, dt } = frame
    for (const car of state.cars) {
      const team = teamOf(state, car.seat)
      const sprite = frame.spriteFor(car)
      const key = `${car.model}|${car.paint}|${team}|${sprite ? 'art' : ''}|${artVersion}`
      let entry = cars.get(car.seat)
      if (!entry || entry.key !== key) {
        if (entry) {
          things.remove(entry.rig.group)
          entry.rig.dispose()
        }
        const painted = Boolean(car.paint && PAINTS[car.paint]?.colours)
        const rig = buildCar(car.model, coloursOf(team, car.paint), LIVERIES[team % LIVERIES.length]!, painted, sprite)
        rig.group.rotation.order = 'YXZ'
        things.add(rig.group)
        entry = { rig, key, lift: 0, pitch: 0 }
        cars.set(car.seat, entry)
      }
      const rig = entry.rig
      rig.group.visible = car.alive
      if (!car.alive) continue
      const pose = frame.poseAt(car.seat)
      const c = Math.cos(pose.heading)
      const s = Math.sin(pose.heading)
      const forward = car.rig.vx * c + car.rig.vy * s
      const speed = Math.hypot(car.rig.vx, car.rig.vy)
      // Off a ramp it is as high as the simulation has it, and never inside the rock it is over; on one, it climbs the slope.
      const flying = car.rig.z > 0
      const slope = flying ? 0 : rampRise(state.world, pose.x, pose.y)
      const lift = flying ? Math.max(car.rig.z, heightOn(state.world, pose.x, pose.y)) : slope
      const pitch = flying ? Math.max(-0.3, Math.min(0.36, car.rig.vz / 1500)) : slope > 0 ? Math.atan2(RAMP_RISE, RAMP_LENGTH) : 0
      const ease = dt > 0 ? Math.min(1, dt * 20) : 0
      entry.lift += (lift - entry.lift) * ease
      entry.pitch += (pitch - entry.pitch) * Math.min(1, ease * 0.6)
      rig.group.position.set(pose.x, entry.lift, pose.y)
      // The body leans out of a corner, a little.
      const lean = Math.max(-1, Math.min(1, (car.rig.steer * forward) / 500)) * 0.07
      rig.group.rotation.set(-lean, -pose.heading, entry.pitch)
      for (const pivot of rig.steered) pivot.rotation.y = -car.rig.steer
      for (const wheel of rig.wheels) wheel.mesh.rotation.z -= (forward * dt) / wheel.radius
      rig.brake.emissiveIntensity = car.throttle === 0 && speed > 40 ? 3 : 0.25
      setGun(rig, modelOf(car.model).gun, car.mod)
      const rotary = rig.mount.getObjectByName('rotary')
      if (rotary) rotary.rotation.x += dt * 26
      rig.nitro.visible = car.nitroTicks > 0 || car.zipTicks > 0
      if (rig.nitro.visible) rig.nitro.scale.setScalar(0.8 + Math.random() * 0.45)
      rig.shield.visible = car.shield > 0
      if (rig.shield.visible) (rig.shield.material as THREE.MeshBasicMaterial).opacity = 0.2 + 0.1 * Math.sin(frame.time * 18)
    }
    for (const [seat, entry] of cars) {
      if (seat < state.cars.length) continue
      things.remove(entry.rig.group)
      entry.rig.dispose()
      cars.delete(seat)
    }
  }

  function syncThings(frame: Frame3d): void {
    const { state, time } = frame
    const t = time

    // Pickups: a card that bobs, and a pool of its colour on the ground under it.
    laned.length = 0
    pickups.begin()
    for (const pickup of state.pickups) {
      const card = pickups.next()
      if (pickup.lane >= 0) laned.push({ thing: card, lane: pickup.lane })
      card.material = iconFor(pickup.kind, pickup.shrine, frame.pickupArt(pickup.kind))
      card.position.set(pickup.x, 30 + Math.sin(t * 3 + pickup.id) * 4, pickup.y)
      card.scale.setScalar(pickup.shrine ? 78 : 64)
    }
    pickups.end()

    // Barrels stand where the arena put them; a blown one is away for a while.
    state.barrels.forEach((barrel, index) => {
      const made = barrelAt(index)
      made.group.visible = barrel.down === 0
      if (barrel.down > 0) return
      made.group.position.set(barrel.x, 0, barrel.y)
      const wear = 1 - Math.max(0, barrel.hp) / state.rules.barrelHp
      const lit = barrel.fuse > 0
      if (neon()) {
        // A reactor cell: dark, glowing more the more it has been shot.
        made.body.color.set(0x14080a)
        made.body.emissive.set(lit ? 0xffb080 : 0xff5a1f)
        made.body.emissiveIntensity = lit ? 0.9 + 0.6 * Math.sin(t * 40) : 0.18 + wear * 0.5
      } else {
        made.body.color.set(0xc8321f).lerp(new THREE.Color(0x5a2018), wear * 0.7)
        made.body.emissive.set(lit ? 0xff5a10 : 0x000000)
        made.body.emissiveIntensity = lit ? 0.6 + 0.5 * Math.sin(t * 40) : 0
      }
      if (lit && frame.dt > 0 && Math.random() < frame.dt * 40) frame.effects.puff(barrel.x + (Math.random() - 0.5) * 14, barrel.y + (Math.random() - 0.5) * 14, 'fire', 0, 0, 7)
    })
    for (let i = state.barrels.length; i < barrels.length; i += 1) barrels[i]!.group.visible = false

    mines.begin()
    for (const mine of state.mines) {
      const made = mines.next()
      made.position.set(mine.x, 0, mine.y)
      const armed = mine.arm === 0
      const blink = armed && Math.sin(t * 6) > 0
      ;(made.getObjectByName('lamp') as THREE.Mesh).material = blink ? (mine.owner >= 0 ? sidePaint(side(state, mine.owner)) : paints.lampOn) : paints.lampOff
    }
    mines.end()

    bombs.begin()
    for (const bomb of state.bombs) {
      const made = bombs.next()
      made.position.set(bomb.x, 0, bomb.y)
      ;(made.getObjectByName('band') as THREE.Mesh).material = sidePaint(side(state, bomb.owner))
      made.getObjectByName('lamp')!.visible = Math.sin(t * (bomb.fuse < 60 ? 10 : 3) * Math.PI) > 0
    }
    bombs.end()

    bullets.begin()
    shells.begin()
    for (const bullet of state.bullets) {
      const x = bullet.x - (bullet.vx * (1 - frame.alpha)) / 60
      const y = bullet.y - (bullet.vy * (1 - frame.alpha)) / 60
      if (bullet.size > 1.5) {
        const made = shells.next()
        made.position.set(x, 15, y)
        made.scale.setScalar(3 * bullet.size)
        continue
      }
      const made = bullets.next()
      // A tracer; in the neon skin, a bolt in its owner's colour.
      made.material = neon() ? sidePaint(side(state, bullet.owner)) : bullet.owner === 0 ? paints.tracerRed : paints.tracerBlue
      made.position.set(x, 14, y)
      made.rotation.y = -Math.atan2(bullet.vy, bullet.vx)
      made.scale.set(22 * bullet.size, 2.6 * bullet.size, 2.6 * bullet.size)
    }
    bullets.end()
    shells.end()

    missiles.begin()
    for (const missile of state.missiles) {
      const made = missiles.next()
      made.position.set(missile.x, 15, missile.y)
      made.rotation.y = -missile.heading
      ;(made.getObjectByName('nose') as THREE.Mesh).material = sidePaint(side(state, missile.owner))
      made.getObjectByName('flame')!.scale.x = 12 + Math.random() * 8
    }
    missiles.end()

    // Crates, and the lines they are towed on.
    crates.begin()
    let rope = 0
    ropeRuns.length = 0
    for (const crate of state.crates) {
      const made = crates.next()
      if (crate.lane >= 0) laned.push({ thing: made, lane: crate.lane })
      made.position.set(crate.x, 0, crate.y)
      made.rotation.y = -(Math.atan2(crate.vy, crate.vx) * 0.15 + crate.id)
      const skirt = made.getObjectByName('skirt') as THREE.Mesh
      skirt.visible = crate.carrier >= 0
      if (crate.carrier >= 0) skirt.material = sidePaint(side(state, crate.carrier))
      if (crate.carrier < 0 || rope >= 64) continue
      let ax: number
      let ay: number
      if (crate.link === 0) {
        const p = frame.poseAt(crate.carrier)
        ax = p.x - Math.cos(p.heading) * 38
        ay = p.y - Math.sin(p.heading) * 38
      } else {
        const ahead = state.crates.find((other) => other.carrier === crate.carrier && other.link === crate.link - 1)
        if (!ahead) continue
        ax = ahead.x
        ay = ahead.y
      }
      const lift = cars.get(crate.carrier)?.lift ?? 0
      // The short line: across an edge of a wraparound arena, from where the crate is.
      ax = crate.x + gapX(state.world, ax - crate.x)
      ay = crate.y + gapY(state.world, ay - crate.y)
      ropePoints.set([ax, 9 + (crate.link === 0 ? lift : 0), ay, crate.x, 12, crate.y], rope * 6)
      const run = ropeRuns[ropeRuns.length - 1]
      if (run && run.lane === crate.lane) run.count += 1
      else ropeRuns.push({ lane: crate.lane, start: rope, count: 1 })
      rope += 1
    }
    crates.end()
    ropeCount = rope
    ropeHome.set(ropePoints)
    ropeGeometry.setDrawRange(0, rope * 2)
    ropeGeometry.getAttribute('position').needsUpdate = true

    // Flags: on the ground with a beam over them, or flying from their carrier's roof.
    flags.begin()
    for (const flag of state.flags) {
      const made = flags.next()
      const colour = side(state, flag.seat)
      const cloth = made.getObjectByName('cloth') as THREE.Mesh
      cloth.material = clothPaint(colour)
      cloth.rotation.y = 0.5 + Math.sin(t * 5 + flag.seat) * 0.35
      const beam = made.getObjectByName('beam') as THREE.Mesh
      beam.visible = flag.carrier < 0
      beam.material = beamPaint(colour)
      if (flag.carrier >= 0) {
        const p = frame.poseAt(flag.carrier)
        made.position.set(p.x, (cars.get(flag.carrier)?.rig.roof ?? 22) - 4 + (cars.get(flag.carrier)?.lift ?? 0), p.y)
        made.scale.setScalar(0.8)
      } else {
        made.position.set(flag.x, 0, flag.y)
        made.scale.setScalar(1)
      }
    }
    flags.end()

    // The ground a mode is played on: bases, then pads, each with a beam to find it by.
    for (let i = 0; i < pictureUse; i += 1) pictures[i]!.mesh.visible = false
    pictureUse = 0
    beams.begin()
    if (state.mode === 'haul' || state.mode === 'flag') {
      state.world.bases.forEach((base, seat) => {
        const picture = pictureFor(BASE_RADIUS * 2 + 24)
        picture.mesh.position.set(base.x, 0.3, base.y)
        picture.paint((ctx) => drawBase(ctx, seat, BASE_RADIUS, t, seat === 0 ? 'RED BASE' : 'BLUE BASE'))
        const beam = beams.next()
        beam.material = beamPaint(LIVERIES[seat % LIVERIES.length]!)
        beam.position.set(base.x, 200, base.y)
        beam.scale.set(26, 400, 26)
      })
    }
    // Zippers: their chevrons run, so they are painted every frame.
    for (const zipper of state.world.zippers) {
      const picture = pictureFor(104)
      picture.mesh.position.set(zipper.x, 0.3, zipper.y)
      picture.paint((ctx) => {
        ctx.rotate(((zipper.angle ?? 0) * Math.PI) / 180)
        drawZipper(ctx, t)
      })
    }
    // A trial's gates: a faint ring on each, and on each view's next a bright one under a beam.
    const trial = state.trial
    if (gatesFor !== trial) {
      for (const mark of gateMarks.splice(0)) {
        things.remove(mark.mesh)
        mark.dispose()
      }
      gatesFor = trial
      trial?.gates.forEach((gate, index) => {
        const mark = createGroundPicture(THREE, GATE_RADIUS * 2 + 12)
        mark.mesh.position.set(gate.x, 0.25, gate.y)
        const last = index === trial.gates.length - 1
        mark.paint((ctx) => drawGate(ctx, last ? 'FINISH' : String(index + 1), 'later', last, GATE_RADIUS, 0))
        things.add(mark.mesh)
        gateMarks.push(mark)
      })
    }
    nextMarks.clear()
    if (trial) {
      for (const view of frame.views) {
        const done = state.cars[view.seat]?.gate ?? 0
        const gate = trial.gates[done]
        if (!gate) continue
        const last = done === trial.gates.length - 1
        const picture = pictureFor(GATE_RADIUS * 2 + 12)
        picture.mesh.position.set(gate.x, 0.35, gate.y)
        picture.paint((ctx) => drawGate(ctx, last ? 'FINISH' : String(done + 1), 'next', last, GATE_RADIUS, t))
        const beam = beams.next()
        beam.material = beamPaint(last ? '#ffffff' : '#3cd8c8')
        beam.position.set(gate.x, 130, gate.y)
        beam.scale.set(GATE_RADIUS - 4, 260, GATE_RADIUS - 4)
        nextMarks.set(view.seat, { picture, beam })
      }
      if (trial.crates.length > 0) {
        const base = state.world.bases[0]!
        const seat = frame.views[0]?.seat ?? 0
        const picture = pictureFor(BASE_RADIUS * 2 + 24)
        picture.mesh.position.set(base.x, 0.3, base.y)
        picture.paint((ctx) => drawBase(ctx, seat, BASE_RADIUS, t, 'HOME'))
        const beam = beams.next()
        beam.material = beamPaint(LIVERIES[seat % LIVERIES.length]!)
        beam.position.set(base.x, 200, base.y)
        beam.scale.set(26, 400, 26)
      }
    }
    const need = Math.max(1, state.rules.captureSeconds * TPS)
    for (const pad of state.pads) {
      const picture = pictureFor(PAD_RADIUS * 2 + 44)
      picture.mesh.position.set(pad.x, 0.3, pad.y)
      picture.paint((ctx) => drawPad(ctx, pad.owner, pad.by, pad.progress / need, PAD_RADIUS, t))
      const beam = beams.next()
      beam.material = beamPaint(pad.owner >= 0 ? LIVERIES[pad.owner % LIVERIES.length]! : '#c9c2b4')
      beam.position.set(pad.x, 180, pad.y)
      beam.scale.set(18, 360, 18)
    }
    beams.end()

    pulses.begin()
    for (const pulse of frame.pulses) {
      const share = pulse.age / 0.6
      const made = pulses.next()
      made.position.set(pulse.x, 6, pulse.y)
      made.scale.setScalar(pulse.r * Math.min(1, share * 1.4))
      ;(made.material as THREE.MeshBasicMaterial).opacity = (1 - share) * 0.9
    }
    pulses.end()
  }

  /**
   * Marks and particles are drawn once, not moved for each view like the
   * things that stand in the arena: so one near an edge of a wraparound
   * arena is drawn again past the opposite edge, where a view there sees it.
   */
  function twins(world: ArenaWorld, x: number, y: number, draw: (ox: number, oy: number) => void): void {
    draw(0, 0)
    if (!world.wrap) return
    const ox = !world.wrapsX ? 0 : x < WRAP_SEEN ? world.width : x > world.width - WRAP_SEEN ? -world.width : 0
    const oy = !world.wrapsY ? 0 : y < WRAP_SEEN ? world.height : y > world.height - WRAP_SEEN ? -world.height : 0
    if (ox !== 0) draw(ox, 0)
    if (oy !== 0) draw(0, oy)
    if (ox !== 0 && oy !== 0) draw(ox, oy)
  }

  function syncEffects(frame: Frame3d): void {
    const { state, effects } = frame
    const world = state.world
    decals.begin()
    const lit = neon()
    for (const scorch of effects.scorches) {
      const fade = Math.max(0, 1 - scorch.age / 40)
      twins(world, scorch.x, scorch.y, (ox, oy) => {
        // Burnt in; on the neon deck, with a dying violet glow round the black.
        if (lit) decals.blob(scorch.x + ox, scorch.y + oy, scorch.r * 1.15, scorch.r * 1.15, 0, '#7a1f9a', 0.3 * fade, true)
        decals.blob(scorch.x + ox, scorch.y + oy, scorch.r, scorch.r, 0, lit ? '#000000' : '#0a0806', (lit ? 0.75 : 0.6) * fade, true)
      })
    }
    for (const skid of effects.skids) twins(world, skid.x0, skid.y0, (ox, oy) => decals.stripe(skid.x0 + ox, skid.y0 + oy, skid.x1 + ox, skid.y1 + oy, lit ? 4 : 7, lit ? NEON.cyan : '#14100c', (lit ? 0.2 : 0.34) * Math.max(0, 1 - skid.age / 25)))
    // The ribbons of light behind the cars, in the neon skin: there are none in the other.
    for (const trail of effects.trails) {
      const fade = Math.max(0, 1 - trail.age / TRAIL_LIFE)
      twins(world, trail.x0, trail.y0, (ox, oy) => {
        decals.stripe(trail.x0 + ox, trail.y0 + oy, trail.x1 + ox, trail.y1 + oy, 12, trail.colour, 0.2 * fade)
        decals.stripe(trail.x0 + ox, trail.y0 + oy, trail.x1 + ox, trail.y1 + oy, 4, trail.colour, 0.9 * fade)
      })
    }
    for (const slick of state.slicks) {
      const fade = Math.min(1, slick.life / 60)
      twins(world, slick.x, slick.y, (ox, oy) => {
        if (lit) decals.blob(slick.x + ox, slick.y + oy, 60, 48, (slick.x % 7) / 7, NEON.magenta, 0.5 * fade)
        decals.blob(slick.x + ox, slick.y + oy, 56, 44, (slick.x % 7) / 7, lit ? '#030306' : '#0d0c12', (lit ? 0.95 : 0.88) * fade)
        decals.blob(slick.x - 10 + ox, slick.y - 8 + oy, 24, 10, 0.4, lit ? NEON.cyan : '#8a6cff', 0.25 * fade)
      })
    }
    if (lit) {
      // Each car's own light on the deck under it.
      for (const car of state.cars) {
        if (!car.alive) continue
        const pose = frame.poseAt(car.seat)
        const model = modelOf(car.model)
        const colour = side(state, car.seat)
        twins(world, pose.x, pose.y, (ox, oy) => decals.blob(pose.x + ox, pose.y + oy, model.length / 2 + 26, model.width / 2 + 26, pose.heading, colour, 0.42, true))
      }
    } else if (!frame.shadows) {
      // No real shadows: a dark patch under each car and barrel instead.
      for (const car of state.cars) {
        if (!car.alive) continue
        const pose = frame.poseAt(car.seat)
        const model = modelOf(car.model)
        twins(world, pose.x, pose.y, (ox, oy) => decals.blob(pose.x + ox, pose.y + oy, model.length / 2 + 6, model.width / 2 + 6, pose.heading, '#000000', 0.4))
      }
      for (const barrel of state.barrels) if (barrel.down === 0) twins(world, barrel.x, barrel.y, (ox, oy) => decals.blob(barrel.x + ox, barrel.y + oy, 20, 20, 0, '#000000', 0.35))
    }
    decals.end()

    billboards.begin()
    for (const p of effects.particles) {
      const age = p.max - p.life
      const share = p.life / p.max
      twins(world, p.x, p.y, (ox, oy) => {
        if (p.kind === 'smoke') billboards.add(p.x + ox, 12 + age * 46, p.y + oy, p.size * 1.25, 0, p.colour, 0.4 * share)
        else if (p.kind === 'fire') billboards.add(p.x + ox, 13 + age * 34, p.y + oy, p.size * 1.3, 1, p.colour, share)
        else billboards.add(p.x + ox, 10 + age * 150 - age * age * 520, p.y + oy, p.size, 1, p.colour, share)
      })
    }
    // A designed burst is a flat picture: stood up to face the camera, it is a blast seen from the side.
    for (const burst of effects.live) {
      const frameData = burstFrame(burst.runtime)
      const lift = 12 + burst.scale * 7
      for (const shape of frameData.shapes) {
        const style = shape.kind === 'smoke' ? 0 : shape.kind === 'ring' ? 2 : shape.kind === 'shard' ? 3 : 1
        twins(world, burst.x, burst.y, (ox, oy) => billboards.add(burst.x + ox, lift, burst.y + oy, Math.max(0.5, shape.size) * burst.scale * (style === 3 ? 0.8 : 1), style, shape.color, shape.alpha, shape.x * burst.scale, -shape.y * burst.scale))
      }
    }
    billboards.end()
  }

  /**
   * What one view sees of a time trial: its own crates and tokens, the gates
   * it has still to pass, and the bright ring on its own next one. Every view
   * is drawn from the one scene, so this is set before each.
   */
  /**
   * A wraparound arena, for one view: everything that stands or moves in it
   * is put where it is nearest the view's own car, across an edge if that is
   * nearer, so what is just past the edge is seen there. Each view is drawn
   * from the one scene, so this is done before each; moving a thing a whole
   * arena over leaves it the same thing, so nothing has to be put back.
   */
  function nearFor(state: State, pose: Pose): void {
    const world = state.world
    if (!world.wrap) return
    for (const child of things.children) {
      if (child === ropes) continue
      child.position.x = pose.x + gapX(world, child.position.x - pose.x)
      child.position.z = pose.y + gapY(world, child.position.z - pose.y)
    }
    // A line is two ends in one buffer: both go where the crate at the end of it went.
    for (let i = 0; i < ropeCount; i += 1) {
      const at = i * 6
      const ox = pose.x + gapX(world, ropeHome[at + 3]! - pose.x) - ropeHome[at + 3]!
      const oy = pose.y + gapY(world, ropeHome[at + 5]! - pose.y) - ropeHome[at + 5]!
      ropePoints[at] = ropeHome[at]! + ox
      ropePoints[at + 2] = ropeHome[at + 2]! + oy
      ropePoints[at + 3] = ropeHome[at + 3]! + ox
      ropePoints[at + 5] = ropeHome[at + 5]! + oy
    }
    if (ropeCount > 0) ropeGeometry.getAttribute('position').needsUpdate = true
  }

  /**
   * A wraparound arena's shadows, for one view: the shadow map is fitted
   * round the view's own car rather than the arena, so there is no edge
   * past which they stop, and drawn again for each view, since `nearFor`
   * has moved the cars and the rest for it. The middle moves in steps, so
   * the shadows do not swim as the car drives.
   */
  function shadowFor(world: ArenaWorld, pose: Pose): void {
    if (!world.wrap) return
    const half = Math.max(world.width, world.height) / 2 + WRAP_SHADOW
    const x = Math.round(pose.x / SHADOW_STEP) * SHADOW_STEP
    const y = Math.round(pose.y / SHADOW_STEP) * SHADOW_STEP
    stage.fitShadow(x - half, y - half, x + half, y + half, 300)
    stage.renderer.shadowMap.needsUpdate = true
  }

  /** Each view's car as its camera follows it: never jumping a whole arena over, though the car comes on at the far edge. */
  const followed = new Map<number, { x: number; y: number }>()

  function showFor(state: State, seat: number): void {
    for (const entry of laned) entry.thing.visible = entry.lane === seat
    if (!state.trial) return
    // The other cars pass through this one: one that is on top of it is not drawn, so a driver sees their own.
    const own = state.cars[seat]
    for (const car of state.cars) {
      const entry = cars.get(car.seat)
      if (!entry) continue
      const near = own !== undefined && car.seat !== seat && Math.hypot(gapX(state.world, car.rig.x - own.rig.x), gapY(state.world, car.rig.y - own.rig.y)) < GHOST_CLEAR
      entry.rig.group.visible = car.alive && !near
    }
    const done = state.cars[seat]?.gate ?? 0
    gateMarks.forEach((mark, index) => {
      mark.mesh.visible = index > done
    })
    for (const [owner, mark] of nextMarks) {
      mark.picture.mesh.visible = owner === seat
      mark.beam.visible = owner === seat
    }
    const run = ropeRuns.find((found) => found.lane === seat)
    ropeGeometry.setDrawRange(run ? run.start * 2 : 0, run ? run.count * 2 : 0)
  }

  /** Point a view's camera: behind its car, or in its driver's seat. */
  function aim(frame: Frame3d, view: View, camera: THREE.PerspectiveCamera): void {
    const { state, dt } = frame
    const follow = followOf(view.seat)
    const car = state.cars[view.seat]!
    let pose: Pose = frame.poseAt(view.seat)
    // A wrecked car's view stays on the wreck until it is back.
    if (!car.alive) pose = { ...follow.last, x: pose.x, y: pose.y }
    // In a wraparound arena the camera follows the car straight on over the edge, and is then put back beside it.
    const world = state.world
    const last = followed.get(view.seat)
    const fed = world.wrap && last ? { ...pose, x: last.x + gapX(world, pose.x - last.x), y: last.y + gapY(world, pose.y - last.y) } : pose
    followed.set(view.seat, { x: fed.x, y: fed.y })
    const overX = fed.x - pose.x
    const overY = fed.y - pose.y
    follow.follow(fed, dt)
    const look = frame.lookOf(view.seat)
    // A tall, narrow view (half a split screen) needs a wider lens to see as much to each side.
    const widen = view.w / Math.max(1, view.h) < 1.1 ? 10 : 0
    // The camera goes up with the car, off a ramp.
    const lift = car.alive ? (cars.get(view.seat)?.lift ?? 0) : 0
    const raised = (shot: ReturnType<FollowCamera['shot']>): ReturnType<FollowCamera['shot']> => ({ ...shot, x: shot.x - overX, y: shot.y - overY, tx: shot.tx - overX, ty: shot.ty - overY, h: shot.h + lift, th: shot.th + lift })
    if (frame.view === 'cockpit') {
      const eye = cars.get(view.seat)?.rig.eye ?? { x: 0, h: 22 }
      stage.aimAt(camera, raised(follow.shot('cockpit', { eye })), Math.max(48, Math.min(96, (76 + widen) / Math.sqrt(look))))
    } else {
      const distance = CHASE_DISTANCE / Math.max(0.3, frame.zoom * look)
      // What stands in the camera's way is what stands higher than the car does: from up on a rock, the rock is the floor.
      const heightAt = (x: number, y: number): number => Math.max(0, heightOn(world, x, y) - lift)
      stage.aimAt(camera, raised(follow.shot('chase', { distance, heightAt })), 60 + widen + (car.alive && (car.nitroTicks > 0 || car.zipTicks > 0) ? 6 : 0))
    }
  }

  /**
   * Point the fixed camera: where the rules stand it, whatever the cars do.
   * It may stand a long way back from a big arena, so its lens reaches
   * further than a camera riding with a car has to; the keys that zoom a
   * view lengthen and shorten its lens.
   */
  function aimFixed(frame: Frame3d, view: View, camera: THREE.PerspectiveCamera): void {
    const world = frame.state.world
    camera.near = 12
    camera.far = Math.max(9000, Math.max(world.width, world.height) * 6)
    stage.aimAt(camera, fixedShot(frame.fixed), Math.max(10, Math.min(120, frame.fixed.fov / frame.lookOf(view.seat))))
  }

  return {
    resize(width, height, dpr) {
      stage.resize(width, height, dpr)
    },

    reset() {
      // The arena itself is built by the first frame that draws it: most matches (the ones behind the menu) never are.
      follows.clear()
      followed.clear()
      stage.darken()
    },

    kick(seat, amount) {
      followOf(seat).kick(amount)
    },

    flash(x, y, power) {
      stage.flash(x, y, power)
    },

    panView(seat, dx, dy) {
      followOf(seat).pan(dx, dy)
    },

    holdView(seat, holding) {
      followOf(seat).hold(holding)
    },

    resetView(seat) {
      followOf(seat).reset()
    },

    refreshArt,

    render(frame) {
      const { state, views, dt } = frame
      if (skinSeen !== skinVersion()) {
        // Another skin: paint the small things, and build the arena, the cars, the icons and the gates again.
        skinSeen = skinVersion()
        dress()
        builtFor = null
        gatesFor = null
        refreshArt()
      }
      if (builtFor !== state.world) buildArena(state.world)
      syncCars(frame)
      syncThings(frame)
      syncEffects(frame)
      const fixed = frame.view === 'fixed'
      // The fixed camera shows every driver the same picture, so it is drawn once, across all their views: no split
      // screen. But for a time trial with more than one driver here, where each has gates and crates of their own to see.
      const shown: readonly View[] = fixed && views.length > 1 && !state.trial ? [spanOf(views)] : views
      // The fixed camera has a lens of its own for each view, apart from the one that rides with the view's car.
      const rects = shown.map((view) => ({ x: view.x, y: view.y, w: view.w, h: view.h, key: fixed ? `fixed${view.seat}` : view.seat }))
      const middle: Pose = { x: state.world.width / 2, y: state.world.height / 2, heading: 0 }
      // The haze is set for a camera beside its car. One that may stand a long way off has it begin past the far
      // side of the arena, so the whole arena is clear from wherever it stands.
      const fog = fixed && scene.fog instanceof THREE.Fog ? scene.fog : null
      const haze = fog ? { near: fog.near, far: fog.far } : null
      if (fog) {
        const reach = Math.hypot(frame.fixed.x - middle.x, frame.fixed.y - middle.y, frame.fixed.h) + Math.hypot(state.world.width, state.world.height) / 2
        fog.near = Math.max(fog.near, reach * 1.05)
        fog.far = Math.max(fog.far, reach * 3.5)
      }
      const projectors = stage.render(rects, (rect, camera) => (fixed ? aimFixed : aim)(frame, shown[rects.indexOf(rect)]!, camera), {
        dt,
        shadows: frame.shadows,
        before(rect) {
          const seat = shown[rects.indexOf(rect)]!.seat
          // What a wraparound arena is drawn round: the view's car, or for the fixed camera the arena as it is.
          const round = fixed ? middle : frame.poseAt(seat)
          showFor(state, seat)
          nearFor(state, round)
          if (frame.shadows) shadowFor(state.world, round)
          if (frame.view !== 'cockpit') return
          // From the driver's seat, the glass and the cage round it are not in the way.
          const own = cars.get(seat)
          if (!own) return
          for (const part of own.rig.cabin) part.visible = false
          own.rig.shield.visible = false
          own.rig.ring.visible = false
        },
        after(rect) {
          if (frame.view !== 'cockpit') return
          const seat = shown[rects.indexOf(rect)]!.seat
          const own = cars.get(seat)
          if (!own) return
          for (const part of own.rig.cabin) part.visible = true
          own.rig.shield.visible = (state.cars[seat]?.shield ?? 0) > 0
          own.rig.ring.visible = neon() || Boolean(state.cars[seat]?.paint && PAINTS[state.cars[seat]!.paint]?.colours)
        },
      })
      if (fog && haze) {
        fog.near = haze.near
        fog.far = haze.far
      }
      const world = state.world
      return projectors.map((projector, index) => ({
        ...projector,
        view: shown[index]!,
        gapX: (d: number) => gapX(world, d),
        gapY: (d: number) => gapY(world, d),
        // What is across an edge of a wraparound arena is shown where the camera sees it: on its own side. (The fixed camera sees the arena as it is.)
        toScreen: fixed ? projector.toScreen : (x: number, y: number, h: number) => projector.toScreen(projector.x + gapX(world, x - projector.x), projector.y + gapY(world, y - projector.y), h),
      }))
    },

    dispose() {
      for (const thing of arenaOwned.splice(0)) thing.dispose()
      for (const entry of cars.values()) entry.rig.dispose()
      for (const picture of pictures) picture.dispose()
      for (const mark of gateMarks) mark.dispose()
      rampShape.dispose()
      stage.dispose()
    },
  }
}

/** One view across all of these: the first one's seat, over the rectangle they cover between them. */
function spanOf(views: readonly View[]): View {
  const x = Math.min(...views.map((view) => view.x))
  const y = Math.min(...views.map((view) => view.y))
  return { seat: views[0]!.seat, x, y, w: Math.max(...views.map((view) => view.x + view.w)) - x, h: Math.max(...views.map((view) => view.y + view.h)) - y }
}

/** How deep a pit is drawn, for anything that wants to show a car going down one. */
export const PIT_FLOOR = -PIT_DEPTH
