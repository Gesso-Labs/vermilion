/* Design Studio editor engine entry point.
   Modules attach their APIs to the shared `S` namespace when evaluated, so import order matters:
   engine → editor panels → file I/O → agent → commands (which wires everything together). */
import { S } from "./engine/core";
import "./engine/model";
import "./engine/styles";
import "./engine/serialize";
import "./editor/canvas";
import "./editor/layers-panel";
import "./editor/properties-panel";
import "./editor/code-panel";
import "./io/files";
import "./agent/agent-tools";
import "./agent/agent-panel";
import { startApp } from "./editor/commands";

let started = false;

/** Boots the editor against the DOM rendered by <Studio />. Safe to call more than once. */
export function startStudio() {
  if (started) return;
  started = true;
  startApp().catch((err) => console.error("Design Studio failed to start", err));
  if (process.env.NODE_ENV !== "production") window.S = S; // handy for debugging in devtools
}
