import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { stage } from "./stage.mjs";

const staged = stage();
// Use the local Python helper, just as the app does, in the test's own Herdr home.
const mod = join(staged.home, "mods", "herdr-chat");
mkdirSync(mod, { recursive: true });
copyFileSync(join(staged.dir, "mod", "prepare-svg.py"), join(mod, "prepare-svg.py"));
writeFileSync(join(staged.dir, "node_modules", "herdr", "index.js"), `import { execFile } from "child_process";
export const appHome = () => ${JSON.stringify(staged.home)};
export const exec = (cmd, args) => new Promise(done => execFile(cmd, args, (e, stdout, stderr) => done({ code: e?.code ?? 0, stdout, stderr })));`);
const { diagramFor, renderQueuedDiagrams, hasQueuedDiagrams, bake } = await staged.load("diagrams.js");
const { splitCode } = await staged.load("model/transcript.js");
let failed = 0;
const check = (ok, what, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${what}${ok ? "" : "  " + detail}`); if (!ok) failed++; };
const theme = { background: "#101215", foreground: "#dededb", muted: "#9a9fa2", surface: "#16191d", raised: "#1c2025", border: "#2a2f35", accent: "#e0a030" };

const mermaid = (text, t = theme) => diagramFor({ kind: "diagram", lang: "mermaid", text }, t);
const parts = splitCode("Here it is:\n```mermaid\nflowchart LR\n  A --> B\n```\nAnd that's all.");
check(JSON.stringify(parts?.map(p => p.kind)) === '["text","diagram","text"]' && parts[1].lang === "mermaid" && parts[1].text === "flowchart LR\n  A --> B", "reply splits around its mermaid block", JSON.stringify(parts));

const flow = mermaid("flowchart LR\n  A[Chat box] --> B{Mirror?}\n  B -->|yes| C[Agent box]");
check(flow.state === "queued" && hasQueuedDiagrams(), "a new diagram is queued, not drawn while rendering");
check(await renderQueuedDiagrams() === 1, "the queued diagram draws");
check(flow.state === "ready" && flow.width > 0 && flow.height > 0, "it has a size", JSON.stringify(flow));
const file = join(staged.home, flow.rel ?? "");
const svg = existsSync(file) ? readFileSync(file, "utf8") : "";
check(svg.startsWith("<svg") && !svg.includes("var("), "its SVG is written with no CSS variables left", svg.slice(0, 80));
check(svg.includes(theme.foreground) && svg.includes(theme.muted) && svg.includes(theme.surface), "the theme's colors are in it");
check(/font-family:Geist, 'Noto Sans'/.test(svg) && !/font-family:Geist[;"]/.test(svg), "labels name a list of fonts, not Geist alone (it isn't a system font)", (svg.match(/font-family:[^;"]*/) ?? [""])[0]);

const raw = '<svg style="--_bg:var(--pele-bg,#fff);--_c:var(--pele-accent,#5b7bd5)"><rect fill="var(--_bg)" style="rx:4px"/><path stroke="var(--_c)"/></svg>';
check(bake(raw, { bg: "#000000" }) === '<svg style=""><rect fill="#000000" rx="4"/><path stroke="#5b7bd5"/></svg>', "bake: theme color, Pele's default for an unset one, radius as attribute", bake(raw, { bg: "#000000" }));

const pie = mermaid('pie title Agents\n  "Claude" : 3\n  "Codex" : 2');
await renderQueuedDiagrams();
const pieSvg = pie.state === "ready" ? readFileSync(join(staged.home, pie.rel), "utf8") : "";
check(pie.state === "ready" && !pieSvg.includes("var(") && pieSvg.includes("#4c78a8"), "series colors (pie) are written in too, from Pele's palette", pieSvg.match(/var\([^)]*\)/)?.[0] ?? pie.state);

const many = ["flowchart LR\n  X1 --> Y1", "flowchart LR\n  X2 --> Y2", "pie\n  \"a\" : 1\n  \"b\" : 2", "flowchart LR\n  X3 --> Y3"].map(src => mermaid(src));
const drawn = await renderQueuedDiagrams();
check(drawn === 4 && many.every(d => d.state === "ready") && !hasQueuedDiagrams(), "several queued diagrams draw in one batch (one layout change, not one each)", `drew ${drawn}`);

const bad = mermaid("flowchart LR\n  A -->");
await renderQueuedDiagrams();
check(bad.state === "failed" && bad.error, "a diagram Pele can't parse fails with its reason (its source shows instead)", JSON.stringify(bad));

check(mermaid(flow.source, { ...theme, foreground: "#000000" }).key !== flow.key, "another theme draws its own copy");

const source = `<svg viewBox="0 0 720 380" xmlns="http://www.w3.org/2000/svg">
<defs><marker id="arrow"><path d="M0 0 L6 3 L0 6Z" fill="var(--accent)"/></marker></defs>
<path d="M145 117 H648" marker-end="url(#arrow)" stroke="var(--c2)"/>
<text x="90" y="187" fill="currentColor">Přizpůsobení &amp; var(--fg)</text></svg>`;
const mixed = splitCode("```js\nlet x;\n```\n```svg\n" + source + "\n```\nThen:\n```mermaid\nflowchart LR\n A --> B\n```");
check(mixed.map(p => p.kind).join() === "code,diagram,text,diagram" && mixed[1].lang === "svg" && mixed[1].text === source,
  "SVG beside ordinary code and Mermaid keeps the original XML for copying");
check(splitCode("````md\n```svg\n" + source + "\n```\n````")[0].text === "```svg\n" + source + "\n```", "a fenced example stays code");
check(splitCode("```svg\n" + source) === null, "a still-streaming fence is not rendered");
const t = { ...theme, ansi2: "#40a02b" };
const loop = diagramFor(mixed[1], t);
const scaled = diagramFor({ kind: "diagram", lang: "svg", text: `<svg width="200px" viewBox="-20,0,400,60"><circle r="10"/></svg>` }, t);
await renderQueuedDiagrams();
const drawnSvg = loop.rel ? readFileSync(join(staged.home, loop.rel), "utf8") : "";
check(loop.width === 720 && loop.height === 380 && drawnSvg.includes('marker-end="url(#arrow)"'), "viewBox and local marker survive", loop.error);
check(drawnSvg.includes(t.accent) && drawnSvg.includes(t.ansi2) && drawnSvg.includes(t.foreground) && drawnSvg.includes("Přizpůsobení &amp; var(--fg)"),
  "theme colours apply to paint, not the label");
check(scaled.width === 200 && scaled.height === 30 && readFileSync(join(staged.home, scaled.rel), "utf8").includes('xmlns="http://www.w3.org/2000/svg"'),
  "width scales a nonzero-origin viewBox proportionally, even without xmlns", scaled.error);

const refused = [
  '<script/>', '<foreignObject/>', '<rect onclick="go()"/>', '<image href="file:///private"/>',
  '<use href="&#104;ttps://example.org/a.svg#x"/>', '<style>path { fill: url(https://example.org) }</style>',
  '<g>', '<animate attributeName="x"/>',
].map(body => `<svg width="20" height="20">${body}</svg>`);
refused.push('<svg viewBox="0 0 0 20"/>', '<svg width="100000" height="100000"/>', '<!DOCTYPE svg><svg width="5" height="5"/>');
const failures = refused.map(text => diagramFor({ kind: "diagram", lang: "svg", text }, t));
while (hasQueuedDiagrams()) await renderQueuedDiagrams();
check(failures.every(d => d.state === "failed" && !d.rel), "malformed, oversized, active and external content stays code");

staged.cleanup();
if (failed) process.exit(1);
