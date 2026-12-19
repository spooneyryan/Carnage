// THE CARS IN THREE DIMENSIONS.
//
// Each of the seven models is built here from boxes, drums and slabs cut to
// the same outline the top-down art draws, so a Brute is the same Brute from
// behind as from above. A car is a group at the origin with its nose along
// +x, its wheels on the ground and y up, as long and as wide as its model.
// Parts a driver would be sitting inside (the glass, the cage, the helmet)
// are listed as `cabin`, and hidden from that car's own cockpit view.

import * as THREE from 'three'
import type { SpriteAsset } from '@ccllc/arcade/sprite'
import { drawSpriteAsset } from '@ccllc/studio/render'
import { modelOf, type GunStyle } from '../../sim/index.js'
import { CAR_EXTENT, type Colours } from '../art.js'

export interface CarRig {
  group: THREE.Group
  /** Turned with the steering. */
  steered: THREE.Object3D[]
  /** Rolled with the road. */
  wheels: { mesh: THREE.Object3D; radius: number }[]
  cabin: THREE.Object3D[]
  /** The tail lights' material: brighter under braking. */
  brake: THREE.MeshStandardMaterial
  /** Where the gun stands, and what is standing there now. */
  mount: THREE.Group
  gunKey: string
  /** The driver's eye for the cockpit view: forward of the middle, and up. */
  eye: { x: number; h: number }
  /** Roof height, for what rides on top (a carried flag). */
  roof: number
  length: number
  width: number
  nitro: THREE.Mesh
  shield: THREE.Mesh
  ring: THREE.Mesh
  dispose(): void
}

const GLASS = 0x1b2633
const TYRE = 0x151515
const STEEL = 0x9aa3ab
const GUNMETAL = 0x2b2b2b

const tyreMaterial = new THREE.MeshStandardMaterial({ color: TYRE, roughness: 0.9, metalness: 0 })
const hubMaterial = new THREE.MeshStandardMaterial({ color: 0x70767c, roughness: 0.5, metalness: 0.5 })
const glassMaterial = new THREE.MeshStandardMaterial({ color: GLASS, roughness: 0.15, metalness: 0.6 })
const steelMaterial = new THREE.MeshStandardMaterial({ color: STEEL, roughness: 0.4, metalness: 0.7 })
const gunMaterial = new THREE.MeshStandardMaterial({ color: GUNMETAL, roughness: 0.6, metalness: 0.5 })
const greyMaterial = new THREE.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.7, metalness: 0.3 })
const headMaterial = new THREE.MeshStandardMaterial({ color: 0xfff6c2, emissive: 0xfff0a0, emissiveIntensity: 1.6 })
const whiteMaterial = new THREE.MeshStandardMaterial({ color: 0xf1f1f1, roughness: 0.5 })

/** Everything a body is put together with: each call adds one part to the car. */
class Kit {
  readonly group = new THREE.Group()
  readonly steered: THREE.Object3D[] = []
  readonly wheels: { mesh: THREE.Object3D; radius: number }[] = []
  readonly cabin: THREE.Object3D[] = []
  readonly owned: (THREE.Material | THREE.BufferGeometry | THREE.Texture)[] = []
  readonly livery: THREE.MeshStandardMaterial
  readonly dark: THREE.MeshStandardMaterial
  readonly plate: THREE.MeshStandardMaterial
  readonly brake: THREE.MeshStandardMaterial

  constructor(colours: Colours) {
    this.livery = new THREE.MeshStandardMaterial({ color: colours.livery, roughness: 0.42, metalness: 0.25 })
    this.dark = new THREE.MeshStandardMaterial({ color: colours.dark, roughness: 0.5, metalness: 0.2 })
    this.plate = new THREE.MeshStandardMaterial({ color: new THREE.Color(colours.livery).multiplyScalar(0.7), roughness: 0.6, metalness: 0.3 })
    this.brake = new THREE.MeshStandardMaterial({ color: 0x7a1010, emissive: 0xff2a2a, emissiveIntensity: 0.25 })
    this.owned.push(this.livery, this.dark, this.plate, this.brake)
  }

  private add<T extends THREE.Object3D>(part: T, cabin = false): T {
    part.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true
    })
    this.group.add(part)
    if (cabin) this.cabin.push(part)
    return part
  }

  /** A box `long` by `high` by `wide`, its middle at (x, y, z). */
  box(long: number, high: number, wide: number, x: number, y: number, z: number, material: THREE.Material, cabin = false): THREE.Mesh {
    const geometry = new THREE.BoxGeometry(long, high, wide)
    this.owned.push(geometry)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    return this.add(mesh, cabin)
  }

  /** A flat outline (as the top-down art draws it: x forward, y across) stood up from `y0` to `y0 + high`. */
  slab(points: readonly (readonly [number, number])[], y0: number, high: number, material: THREE.Material, bevel = 1.5): THREE.Mesh {
    const shape = new THREE.Shape()
    points.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y)))
    shape.closePath()
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: high - bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, steps: 1 })
    // The outline is in x and y; lay it down so its thickness runs up.
    geometry.rotateX(-Math.PI / 2)
    this.owned.push(geometry)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.y = y0
    return this.add(mesh)
  }

  /** A drum along x: `long`, of `radius`, its middle at (x, y, z). */
  drum(radius: number, long: number, x: number, y: number, z: number, material: THREE.Material, cabin = false): THREE.Mesh {
    const geometry = new THREE.CylinderGeometry(radius, radius, long, 18)
    geometry.rotateZ(Math.PI / 2)
    this.owned.push(geometry)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    return this.add(mesh, cabin)
  }

  /** A drum standing up. */
  post(radius: number, high: number, x: number, y: number, z: number, material: THREE.Material, cabin = false): THREE.Mesh {
    const geometry = new THREE.CylinderGeometry(radius, radius, high, 18)
    this.owned.push(geometry)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    return this.add(mesh, cabin)
  }

  ball(radius: number, x: number, y: number, z: number, material: THREE.Material, scale: [number, number, number] = [1, 1, 1], cabin = false): THREE.Mesh {
    const geometry = new THREE.SphereGeometry(radius, 16, 10)
    this.owned.push(geometry)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    mesh.scale.set(...scale)
    return this.add(mesh, cabin)
  }

  /** One wheel at (x, z), `radius` tall and `wide`; the front ones turn with the steering. */
  wheel(x: number, z: number, radius: number, wide: number, steers: boolean): void {
    const pivot = new THREE.Group()
    pivot.position.set(x, radius, z)
    const tyre = new THREE.CylinderGeometry(radius, radius, wide, 16)
    tyre.rotateX(Math.PI / 2)
    const hub = new THREE.CylinderGeometry(radius * 0.5, radius * 0.5, wide + 0.8, 6)
    hub.rotateX(Math.PI / 2)
    this.owned.push(tyre, hub)
    const roller = new THREE.Group()
    roller.add(new THREE.Mesh(tyre, tyreMaterial), new THREE.Mesh(hub, hubMaterial))
    pivot.add(roller)
    this.add(pivot)
    if (steers) this.steered.push(pivot)
    this.wheels.push({ mesh: roller, radius })
  }

  /** Four wheels: a rear pair and a front pair. */
  axles(rearX: number, frontX: number, z: number, radius: number, wide: number): void {
    for (const side of [-z, z]) {
      this.wheel(rearX, side, radius, wide, false)
      this.wheel(frontX, side, radius, wide, true)
    }
  }

  /** Head lights at the nose and tail lights behind, `z` either side of the middle. */
  lights(nose: number, tail: number, z: number, y: number): void {
    for (const side of [-z, z]) {
      this.box(1.6, 3.5, 6, nose, y, side, headMaterial)
      this.box(1.6, 3.5, 6, tail, y, side, this.brake)
    }
  }
}

const roundRect = (x: number, y: number, w: number, h: number, r: number): [number, number][] => {
  const out: [number, number][] = []
  const corners: [number, number, number][] = [
    [x + w - r, y + r, -Math.PI / 2],
    [x + w - r, y + h - r, 0],
    [x + r, y + h - r, Math.PI / 2],
    [x + r, y + r, Math.PI],
  ]
  for (const [cx, cy, from] of corners) {
    for (let i = 0; i <= 3; i += 1) {
      const a = from + (i / 3) * (Math.PI / 2)
      out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
    }
  }
  return out
}

interface Built {
  /** Where the gun stands. */
  mount: [number, number]
  eye: { x: number; h: number }
  roof: number
  /** The size the body below was drawn at, where that is not its model's. */
  drawn?: [number, number]
}

const BODIES: Record<string, (kit: Kit) => Built> = {
  buggy(kit) {
    kit.axles(-17, 17, 18, 8, 9)
    kit.slab(roundRect(-32, -14, 64, 28, 7), 5, 9, kit.livery)
    kit.box(20, 5, 24, 21, 16, 0, kit.livery)
    kit.box(16, 6, 25, -23, 16.5, 0, kit.livery)
    kit.box(20.4, 5.4, 6, 21, 16, 0, kit.dark)
    kit.box(16.4, 6.4, 6, -23, 16.5, 0, kit.dark)
    // The cockpit, and the cage over it.
    kit.box(20, 8, 20, -2, 17.5, 0, glassMaterial, true)
    for (const x of [-12, 8]) for (const z of [-10, 10]) kit.box(1.6, 13, 1.6, x, 20.5, z, whiteMaterial, true)
    for (const z of [-10, 10]) kit.box(21.6, 1.6, 1.6, -2, 27, z, whiteMaterial, true)
    for (const x of [-12, 8]) kit.box(1.6, 1.6, 21.6, x, 27, 0, whiteMaterial, true)
    kit.lights(32, -32, 9, 10.5)
    return { mount: [14, 18.5], eye: { x: -7, h: 30 }, roof: 28 }
  },

  hornet(kit) {
    kit.axles(-15, 15, 13, 6.5, 6.5)
    kit.box(3, 3, 24, -15, 6.5, 0, greyMaterial)
    kit.box(3, 3, 24, 15, 6.5, 0, greyMaterial)
    kit.slab([[27, 0], [16, -8], [-22, -9], [-25, -6], [-25, 6], [-22, 9], [16, 8]], 4, 8, kit.livery, 1.2)
    kit.box(46, 1, 4, -1, 12.3, 0, kit.dark)
    // The wing on its two struts.
    kit.box(5, 1.6, 26, -24.5, 19, 0, kit.dark)
    for (const z of [-7, 7]) kit.box(1.6, 8, 1.6, -24, 15, z, greyMaterial)
    // The driver: a seat back, and a helmet with a visor.
    kit.box(3, 9, 10, -11, 15, 0, greyMaterial)
    kit.ball(5.5, -6, 17, 0, whiteMaterial, [1, 1, 1], true)
    kit.box(2, 3, 8, -1.6, 17.5, 0, glassMaterial, true)
    kit.lights(24, -25, 4, 8)
    return { mount: [8, 12.5], eye: { x: -8, h: 24 }, roof: 23 }
  },

  brute(kit) {
    for (const z of [-22, 22]) {
      kit.wheel(-28, z, 9, 11, false)
      kit.wheel(-10, z, 9, 11, false)
      kit.wheel(24, z, 9, 11, true)
    }
    kit.slab(roundRect(-41, -20, 82, 40, 4), 6, 11, kit.dark, 1.2)
    kit.box(66, 16, 34, -5, 25, 0, kit.livery)
    // Armour plates down the sides.
    for (const x of [-27.5, -11.5, 4.5, 20.5]) for (const z of [-17.6, 17.6]) kit.box(13, 10, 1.6, x, 25, z, kit.plate)
    // The bull bar and its studs.
    kit.box(5, 15, 38, 39, 13, 0, greyMaterial)
    for (const z of [-12, -4, 4, 12]) kit.box(3, 3, 3, 42.5, 13, z, steelMaterial)
    // The slit the driver looks through.
    kit.box(1.4, 5, 24, 28.2, 28, 0, glassMaterial, true)
    kit.lights(41, -41, 14, 12)
    return { mount: [6, 33], eye: { x: 2, h: 52 }, roof: 34 }
  },

  interceptor(kit) {
    kit.axles(-22, 20, 17, 8.5, 8.5)
    kit.slab([[38, 0], [30, -9], [4, -15], [-34, -15], [-37, -11], [-37, 11], [-34, 15], [4, 15], [30, 9]], 4, 8, kit.livery, 2)
    for (const z of [-3.5, 3.5]) kit.box(68, 0.8, 3, -2, 12.2, z, whiteMaterial)
    kit.ball(1, -4, 12, 0, glassMaterial, [13, 7, 8], true)
    // The wing, high on two struts.
    kit.box(6, 1.6, 34, -37, 21, 0, kit.dark)
    for (const z of [-12, 12]) kit.box(2, 9, 2, -36, 16.5, z, greyMaterial)
    kit.lights(30, -37, 8, 8)
    return { mount: [16, 12.5], eye: { x: -6, h: 22 }, roof: 20, drawn: [76, 36] }
  },

  rally(kit) {
    kit.axles(-18, 17, 15, 7.5, 8)
    for (const z of [-14.5, 14.5]) kit.box(1.5, 7, 7, -27, 6, z, gunMaterial)
    kit.slab(roundRect(-30, -15, 60, 30, 8), 5, 10, kit.livery)
    kit.box(12, 3, 12, 18, 16.5, 0, kit.dark)
    kit.box(6, 10.4, 30.4, -27, 10.2, 0, kit.dark)
    // The cabin: glass all round, a white roof, and the light bar on it.
    kit.box(24, 8, 23, -3, 19, 0, glassMaterial, true)
    kit.box(22, 1.6, 22, -3, 23.6, 0, whiteMaterial, true)
    kit.box(3, 3, 24, 3.5, 25.6, 0, gunMaterial, true)
    for (const z of [-9, -3, 3, 9]) kit.box(1.2, 2.4, 3, 5.2, 25.6, z, headMaterial, true)
    kit.lights(30, -30, 9, 10.5)
    return { mount: [14, 16], eye: { x: -2, h: 26 }, roof: 27 }
  },

  tanker(kit) {
    for (const z of [-19, 19]) {
      kit.wheel(-30, z, 8, 9.5, false)
      kit.wheel(-14, z, 8, 9.5, false)
      kit.wheel(28, z, 8, 9.5, true)
    }
    kit.box(84, 5, 14, 0, 8.5, 0, greyMaterial)
    // The tank: brushed steel with round ends, banded in the livery.
    const steel = new THREE.MeshStandardMaterial({ color: 0xa9b1b8, roughness: 0.35, metalness: 0.75 })
    kit.owned.push(steel)
    kit.drum(15, 36, -13, 25, 0, steel)
    kit.ball(15, -31, 25, 0, steel, [0.7, 1, 1])
    kit.ball(15, 5, 25, 0, steel, [0.7, 1, 1])
    for (const x of [-25, -13, -1]) kit.drum(15.5, 4, x, 25, 0, kit.livery)
    kit.post(4, 2.5, -13, 40.5, 0, greyMaterial)
    // The cab.
    kit.box(24, 23, 32, 30, 22, 0, kit.livery)
    kit.box(4, 23.4, 32.4, 20, 22, 0, kit.dark)
    kit.box(1.4, 8, 27, 42.2, 27, 0, glassMaterial, true)
    for (const z of [-16.2, 16.2]) kit.box(12, 7, 1, 33, 27, z, glassMaterial, true)
    kit.lights(42, -42, 12, 13)
    return { mount: [28, 33.5], eye: { x: 6, h: 50 }, roof: 41, drawn: [84, 40] }
  },

  striker(kit) {
    kit.axles(-18, 17, 17, 7.5, 9)
    kit.slab([[32, -8], [24, -15], [-28, -15], [-32, -10], [-32, 10], [-28, 15], [24, 15], [32, 8]], 5, 10, kit.livery, 1.5)
    // The mount, ringed in hazard yellow.
    kit.post(12, 3, 8, 16.5, 0, gunMaterial)
    const ring = new THREE.TorusGeometry(10.5, 1.3, 6, 24)
    ring.rotateX(Math.PI / 2)
    const yellow = new THREE.MeshStandardMaterial({ color: 0xf2c230, roughness: 0.6 })
    kit.owned.push(ring, yellow)
    const hazard = new THREE.Mesh(ring, yellow)
    hazard.position.set(8, 18, 0)
    kit.group.add(hazard)
    // Ammo boxes, and a little cockpit at the back.
    for (const z of [-9, 9]) kit.box(12, 6, 8, -20, 18, z, kit.dark)
    kit.box(10, 7, 14, -7, 18.5, 0, glassMaterial, true)
    kit.lights(32, -32, 11, 10.5)
    return { mount: [8, 18], eye: { x: -14, h: 36 }, roof: 22 }
  },
}

/** A car drawn in the workshop: its picture on a slab, on four wheels. */
function spriteBody(kit: Kit, sprite: SpriteAsset, length: number, width: number): Built | null {
  const scale = 4
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil((length + 8) * scale)
  canvas.height = Math.ceil((width + 8) * scale)
  const ctx = canvas.getContext('2d')!
  ctx.translate(canvas.width / 2, canvas.height / 2)
  ctx.scale(scale, scale)
  if (!drawSpriteAsset(ctx, sprite, CAR_EXTENT * (length / 68))) return null
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  const art = new THREE.MeshStandardMaterial({ map: texture, transparent: true, alphaTest: 0.3, roughness: 0.6 })
  kit.owned.push(texture, art)
  kit.axles(-length * 0.26, length * 0.26, width * 0.5, 7.5, 8)
  kit.box(length - 6, 8, width - 6, 0, 10, 0, kit.plate)
  // Lying flat on top, the way it was drawn: nose to +x.
  const plane = new THREE.PlaneGeometry(length + 8, width + 8)
  plane.rotateX(-Math.PI / 2)
  kit.owned.push(plane)
  const picture = new THREE.Mesh(plane, art)
  picture.position.y = 14.4
  kit.group.add(picture)
  return { mount: [length / 2 - 24, 14.5], eye: { x: -4, h: 27 }, roof: 16 }
}

/** A gun on its mount, barrel along +x: the model's own, three barrels for spread, one more aft for reverse. */
function buildGun(style: GunStyle, mod: string, tail: number): THREE.Group {
  const group = new THREE.Group()
  const part = (geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    group.add(mesh)
    return mesh
  }
  const barrel = (radius: number, long: number): THREE.BufferGeometry => new THREE.CylinderGeometry(radius, radius, long, 10).rotateZ(Math.PI / 2)
  if (mod === 'spread') {
    part(new THREE.BoxGeometry(12, 6, 11), gunMaterial, 6, 3)
    for (const a of [-0.26, 0, 0.26]) {
      const mesh = part(barrel(1.6, 20), steelMaterial, 8 + Math.cos(a) * 10, 4, Math.sin(a) * 10)
      mesh.rotation.y = -a
    }
  } else if (style === 'cannon') {
    part(new THREE.CylinderGeometry(10, 11, 8, 16), gunMaterial, 4, 4)
    part(barrel(4, 30), steelMaterial, 22, 5)
    part(barrel(6, 7), gunMaterial, 36, 5)
  } else if (style === 'rapid') {
    part(new THREE.BoxGeometry(16, 8, 14), gunMaterial, 6, 4)
    const cluster = new THREE.Group()
    cluster.name = 'rotary'
    cluster.position.set(24, 5, 0)
    for (let i = 0; i < 3; i += 1) {
      const a = (i / 3) * Math.PI * 2
      const mesh = new THREE.Mesh(barrel(1.3, 24), steelMaterial)
      mesh.position.set(0, Math.cos(a) * 2.6, Math.sin(a) * 2.6)
      mesh.castShadow = true
      cluster.add(mesh)
    }
    group.add(cluster)
    part(new THREE.BoxGeometry(3, 8, 8), gunMaterial, 26, 5)
  } else {
    part(new THREE.BoxGeometry(12, 4, 7), gunMaterial, 6, 2)
    part(barrel(2, 24), steelMaterial, 18, 3)
  }
  if (mod === 'reverse') part(barrel(2, 18), steelMaterial, tail, -2)
  return group
}

/** What a gun is worn as: rebuilt when this changes. */
export const gunKeyOf = (style: GunStyle, mod: string): string => `${style}|${mod === 'spread' || mod === 'reverse' ? mod : ''}`

export function setGun(rig: CarRig, style: GunStyle, mod: string): void {
  const key = gunKeyOf(style, mod)
  if (rig.gunKey === key) return
  for (const child of [...rig.mount.children]) {
    rig.mount.remove(child)
    child.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
  }
  // The aft barrel sits at the tail, measured back from the mount.
  rig.mount.add(buildGun(style, mod, -rig.length / 2 + 4 - rig.mount.position.x))
  rig.gunKey = key
}

const nitroGeometry = new THREE.ConeGeometry(7, 44, 10).rotateZ(Math.PI / 2)
const nitroMaterial = new THREE.MeshBasicMaterial({ color: 0x8fd0ff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false })
const shieldGeometry = new THREE.SphereGeometry(1, 20, 12)
const ringGeometry = new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2)

/**
 * One car: `model` from CAR_MODELS in these colours, or `sprite` on a slab
 * where the workshop has drawn one. `side` is its side's colour, for the
 * ring a painted car wears on the ground.
 */
export function buildCar(model: number, colours: Colours, side: string, painted: boolean, sprite: SpriteAsset | null): CarRig {
  const spec = modelOf(model)
  const kit = new Kit(colours)
  const built = (sprite && spriteBody(kit, sprite, spec.length, spec.width)) || (BODIES[spec.id] ?? BODIES.buggy!)(kit)
  // Each body is put together at a size of its own; fit it to the model's.
  const sx = built.drawn ? spec.length / built.drawn[0] : 1
  const sz = built.drawn ? spec.width / built.drawn[1] : 1
  kit.group.scale.set(sx, 1, sz)

  const group = new THREE.Group()
  group.add(kit.group)
  const mount = new THREE.Group()
  mount.position.set(built.mount[0] * sx, built.mount[1], 0)
  group.add(mount)

  const nitro = new THREE.Mesh(nitroGeometry, nitroMaterial)
  nitro.position.set(-spec.length / 2 - 20, 9, 0)
  nitro.visible = false
  group.add(nitro)

  const shieldMaterial = new THREE.MeshBasicMaterial({ color: 0x8cdcff, transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending })
  const shield = new THREE.Mesh(shieldGeometry, shieldMaterial)
  shield.scale.set(spec.length / 2 + 14, built.roof * 0.5 + 16, spec.width / 2 + 14)
  shield.position.y = built.roof * 0.5
  shield.visible = false
  group.add(shield)

  const ringMaterial = new THREE.MeshBasicMaterial({ color: side, transparent: true, opacity: 0.9, depthWrite: false })
  const ring = new THREE.Mesh(ringGeometry, ringMaterial)
  ring.scale.set(spec.length / 2 + 12, 1, spec.width / 2 + 12)
  ring.position.y = 0.8
  ring.visible = painted
  group.add(ring)
  kit.owned.push(shieldMaterial, ringMaterial)

  return {
    group,
    steered: kit.steered,
    wheels: kit.wheels,
    cabin: kit.cabin,
    brake: kit.brake,
    mount,
    gunKey: '',
    eye: { x: built.eye.x * sx, h: built.eye.h },
    roof: built.roof,
    length: spec.length,
    width: spec.width,
    nitro,
    shield,
    ring,
    dispose() {
      for (const thing of kit.owned) thing.dispose()
      for (const child of mount.children) child.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
    },
  }
}
