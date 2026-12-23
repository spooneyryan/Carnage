// Every noise the game makes, as GameBase sound-effect definitions: data,
// synthesized and cached, with no audio files. Each slot starts as one of
// the synth's presets and can be redesigned in the workshop.
//
// Those are the classic skin's. The neon skin (skin.ts) has a set of its
// own for the same slots, NEON_SOUNDS: synth zaps, arpeggios and crushed
// digital noise in place of the bangs and coins. A sound made in the
// workshop is the player's own and plays in either skin.

import { createSfxPlayer, createSfxPreset, normalizeSfx, type SfxDefinition } from '@ccllc/arcade/sfx'
import { SOUND_SLOTS, type SoundSlot, type Workshop } from '../store.js'
import { neon } from './skin.js'

/** What each slot sounds like before anyone changes it: a preset and a seed. */
export const DEFAULT_SOUNDS: Record<SoundSlot, [string, number]> = {
  gun: ['Laser', 11],
  spread: ['Laser', 4],
  missile: ['Powerup', 9],
  bomb: ['Blip', 6],
  oil: ['Jump', 5],
  nitro: ['Powerup', 3],
  boom: ['Explosion', 2],
  wreck: ['Explosion', 8],
  hit: ['Hit', 3],
  pickup: ['Coin', 4],
  gas: ['Coin', 12],
  lowfuel: ['Blip', 14],
  empty: ['Buzzer', 2],
  cough: ['Explosion', 13],
  flame: ['Explosion', 21],
  mine: ['Blip', 9],
  emp: ['Powerup', 15],
  crash: ['Hit', 10],
  count: ['Blip', 1],
  score: ['Powerup', 7],
  grab: ['Jump', 9],
}

export const SOUND_LABELS: Record<SoundSlot, string> = {
  gun: 'Gun',
  spread: 'Spread shot',
  missile: 'Missile launch',
  bomb: 'Bomb dropped',
  oil: 'Oil dropped',
  nitro: 'Nitro',
  boom: 'Explosion',
  wreck: 'Car wrecked',
  hit: 'Hit',
  pickup: 'Weapon picked up',
  gas: 'Gas picked up',
  lowfuel: 'Low on gas',
  empty: 'Tank empty, on fumes',
  cough: 'Engine coughs',
  flame: 'Flamethrower',
  mine: 'Mine dropped',
  emp: 'EMP pulse',
  crash: 'Cars collide',
  count: 'Countdown',
  score: 'Scored',
  grab: 'Flag or crate taken',
}

/**
 * The neon skin's sound for each slot, as what it changes from an empty
 * definition. Tones are saws, thin squares and triangles with a flanger or
 * a jump of pitch on them; noise is the short, metallic kind, crushed to a
 * few bits.
 */
export const NEON_SOUNDS: Record<SoundSlot, Partial<SfxDefinition>> = {
  gun: { wave: 'saw', frequency: 2200, minFrequency: 300, slide: -9, sustain: 0.04, decay: 0.09, flangerOffset: 1.5, flangerSweep: -8, highPassCutoff: 200, volume: 0.3 },
  spread: { wave: 'square', duty: 0.125, frequency: 1800, minFrequency: 200, slide: -7, sustain: 0.06, decay: 0.14, arpAmount: -5, arpTime: 0.03, flangerOffset: 3, volume: 0.4 },
  missile: { wave: 'saw', frequency: 180, slide: 2.8, sustain: 0.25, decay: 0.3, vibratoDepth: 1, vibratoRate: 18, lowPassCutoff: 5000, flangerOffset: 4, flangerSweep: 6, volume: 0.5 },
  bomb: { wave: 'square', duty: 0.25, frequency: 880, arpAmount: -12, arpTime: 0.05, sustain: 0.05, decay: 0.1, volume: 0.45 },
  oil: { wave: 'sine', frequency: 520, slide: -3, sustain: 0.1, decay: 0.2, vibratoDepth: 2, vibratoRate: 14, volume: 0.5 },
  nitro: { wave: 'saw', frequency: 220, slide: 3.2, deltaSlide: 2, sustain: 0.3, decay: 0.35, flangerOffset: 6, flangerSweep: -10, lowPassCutoff: 9000, volume: 0.5 },
  boom: { wave: 'noise', noiseMode: 'short', frequency: 220, slide: -2.2, sustain: 0.1, decay: 0.8, punch: 0.7, lowPassCutoff: 5000, lowPassSweep: -3, resonance: 0.5, bitDepth: 6, sampleHold: 3, volume: 0.5 },
  wreck: { wave: 'noise', noiseMode: 'long', frequency: 160, slide: -1.2, sustain: 0.2, decay: 1.1, punch: 0.8, lowPassCutoff: 6500, lowPassSweep: -2, resonance: 0.6, flangerOffset: 8, flangerSweep: -6, bitDepth: 7, sampleHold: 2, volume: 0.55 },
  hit: { wave: 'square', duty: 0.5, frequency: 900, slide: -8, sustain: 0.02, decay: 0.08, bitDepth: 5, volume: 0.45 },
  pickup: { wave: 'triangle', frequency: 880, arpAmount: 7, arpTime: 0.05, sustain: 0.06, decay: 0.3, punch: 0.4, volume: 0.5 },
  gas: { wave: 'triangle', frequency: 660, arpAmount: 12, arpTime: 0.07, sustain: 0.08, decay: 0.35, punch: 0.4, volume: 0.5 },
  lowfuel: { wave: 'square', duty: 0.25, frequency: 1100, slide: -1.5, repeatRate: 8, sustain: 0.22, decay: 0.06, volume: 0.45 },
  empty: { wave: 'saw', frequency: 300, slide: -2.4, sustain: 0.2, decay: 0.25, lowPassCutoff: 3000, bitDepth: 6, volume: 0.5 },
  cough: { wave: 'noise', noiseMode: 'short', frequency: 500, slide: -4, sustain: 0.03, decay: 0.1, bitDepth: 4, sampleHold: 4, volume: 0.28 },
  flame: { wave: 'noise', noiseMode: 'long', frequency: 900, slide: 0.6, sustain: 0.1, decay: 0.25, lowPassCutoff: 6000, highPassCutoff: 800, flangerOffset: 2, volume: 0.2 },
  mine: { wave: 'square', duty: 0.125, frequency: 1500, arpAmount: -7, arpTime: 0.04, sustain: 0.04, decay: 0.08, volume: 0.45 },
  emp: { wave: 'saw', frequency: 1400, slide: -3.5, sustain: 0.25, decay: 0.5, vibratoDepth: 6, vibratoRate: 30, flangerOffset: 5, flangerSweep: 10, lowPassCutoff: 8000, volume: 0.5 },
  crash: { wave: 'noise', noiseMode: 'short', frequency: 260, slide: -3, sustain: 0.05, decay: 0.22, punch: 0.5, bitDepth: 6, sampleHold: 2, volume: 0.5 },
  count: { wave: 'triangle', frequency: 520, sustain: 0.08, decay: 0.1, volume: 0.5 },
  score: { wave: 'square', duty: 0.5, frequency: 523, slide: 0.4, arpAmount: 7, arpTime: 0.09, sustain: 0.25, decay: 0.4, punch: 0.3, flangerOffset: 2, volume: 0.5 },
  grab: { wave: 'triangle', frequency: 440, slide: 2, sustain: 0.08, decay: 0.15, volume: 0.5 },
}

/** A slot's sound in the neon skin. */
export function neonSound(slot: SoundSlot): SfxDefinition {
  return normalizeSfx({ ...NEON_SOUNDS[slot], name: SOUND_LABELS[slot] })
}

/** A slot's sound in the skin that is on, before anyone changes it. */
export function defaultSound(slot: SoundSlot): SfxDefinition {
  if (neon()) return neonSound(slot)
  const [preset, seed] = DEFAULT_SOUNDS[slot]
  const sound = createSfxPreset(preset, seed)
  // The gun fires several times a second: keep it short and a little quieter.
  if (slot === 'gun') return normalizeSfx({ ...sound, volume: Math.min(sound.volume ?? 0.5, 0.35) })
  // A backfire, not a blast: short and soft.
  if (slot === 'cough') return normalizeSfx({ ...sound, volume: Math.min(sound.volume ?? 0.5, 0.3) })
  if (slot === 'flame') return normalizeSfx({ ...sound, volume: Math.min(sound.volume ?? 0.5, 0.22) })
  return sound
}

export interface Sounds {
  play(slot: SoundSlot, volume?: number): void
  setVolume(volume: number): void
  resume(): Promise<void>
  use(workshop: Workshop): void
  /** The skin has changed: every slot nobody has redesigned takes the new skin's sound. */
  reskin(): void
}

export function createSounds(): Sounds {
  const player = createSfxPlayer({ masterGain: 0.7 })
  const table = new Map<SoundSlot, SfxDefinition>()
  for (const slot of SOUND_SLOTS) table.set(slot, defaultSound(slot))
  // Rapid fire from two cars would stack dozens of copies; one per slot per 40 ms is plenty.
  const last = new Map<SoundSlot, number>()
  let own: Workshop['sounds'] | null = null
  const fill = (): void => {
    for (const slot of SOUND_SLOTS) table.set(slot, own?.[slot] ? normalizeSfx(own[slot]) : defaultSound(slot))
  }

  return {
    play(slot, volume = 1) {
      if (volume <= 0.02) return
      const now = performance.now()
      if (now - (last.get(slot) ?? -1e9) < 40) return
      last.set(slot, now)
      const sound = table.get(slot)
      if (sound) player.play(sound, { volume })
    },
    setVolume(volume) {
      player.setMasterGain(volume)
    },
    resume: () => player.resume(),
    use(workshop) {
      own = workshop.sounds
      fill()
    },
    reskin: fill,
  }
}
