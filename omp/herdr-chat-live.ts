// herdr-chat's live view of an OMP session: what the agent is thinking, writing or running right now.
//
// OMP logs a message only once it is complete, so the chat can't show a thought, a reply or a
// tool's output while it streams. This extension keeps the latest of them in a small file beside
// the session's log, <session>/__live.json (the folder OMP keeps the session's own files in),
// rewritten at most four times a second while the agent works and set idle when its turn ends:
//
//   {"v": 1, "at": <ms>, "kind": "thinking" | "text" | "call" | "tool" | "idle",
//    "tool": "<tool name>", "intent": "<its intent>", "text": "<the last 2000 characters>",
//    "jobs": [<the background jobs a tool's update reports, see jobsOf>]}
//
// The jobs are those `wait` reports while it waits on them, each with the widget OMP keeps of its
// output (a title, a headline, meters, stats), so the chat can show them as OMP's terminal does.
// It also tells herdr-core when the session's logs grow, so a chat on another machine, which can't
// watch them, reads them then instead of asking every few seconds: their size as a label on OMP's
// own terminal, `herdr-chat.log=<the log's bytes>.<its subagents' logs' bytes>`, looked at twice a
// second and set when it changed (herdr-core hands a label on to every client at once). Only in a
// herdr-core terminal (HC_TERMINAL_ID), and only for a session of its own, not a subagent's.
//
// In a herdr-core terminal it also offers the agent a tool, `show`: a card of plain HTML (a title,
// text, lists, tables, sections that open, buttons that send a message) for the chat, which draws
// it from the call in the session's log (readers/omp.py, model/card.js). The call itself does
// nothing; OMP's own terminal shows the card as plain text.
//
// Install it in ~/.omp/agent/extensions/. OMP loads extensions when it starts.
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const EVERY = 250;
const KEEP = 2000;
const MARK_EVERY = 500;
const MARK = "herdr-chat.log";
const JOBS_KEPT = 9;
const JOB_TEXT = 200;

type Fields = Record<string, unknown>;
type Live = { kind: "thinking" | "text" | "call" | "tool" | "idle"; tool?: string; intent?: string; text?: string; jobs?: Fields[] };

function isFields(value: unknown): value is Fields {
  return typeof value === "object" && value !== null;
}

function tail(value: unknown): string {
  // The end of a streamed text, as much as the chat may show.
  const text = typeof value === "string" ? value : "";
  return text.length > KEEP ? text.slice(-KEEP) : text;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };

export function cardText(html: unknown, width: number): string[] {
  // A card's HTML as rows of plain text no wider than `width`, for OMP's own terminal: a line per block, a table's cells side by side, a
  // section under its name, a button in brackets. None of the card's control characters is left in them: OMP lets a row style itself with
  // escape sequences, and this text is the agent's.
  const text = (typeof html === "string" ? html : "")
    .replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<button\b[^>]*>([\s\S]*?)<\/button\s*>/gi, "\n[ $1 ]\n")
    .replace(/<\/t[dh]\s*>\s*<t[dh]\b[^>]*>/gi, " │ ")
    .replace(/<summary\b[^>]*>/gi, "\n▸ ")
    .replace(/<li\b[^>]*>/gi, "\n• ")
    .replace(/<\/?(?:br|p|div|h[1-6]|tr|table|ul|ol|pre|details|summary|section|fieldset|legend)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, "")
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_whole, name: string) => ENTITIES[name])
    .replace(/[^\P{Cc}\s]/gu, "");
  const rows: string[] = [];
  for (const line of text.split("\n")) {
    let row = "";
    for (const word of line.split(/\s+/).filter(Boolean)) {
      if (row && row.length + 1 + word.length > width) { rows.push(row); row = word; }
      else row = row ? `${row} ${word}` : word;
    }
    if (row) rows.push(row);
  }
  return rows;
}

export function jobsOf(value: unknown): Fields[] | undefined {
  // The background jobs a tool's update reports (`wait`'s, while it waits on them) as the chat draws them: each one's id, kind, state,
  // name, times and the widget OMP keeps of its output. Left out: what's meant for the model (a finished job's output), a sparkline's
  // tooltips, and all but the first line of a name (a bash job's is its command). Undefined when the update reports none.
  if (!Array.isArray(value)) return undefined;
  const text = (v: unknown) => (typeof v === "string" ? v.split("\n", 1)[0].slice(0, JOB_TEXT) : undefined);
  const number = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  return value.filter(isFields).slice(0, JOBS_KEPT).map(job => {
    const widget = isFields(job.widget) ? job.widget : undefined;
    return {
      id: text(job.id), type: text(job.type), status: text(job.status), label: text(job.label), intent: text(job.intent),
      durationMs: number(job.durationMs), startedAtMs: number(job.startedAtMs), stage: text(job.stage),
      completionPercent: number(job.completionPercent),
      widget: widget && {
        title: text(widget.title), state: text(widget.state), stage: text(widget.stage),
        headline: isFields(widget.headline) ? widget.headline : undefined,
        blocks: Array.isArray(widget.blocks) ? widget.blocks.filter(isFields).map(({ tips: _tips, ...block }) => block) : [],
      },
    };
  });
}

function offerShow(pi: ExtensionAPI) {
  // The `show` tool. Its call is all there is to it: the chat reads the HTML from the session's log, and here the card is drawn as text.
  pi.registerTool({
    name: "show",
    label: "Show",
    description: [
      "Puts a card in the person's chat: a result worth laying out, such as a summary, a comparison or next steps. Not for questions (use ask).",
      "`html` is plain semantic HTML. A heading first is the card's title; p, ul, ol, table and pre follow, with code, strong and em in text.",
      "<details><summary>Name</summary>…</details> is a section the person opens and closes (`open` starts it open).",
      "<button>Text</button> sends exactly Text as the person's next message, so write it as that message: plain words, 200 characters at most.",
      "No script, style, images or form controls.",
      "It returns at once: go on with your reply.",
    ].join(" "),
    parameters: pi.zod.object({ html: pi.zod.string().describe("The card, as plain semantic HTML") }),
    loadMode: "essential",
    approval: "read",
    execute: async () => ({ content: [{ type: "text", text: "Shown." }] }),
    renderCall: args => ({ render: (width: number) => cardText(args?.html, width) }),
    renderResult: () => undefined,
  });
}

export default function herdrChatLive(pi: ExtensionAPI) {
  // One copy per session (OMP binds the factory again for each subagent), so this state is the session's own.
  if (process.env.HC_TERMINAL_ID) offerShow(pi);
  let file = "";
  let live: Live = { kind: "idle" };
  let pending = false;
  let closed = false;
  const running = new Map<string, Live>();
  // The session's log, what herdr-core was last told of its size, and the watch on it (see mark).
  let log = "";
  let marked = "";
  let marking = false;
  let watch: NodeJS.Timeout | undefined;
  let hc = "hc";
  const terminal = process.env.HC_TERMINAL_ID ?? "";

  const unwatch = () => {
    clearInterval(watch);
    watch = undefined;
  };

  const sizes = () => {
    // The log's size and its subagents' logs' together: OMP keeps theirs in the folder named after the session's log.
    let own = 0, theirs = 0;
    try { own = fs.statSync(log).size; } catch {}
    const dir = log.slice(0, -".jsonl".length);
    try {
      for (const name of fs.readdirSync(dir)) if (name.endsWith(".jsonl") && !name.startsWith("__")) theirs += fs.statSync(path.join(dir, name)).size;
    } catch {}
    return `${own}.${theirs}`;
  };

  const mark = () => {
    // Tells herdr-core the logs' size when it changed: `hc label` on this terminal, one call at a time. A core that is gone isn't
    // started for it (any hc command would).
    const socket = process.env.HC_TERMINAL_SOCKET;
    if (!log || closed || marking || (socket && !fs.existsSync(socket))) return;
    const now = sizes();
    if (now === marked) return;
    marking = true;
    const child = spawn(hc, ["label", terminal, `${MARK}=${now}`], { stdio: "ignore" });
    child.on("error", () => {
      // No `hc` on OMP's PATH: its usual place is tried, and without one there the chat is left to ask as before.
      marking = false;
      const home = process.env.HOME;
      if (hc === "hc" && home) hc = path.join(home, ".local", "bin", "hc");
      else unwatch();
    });
    child.on("exit", code => {
      marking = false;
      if (code === 0) marked = now;
    });
  };

  const write = () => {
    if (!file || closed) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ v: 1, at: Date.now(), ...live }), { mode: 0o600 });
      fs.renameSync(tmp, file);
    } catch {}
  };

  const show = (next: Live, now = false) => {
    // The latest activity, written within EVERY ms (at once when `now`).
    live = next;
    if (now) write();
    else if (!pending) {
      pending = true;
      setTimeout(() => { pending = false; write(); }, EVERY).unref?.();
    }
  };

  const follow = (ctx: unknown) => {
    // The session `ctx` belongs to: its live file, beside its log in the folder named after it, and the watch on its logs' size, for a
    // session of its own (a subagent's log lies in its parent's folder) in a herdr-core terminal.
    const manager = isFields(ctx) ? ctx.sessionManager : undefined;
    const found = isFields(manager) && typeof manager.getSessionFile === "function" ? manager.getSessionFile() : undefined;
    log = typeof found === "string" && found.endsWith(".jsonl") ? found : "";
    file = log ? path.join(log.slice(0, -".jsonl".length), "__live.json") : "";
    if (!terminal || !log || closed || fs.existsSync(`${path.dirname(log)}.jsonl`)) unwatch();
    else if (!watch) {
      watch = setInterval(mark, MARK_EVERY);
      watch.unref?.();
    }
  };

  pi.on("session_start", (_event, ctx) => follow(ctx));
  pi.on("session_switch", (_event, ctx) => { follow(ctx); running.clear(); show({ kind: "idle" }, true); });

  pi.on("message_update", (event, ctx) => {
    const message: unknown = event.message;
    if (!isFields(message) || message.role !== "assistant" || !Array.isArray(message.content)) return;
    if (!file) follow(ctx);
    const block: unknown = message.content.at(-1);
    if (!isFields(block)) return;
    if (block.type === "thinking") show({ kind: "thinking", text: tail(block.thinking) });
    else if (block.type === "text") show({ kind: "text", text: tail(block.text) });
    else if (block.type === "toolCall") {
      const args = isFields(block.arguments) ? block.arguments : {};
      show({ kind: "call", tool: String(block.name ?? ""), intent: typeof args.i === "string" ? args.i : "" });
    }
  });

  pi.on("message_end", (event) => {
    const message: unknown = event.message;
    if (isFields(message) && message.role === "assistant") show([...running.values()].at(-1) ?? { kind: "idle" }, true);
  });

  pi.on("tool_execution_start", (event, ctx) => {
    if (!file) follow(ctx);
    const entry: Live = { kind: "tool", tool: String(event.toolName ?? ""), intent: String(event.intent ?? ""), text: "" };
    running.set(String(event.toolCallId ?? ""), entry);
    show(entry);
  });

  pi.on("tool_execution_update", (event) => {
    const id = String(event.toolCallId ?? "");
    const entry = running.get(id);
    if (!entry) return;
    const result: unknown = event.partialResult;
    const content = isFields(result) && Array.isArray(result.content) ? result.content : [];
    entry.text = tail(content.map(c => (isFields(c) && c.type === "text" && typeof c.text === "string" ? c.text : "")).join("\n"));
    const jobs = isFields(result) && isFields(result.details) ? jobsOf(result.details.jobs) : undefined;
    if (jobs) entry.jobs = jobs;
    running.delete(id);
    running.set(id, entry);
    show(entry);
  });

  pi.on("tool_execution_end", (event) => {
    running.delete(String(event.toolCallId ?? ""));
    show([...running.values()].at(-1) ?? { kind: "idle" });
  });

  pi.on("agent_end", () => { running.clear(); show({ kind: "idle" }, true); });

  pi.on("session_shutdown", () => {
    closed = true;
    unwatch();
    try { if (file) fs.rmSync(file, { force: true }); } catch {}
    // The mark goes with the session: left on the terminal, it would say of a later program's logs that they never change.
    try { if (marked) spawnSync(hc, ["label", terminal, `${MARK}=`], { stdio: "ignore", timeout: 2000 }); } catch {}
  });
}
