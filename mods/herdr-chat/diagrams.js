import { appHome } from "herdr";
import * as fs from "fs/promises";
import { register, render } from "./vendor/pele/core.js";
import flowchart from "./vendor/pele/diagrams/flowchart.js";
import sequence from "./vendor/pele/diagrams/sequence.js";
import state from "./vendor/pele/diagrams/state.js";
import klass from "./vendor/pele/diagrams/class.js";
import er from "./vendor/pele/diagrams/er.js";
import gantt from "./vendor/pele/diagrams/gantt.js";
import pie from "./vendor/pele/diagrams/pie.js";
import mindmap from "./vendor/pele/diagrams/mindmap.js";
import timeline from "./vendor/pele/diagrams/timeline.js";
import gitGraph from "./vendor/pele/diagrams/gitGraph.js";
import { hash } from "./model/hash.js";
import { digest } from "./model/transcript.js";
import { modFile, onWindows, python } from "./platform.js";

register(flowchart, sequence, state, klass, er, gantt, pie, mindmap, timeline, gitGraph);

const DIR = "cache/herdr-chat/diagrams";
const KEPT = 200;
const entries = new Map();
const queue = [];

const SANS = "Geist, 'Noto Sans', 'Liberation Sans', 'DejaVu Sans', 'Segoe UI', Arial, Helvetica, sans-serif";
const MONO = "'JetBrains Mono', 'Noto Sans Mono', 'Liberation Mono', 'DejaVu Sans Mono', Consolas, Menlo, monospace";

function colorsOf(t, lang) {
  const c = v => String(v ?? "").slice(0, 7);
  const colors = { bg: c(t.background), fg: c(t.foreground), muted: c(t.muted), line: c(t.muted), surface: c(t.surface),
    "surface-alt": c(t.raised), border: c(t.border), accent: c(t.accent), font: SANS, "font-mono": MONO };
  if (lang === "svg") {
    colors.success = c(t.ansi2);
    colors.warning = c(t.ansi3);
    colors.error = c(t.ansi1);
    [4, 2, 3, 5, 6, 1].forEach((n, i) => { colors[`c${i + 1}`] = c(t[`ansi${n}`]); });
  }
  return colors;
}

export function bake(svg, colors) {
  // Pele's SVG with the colors written in.
  const short = {};
  svg = svg.replace(/--(_[a-z]+):var\(--pele-([a-z-]+),([^)]*)\);?/g, (_all, name, pele, fallback) => {
    short[name] = colors[pele] || fallback; return "";
  });
  svg = svg.replace(/var\(--(_[a-z]+)\)/g, (all, name) => short[name] ?? all);
  svg = svg.replace(/var\(--pele-([a-z0-9-]+),([^)]*)\)/g, (_all, pele, fallback) => colors[pele] || fallback);
  return svg.replace(/style="rx:([\d.]+)px"/g, 'rx="$1"')
    .replace(/font-family:var\(--pele-font,([^)]*)\)/g, (_all, fallback) => `font-family:${colors.font || fallback}`);
}

// The list asks for the same diagram several times per frame, even when it is off screen.
const palettes = new WeakMap();

export function diagramFor(row, t) {
  let palette = palettes.get(t);
  if (!palette) { palette = {}; palettes.set(t, palette); }
  const { lang } = row;
  if (!palette[lang]) {
    const colors = colorsOf(t, lang);
    palette[lang] = { colors, key: hash(JSON.stringify(colors)) };
  }
  const key = `${digest(row)}-${palette[lang].key}`;
  let e = entries.get(key);
  if (!e) {
    e = { key, source: row.text, lang, colors: palette[lang].colors, state: "queued" };
    entries.set(key, e);
    queue.push(e);
    while (entries.size > KEPT) entries.delete(entries.keys().next().value);
  }
  return e;
}

export function hasQueuedDiagrams() { return queue.length > 0; }

async function prepareSvg(e, path) {
  // Herdr has no DOM parser or stdin for exec. Keep untrusted XML out of argv and out of image().
  if (e.source.length > 256 * 1024) throw new Error("SVG source is too large");
  const input = `${path}.${Math.random().toString(36).slice(2)}.txt`;
  try {
    await fs.writeFile(input, e.source);
    const r = await python([modFile("prepare-svg.py"), input, JSON.stringify(e.colors)], { timeout: 5000 });
    if (r?.code !== 0) throw new Error(r?.stderr?.trim() || "couldn't prepare SVG");
    return JSON.parse(r.stdout);
  } finally { await fs.unlink(input).catch(() => {}); }
}

async function draw(e, dir) {
  const path = `${dir}${onWindows() ? "\\" : "/"}${e.key}.svg`;
  try {
    const raw = e.lang === "svg";
    const r = raw ? await prepareSvg(e, path) : render(e.source, { fontFamily: "Geist" });
    await fs.writeFile(path, raw ? r.svg : bake(r.svg, e.colors));
    Object.assign(e, { state: "ready", rel: `${DIR}/${e.key}.svg`, width: r.width, height: r.height });
  } catch (err) { Object.assign(e, { state: "failed", error: String(err?.message ?? err).split("\n")[0] }); }
}

export async function renderQueuedDiagrams(budgetMs = 40) {
  if (!queue.length) return 0;
  const dir = onWindows() ? `${appHome()}\\cache\\herdr-chat\\diagrams` : `${appHome()}/${DIR}`;
  await fs.mkdir(dir, { recursive: true }).catch(() => {});
  // Bound both the time drawing Mermaid on the UI thread and the number of local SVG helpers.
  const start = Date.now(), jobs = [];
  let helpers = 0;
  while (queue.length && helpers < 3 && (!jobs.length || Date.now() - start < budgetMs)) {
    const e = queue.shift();
    if (e.lang === "svg") helpers++;
    jobs.push(draw(e, dir));
  }
  await Promise.all(jobs);
  return jobs.length;
}
