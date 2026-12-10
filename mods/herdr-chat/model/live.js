// What an agent is doing right now (thinking, writing, running a tool), as its harness keeps it in a file
// beside its session log while it works. OMP does this through omp/herdr-chat-live.ts, with the background
// jobs its `wait` waits on.
import { elapsed } from "./hud.js";

const KINDS = ["thinking", "text", "call", "tool"];
export const LIVE_CHARS = 700, LIVE_LINES = 6;
// How many jobs are shown (the rest are counted), how many items of a bars block, and how many points of a sparkline.
export const JOBS_SHOWN = 4, BARS_SHOWN = 4, SPARK_POINTS = 40;
const SPARK = "▁▂▃▄▅▆▇█";
const JOB_ORDER = { running: 0, failed: 1, cancelled: 2, completed: 3 };

export function livePath(log, name) {
  // The live file `name` beside a session log, in the folder named after it; "" without either.
  if (!name || !/\.jsonl$/i.test(log || "")) return "";
  return `${log.replace(/\.jsonl$/i, "")}${log.includes("/") ? "/" : "\\"}${name}`;
}

export function parseLive(text) {
  // The activity in a live file's text; null when there is none: no file, a broken one, or the agent between turns.
  let o;
  try { o = JSON.parse(text ?? ""); } catch { return null; }
  if (!o || typeof o !== "object" || !KINDS.includes(o.kind)) return null;
  const jobs = Array.isArray(o.jobs) ? o.jobs.filter(j => j && typeof j === "object") : [];
  return { kind: o.kind, tool: String(o.tool ?? ""), intent: String(o.intent ?? ""), text: String(o.text ?? ""), ...(jobs.length ? { jobs } : {}) };
}

export function liveView(live, now = Date.now()) {
  // How an activity reads under the working spark: a title, and the end of what it streams, as lines; a tool's output
  // in monospace (its last lines, without terminal colours, each carriage return keeping what came after it); and the
  // background jobs a tool waits on (jobsView), as of `now`.
  if (!live) return null;
  const doing = [live.tool, live.intent].filter(Boolean).join(" · ");
  const title = live.kind === "thinking" ? "Thinking" : live.kind === "text" ? "Writing" : live.kind === "call" ? `Preparing ${doing || "a tool call"}` : doing || "Running a tool";
  let lines;
  if (live.kind === "tool") {
    lines = live.text.replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, "").split("\n").map(l => l.split("\r").pop().replace(/\s+$/, "")).filter(Boolean).slice(-LIVE_LINES);
  } else {
    let text = live.text.replace(/\s+$/, "").replace(/\n\s*\n+/g, "\n");
    if (text.length > LIVE_CHARS) {
      const cut = text.slice(-LIVE_CHARS);
      text = `…${cut.slice(Math.max(0, cut.search(/\s/))).replace(/^\s+/, "")}`;
    }
    lines = text ? text.split("\n") : [];
  }
  return { title, lines, mono: live.kind === "tool", italic: live.kind === "thinking", ...(live.jobs ? { jobs: jobsView(live.jobs, now) } : {}) };
}

const plain = v => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "").replace(/\s+/g, " ").trim();

export function jobsView(jobs, now) {
  // The background jobs OMP waits on, as its `wait` shows them: how many still run, then the running ones (the longest running first)
  // and the settled ones, at most JOBS_SHOWN with how many more there are.
  const running = jobs.filter(j => j.status === "running").length;
  const noun = jobs.length === 1 ? "job" : "jobs";
  const heading = !running ? `${jobs.length} ${noun} settled` : running === jobs.length ? `Waiting on ${jobs.length} ${noun}` : `Waiting on ${running} of ${jobs.length} ${noun}`;
  const sorted = [...jobs].sort((a, b) => (JOB_ORDER[a.status] ?? 4) - (JOB_ORDER[b.status] ?? 4) || (b.durationMs ?? 0) - (a.durationMs ?? 0));
  return { heading, items: sorted.slice(0, JOBS_SHOWN).map(job => jobItem(job, now)), more: Math.max(0, sorted.length - JOBS_SHOWN) };
}

function jobItem(job, now) {
  // One job as OMP's tile shows it: its state, kind, title (its widget's, else its intent or command; a subagent's id), its id, the
  // figure it's at, how long it has run, and as rows its widget's first meter, bars, sparkline or grid, then its stats and texts, then
  // the stage it's at. A widget OMP is still writing, or one it gave up on, adds only its stage.
  const widget = job.widget && typeof job.widget === "object" ? job.widget : null;
  const view = widget?.state === "live" ? widget : null;
  const id = plain(job.id);
  const title = job.type === "task" ? id : plain(view?.title) || plain(job.intent) || plain(job.label) || id;
  const blocks = Array.isArray(view?.blocks) ? view.blocks.filter(b => b && typeof b === "object") : [];
  const stage = plain(widget?.stage ?? job.stage);
  const rows = [
    ...blocks.filter(b => b.kind !== "stat" && b.kind !== "text").slice(0, 1).flatMap(blockRows),
    ...blocks.filter(b => b.kind === "stat" || (b.kind === "text" && plain(b.text) !== stage)).flatMap(blockRows),
    ...(stage ? [{ kind: "text", text: stage }] : []),
  ];
  const status = plain(job.status) || "running";
  const ms = status === "running" && Number.isFinite(job.startedAtMs) ? now - job.startedAtMs : job.durationMs;
  const percent = status === "running" && Number.isFinite(job.completionPercent) ? { label: "", text: `~${job.completionPercent}%` } : null;
  return { id: id === title ? "" : id, title, type: plain(job.type), status, glance: (view && glanceOf(view)) || percent, time: Number.isFinite(ms) ? elapsed(ms) : "", rows };
}

function glanceOf(view) {
  // The figure a widget is at, as OMP puts it beside the job's title: its headline (the meter's whole count when the headline is the
  // meter's value), else its first sparkline's last value or meter's count; null without one.
  const blocks = Array.isArray(view.blocks) ? view.blocks : [];
  const head = view.headline && typeof view.headline === "object" && plain(view.headline.text) ? { label: plain(view.headline.label), text: plain(view.headline.text) } : null;
  if (head) {
    const whole = plain(blocks.find(b => b?.kind === "meter")?.text);
    return whole.startsWith(head.text) && /^\s*\/\s*\S/.test(whole.slice(head.text.length)) ? { ...head, text: whole } : head;
  }
  for (const b of blocks) {
    if (b?.kind === "spark" && b.values?.length && plain(b.last)) return { label: plain(b.label), text: plain(b.last) };
    if (b?.kind === "meter" && plain(b.text)) return { label: plain(b.label), text: plain(b.text) };
  }
  return null;
}

function blockRows(b) {
  // A widget block as rows: a meter, and each item of a bars block, as a bar filled to its fraction; a sparkline as its levels; the rest
  // as a line of text.
  const items = Array.isArray(b.items) ? b.items.filter(i => i && typeof i === "object") : [];
  const pairs = items.map(i => `${plain(i.label)} ${plain(i.text)}`.trim());
  switch (b.kind) {
    case "meter":
      return [{ kind: "meter", label: plain(b.label), value: Math.min(1, Math.max(0, Number(b.value) || 0)), text: plain(b.text), done: b.tone === "success" }];
    case "bars":
      return [...(plain(b.label) ? [{ kind: "text", text: plain(b.label) }] : []), ...items.slice(0, BARS_SHOWN).map(i => ({
        kind: "meter", label: plain(i.label), value: b.max > 0 ? Math.min(1, Math.max(0, (Number(i.value) || 0) / b.max)) : 0, text: plain(i.text), done: i.tone === "success" }))];
    case "spark": {
      const values = (Array.isArray(b.values) ? b.values : []).filter(Number.isFinite).slice(-SPARK_POINTS);
      const span = b.max - b.min;
      const levels = values.map(v => SPARK[Math.min(SPARK.length - 1, Math.floor(Math.min(1, Math.max(0, span > 0 ? (v - b.min) / span : 0)) * SPARK.length))]).join("");
      return [{ kind: "spark", label: plain(b.label), text: levels, last: plain(b.last) }];
    }
    case "grid":
      return [{ kind: "text", text: [plain(b.label), pairs.join(" · ")].filter(Boolean).join("  ") }];
    case "stat":
      return pairs.length ? [{ kind: "text", text: pairs.join(" · ") }] : [];
    case "text":
      return plain(b.text) ? [{ kind: "text", text: plain(b.text) }] : [];
    default:
      return [];
  }
}
