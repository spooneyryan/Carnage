// THE ENGINE NOTE: one continuous voice per car, pitched by its speed and
// opened up by the throttle.
//
// GameBase's sfx player plays one-shots, so this is plain Web Audio of its
// own: two oscillators an octave apart through a low-pass filter, with a slow
// wobble on the volume for the beat of the cylinders. Presentation only: it
// reads the state the renderer draws and never touches the simulation.
//
// The sim already stutters a car on fumes (its throttle drops to nothing on
// the beats the engine misses), so following `car.throttle` makes the note
// cough with it, and a dead engine is simply silent.
//
// In the neon skin (skin.ts) the same voice is an electric motor: a triangle
// and a saw a shade apart, so they beat, pitched three times higher and
// sharper through the filter, with a slow hum in place of the putter.

import { tuneOf, type Car, type State } from '../sim/index.js'
import { neon } from './skin.js'

export interface EngineSound {
  /** Unlock audio; call from a user gesture, as the sfx player's resume is. */
  resume(): Promise<void>
  /**
   * Once a frame. `near(car)` is how loud that car is to whoever is
   * listening, 0 to 1; `volume` is the master level, 0 for silence (muted,
   * paused, the attract mode).
   */
  update(state: State, near: (car: Car) => number, volume: number): void
  /** Silence every voice at once: the match is over or gone. */
  hush(): void
}

interface Voice {
  low: OscillatorNode
  high: OscillatorNode
  filter: BiquadFilterNode
  gain: GainNode
  wobble: OscillatorNode
  wobbleDepth: GainNode
  /** Whether it is set up as the neon skin's motor; null until it has been set up as either. */
  lit: boolean | null
}

/** How loud the engine sits under the effects. */
const LEVEL = 0.16
/** Seconds the note takes to follow a change: short enough to cough, long enough not to click. */
const GLIDE = 0.05

export function createEngineSound(): EngineSound {
  let ctx: AudioContext | null = null
  let master: GainNode | null = null
  const voices: Voice[] = []

  function context(): AudioContext | null {
    if (ctx) return ctx
    const Ctor = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext
    if (!Ctor) return null
    ctx = new Ctor()
    master = ctx.createGain()
    master.gain.value = 0
    master.connect(ctx.destination)
    return ctx
  }

  function voice(seat: number): Voice | null {
    const audio = context()
    if (!audio || !master) return null
    let v = voices[seat]
    if (v) return v
    const low = audio.createOscillator()
    low.type = 'sawtooth'
    const high = audio.createOscillator()
    high.type = 'square'
    const filter = audio.createBiquadFilter()
    filter.type = 'lowpass'
    filter.Q.value = 4
    const gain = audio.createGain()
    gain.gain.value = 0
    // The putter: the volume rocks a little at a quarter of the note.
    const wobble = audio.createOscillator()
    wobble.type = 'sine'
    const wobbleDepth = audio.createGain()
    wobbleDepth.gain.value = 0
    wobble.connect(wobbleDepth)
    wobbleDepth.connect(gain.gain)
    const highLevel = audio.createGain()
    highLevel.gain.value = 0.35
    low.connect(filter)
    high.connect(highLevel)
    highLevel.connect(filter)
    filter.connect(gain)
    gain.connect(master)
    // Each car a touch apart, so two engines beat against each other rather than merge.
    low.detune.value = seat * 23
    high.detune.value = seat * 23
    low.start()
    high.start()
    wobble.start()
    v = { low, high, filter, gain, wobble, wobbleDepth, lit: null }
    voices[seat] = v
    return v
  }

  return {
    async resume() {
      const audio = context()
      if (audio && audio.state !== 'running') await audio.resume().catch(() => undefined)
    },

    update(state, near, volume) {
      const audio = ctx
      if (!audio || !master || audio.state !== 'running') return
      const now = audio.currentTime
      master.gain.setTargetAtTime(volume * LEVEL, now, 0.08)
      if (volume <= 0) return
      for (const car of state.cars) {
        const v = voice(car.seat)
        if (!v) continue
        // Its own top speed; and a heavy car growls lower than a light one.
        const tune = tuneOf(state, car)
        const top = tune.topSpeed
        const deep = 1 / Math.sqrt(tune.mass)
        const running = car.alive && !(car.fuel <= 0 && car.fumes <= 0) && !state.over
        const speed = Math.hypot(car.rig.vx, car.rig.vy)
        const share = Math.min(1.3, speed / Math.max(1, top))
        const throttle = Math.max(0, Math.min(1, car.throttle))
        const lit = neon()
        if (v.lit !== lit) {
          v.lit = lit
          v.low.type = lit ? 'triangle' : 'sawtooth'
          v.high.type = lit ? 'sawtooth' : 'square'
          v.filter.Q.value = lit ? 9 : 4
        }
        if (lit) {
          // A motor's whine: it climbs a long way with speed, and a heavy car's sits lower.
          const pitch = (110 + 340 * share + 40 * throttle) * (0.55 + 0.45 * deep)
          const loud = running ? (0.3 + 0.5 * throttle) * near(car) * 0.6 : 0
          v.low.frequency.setTargetAtTime(pitch, now, GLIDE)
          v.high.frequency.setTargetAtTime(pitch * 2.015, now, GLIDE)
          v.filter.frequency.setTargetAtTime(700 + 1800 * share + 900 * throttle, now, GLIDE)
          v.wobble.frequency.setTargetAtTime(7, now, GLIDE)
          v.wobbleDepth.gain.setTargetAtTime(loud * 0.08, now, GLIDE)
          v.gain.gain.setTargetAtTime(loud, now, throttle > 0 ? GLIDE : GLIDE * 2)
          continue
        }
        const pitch = (34 + 96 * share + 18 * throttle) * deep
        const loud = running ? (0.35 + 0.65 * throttle) * near(car) : 0
        v.low.frequency.setTargetAtTime(pitch, now, GLIDE)
        v.high.frequency.setTargetAtTime(pitch * 2, now, GLIDE)
        v.filter.frequency.setTargetAtTime(260 + 1500 * throttle + 500 * share, now, GLIDE)
        v.wobble.frequency.setTargetAtTime(pitch / 4, now, GLIDE)
        v.wobbleDepth.gain.setTargetAtTime(loud * 0.25, now, GLIDE)
        v.gain.gain.setTargetAtTime(loud, now, throttle > 0 ? GLIDE : GLIDE * 2)
      }
    },

    hush() {
      if (!ctx) return
      const now = ctx.currentTime
      for (const v of voices) {
        if (!v) continue
        v.gain.gain.setTargetAtTime(0, now, 0.05)
        v.wobbleDepth.gain.setTargetAtTime(0, now, 0.05)
      }
    },
  }
}
