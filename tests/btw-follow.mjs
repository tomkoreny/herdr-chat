import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { followScreen, historyCommand, matchesTopic } from "../mods/herdr-chat/model/btw-follow.js";

const editor = "\n❯\n idle · model · folder";
const inline = "╭─ /btw Question ─────╮\n│ f to follow up · Esc to close │\n╰─────────────────────╯\n";
assert.equal(followScreen(editor).kind, "editor");
assert.equal(followScreen(inline + editor.replace("❯", "❯           󰘶 󰌒 to change thinking effort")).kind, "editor");
assert.equal(followScreen(inline + editor.replace("❯", "❯ for")).kind, "draft");
assert.equal(followScreen(inline.slice(inline.indexOf("│")) + editor).kind, "editor");
assert.equal(followScreen(editor.replace("❯", "❯\n  second line")).kind, "unknown");
const suggestion = "❯ A possible next prompt";
const menu = "❯ /btw\n  btw         Ask a side question, or browse this session's BTW history";
assert.equal(historyCommand(menu, suggestion), "submit");
assert.equal(historyCommand("❯ Draft/btw text\n idle · model", "❯ Draft text"), "undo");
assert.equal(historyCommand("❯ Draft/btw changed\n idle · model", "❯ Draft text"), null);
const nearEdge = "❯ " + "x".repeat(116); // Two cells left in a 120-column terminal.
assert.equal(historyCommand(`${nearEdge}/b\n  tw\n idle · model`, nearEdge), "undo");
assert.equal(historyCommand(`${nearEdge}/b\n  tz\n idle · model`, nearEdge), null);
const wordBreak = "❯ " + "x".repeat(108) + " and";
assert.equal(historyCommand(`${wordBreak}\n  yes/btw\n idle · model`, `${wordBreak} yes`), "undo");
assert.equal(historyCommand(`${wordBreak}\n  new/btw\n idle · model`, `${wordBreak} yes`), null);
assert.equal(historyCommand("❯ /btw\n unrelated prompt", suggestion), null);
for (const name of ["omp19-approval", "omp19-confirm", "omp19-console", "omp-q2"]) {
  const screen = readFileSync(new URL(`fixtures/prompts/${name}.txt`, import.meta.url), "utf8");
  assert.equal(followScreen(screen).kind, "unknown", name);
}

const sheet = (...rows) => ["╭─ BTW history ────────────╮", ...rows.map(r => `│ ${r.padEnd(24)} │`), "╰──────────────────────────╯"].join("\n");
const narrow = sheet("❯ Details", "Question", "Answer", "Topic: Earlier", "Follow up:", "⏎ send · Esc cancel");
assert.equal(followScreen(narrow).kind, "composer");
assert.equal(followScreen(narrow).title, "Earlier");
assert.equal(followScreen(narrow.replace("Follow up:", "Follow up: draft")).kind, "draft");
const wrapped = sheet("❯ Details", "Topic: Earlier", "Follow up: typed", "⏎ send ·", "Esc cancel");
assert.equal(followScreen(wrapped).kind, "draft");
assert.equal(followScreen(wrapped.replace("send", "starting…")).kind, "unknown");
assert.equal(followScreen(narrow + editor).kind, "unknown");
const history = sheet("  History (24) │ ❯ Details", "Topic: Earlier", "Follow up:", "Esc close · Tab switch", "pane · f/⏎ follow up");
assert.equal(followScreen(history).kind, "history");
assert.equal(followScreen(history).count, 24);
assert.equal(followScreen(history.replace("BTW history", "Ask")).kind, "unknown");
assert.ok(matchesTopic("Explain why this…", "Explain why\nthis is so"));
assert.ok(!matchesTopic("Explain why this", "Explain why this is so"));
assert.ok(!matchesTopic("…", "Explain why this is so"));
assert.ok(!matchesTopic("Earlier", "Later"));
console.log("PASS BTW editor, dialog, history and follow-up screen guards");
