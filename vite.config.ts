import { resolve } from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  // Relative assets keep the built project working under a virtual directory.
  base: "./",

  // `npm run dev` serves the pages but not the relay, which is the .NET host
  // (`npm run serve`, port 5123). The game resolves its socket against the
  // page (`coopUrl('ws/mp')`), so in dev that is this server's /ws/mp, and
  // this carries it across. Production needs none of it: the host serves the
  // built pages and the relay from one origin.
  server: {
    proxy: {
      "/ws/mp": { target: "ws://localhost:5123", ws: true, changeOrigin: true },
    },
  },
  build: {
    target: "es2022",
    outDir: resolve(__dirname, "host/wwwroot"),
    emptyOutDir: true,

    // Vite only discovers one HTML entry by default. Listing every selected
    // demo is what makes the production build contain the same pages as dev.
    rollupOptions: { input: {
      home: resolve(__dirname, "index.html"),
      editor: resolve(__dirname, "editor/index.html"),
      workshop: resolve(__dirname, "workshop/index.html"),
      demos: resolve(__dirname, "demos/index.html"),
      "demo-input-controls": resolve(__dirname, "demos/input-controls/index.html"),
      "demo-settings": resolve(__dirname, "demos/settings/index.html"),
      "demo-documents": resolve(__dirname, "demos/documents/index.html"),
      "demo-sound-effects": resolve(__dirname, "demos/sound-effects/index.html"),
      "demo-explosion-designer": resolve(__dirname, "demos/explosion-designer/index.html"),
      "demo-hud-designer": resolve(__dirname, "demos/hud-designer/index.html"),
      "demo-rc-circuit": resolve(__dirname, "demos/rc-circuit/index.html"),
      "demo-rollback": resolve(__dirname, "demos/rollback/index.html"),
      "demo-sprite-editors": resolve(__dirname, "demos/sprite-editors/index.html"),
      "demo-sfx-designer": resolve(__dirname, "demos/sfx-designer/index.html"),
      "demo-property-fields": resolve(__dirname, "demos/property-fields/index.html"),
      "demo-construction-set-shell": resolve(__dirname, "demos/construction-set-shell/index.html"),
    } },
  },
  // TSX is compiled by Vite; React remains a host-owned peer dependency.
  // GameBase is linked from a clone, and a linked package resolves its own
  // imports from where it really lives. The clone has a node_modules too, so
  // without this Studio takes React from there and the page gets two copies:
  // an "Invalid hook call" the moment an editor opens.
  resolve: { dedupe: ["react", "react-dom"] },
});
