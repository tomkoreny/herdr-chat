import { stage } from "./stage.mjs";
import { jobsOf } from "../omp/herdr-chat-live.ts";

const { livePath, parseLive, liveView, LIVE_LINES, LIVE_CHARS, JOBS_SHOWN } = await stage().load("model/live.js");
let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}`}`);
  if (!ok) failed++;
};

check("the live file sits in the folder named after the session's log, with the log's own separators",
  [livePath("/h/.omp/agent/sessions/-w/2026_s1.jsonl", "__live.json"), livePath("C:\\Users\\u\\s1.jsonl", "__live.json")],
  ["/h/.omp/agent/sessions/-w/2026_s1/__live.json", "C:\\Users\\u\\s1\\__live.json"]);
check("no log, or a harness without a live file, has none", [livePath("", "__live.json"), livePath("/a/s.jsonl", undefined)], ["", ""]);

check("an activity is read with its tool, intent and text", parseLive('{"v":1,"at":1,"kind":"tool","tool":"bash","intent":"Running tests","text":"ok\\n"}'),
  { kind: "tool", tool: "bash", intent: "Running tests", text: "ok\n" });
check("no file, a broken one, or an agent between turns is no activity", [parseLive(null), parseLive("{\"kind\":"), parseLive('{"kind":"idle"}')], [null, null, null]);

const thought = liveView(parseLive(JSON.stringify({ kind: "thinking", text: "First check 17.\n\n\nThen 51 = 3 × 17.  \n" })));
check("a thought reads as Thinking, its lines without the blank ones between paragraphs", thought, { title: "Thinking", lines: ["First check 17.", "Then 51 = 3 × 17."], mono: false, italic: true });
const long = liveView({ kind: "text", tool: "", intent: "", text: "word ".repeat(400) + "end" });
check("a long reply keeps its end, cut at a word and marked as cut", [long.lines.length, long.lines[0].startsWith("…word"), long.lines[0].endsWith(" end"), long.lines[0].length <= LIVE_CHARS + 1],
  [1, true, true, true]);
const output = Array.from({ length: 12 }, (_, i) => `\x1b[32mline ${i}\x1b[0m`).join("\n") + "\nprogress 10%\rprogress 90%\n";
check("a tool's output keeps its last lines, in monospace, without colours, and what follows a carriage return",
  liveView({ kind: "tool", tool: "bash", intent: "Running tests", text: output }),
  { title: "bash · Running tests", lines: [...Array.from({ length: LIVE_LINES - 1 }, (_, i) => `line ${12 - LIVE_LINES + 1 + i}`), "progress 90%"], mono: true, italic: false });
check("a tool call still being written names the tool and its intent", liveView({ kind: "call", tool: "edit", intent: "Fixing the reader", text: "" }).title, "Preparing edit · Fixing the reader");
check("no activity, no view", liveView(null), null);

// A job as OMP 19.4's `wait` reports it while it waits (snapshotJobs), with the widget OMP wrote for a real Lyricarr run: its spec was
// a meter "Tracks reached" of field track over total and a headline "Track reached" of track, and the terminal showed
// "Lyricarr · audio processing sh-1   Track reached 2/71  19m38s" over "Tracks reached ██░░ 2/71".
const started = 1_796_930_000_000;
const lyricarr = {
  id: "sh-1", type: "bash", status: "running", durationMs: 1_178_000, startedAtMs: started,
  label: "export KUBECONFIG=$PWD/kubeconfig; for i in $(seq 1 120); do\n  kubectl -n media get job lyricarr-first\ndone",
  resultText: "what the model is told when it ends",
  widget: {
    title: "Lyricarr · audio processing", headline: { text: "2", label: "Track reached" },
    blocks: [{ kind: "meter", label: "Tracks reached", value: 2 / 71, text: "2/71" }], state: "live", updatedAt: started + 600_000,
  },
};
const written = jobsOf([lyricarr]);
check("the extension keeps a job's first line of its command, and none of what's meant for the model",
  [written[0].label, "resultText" in written[0], written[0].widget.blocks.length], ["export KUBECONFIG=$PWD/kubeconfig; for i in $(seq 1 120); do", false, 1]);
const read = parseLive(JSON.stringify({ v: 1, kind: "tool", tool: "wait", intent: "Waiting for Lyricarr Job to finish", text: "", jobs: written }));
check("a wait reads as OMP's terminal shows it: the job's widget title, id, the headline with the meter's whole count, its running time, and the meter",
  liveView(read, started + 1_178_000).jobs, {
    heading: "Waiting on 1 job",
    items: [{ id: "sh-1", title: "Lyricarr · audio processing", type: "bash", status: "running", glance: { label: "Track reached", text: "2/71" }, time: "19m",
      rows: [{ kind: "meter", label: "Tracks reached", value: 2 / 71, text: "2/71", done: false }] }],
    more: 0,
  });
check("a sparkline's tooltips stay out of the live file", jobsOf([{ id: "j", widget: { state: "live", blocks: [{ kind: "spark", values: [1], tips: ["12:00 · 1"] }] } }])[0].widget.blocks, [{ kind: "spark", values: [1] }]);

const authoring = { id: "sh-2", type: "bash", status: "running", durationMs: 5_000, startedAtMs: started, label: "make test", intent: "Running the tests",
  widget: { title: "make test", blocks: [{ kind: "stat", items: [{ label: "lines", text: "12" }] }], stage: "PASS parser", state: "authoring" } };
check("a job whose widget OMP is still writing goes by its intent and shows only its stage",
  liveView(parseLive(JSON.stringify({ kind: "tool", tool: "wait", jobs: jobsOf([authoring]) })), started + 40_000).jobs.items[0],
  { id: "sh-2", title: "Running the tests", type: "bash", status: "running", glance: null, time: "40s", rows: [{ kind: "text", text: "PASS parser" }] });

const many = [
  { id: "sh-3", type: "bash", status: "completed", durationMs: 9_000, label: "ls" },
  { id: "researcher", type: "task", status: "running", durationMs: 60_000, startedAtMs: started, completionPercent: 40, label: "Find the cause" },
  ...Array.from({ length: JOBS_SHOWN }, (_, i) => ({ id: `sh-${10 + i}`, type: "bash", status: "running", durationMs: i * 1_000, startedAtMs: started, label: `job ${i}` })),
];
const listed = liveView(parseLive(JSON.stringify({ kind: "tool", tool: "wait", jobs: jobsOf(many) })), started + 60_000).jobs;
check("several jobs: how many of them still run, the longest running first, a subagent by its id with how far it got, and how many more there are",
  [listed.heading, listed.items.map(j => j.title), listed.items[0].glance, listed.more],
  [`Waiting on ${JOBS_SHOWN + 1} of ${JOBS_SHOWN + 2} jobs`, ["researcher", "job 3", "job 2", "job 1"], { label: "", text: "~40%" }, 2]);
check("a tool update without jobs adds none", "jobs" in parseLive(JSON.stringify({ kind: "tool", tool: "wait", jobs: [] })), false);

process.exit(failed ? 1 : 0);
