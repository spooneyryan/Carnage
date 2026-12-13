// A document format owns validation and serialization; a library owns named saves.
import { defineFormat, defineLibrary } from "@ccllc/arcade/core";

const save = document.querySelector("#primary");
const read = document.querySelector("#secondary");
const output = document.querySelector("#output");
if (!(save instanceof HTMLButtonElement) || !(read instanceof HTMLButtonElement) || !(output instanceof HTMLElement)) throw new Error("Demo host is incomplete");
save.textContent = "Save a component";
read.textContent = "Read it back";

const format = defineFormat({ format: "my-game-component", version: 1, sanitize(raw) {
  return { name: String(raw.name || "Untitled").slice(0, 40), power: Math.max(0, Math.min(100, Number(raw.power) || 0)) };
} });
const library = defineLibrary({ format, key: "builder-demo-library" });
let entryId = "";

save.addEventListener("click", () => {
  const document = format.create({ name: "Pulse cannon", power: 72 });
  const entry = library.save(document, { name: "Pulse cannon" });
  entryId = entry?.id || "";
  output.textContent = "Saved metadata:\n" + JSON.stringify(entry, null, 2);
});
read.addEventListener("click", () => {
  const document = entryId ? library.read(entryId) : null;
  output.textContent = document ? "Validated document:\n" + format.serialize(document, { pretty: true }) : "Save the component first.";
});
