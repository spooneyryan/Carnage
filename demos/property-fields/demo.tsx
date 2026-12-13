// One schema drives coercion and a complete React property panel.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { FieldsPanel } from "@ccllc/studio";
import { defineFields } from "@ccllc/arcade/core";
import "@ccllc/studio/styles.css";

const schema = defineFields([{ title: "Ship", fields: [
  { key: "speed", label: "Speed", type: "range", min: 20, max: 300, step: 10, unit: " px/s" },
  { key: "color", label: "Color", type: "color", fallback: "#65d6c3" },
  { key: "invulnerable", label: "Invulnerable", type: "boolean", fallback: false },
] }]);
function Demo() {
  const [document, setDocument] = useState({ speed: 120, color: "#65d6c3", invulnerable: false });
  return <div><FieldsPanel schema={schema} document={document} onChange={(key, value) => setDocument(schema.apply(structuredClone(document), key, value))} /><pre>{JSON.stringify(document, null, 2)}</pre></div>;
}
const root = document.querySelector("#studio-root"); if (!root) throw new Error("Demo host is incomplete"); createRoot(root).render(<Demo />);
