// Stadium Circuit over the racing genre package.
//
// The package owns the game: the route, the cars and their tyres, the
// computer field -- which it drives itself, as part of the simulation --
// laps, positions, jumps, falls and the finish. This page owns input,
// drawing and answering events. The drawing is worth reading, because the
// road it fills is read straight off race.route: the SAME samples the
// solver asks what a wheel is standing on. There is no second copy of the
// track and no chance of the two disagreeing.
import { createLoop, stickFromKeys } from "@ccllc/arcade/core";
import { createDisplay, createInput } from "@ccllc/arcade/platform";
import {
  RACING_EDGE_WALL,
  createRace,
  neutralRacingInput,
  sampleStadiumCircuit,
} from "@ccllc/arcade/racing";

const canvas = document.querySelector("#game");
const output = document.querySelector("#output");
const restartButton = document.querySelector("#restart");
if (!(canvas instanceof HTMLCanvasElement) || !(output instanceof HTMLElement) ||
    !(restartButton instanceof HTMLButtonElement)) throw new Error("Demo host is incomplete");
// Fresh consts carry the narrowed element types into the closures below.
const outputLine = output;
const playfield = canvas;

const VIEW_W = 640;
const VIEW_H = 360;
const display = createDisplay(canvas, { designWidth: VIEW_W, designHeight: VIEW_H });
const input = createInput({ target: canvas, actions: {
  throttle: { keys: ["ArrowUp", "KeyW"], pad: { buttons: [7, 0] } },
  brake: { keys: ["ArrowDown", "KeyS"], pad: { buttons: [6, 1] } },
  left: { keys: ["ArrowLeft", "KeyA"], pad: { axis: { index: 0, dir: -1 } } },
  right: { keys: ["ArrowRight", "KeyD"], pad: { axis: { index: 0, dir: 1 } } },
  fire: { keys: ["KeyZ"], pad: { buttons: [2] } },
  drop: { keys: ["KeyX"], pad: { buttons: [3] } },
  handbrake: { keys: ["Space"], pad: { buttons: [5] } },
  restart: { keys: ["KeyR"] },
} });

let race = createRace(sampleStadiumCircuit(), { players: 1 });
let note = "Go.";

function restart() {
  race = createRace(sampleStadiumCircuit(), { players: 1 });
  note = "Go.";
  // playfield, not canvas: the narrowing above does not survive into a
  // function body, which is the oldest lesson in these recipes.
  playfield.focus({ preventScroll: true });
}
restartButton.addEventListener("click", restart);
input.onPress("restart", restart);
canvas.addEventListener("pointerdown", () => canvas.focus({ preventScroll: true }));

function firstSeat() {
  const car = race.state.cars[0];
  if (!car) throw new Error("The race lost its player");
  return car;
}

/** The colour of a surface code. Identity, not theme: ice stays ice. */
const SURFACE_COLOURS = ["#4b4f5c","#3d6e37","#8a6440","#cfefff","#111116","#3a70c4","#c9a76a","#58d27a","#e9b949","#060608"];
function surfaceColour(code = 0) {
  return SURFACE_COLOURS[code] ?? "#233520";
}

createLoop({
  fixedStep: 1 / 60,
  update(step) {
    input.poll();
    const frame = neutralRacingInput();
    // Through core/stick, not straight off the keys. The recorder in
    // racing/replay quantizes analogue channels, so a game that fed raw
    // values to the simulation and quantized ones to the tape would replay
    // to a different race.
    frame.drive = stickFromKeys(input.isDown("brake"), input.isDown("throttle"), false, false);
    frame.steer = stickFromKeys(input.isDown("left"), input.isDown("right"), false, false);
    frame.fire = input.isDown("fire");
    frame.drop = input.isDown("drop");
    frame.handbrake = input.isDown("handbrake");
    race.step(step, [frame]);
    for (const event of race.drainEvents()) {
      if (event.type === "countdown") note = String(event.count) + "...";
      else if (event.type === "go") note = "Go!";
      else if (event.type === "lap" && event.seat === 0) note = "Lap " + event.lap + " in " + event.time.toFixed(2) + "s.";
      else if (event.type === "fall" && event.seat === 0) note = "Over the edge.";
      else if (event.type === "hit" && event.seat === 0) note = "Hit by a " + event.weapon + ".";
      else if (event.type === "pickup" && event.seat === 0) note = "Picked up: " + event.kind + ".";
      else if (event.type === "wrongWay" && event.seat === 0) note = "Wrong way!";
      else if (event.type === "won") note = "Qualified. R to race again.";
      else if (event.type === "lost") note = "Not this time. R to retry.";
    }
  },
  render() {
    display.clear("#233520");
    const draw = display.context;
    const route = race.route;
    const state = race.state;
    // The view is the track's own shared-screen size, centred on the
    // simulation's camera -- the rectangle a head-to-head would judge.
    const zoom = VIEW_W / race.rules.view.w;
    const cx = state.camera.x;
    const cy = state.camera.y;
    const toX = (x = 0) => VIEW_W / 2 + (x - cx) * zoom;
    const toY = (y = 0) => VIEW_H / 2 + (y - cy) * zoom;

    // A table: the world's edge is a drop, so draw the table itself.
    const bounds = route.bounds;
    draw.fillStyle = surfaceColour(route.offroad);
    if (bounds.beyond === "drop") draw.fillRect(toX(bounds.x0), toY(bounds.y0), (bounds.x1 - bounds.x0) * zoom, (bounds.y1 - bounds.y0) * zoom);
    else draw.fillRect(0, 0, VIEW_W, VIEW_H);

    // The road, as one path per colour: filled quad by quad, every seam is
    // antialiased separately and the road comes out pinstriped.
    const strip = (a = route.edges.roadLeft, b = route.edges.roadRight, colourOf = (index = 0) => surfaceColour(route.surface[index])) => {
      const paths = new Map();
      for (let i = 0; i < route.count; i += 1) {
        const j = (i + 1) % route.count;
        const colour = colourOf(i);
        const path = paths.get(colour) ?? new Path2D();
        paths.set(colour, path);
        path.moveTo(toX(a[i * 2]), toY(a[i * 2 + 1]));
        path.lineTo(toX(a[j * 2]), toY(a[j * 2 + 1]));
        path.lineTo(toX(b[j * 2]), toY(b[j * 2 + 1]));
        path.lineTo(toX(b[i * 2]), toY(b[i * 2 + 1]));
        path.closePath();
      }
      for (const [colour, path] of paths) {
        draw.fillStyle = colour;
        draw.fill(path);
      }
    };
    strip(route.edges.outerLeft, route.edges.outerRight, () => surfaceColour(route.offroad));
    strip();

    // Walls: a rail at the inner face of each wall band.
    draw.strokeStyle = "#c8423a";
    draw.lineWidth = 4 * zoom;
    for (const side of [-1, 1]) {
      const edge = side < 0 ? route.edges.outerLeft : route.edges.outerRight;
      const codes = side < 0 ? route.edgeLeft : route.edgeRight;
      draw.beginPath();
      for (let i = 0; i < route.count; i += 1) {
        const j = (i + 1) % route.count;
        if (codes[i] !== RACING_EDGE_WALL) continue;
        draw.moveTo(toX(edge[i * 2]), toY(edge[i * 2 + 1]));
        draw.lineTo(toX(edge[j * 2]), toY(edge[j * 2 + 1]));
      }
      draw.stroke();
    }
    draw.strokeStyle = "#e9e9e9";
    draw.lineWidth = 1;
    for (const edge of [route.edges.roadLeft, route.edges.roadRight]) {
      draw.beginPath();
      for (let i = 0; i <= route.count; i += 1) {
        const at = i % route.count;
        if (i === 0) draw.moveTo(toX(edge[at * 2]), toY(edge[at * 2 + 1]));
        else draw.lineTo(toX(edge[at * 2]), toY(edge[at * 2 + 1]));
      }
      draw.stroke();
    }

    // Puddles, oil, zippers, ramps and holes: patches over the route.
    for (const patch of route.patches) {
      draw.fillStyle = surfaceColour(patch.surface);
      draw.beginPath();
      if (patch.circle) {
        draw.arc(toX(patch.x), toY(patch.y), patch.radius * zoom, 0, Math.PI * 2);
      } else {
        const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u = 0, v = 0]) => [
          patch.x + patch.dirX * u * patch.halfLength - patch.dirY * v * patch.halfWidth,
          patch.y + patch.dirY * u * patch.halfLength + patch.dirX * v * patch.halfWidth,
        ]);
        corners.forEach(([x = 0, y = 0], at) => (at === 0 ? draw.moveTo(toX(x), toY(y)) : draw.lineTo(toX(x), toY(y))));
        draw.closePath();
      }
      draw.fill();
    }

    // Pickups, props, bombs and missiles.
    state.pickups.forEach((pickup, index) => {
      const spot = route.pickups[index];
      if (!pickup.active || !spot) return;
      draw.fillStyle = "#ffd23f";
      draw.fillRect(toX(spot.x) - 5 * zoom, toY(spot.y) - 5 * zoom, 10 * zoom, 10 * zoom);
    });
    state.props.forEach((prop, index) => {
      const def = race.track.props[index];
      if (!prop.alive || !def) return;
      draw.fillStyle = def.mass > 0 ? "#e8b75a" : "#f3efe6";
      draw.beginPath();
      draw.arc(toX(prop.x), toY(prop.y), def.radius * zoom, 0, Math.PI * 2);
      draw.fill();
    });
    draw.fillStyle = "#ff3b30";
    for (const mine of state.mines) draw.fillRect(toX(mine.x) - 3 * zoom, toY(mine.y) - 3 * zoom, 6 * zoom, 6 * zoom);
    draw.fillStyle = "#fff3b0";
    for (const shot of state.shots) draw.fillRect(toX(shot.x) - 2 * zoom, toY(shot.y) - 2 * zoom, 4 * zoom, 4 * zoom);

    // The cars: the player red, the field in its own colours. A car in the
    // air is drawn a little larger over its shadow, which is all a jump
    // looks like from above.
    const COLOURS = ["#ff5a4f", "#ffd23f", "#b388ff", "#7ee081", "#4fa3ff", "#ff9f43", "#f78fb3", "#9ad1d4"];
    for (const car of state.cars) {
      if (car.falling > 0 && state.tick % 6 < 3) continue;
      const lift = 1 + car.z / 60;
      const corners = race.corners(car);
      draw.fillStyle = "rgba(0,0,0,.35)";
      draw.beginPath();
      corners.forEach((corner, at) => (at === 0 ? draw.moveTo(toX(corner.x) + 2, toY(corner.y) + 2) : draw.lineTo(toX(corner.x) + 2, toY(corner.y) + 2)));
      draw.fill();
      draw.fillStyle = COLOURS[car.index % COLOURS.length] ?? "#fff";
      draw.beginPath();
      corners.forEach((corner, at) => {
        const x = toX(car.x + (corner.x - car.x) * lift);
        const y = toY(car.y + (corner.y - car.y) * lift) - car.z * zoom * 0.3;
        if (at === 0) draw.moveTo(x, y);
        else draw.lineTo(x, y);
      });
      draw.fill();
    }

    const car = firstSeat();
    const laps = race.rules.laps;
    draw.fillStyle = "#e9f0ff";
    draw.font = "14px ui-monospace, monospace";
    draw.fillText(
      "LAP " + Math.min(laps, car.lap + 1) + "/" + laps + "   POS " + car.position + "/" + state.cars.length +
      "   MISSILES " + car.ammo.missile + "   BOMBS " + car.ammo.bomb +
      "   " + Math.round(race.speedOf(car)) + " px/s",
      12, 22);
    if (state.phase === "countdown" && state.countdown > 0) {
      draw.font = "bold 48px ui-monospace, monospace";
      draw.fillText(String(Math.ceil(state.countdown)), VIEW_W / 2 - 14, VIEW_H / 2 + 16);
      draw.font = "14px ui-monospace, monospace";
    }
    if (document.activeElement !== playfield) {
      draw.fillStyle = "#07111fcc";
      draw.fillRect(60, 150, 520, 44);
      draw.fillStyle = "#e9f0ff";
      draw.fillText("click to play -- up accelerates, down brakes, left and right steer", 84, 177);
    }
    outputLine.textContent = race.track.name + " · " + note +
      (state.outcome === "playing" ? "" : " · " + state.outcome.toUpperCase());
  },
}).start();
