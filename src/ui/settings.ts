// Settings: two pages. Controls rebinds any key of any key set. Display and
// sound are this player's own preferences. The rules have a window of their
// own (ui/rules.ts).

import { VIEW_MODES, VIEW_NAMES, normalizeView } from '../render/renderer.js'
import { SKINS, normalizeSkin } from '../render/skin.js'
import { cleanName } from '../sim/index.js'
import { ACTIONS, ACTION_LABELS, DEFAULT_BINDINGS, loadBindings, preferences, saveBindings, type Bindings, type KeySet } from '../store.js'
import { keyName } from '../controls.js'

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
  if (text) node.textContent = text
  return node
}

const SET_LABELS: Record<KeySet, string> = {
  solo: 'One player (online, or against the computer)',
  left: 'Two players: left car',
  right: 'Two players: right car',
}

export function buildControlsTab(host: HTMLElement): void {
  host.replaceChildren()
  let bindings: Bindings = loadBindings()
  let capturing: { set: KeySet; action: (typeof ACTIONS)[number]; slot: number; button: HTMLButtonElement } | null = null

  const render = () => {
    host.replaceChildren()
    host.append(el('p', { class: 'muted' }, 'Click a key to change it, then press the new one. Backspace clears it, Esc keeps it.'))
    const grid = el('div', { class: 'keysets' })
    for (const set of Object.keys(SET_LABELS) as KeySet[]) {
      const table = el('table', { class: 'keys' })
      const caption = el('caption', {}, SET_LABELS[set])
      table.append(caption)
      for (const action of ACTIONS) {
        const row = el('tr')
        row.append(el('th', {}, ACTION_LABELS[action]))
        for (let slot = 0; slot < 2; slot += 1) {
          const cell = el('td')
          const code = bindings[set][action][slot]
          const button = el('button', { type: 'button', class: 'key' }, code ? keyName(code) : '—')
          button.addEventListener('click', () => {
            capturing = { set, action, slot, button }
            button.textContent = 'press…'
            button.classList.add('capturing')
          })
          cell.append(button)
          row.append(cell)
        }
        table.append(row)
      }
      grid.append(table)
    }
    const reset = el('button', { type: 'button' }, 'Back to the default keys')
    reset.addEventListener('click', () => {
      bindings = structuredClone(DEFAULT_BINDINGS)
      saveBindings(bindings)
      render()
    })
    host.append(grid, reset)
  }

  window.addEventListener('keydown', (event) => {
    if (!capturing || host.closest('[hidden]')) return
    // A gamepad's d-pad arrives as arrow keys; only a real key binds (the pad's B still cancels).
    if (!event.isTrusted && event.code !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    const { set, action, slot } = capturing
    const keys = [...bindings[set][action]]
    if (event.code === 'Escape') {
      // keep
    } else if (event.code === 'Backspace' || event.code === 'Delete') {
      keys.splice(slot, 1)
    } else {
      keys[slot] = event.code
    }
    bindings[set][action] = keys.filter(Boolean)
    saveBindings(bindings)
    capturing = null
    render()
  }, true)

  render()
}

export function buildDisplayTab(host: HTMLElement): void {
  host.replaceChildren()
  const range = (key: 'volume' | 'engine' | 'zoom', label: string, min: number, max: number, step: number, show: (v: number) => string) => {
    const row = el('label', { class: 'rule' })
    const input = el('input', { type: 'range', min: String(min), max: String(max), step: String(step) })
    const out = el('output', { class: 'rule-value' })
    const sync = () => {
      input.value = String(preferences.get(key))
      out.textContent = show(preferences.get(key))
    }
    input.addEventListener('input', () => {
      preferences.set(key, Number(input.value))
      sync()
    })
    sync()
    row.append(el('span', { class: 'rule-name' }, label), input, out)
    return row
  }
  const check = (key: 'shake' | 'fps' | 'minimap' | 'shadows', label: string) => {
    const row = el('label', { class: 'check' })
    const input = el('input', { type: 'checkbox' })
    input.checked = preferences.get(key)
    input.addEventListener('change', () => preferences.set(key, input.checked))
    row.append(input, document.createTextNode(` ${label}`))
    return row
  }
  const cap = el('label', { class: 'rule' })
  const capSelect = el('select', {})
  for (const rate of [60, 90, 120]) capSelect.append(el('option', { value: String(rate) }, `${rate} a second`))
  capSelect.value = String(preferences.get('frameCap'))
  capSelect.addEventListener('change', () => preferences.set('frameCap', Number(capSelect.value)))
  cap.append(el('span', { class: 'rule-name' }, 'Frame rate cap'), capSelect)
  const name = el('label', { class: 'field' })
  const nameInput = el('input', { maxlength: '12' })
  nameInput.value = preferences.get('name')
  nameInput.addEventListener('change', () => preferences.set('name', cleanName(nameInput.value) || 'Driver'))
  name.append(el('span', {}, 'Your name online'), nameInput)
  const view = el('label', { class: 'rule' })
  const viewSelect = el('select', {})
  for (const mode of VIEW_MODES) viewSelect.append(el('option', { value: mode }, VIEW_NAMES[mode]))
  viewSelect.value = normalizeView(preferences.get('view'))
  viewSelect.addEventListener('change', () => preferences.set('view', viewSelect.value))
  view.append(el('span', { class: 'rule-name' }, 'View (V in a match)'), viewSelect)
  // The skin: the whole look and sound of the game. The game takes it up on its next frame.
  const skin = el('label', { class: 'rule' })
  const skinSelect = el('select', {})
  for (const choice of SKINS) skinSelect.append(el('option', { value: choice.id }, choice.name))
  skinSelect.value = normalizeSkin(preferences.get('skin'))
  skinSelect.addEventListener('change', () => preferences.set('skin', skinSelect.value))
  skin.append(el('span', { class: 'rule-name' }, 'Skin'), skinSelect)
  host.append(
    skin,
    view,
    check('shadows', 'Shadows in the 3D views'),
    el('p', { class: 'muted' }, 'The fixed camera stands where the rules put it: Rules on the menu, Fixed camera, Place it in the arena.'),
    range('volume', 'Volume', 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`),
    range('engine', 'Engine sound', 0, 1, 0.05, (v) => (v > 0 ? `${Math.round(v * 100)}%` : 'off')),
    range('zoom', 'Camera zoom', 0.5, 1.6, 0.05, (v) => `${v.toFixed(2)}×`),
    check('shake', 'Screen shake'),
    check('minimap', 'Minimap'),
    cap,
    check('fps', 'Frame rate counter (F2)'),
    name,
  )
  if (!preferences.available) host.append(el('p', { class: 'muted' }, 'This browser is not keeping settings between visits.'))
}
