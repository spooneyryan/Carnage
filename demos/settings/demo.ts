// One schema validates, persists, resets, and broadcasts every setting.
import { defineSettings } from "@ccllc/arcade/core";

const speed = document.querySelector("#speed");
const accent = document.querySelector("#accent");
const reset = document.querySelector("#reset");
const output = document.querySelector("#output");
if (!(speed instanceof HTMLInputElement) || !(accent instanceof HTMLInputElement) || !(reset instanceof HTMLButtonElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");

const settings = defineSettings({ namespace: "builder-settings-demo", version: 1, fields: {
  speed: { type: "number", default: 120, min: 20, max: 240, step: 10 },
  accent: { type: "color", default: "#65d6c3" },
} });
const speedControl = speed;
const accentControl = accent;
const outputElement = output;

function render() {
  speedControl.value = String(settings.get("speed"));
  accentControl.value = String(settings.get("accent"));
  outputElement.textContent = JSON.stringify(settings.all(), null, 2) + "\n\npersistent storage: " + settings.available;
}
speedControl.addEventListener("input", () => settings.set("speed", speedControl.value));
accentControl.addEventListener("input", () => settings.set("accent", accentControl.value));
reset.addEventListener("click", () => settings.reset());
settings.subscribe(render);
render();
