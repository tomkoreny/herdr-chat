import { onWindows } from "../platform.js";
import claudeCode from "./claude-code.js";
import codex from "./codex.js";
import pi from "./pi.js";
import opencode from "./opencode.js";
import omp from "./omp.js";

export const HARNESSES = Object.fromEntries([claudeCode, codex, pi, opencode, omp].map(h => [h.id, h]));
export const SUPPORTED = Object.fromEntries(Object.values(HARNESSES).map(h => [h.id, h.label]));

export function harnessFor(app) {
  // The adapter for an agent's app, or null when the chat doesn't support it.
  return HARNESSES[app] ?? null;
}

export function supportedNames() {
  // The supported harnesses' names as one phrase: "A, B or C".
  const names = Object.values(HARNESSES).map(h => h.label);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} or ${names.at(-1)}` : names.join("");
}

export function imageStyle(h) {
  // How this harness gets images here: pasting needs a pty, so on Windows a pasting harness gets the plain path.
  const style = h?.images ?? "path";
  return style === "paste" && onWindows() ? "path" : style;
}

export function canMirror(h) {
  // Whether the chat and this harness's own box keep one draft (input-box.py needs a pty: not on Windows).
  return Boolean(h?.mirror) && !onWindows();
}

function reference(style, path) {
  const name = /\s/.test(path) ? `"${path}"` : path;
  return style === "mention" ? `@${name}` : name;
}

export function attachmentPlan(h, attachments, paths, text) {
  // Shared by Send and draft mirroring. Only pictures go through a terminal's image paste.
  const style = imageStyle(h), pictures = [], refs = [];
  paths.forEach((path, i) => {
    if (style === "paste" && attachments[i].rel) pictures.push(path);
    else refs.push(reference(style, path));
  });
  if (text) refs.push(text);
  return { pictures, text: refs.join(" ") };
}

export function textOfBox(h, box) {
  // What the text became in the box, the images left out (pasted images show as placeholders).
  return h.images === "paste" ? box.replace(/\[Image #\d+\]\s?/g, "").trim() : box;
}

export function readBack(h, box, m) {
  // The harness's box read back into the chat's draft.
  let s = box;
  if (m && m.textBox && m.textBox !== m.pasted && s.includes(m.textBox)) s = s.replace(m.textBox, m.pasted);
  const kept = [], style = imageStyle(h);
  let picture = 0;
  m?.attachments.forEach((a, i) => {
    const ref = style === "paste" && a.rel ? `[Image #${++picture}]` : reference(style, m.paths[i]);
    const at = s.indexOf(ref);
    if (at < 0) return;
    const end = at + ref.length;
    if (end < s.length && !/\s/.test(s[end])) return;
    kept.push(a);
    s = s.slice(0, at) + s.slice(end + 1);
  });
  return { text: s.replace(/^\s+/, ""), kept, foreign: style !== "path" && /\[Image #\d+\]/.test(s) };
}
