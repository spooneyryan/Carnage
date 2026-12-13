// The host keeps the sound; the designer returns an updated definition.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { SfxStudio } from "@ccllc/studio";
import { createSfxPlayer, createSfxPreset } from "@ccllc/arcade/sfx";
import "@ccllc/studio/styles.css";

const player = createSfxPlayer();
function Demo() {
  const [sound, setSound] = useState(() => createSfxPreset("Coin"));
  return <div><button onClick={async () => { await player.resume(); player.play(sound); }}>Play saved sound</button><SfxStudio sound={structuredClone(sound)} onApply={setSound} onCancel={() => {}} /></div>;
}
const root = document.querySelector("#studio-root"); if (!root) throw new Error("Demo host is incomplete"); createRoot(root).render(<Demo />);
