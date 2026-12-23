// The rules window: every rule, built from the rules table itself, so a new
// rule appears here by being added there. What it holds is Current, one of
// the rulesets on the menu's picker; above the rules, a ruleset can be
// loaded into it, and what it holds saved under a name.

import { CAMERA_GROUP, RULE_SPECS, defaultRules, type Rules } from '../sim/index.js'
import { describeCamera } from '../render/camera.js'
import { DEFAULT_RULES, RULESET_NAME_LENGTH, cleanRulesetName, deleteRuleset, loadRules, loadRulesets, reservedRulesetName, rulesFor, saveRules, saveRuleset, savedChoice } from '../store.js'

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
  if (text) node.textContent = text
  return node
}

const format = (value: number, step: number): string => (step < 1 ? value.toFixed(step < 0.1 ? 2 : 1) : String(value))

export interface RulesWindowHooks {
  /** The window's rules changed: a slider moved, or a ruleset was loaded into it. */
  changed(rules: Rules): void
  /** The saved rulesets changed: one was saved or deleted. */
  listed(): void
  /** The fixed camera is to be placed by hand, in the arena. */
  place(): void
}

export interface RulesWindow {
  /** A line of news in the window's status, by the rulesets. */
  say(text: string): void
}

/** Build the window into `sets` (the ruleset bar) and `body` (the rules), holding Current. */
export function buildRulesWindow(sets: HTMLElement, body: HTMLElement, hooks: RulesWindowHooks): RulesWindow {
  let rules = loadRules()
  const shows: Array<() => void> = []

  // -- the rules ---------------------------------------------------------------
  body.replaceChildren()
  const groups = new Map<string, HTMLElement>()
  for (const spec of RULE_SPECS) {
    let group = groups.get(spec.group)
    if (!group) {
      const fieldset = el('fieldset', { class: 'rule-group' })
      fieldset.append(el('legend', {}, spec.group))
      body.append(fieldset)
      groups.set(spec.group, fieldset)
      group = fieldset
      // The camera is placed by flying it round the arena; its numbers are below for a nudge.
      if (spec.group === CAMERA_GROUP) {
        const where = el('p', { class: 'muted camera-where' })
        const place = el('button', { type: 'button', class: 'primary' }, 'Place it in the arena')
        place.addEventListener('click', () => hooks.place())
        const row = el('div', { class: 'row camera-row' })
        row.append(place, el('span', { class: 'muted' }, 'Where the Fixed camera view watches a match from: V in a match, or Settings, Display. Online it is the host’s.'))
        fieldset.append(row, where)
        shows.push(() => {
          where.textContent = `It stands ${describeCamera(rules).replace(/^O/, 'o')}.`
        })
      }
    }
    const row = el('label', { class: 'rule' })
    const name = el('span', { class: 'rule-name' }, spec.label)
    if (spec.help) name.title = spec.help
    const input = el('input', { type: 'range', min: String(spec.min), max: String(spec.max), step: String(spec.step) })
    const value = el('output', { class: 'rule-value' })
    const show = () => {
      input.value = String(rules[spec.key])
      // A rule that is 0 or 1 is a switch; one with names shows the name.
      const toggle = spec.min === 0 && spec.max === 1 && spec.step === 1
      const named = spec.names?.[Math.round((rules[spec.key] - spec.min) / spec.step)]
      value.textContent = named ?? (toggle ? (rules[spec.key] ? 'On' : 'Off') : format(rules[spec.key], spec.step) + (spec.unit ? ` ${spec.unit}` : ''))
      // A rule off the game's own value is marked, so a ruleset's differences show at a glance.
      row.classList.toggle('changed', rules[spec.key] !== defaultRules()[spec.key])
    }
    input.addEventListener('input', () => {
      rules = { ...rules, [spec.key]: Number(input.value) }
      saveRules(rules)
      rules = loadRules()
      showAll()
      markLoaded('')
      hooks.changed(rules)
    })
    shows.push(show)
    show()
    row.append(name, input, value)
    group.append(row)
  }
  body.append(el('p', { class: 'muted' }, 'Online, everyone plays by the host’s rules. A rule that differs from the game’s own is marked.'))

  const showAll = () => {
    for (const show of shows) show()
  }

  // -- the ruleset bar ----------------------------------------------------------
  sets.replaceChildren()
  const status = el('p', { class: 'muted ruleset-status', role: 'status' })
  /** Which ruleset the window last had loaded into it, untouched since: its name goes in the box. */
  let loaded = ''
  const markLoaded = (name: string) => {
    loaded = name
    if (name) nameInput.value = name
    syncButtons()
  }

  const loadRow = el('div', { class: 'row ruleset-row' })
  const pick = el('select', { 'aria-label': 'Ruleset to load' })
  const loadButton = el('button', { type: 'button' }, 'Load')
  const deleteButton = el('button', { type: 'button', class: 'danger' }, 'Delete')
  const fillPick = (keep = pick.value) => {
    pick.replaceChildren(el('option', { value: DEFAULT_RULES }, 'Default (the game’s own)'))
    for (const set of loadRulesets()) pick.append(el('option', { value: savedChoice(set.name) }, set.name))
    pick.value = [...pick.options].some((option) => option.value === keep) ? keep : DEFAULT_RULES
    syncButtons()
  }
  loadButton.addEventListener('click', () => {
    rules = rulesFor(pick.value)
    saveRules(rules)
    showAll()
    const name = pick.value === DEFAULT_RULES ? '' : pick.value.slice('saved:'.length)
    markLoaded(name)
    status.textContent = name ? `Loaded “${name}”.` : 'Loaded the game’s own rules.'
    hooks.changed(rules)
  })
  deleteButton.addEventListener('click', () => {
    if (pick.value === DEFAULT_RULES) return
    const name = pick.value.slice('saved:'.length)
    if (!window.confirm(`Delete the ruleset “${name}”? This cannot be undone.`)) return
    deleteRuleset(name)
    if (loaded.toLowerCase() === name.toLowerCase()) loaded = ''
    fillPick(DEFAULT_RULES)
    status.textContent = `Deleted “${name}”.`
    hooks.listed()
  })
  pick.addEventListener('change', () => syncButtons())
  loadRow.append(el('span', { class: 'rule-name' }, 'Load a ruleset'), pick, loadButton, deleteButton)

  const saveRow = el('div', { class: 'row ruleset-row' })
  const nameInput = el('input', { maxlength: String(RULESET_NAME_LENGTH), placeholder: 'A name for these rules', 'aria-label': 'Ruleset name' })
  const saveButton = el('button', { type: 'button', class: 'primary' }, 'Save')
  const save = () => {
    const name = cleanRulesetName(nameInput.value)
    if (!name) {
      status.textContent = 'Give the rules a name first.'
      nameInput.focus()
      return
    }
    if (reservedRulesetName(name)) {
      status.textContent = `“${name}” is the picker’s own; pick another name.`
      return
    }
    const exists = loadRulesets().some((set) => set.name.toLowerCase() === name.toLowerCase())
    if (exists && loaded.toLowerCase() !== name.toLowerCase() && !window.confirm(`There is already a ruleset called “${name}”. Replace it with these rules?`)) return
    const saved = saveRuleset(name, rules)
    if (!saved) {
      status.textContent = 'That could not be saved: there may be too many rulesets already.'
      return
    }
    fillPick(savedChoice(saved))
    markLoaded(saved)
    status.textContent = exists ? `Replaced “${saved}”.` : `Saved as “${saved}”. Pick it on the menu, under the mode.`
    hooks.listed()
  }
  saveButton.addEventListener('click', save)
  nameInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') save()
  })
  nameInput.addEventListener('input', () => syncButtons())
  const reset = el('button', { type: 'button' }, 'Back to the defaults')
  reset.addEventListener('click', () => {
    rules = defaultRules()
    saveRules(rules)
    showAll()
    markLoaded('')
    status.textContent = 'Back to the game’s own rules.'
    hooks.changed(rules)
  })
  saveRow.append(el('span', { class: 'rule-name' }, 'Save these rules as'), nameInput, saveButton, reset)

  function syncButtons(): void {
    deleteButton.disabled = pick.value === DEFAULT_RULES
    const name = cleanRulesetName(nameInput.value)
    const exists = name !== '' && loadRulesets().some((set) => set.name.toLowerCase() === name.toLowerCase())
    saveButton.textContent = exists ? 'Replace' : 'Save'
  }

  const intro = el('p', { class: 'muted' }, 'These are the Current rules, one of the rulesets on the menu. Change one and the menu plays by Current. Save them under a name to pick them on the menu later.')
  sets.append(intro, loadRow, saveRow, status)
  fillPick()
  showAll()
  return {
    say(text) {
      status.textContent = text
    },
  }
}
