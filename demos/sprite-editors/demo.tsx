// The host owns the documents. Studio edits a copy and returns the saved
// result, and it dispatches on `kind` -- so the same component below opens
// the pixel grid for one of these assets and the full-resolution editor for
// the other. Both take png/jpg/gif/webp through their IMPORT PICTURE button;
// into the grid a picture is downsampled and quantized, into the image it
// stays full size.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { SpriteStudio, makeId } from "@ccllc/studio";
import "@ccllc/studio/styles.css";
import type { ImageSpriteAsset, RasterSpriteAsset, SpriteAsset } from "@ccllc/arcade/sprite";

function seedRaster(): RasterSpriteAsset {
  const pixels = Array(16 * 16).fill("");
  for (let y = 3; y < 13; y += 1) { pixels[y * 16 + 7] = "#65d6c3"; pixels[y * 16 + 8] = "#65d6c3"; }
  for (let x = 4; x < 12; x += 1) pixels[10 * 16 + x] = "#ff7a61";
  return { id: makeId(), name: "Demo ship", kind: "raster", width: 16, height: 16, pixels };
}

// Drawn and then encoded, rather than a base64 blob pasted in: an image
// asset IS a data URL, and seeing one made is the clearest way to say so.
function seedImage(): ImageSpriteAsset {
  const size = 160;
  const canvas = document.createElement("canvas");
  canvas.width = size; canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser did not give up a 2D context");
  const sky = context.createLinearGradient(0, 0, 0, size);
  sky.addColorStop(0, "#0b1b2b"); sky.addColorStop(1, "#ff7a61");
  context.fillStyle = sky; context.fillRect(0, 0, size, size);
  context.fillStyle = "#ffcf5c";
  context.beginPath(); context.arc(size * 0.7, size * 0.3, 22, 0, Math.PI * 2); context.fill();
  return { id: makeId(), name: "Demo image", kind: "image", width: size, height: size, data: canvas.toDataURL("image/png") };
}

/** The document, with an image's megabyte of base64 elided so it can be read. */
function readable(asset: SpriteAsset) {
  return asset.kind === "image"
    ? { ...asset, data: asset.data.slice(0, 40) + "… (" + Math.round(asset.data.length / 1024) + " KB)" }
    : asset;
}

function Demo() {
  const [raster, setRaster] = useState<RasterSpriteAsset>(seedRaster);
  const [image, setImage] = useState<ImageSpriteAsset>(seedImage);
  const [editing, setEditing] = useState<SpriteAsset | null>(null);
  const save = (next: SpriteAsset) => {
    if (next.kind === "raster") setRaster(next);
    else if (next.kind === "image") setImage(next);
    setEditing(null);
  };
  return <div>
    <button onClick={() => setEditing(structuredClone(raster))}>Open the pixel editor</button>
    <button onClick={() => setEditing(structuredClone(image))}>Open the image editor</button>
    <pre>{JSON.stringify([readable(raster), readable(image)], null, 2)}</pre>
    {editing && <SpriteStudio asset={editing} onSave={save} onCancel={() => setEditing(null)} />}
  </div>;
}
const root = document.querySelector("#studio-root"); if (!root) throw new Error("Demo host is incomplete");
createRoot(root).render(<Demo />);
