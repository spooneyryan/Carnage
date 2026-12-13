// The construction-set shell: the frame every GameBase construction set
// wears, around the smallest set that uses all of it -- stars you place on a
// sky, then watch it turn. Replace the sky with your own document and keep
// the rest; GameBase's docs/SHELL.md is the standard this follows.
//
// What each piece is for:
//   DocumentBar        name, Save, Open..., Import, Export, Share link and the
//                      shelf, over one document session (Ctrl+S, Ctrl+O).
//   Workspace          palette | stage | inspector; the rails resize, fold and
//                      stack, and their widths live in the preferences.
//   shellBindings      the keys every GameBase set shares. Add your own beside
//                      them and let keymapConflicts refuse a clash.
//   HelpSheet          rendered from that same table, so it cannot drift.
//   defineShellSettings + SettingsSheet
//                      the shared preferences, plus any of your own.
//   Test, Present      T and Shift+T; Esc back, P pause, . step, Enter again.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createDocumentSession, createHistory, createLoop, defineFields, defineFormat, defineLibrary } from "@ccllc/arcade/core";
import { SHELL_DOCUMENT_SHORTCUTS, createEditorCommands, createKeymap, createSelection, defineShellSettings, keymapConflicts, shellBindings } from "@ccllc/arcade/editor";
import { createDisplay, createPresentation, type Display } from "@ccllc/arcade/platform";
import { DocumentBar, FieldsPanel, HelpSheet, RailSection, SettingsSheet, Shell, Workspace, useDocumentSession, useNotice, useShellKeymap, useShellSettings } from "@ccllc/studio";
import "@ccllc/studio/styles.css";

// -- the document: what a person makes, saves and shares --------------------------

type Star = { id: string; x: number; y: number; size: number; color: string };
type Sky = { format: string; version: number; savedAt: string; name: string; spin: number; stars: Star[] };

const WIDTH = 640;
const HEIGHT = 400;
const COLORS = ["#f8f06b", "#42f5ec", "#ff45df", "#66f59a", "#ffffff"];
let made = 0;
const newId = () => "star-" + Date.now().toString(36) + "-" + (made += 1).toString(36);
const clamp = (value: unknown, low: number, high: number, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : fallback;
};

// Whatever arrives -- a file, a link, an old save -- leaves here valid.
function cleanStar(raw: unknown, index: number): Star {
  const star = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    id: typeof star.id === "string" && star.id ? star.id : "star-" + index,
    x: clamp(star.x, 0, WIDTH, WIDTH / 2),
    y: clamp(star.y, 0, HEIGHT, HEIGHT / 2),
    size: clamp(star.size, 1, 12, 3),
    color: typeof star.color === "string" && /^#[0-9a-f]{6}$/i.test(star.color) ? star.color : COLORS[index % COLORS.length] ?? "#ffffff",
  };
}

// The format name is permanent once anything is saved under it.
const format = defineFormat<Sky>({
  format: "my-game.sky",
  version: 1,
  sanitize: (raw) => ({
    name: typeof raw?.name === "string" && raw.name.trim() ? raw.name.trim().slice(0, 60) : "Untitled sky",
    spin: clamp(raw?.spin, -90, 90, 12),
    stars: (Array.isArray(raw?.stars) ? raw.stars : []).slice(0, 200).map(cleanStar),
  }),
});
const library = defineLibrary({ format, key: "my-game.skies.v1", draftKey: "my-game.sky-draft.v1", limit: 20 });
const session = createDocumentSession({ format, library, blank: () => format.create({ name: "Untitled sky", spin: 12, stars: [] }) });

const ring = (count: number, radius: number) =>
  Array.from({ length: count }, (_, i) => cleanStar({ id: newId(), x: WIDTH / 2 + Math.cos((i / count) * Math.PI * 2) * radius, y: HEIGHT / 2 + Math.sin((i / count) * Math.PI * 2) * radius, size: 2 + (i % 3) }, i));
const RING = format.create({ name: "A ring", spin: 20, stars: ring(12, 140) });
const DIPPER = format.create({
  name: "The Dipper",
  spin: 6,
  stars: [[180, 140], [240, 150], [290, 175], [340, 200], [350, 260], [440, 270], [450, 205]].map(([x, y], i) => cleanStar({ id: newId(), x, y, size: 4, color: "#f8f06b" }, i)),
});
const SAMPLES = [
  { id: "ring", name: "A ring", summary: "Twelve stars in a circle", document: RING },
  { id: "dipper", name: "The Dipper", summary: "Seven stars, turning slowly", document: DIPPER },
];
const describe = (sky: Sky) => sky.stars.length + (sky.stars.length === 1 ? " star" : " stars") + " · spin " + sky.spin + "°/s";

const STAR_FIELDS = defineFields([{ title: "Star", fields: [
  { key: "x", label: "X", type: "range", min: 0, max: WIDTH, step: 1, unit: " px" },
  { key: "y", label: "Y", type: "range", min: 0, max: HEIGHT, step: 1, unit: " px" },
  { key: "size", label: "Size", type: "range", min: 1, max: 12, step: 1, unit: " px" },
  { key: "color", label: "Colour", type: "color", fallback: "#ffffff" },
] }]);
const SKY_FIELDS = defineFields([{ title: "Sky", fields: [
  { key: "spin", label: "Spin", type: "range", min: -90, max: 90, step: 1, unit: "°/s" },
] }]);

// -- preferences: the shared ones, and one of this set's own ---------------------

const settings = defineShellSettings<{ twinkle: boolean }>({
  namespace: "my-game.shell",
  fields: { twinkle: { type: "boolean", default: true } },
});

// -- drawing ------------------------------------------------------------------------

function drawSky(display: Display, stars: readonly Star[], options: { angle?: number; time?: number; selected?: ReadonlySet<string> } = {}) {
  const { context, viewport } = display;
  display.clear("#05060c");
  context.save();
  context.translate(viewport.offsetX, viewport.offsetY);
  context.scale(viewport.scale, viewport.scale);
  context.translate(WIDTH / 2, HEIGHT / 2);
  context.rotate(options.angle ?? 0);
  context.translate(-WIDTH / 2, -HEIGHT / 2);
  for (const star of stars) {
    context.globalAlpha = options.time === undefined ? 1 : 0.7 + 0.3 * Math.sin(options.time * 4 + star.x);
    context.fillStyle = star.color;
    context.beginPath();
    context.arc(star.x, star.y, star.size, 0, Math.PI * 2);
    context.fill();
    if (options.selected?.has(star.id)) {
      context.globalAlpha = 1;
      context.strokeStyle = "#ffffff";
      context.setLineDash([4, 3]);
      context.beginPath();
      context.arc(star.x, star.y, star.size + 5, 0, Math.PI * 2);
      context.stroke();
      context.setLineDash([]);
    }
  }
  context.restore();
}

const starAt = (stars: readonly Star[], x: number, y: number) =>
  [...stars].reverse().find((star) => Math.hypot(star.x - x, star.y - y) <= star.size + 6) ?? null;

// -- the editor's stage -----------------------------------------------------------

function EditStage(props: {
  stars: readonly Star[];
  selected: readonly string[];
  placing: boolean;
  onPlace: (x: number, y: number) => void;
  onPick: (id: string | null, extend: boolean) => void;
  onDrag: (dx: number, dy: number) => void;
  onDragEnd: () => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const display = useRef<Display | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const draw = useCallback(() => {
    if (display.current) drawSky(display.current, props.stars, { selected: new Set(props.selected) });
  }, [props.stars, props.selected]);
  useEffect(() => {
    if (!canvas.current) return;
    const d = createDisplay(canvas.current, { designWidth: WIDTH, designHeight: HEIGHT, mode: "letterbox" });
    display.current = d;
    return () => { d.destroy(); display.current = null; };
  }, []);
  useEffect(() => { draw(); return display.current?.subscribe(draw); }, [draw]);
  const world = (clientX: number, clientY: number) => display.current?.toWorld(clientX, clientY) ?? { x: 0, y: 0 };
  return (
    <canvas
      ref={canvas}
      className="sky-stage"
      aria-label="The sky"
      onPointerDown={(event) => {
        const point = world(event.clientX, event.clientY);
        if (props.placing) { props.onPlace(point.x, point.y); return; }
        const hit = starAt(props.stars, point.x, point.y);
        props.onPick(hit ? hit.id : null, event.shiftKey);
        if (hit) { drag.current = point; event.currentTarget.setPointerCapture(event.pointerId); }
      }}
      onPointerMove={(event) => {
        if (!drag.current) return;
        const point = world(event.clientX, event.clientY);
        props.onDrag(point.x - drag.current.x, point.y - drag.current.y);
        drag.current = point;
      }}
      onPointerUp={() => { if (drag.current) props.onDragEnd(); drag.current = null; }}
    />
  );
}

// -- playing: the sky, turning ------------------------------------------------------

type PlayHost = { setPaused: (paused: boolean) => void; stepOnce: () => void };

function PlayStage({ sky, twinkle, host }: { sky: Sky; twinkle: boolean; host: { current: PlayHost | null } }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!canvas.current) return;
    const d = createDisplay(canvas.current, { designWidth: WIDTH, designHeight: HEIGHT, mode: "letterbox" });
    let angle = 0;
    let time = 0;
    const step = (seconds: number) => { angle += ((sky.spin * Math.PI) / 180) * seconds; time += seconds; };
    const render = () => drawSky(d, sky.stars, { angle, time: twinkle ? time : undefined });
    const loop = createLoop({ fixedStep: 1 / 60, update: step, render });
    host.current = { setPaused: (paused) => loop.setPaused(paused), stepOnce: () => { step(1 / 60); render(); } };
    loop.start();
    return () => { loop.stop(); d.destroy(); host.current = null; };
  }, [sky, twinkle, host]);
  return <canvas ref={canvas} className="sky-stage" aria-label="The sky, turning" />;
}

// -- the set --------------------------------------------------------------------------

function SkyConstructionSet() {
  const doc = useDocumentSession(session);
  const preferences = useShellSettings(settings);
  const [status, say] = useNotice();
  const [mode, setMode] = useState<"edit" | "play">("edit");
  const [presenting, setPresenting] = useState(false);
  const [paused, setPaused] = useState(false);
  const [run, setRun] = useState(0);
  const [placing, setPlacing] = useState(false);
  const [sheet, setSheet] = useState<"help" | "settings" | null>(null);
  const [, redraw] = useState(0);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const playHost = useRef<PlayHost | null>(null);
  const presentation = useMemo(() => createPresentation(), []);
  useEffect(() => () => presentation.destroy(), [presentation]);

  const selection = useMemo(() => createSelection({ onChange: () => redraw((n) => n + 1) }), []);

  // Undo over the whole document, one step per gesture. Every edit, undo and
  // redo goes through show(), which remembers the document it handed the
  // session; any other document -- opened, new, imported, a sample -- starts
  // the undo stack afresh. (The history keeps serialized snapshots, so it
  // cannot answer "is this mine?" by identity; this ref can.)
  const history = useMemo(() => {
    const h = createHistory<Sky>({ limit: 100, coalesceMs: 400 });
    h.reset(session.state.doc);
    h.subscribe(() => redraw((n) => n + 1));
    return h;
  }, []);
  const shown = useRef(session.state.doc);
  const show = useCallback((next: Sky) => { shown.current = next; session.update(next); }, []);
  const write = useCallback((next: Sky, coalesceKey = "") => { history.commit(next, coalesceKey); show(next); }, [history, show]);
  useEffect(() => {
    if (doc.doc !== shown.current) { shown.current = doc.doc; history.reset(doc.doc); selection.clear(); }
    selection.retain((id) => doc.doc.stars.some((star) => star.id === id));
  }, [doc.doc, history, selection]);
  const undo = useCallback(() => { const previous = history.undo(); if (previous) show(previous); }, [history, show]);
  const redo = useCallback(() => { const next = history.redo(); if (next) show(next); }, [history, show]);

  const commands = useMemo(() => createEditorCommands<Star>({
    items: () => session.state.doc.stars,
    replace: (stars, { coalesceKey }) => write({ ...session.state.doc, stars }, coalesceKey),
    selection,
    identify: (star) => star.id,
    clone: (star) => ({ ...star, id: newId(), x: Math.min(WIDTH, star.x + 16), y: Math.max(0, star.y - 16) }),
  }), [selection, write]);
  const moveBy = useCallback((dx: number, dy: number, coalesceKey: string) => commands.update(
    (star) => ({ ...star, x: clamp(star.x + dx, 0, WIDTH, star.x), y: clamp(star.y + dy, 0, HEIGHT, star.y) }),
    { coalesceKey, reason: "move" },
  ), [commands]);

  const test = useCallback((present: boolean) => { setPresenting(present); setPaused(false); setRun((n) => n + 1); setMode("play"); }, []);
  const leave = useCallback(() => { setMode("edit"); setPresenting(false); }, []);
  useEffect(() => { playHost.current?.setPaused(paused); }, [paused, run]);

  // The shared table, then this set's own key. A clash is a bug, so it throws.
  const keymap = useMemo(() => {
    const bindings = [
      ...shellBindings({
        mode: () => modeRef.current,
        undo,
        redo,
        deleteSelected: () => { const n = commands.remove(); if (n) say("Removed " + n + (n === 1 ? " star" : " stars")); },
        duplicateSelected: () => { commands.duplicate(); },
        nudge: (dx, dy) => { moveBy(dx, dy, "nudge"); },
        selectTool: () => setPlacing(false),
        deselect: () => { setPlacing(false); selection.clear(); },
        fullscreen: () => { void presentation.toggle(); },
        test: () => test(false),
        present: () => test(true),
        leave,
        togglePause: () => setPaused((value) => !value),
        stepOnce: () => playHost.current?.stepOnce(),
        restart: () => { setPaused(false); setRun((n) => n + 1); },
        toggleHelp: () => setSheet((open) => (open === "help" ? null : "help")),
      }),
      { code: "KeyA", label: "A", description: "Add stars: click the sky to place one", group: "Tools", when: () => modeRef.current === "edit", run: () => setPlacing(true) },
    ];
    const clashes = keymapConflicts(bindings);
    if (clashes.length > 0) throw new Error("A key of this set shadows a shared one: " + clashes.map((clash) => clash.chord).join(", "));
    return createKeymap(bindings);
  }, [undo, redo, commands, moveBy, selection, presentation, test, leave, say]);
  // Holds the keys while a sheet is open, except F1, which closes the help.
  useShellKeymap(keymap);

  const primary = commands.primaryItem();
  const palette = (
    <RailSection title="Tools">
      <div className="sky-tools">
        <button type="button" aria-pressed={!placing} onClick={() => setPlacing(false)}>Select <kbd>V</kbd></button>
        <button type="button" aria-pressed={placing} onClick={() => setPlacing(true)}>Add stars <kbd>A</kbd></button>
      </div>
      <p className="shell-setting-note">{placing ? "Click the sky to place a star." : "Click a star to select it and drag to move it; Shift adds to the selection."}</p>
    </RailSection>
  );
  const inspector = (
    <>
      <RailSection title={selection.size > 1 ? selection.size + " selected" : "Star"}>
        {primary ? (
          <FieldsPanel
            schema={STAR_FIELDS}
            document={primary}
            onChange={(key, value) => commands.update((star) => (star.id === primary.id ? STAR_FIELDS.apply({ ...star }, key, value) : star), { coalesceKey: key + ":" + primary.id })}
          />
        ) : <p className="shell-setting-note">Select a star to edit it.</p>}
      </RailSection>
      <RailSection title="Sky">
        <FieldsPanel schema={SKY_FIELDS} document={doc.doc} onChange={(key, value) => write(SKY_FIELDS.apply({ ...doc.doc }, key, value), key)} />
        <p className="shell-setting-note">{describe(doc.doc)}</p>
      </RailSection>
    </>
  );
  const modes = mode === "edit" ? (
    <>
      <button type="button" disabled={!history.canUndo} onClick={undo}>Undo</button>
      <button type="button" disabled={!history.canRedo} onClick={redo}>Redo</button>
      <button type="button" className="studio-save" onClick={() => test(false)}>Test</button>
      <button type="button" onClick={() => test(true)}>Present</button>
      <button type="button" onClick={() => setSheet("help")}>Help</button>
      <button type="button" onClick={() => setSheet("settings")}>Settings</button>
    </>
  ) : (
    <>
      <button type="button" onClick={() => setPaused((value) => !value)}>{paused ? "Carry on" : "Pause"}</button>
      <button type="button" onClick={leave}>Back to the editor</button>
    </>
  );

  return (
    <>
      <Shell
        title="Sky Construction Set"
        bar={<DocumentBar session={session} describe={describe} samples={SAMPLES} notify={say} />}
        modes={modes}
        presenting={presenting}
        playing={mode === "play"}
        status={mode === "play" ? (paused ? "Paused · " : "") + "Esc back · P pause · . step · Enter again" : status}
        textScale={preferences.textScale}
      >
        {mode === "edit" ? (
          <Workspace settings={settings} palette={palette} inspector={inspector} stageMin={320}>
            <EditStage
              stars={doc.doc.stars}
              selected={selection.ids}
              placing={placing}
              onPlace={(x, y) => { commands.add(cleanStar({ id: newId(), x, y, size: 3 }, doc.doc.stars.length), { select: true }); }}
              onPick={(id, extend) => { if (!id) { if (!extend) selection.clear(); } else if (extend) selection.toggle(id); else if (!selection.has(id)) selection.set([id]); }}
              onDrag={(dx, dy) => { moveBy(dx, dy, "drag:" + selection.ids.join()); }}
              onDragEnd={() => history.breakCoalescing()}
            />
          </Workspace>
        ) : (
          <PlayStage key={run} sky={doc.doc} twinkle={preferences.twinkle} host={playHost} />
        )}
      </Shell>
      {sheet === "help" ? <HelpSheet keymap={keymap} prepend={SHELL_DOCUMENT_SHORTCUTS} onClose={() => setSheet(null)} /> : null}
      {sheet === "settings" ? (
        <SettingsSheet settings={settings} onClose={() => setSheet(null)} display={false} sound={false} rates={false}>
          <section>
            <h3>This set</h3>
            <label className="shell-setting">
              <span>Twinkle while testing</span>
              <input type="checkbox" checked={preferences.twinkle} onChange={(event) => settings.set("twinkle", event.target.checked)} />
            </label>
          </section>
        </SettingsSheet>
      ) : null}
    </>
  );
}

// -- mount: a shared sky in the address first, then last time's draft, then a sample --

try {
  const shared = format.readShareFromLocation();
  if (shared.document) session.openDocument(shared.document, { force: true });
  else if (session.hasDraft()) session.restoreDraft();
  else session.openDocument(RING, { force: true, dirty: false });
} catch {
  session.openDocument(RING, { force: true, dirty: false });
}
const root = document.querySelector("#studio-root");
if (!root) throw new Error("Demo host is incomplete");
createRoot(root).render(<SkyConstructionSet />);
