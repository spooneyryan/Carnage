// THE WORKSHOP: everything about how Carnage looks and sounds that a player
// can change, on one page. Car art for car 1 and car 2, an icon for every
// pickup, every sound and every explosion. GameBase's studio editors do the
// editing (SpriteStudio, SfxStudio, BurstStudio); this page owns the slots,
// the previews and the saving, into IndexedDB through ../store.ts.
//
// All of it is cosmetic and stays on this machine: an online opponent sees
// their own workshop's cars, not yours. Nothing here reaches the simulation.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { SpriteStudio, SfxStudio, BurstStudio, makeId, imageAsset } from '@ccllc/studio'
import '@ccllc/studio/styles.css'
import type { SpriteAsset } from '@ccllc/arcade/sprite'
import { createSfxPlayer, normalizeSfx, type SfxDefinition } from '@ccllc/arcade/sfx'
import { advanceBurst, burstFrame, createBurstRuntime, drawBurst, normalizeBurst, type BurstDefinition } from '@ccllc/arcade/burst'
import {
  BURST_SLOTS,
  SOUND_SLOTS,
  emptyWorkshop,
  loadWorkshop,
  preferences,
  saveWorkshop,
  workshopPersistent,
  type BurstSlot,
  type SoundSlot,
  type Workshop,
} from '../store.js'
import { CAR_EXTENT, LIVERIES, PICKUP_LABELS, drawBuggy, drawCar, drawPickup } from '../render/art.js'
import { DEFAULT_SOUNDS, SOUND_LABELS, defaultSound } from '../render/sounds.js'
import { BURST_LABELS, BURST_SCALE, defaultBurst } from '../render/effects.js'
import { PICKUP_KINDS, type PickupKind } from '../sim/index.js'
import { neon, normalizeSkin, setSkin } from '../render/skin.js'
import './workshop.css'

// The workshop wears the skin the game is set to: the built-in art, sounds and bursts it shows are that skin's.
setSkin(normalizeSkin(preferences.get('skin')))
document.body.dataset.skin = normalizeSkin(preferences.get('skin'))

const player = createSfxPlayer({ masterGain: 0.7 })
player.setMasterGain(preferences.get('volume'))

type Editing =
  | { kind: 'car'; seat: 0 | 1; asset: SpriteAsset }
  | { kind: 'pickup'; pickup: PickupKind; asset: SpriteAsset }
  | { kind: 'sound'; slot: SoundSlot; sound: SfxDefinition }
  | { kind: 'burst'; slot: BurstSlot; burst: BurstDefinition }

// -- starting points ---------------------------------------------------------------

/** The built-in buggy as a full-resolution picture, twice size, to paint over. */
function buggyPicture(seat: 0 | 1): SpriteAsset {
  const width = CAR_EXTENT * 2
  const height = 96
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.translate(width / 2, height / 2)
  ctx.scale(2, 2)
  drawBuggy(ctx, seat)
  const rgba = ctx.getImageData(0, 0, width, height).data
  return imageAsset(makeId(), `Car ${seat + 1}`, rgba, width, height)
}

/** A blank pixel grid the shape of a car, nose to the right. */
function blankPixelCar(seat: 0 | 1): SpriteAsset {
  const width = 36
  const height = 22
  return { id: makeId(), name: `Car ${seat + 1}`, kind: 'raster', width, height, pixels: Array<string>(width * height).fill('') }
}

function blankPixelIcon(kind: PickupKind): SpriteAsset {
  return { id: makeId(), name: PICKUP_LABELS[kind], kind: 'raster', width: 16, height: 16, pixels: Array<string>(256).fill('') }
}

// -- small canvases ----------------------------------------------------------------

/** A canvas that draws itself again a few times, for pictures still decoding. */
function Preview({ width, height, draw, deps }: { width: number; height: number; draw: (ctx: CanvasRenderingContext2D) => void; deps: unknown[] }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const paint = () => {
      const canvas = ref.current
      const ctx = canvas?.getContext('2d')
      if (!canvas || !ctx) return
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      draw(ctx)
    }
    paint()
    const timers = [120, 400, 1200].map((ms) => window.setTimeout(paint, ms))
    return () => timers.forEach((t) => window.clearTimeout(t))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return <canvas ref={ref} width={width} height={height} className="preview" />
}

function CarPreview({ seat, sprite }: { seat: 0 | 1; sprite: SpriteAsset | null }) {
  return (
    <Preview
      width={220}
      height={130}
      deps={[sprite, seat]}
      draw={(ctx) => {
        ctx.fillStyle = '#5b4632'
        ctx.fillRect(0, 0, 220, 130)
        ctx.translate(110, 65)
        ctx.scale(2, 2)
        drawCar(ctx, { seat, steer: 0, mod: 'none', nitro: false, shield: false, brake: false, sprite, time: 0 })
      }}
    />
  )
}

function PickupPreview({ kind, sprite }: { kind: PickupKind; sprite: SpriteAsset | undefined }) {
  return (
    <Preview
      width={84}
      height={84}
      deps={[sprite, kind]}
      draw={(ctx) => {
        ctx.translate(42, 42)
        drawPickup(ctx, kind, 0.3, false, sprite)
      }}
    />
  )
}

/** Click to set the explosion off, drawn as big as it is in the arena (halved). */
function BurstPreview({ slot, burst }: { slot: BurstSlot; burst: BurstDefinition }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const fire = () => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const runtime = createBurstRuntime(burst, 0, 0)
    let last = performance.now()
    const frame = (now: number) => {
      const alive = advanceBurst(runtime, Math.min(0.05, (now - last) / 1000))
      last = now
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.fillStyle = '#3d3226'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.translate(canvas.width / 2, canvas.height / 2)
      drawBurst(ctx, burstFrame(runtime), { scale: BURST_SCALE[slot] * 0.5 })
      if (alive) requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }
  useEffect(fire, [burst])
  return <canvas ref={ref} width={180} height={140} className="preview clickable" title="Click to set it off" onClick={fire} />
}

// -- the page ----------------------------------------------------------------------

function Section({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section className="ws-section">
      <h2>{title}</h2>
      <p className="ws-note">{note}</p>
      <div className="ws-grid">{children}</div>
    </section>
  )
}

function App() {
  const [workshop, setWorkshop] = useState<Workshop | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [notice, setNotice] = useState('')
  const importRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    void loadWorkshop().then(setWorkshop)
  }, [])

  const say = (text: string) => {
    setNotice(text)
    window.setTimeout(() => setNotice((now) => (now === text ? '' : now)), 3000)
  }

  const commit = (next: Workshop, text = 'Saved') => {
    setWorkshop(next)
    void saveWorkshop(next).then((ok) => say(ok ? text : 'Could not save: this browser is out of room for it'))
  }

  if (!workshop) return <p className="ws-loading">Opening the workshop…</p>

  const play = async (sound: SfxDefinition) => {
    await player.resume()
    player.play(sound)
  }

  const exportAll = () => {
    const blob = new Blob([JSON.stringify({ format: 'carnage.workshop', version: 1, ...workshop }, null, 1)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = 'carnage-workshop.json'
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  const importAll = async (file: File) => {
    try {
      const raw = JSON.parse(await file.text()) as Partial<Workshop> & { format?: string }
      if (raw.format !== 'carnage.workshop') throw new Error('not a workshop')
      const next = emptyWorkshop()
      next.cars = [raw.cars?.[0] ?? null, raw.cars?.[1] ?? null]
      next.pickups = raw.pickups ?? {}
      for (const slot of SOUND_SLOTS) if (raw.sounds?.[slot]) next.sounds[slot] = normalizeSfx(raw.sounds[slot])
      for (const slot of BURST_SLOTS) if (raw.bursts?.[slot]) next.bursts[slot] = normalizeBurst(raw.bursts[slot])
      commit(next, `Loaded ${file.name}`)
    } catch {
      say(`${file.name} is not a Carnage workshop file`)
    }
  }

  const saveEdit = (result: SpriteAsset | SfxDefinition | BurstDefinition) => {
    if (!editing) return
    const next: Workshop = structuredClone(workshop)
    if (editing.kind === 'car') next.cars[editing.seat] = result as SpriteAsset
    else if (editing.kind === 'pickup') next.pickups[editing.pickup] = result as SpriteAsset
    else if (editing.kind === 'sound') next.sounds[editing.slot] = result as SfxDefinition
    else next.bursts[editing.slot] = result as BurstDefinition
    setEditing(null)
    commit(next)
  }

  const reset = (change: (next: Workshop) => void, what: string) => {
    const next: Workshop = structuredClone(workshop)
    change(next)
    commit(next, `${what} is back to the built-in one`)
  }

  return (
    <>
      <header className="ws-top">
        <a className="ws-back" href="../">← Back to the game</a>
        <h1>Workshop</h1>
        <div className="ws-actions">
          <button type="button" onClick={exportAll}>Download all</button>
          <button type="button" onClick={() => importRef.current?.click()}>Import…</button>
          <input
            ref={importRef}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void importAll(file)
            }}
          />
        </div>
      </header>
      {!workshopPersistent() && (
        <p className="ws-warning">This browser is not keeping data for this page, so changes here last only until it closes.</p>
      )}

      <Section
        title="Cars"
        note="Draw the cars nose to the right. They are drawn 72 pixels long in the arena, whatever size you paint them. This art is yours: online, the other player sees their own."
      >
        {([0, 1] as const).map((seat) => {
          const sprite = workshop.cars[seat]
          return (
            <article className="ws-card wide" key={seat}>
              <h3 style={{ color: LIVERIES[seat] }}>Car {seat + 1}</h3>
              <CarPreview seat={seat} sprite={sprite} />
              <p className="ws-meta">{sprite ? `${sprite.name} · ${sprite.kind === 'raster' ? 'pixel art' : sprite.kind === 'image' ? 'picture' : 'shapes'}` : 'Built-in buggy'}</p>
              <div className="ws-buttons">
                {sprite ? (
                  <button type="button" onClick={() => setEditing({ kind: 'car', seat, asset: structuredClone(sprite) })}>Edit</button>
                ) : (
                  <>
                    <button type="button" onClick={() => setEditing({ kind: 'car', seat, asset: buggyPicture(seat) })}>Paint over the buggy</button>
                    <button type="button" onClick={() => setEditing({ kind: 'car', seat, asset: blankPixelCar(seat) })}>New pixel art</button>
                  </>
                )}
                {sprite && <button type="button" onClick={() => reset((n) => (n.cars[seat] = null), `Car ${seat + 1}`)}>Use the buggy</button>}
              </div>
            </article>
          )
        })}
      </Section>

      <Section title="Pickups" note="The icon inside each pickup's ring. Pixel art or a picture; any size, drawn 28 pixels across.">
        {PICKUP_KINDS.map((kind) => {
          const sprite = workshop.pickups[kind]
          return (
            <article className="ws-card" key={kind}>
              <h3>{PICKUP_LABELS[kind]}</h3>
              <PickupPreview kind={kind} sprite={sprite} />
              <div className="ws-buttons">
                <button type="button" onClick={() => setEditing({ kind: 'pickup', pickup: kind, asset: sprite ? structuredClone(sprite) : blankPixelIcon(kind) })}>
                  {sprite ? 'Edit' : 'Draw'}
                </button>
                {sprite && <button type="button" onClick={() => reset((n) => delete n.pickups[kind], PICKUP_LABELS[kind])}>Reset</button>}
              </div>
            </article>
          )
        })}
      </Section>

      <Section title="Sounds" note="Every sound the game makes. Play hears it; Edit opens the sound designer.">
        {SOUND_SLOTS.map((slot) => {
          const custom = workshop.sounds[slot]
          const sound = custom ?? defaultSound(slot)
          return (
            <article className="ws-card" key={slot}>
              <h3>{SOUND_LABELS[slot]}</h3>
              <p className="ws-meta">{custom ? 'Your own' : `Built-in · ${neon() ? 'Neon' : DEFAULT_SOUNDS[slot][0]}`}</p>
              <div className="ws-buttons">
                <button type="button" onClick={() => void play(sound)}>▶ Play</button>
                <button type="button" onClick={() => setEditing({ kind: 'sound', slot, sound: structuredClone(sound) })}>Edit</button>
                {custom && <button type="button" onClick={() => reset((n) => delete n.sounds[slot], SOUND_LABELS[slot])}>Reset</button>}
              </div>
            </article>
          )
        })}
      </Section>

      <Section title="Explosions" note="Seen from above, so they have no gravity unless you give them some. Click a preview to set it off again.">
        {BURST_SLOTS.map((slot) => {
          const custom = workshop.bursts[slot]
          const burst = custom ?? defaultBurst(slot)
          return (
            <article className="ws-card" key={slot}>
              <h3>{BURST_LABELS[slot]}</h3>
              <BurstPreview slot={slot} burst={burst} />
              <div className="ws-buttons">
                <button type="button" onClick={() => setEditing({ kind: 'burst', slot, burst: structuredClone(burst) })}>Edit</button>
                {custom && <button type="button" onClick={() => reset((n) => delete n.bursts[slot], BURST_LABELS[slot])}>Reset</button>}
              </div>
            </article>
          )
        })}
      </Section>

      {notice && <p className="ws-toast">{notice}</p>}

      {editing && (editing.kind === 'car' || editing.kind === 'pickup') && (
        <SpriteStudio asset={editing.asset} onSave={saveEdit} onCancel={() => setEditing(null)} />
      )}
      {editing?.kind === 'sound' && (
        <SfxStudio sound={editing.sound} onApply={saveEdit} onCancel={() => setEditing(null)} />
      )}
      {editing?.kind === 'burst' && (
        <div className="studio-backdrop">
          <div className="ws-studio">
            <BurstStudio burst={editing.burst} onApply={saveEdit} onCancel={() => setEditing(null)} />
          </div>
        </div>
      )}
    </>
  )
}

const root = document.querySelector('#workshop')
if (!root) throw new Error('The workshop page is missing its root element')
createRoot(root).render(<App />)
