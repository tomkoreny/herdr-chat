import { readFileSync } from "node:fs";
import { parseChoices, parsePrompt, keysFor, looksLikePrompt, promptLines, typedAnswer, previewKey, fullPreview, promptText, btwScreen } from "../mods/herdr-chat/model/prompts.js";
import claudeCode from "../mods/herdr-chat/harnesses/claude-code.js";
import codex from "../mods/herdr-chat/harnesses/codex.js";
import pi from "../mods/herdr-chat/harnesses/pi.js";
import opencode from "../mods/herdr-chat/harnesses/opencode.js";
import omp from "../mods/herdr-chat/harnesses/omp.js";

let failed = false;
const check = (name, ok) => { console.log(`${ok ? "ok" : "FAIL"}  ${name}`); if (!ok) failed = true; };

const footer = " Enter to select · ↑/↓ to navigate · n to add notes · Tab to switch questions · Esc to cancel …";
const rule = "─".repeat(95);

const cutOff = parseChoices([
  rule,
  " ←  ■ Version   □ Ships from   □ Acceptance   □ Offer scope   ✓ Submit  →",
  "",
  "",
  " What exactly should count as ships_from being Amazon?",
  "",
  "❯ 1. Exact Amazon.com (Recommended)",
  "     Only normalize + exact-match ships_from == 'Amazon.com'. Captured AOD fixtures use this",
  "     value; no fuzzy containment.",
  "  2. Accepted identity set",
  "     Accept ships_from when it is Amazon.com, Amazon Resale, or Amazon Warehouse, matching the",
  "↓",
  rule,
  "",
  footer,
].join("\n"));
check("a list cut off inside a description is still a question", cutOff?.options.length === 3 && cutOff.options[2].hidden && cutOff.options[2].input === "text");
check("its descriptions stay with their options", cutOff?.options[1].desc.length === 1 && cutOff?.options[0].desc.length === 2);
check("the first one is selected", cutOff?.options[0].selected === true && cutOff?.options[1].selected === false);
check("more choices are noted", cutOff?.more === true);
check("the question is read", cutOff?.question.at(-1) === "What exactly should count as ships_from being Amazon?");

const whole = parseChoices([
  " Pick one",
  "",
  "❯ 1. First",
  "     About the first",
  "  2. Second",
  "     About the second",
  "",
  footer,
].join("\n"));
check("a whole list ending on a description is read", whole?.options.map(o => o.label).join() === "First,Second" && whole?.more === false);

const none = parseChoices(["     some indented text", "     more of it", "", footer].join("\n"));
check("indented text alone is no question", none === null);

const screen = name => readFileSync(new URL(`fixtures/prompts/${name}.txt`, import.meta.url), "utf8").trim();
const read = (app, name) => parsePrompt(app, screen(name));
const labels = p => p?.options.map(o => o.label).join();

check("Claude: single choice past the rule", labels(read(claudeCode, "claude-single")) === "Cat,Dog,Type something.,Chat about this");
check("Claude: the question and step tabs", read(claudeCode, "claude-q1")?.question.at(-1) === "Pick a color" && /Submit/.test(read(claudeCode, "claude-q1").tabs));
const claudeMulti = read(claudeCode, "claude-q2-toggled");
check("Claude: multi-select with its Next row", claudeMulti?.multi && labels(claudeMulti) === "Cheese,Olives,Basil,Type something,Next,Chat about this");
check("Claude: what's checked", claudeMulti?.options.map(o => o.checked).join() === "false,true,false,false,,");
check("Claude: Next is reached by arrows past the options", keysFor(claudeCode, claudeMulti, 4).join() === "down,down,down,enter");
check("Claude: the review step", labels(read(claudeCode, "claude-review")) === "Submit answers,Cancel");
check("Claude: a permission prompt", labels(read(claudeCode, "claude-perm")).endsWith(",No"));
check("Claude: a permission prompt drops its tip", !read(claudeCode, "claude-perm").question.some(l => l.startsWith("Tip:")));

const claudeOne = read(claudeCode, "claude-q1");
check("Claude: steps with what's answered", claudeOne.steps.map(s => s.label).join() === "Color,Toppings,Size,Submit" && claudeOne.steps.every(s => !s.done));
check("Claude: its text rows are inputs", claudeOne.options.map(o => o.input ?? "").join() === ",,,text,chat");
check("Claude: typing goes to the row with arrows only", typedAnswer(claudeCode, claudeOne, 3).before.join() === "down,down,down");
check("Claude: chatting leaves the question first", typedAnswer(claudeCode, claudeOne, 4).before.join() === "down,down,down,down,enter");
check("Claude: a multi-select's text row stays an input", claudeMulti.options[3].input === "text" && claudeMulti.options[3].typed === "");
const typedRow = parsePrompt(claudeCode, screen("claude-q2-toggled").replace("[ ] Type something", "[✔] anchovy"));
check("Claude: typed text stays in its input row", typedRow.options[3].input === "text" && typedRow.options[3].typed === "anchovy" && typedRow.options[3].checked);
check("Claude: typing doesn't change which question this is", typedRow.sig === claudeMulti.sig);

const submit = read(claudeCode, "claude-submit-page");
check("Claude: the review keeps its steps", submit.steps.length === 4 && submit.review.warning === "You have not answered all questions");
const answered = read(claudeCode, "claude-review-answered");
check("Claude: a review with answers keeps its steps and lists them", answered.steps.length === 4 && answered.review.answers.at(-1).answer === "Small" && answered.review.answers.length === 3);
const noted = parsePrompt(claudeCode, `${screen("claude-review-answered")}\n[hc] only its screen: it is blocked; history is not scrolled in this state`);
check("Claude: hc's note under a screen doesn't hide a review", noted?.steps.length === 4 && noted.options.length === 2);
const piSubmit = read(pi, "pi-submit-page");
check("Pi: the review keeps its steps past the rule", piSubmit.steps.length === 4 && piSubmit.review.warning.startsWith("Answer remaining"));
check("Pi: the review's title stands as the question", piSubmit.question.join() === "Review your answers");
const piReview = read(pi, "pi-review");
check("Pi: the review lists the answers", piReview.review.answers.map(a => `${a.question}=${a.answer}`).join() === "Color=Green,Toppings=Olives,Size=Small");

const piCut = parsePrompt(pi, screen("pi-q2").replace(/\n[^\n]*Type something\.[^\n]*\n[^\n]*Next[^\n]*\n/, "\n↓\n"));
check("Pi: a cut-off multi-select still offers its text row and Next", piCut.more && piCut.options.at(-2).input === "text" && piCut.options.at(-2).hidden && piCut.options.at(-1).next);
check("Pi: Next past the cut-off moves on with the arrow", keysFor(pi, piCut, piCut.options.length - 1).join() === "right");
check("Pi: scrolling doesn't change which question this is", piCut.sig === read(pi, "pi-q2").sig);

const narrow = parsePrompt(pi, ["────────────", " ←  □ Color   ■ Toppings", "", " Pick a size", "", "❯ 1. Small", "  2. Large", "────────────", " Enter to select · ↑/↓ to …"].join("\n"));
check("Pi: a step row cut off by a narrow window keeps its steps", narrow.steps.map(s => s.label).join() === "Color,Toppings" && narrow.steps[1].done);

const wrapped = parsePrompt(claudeCode, [
  "─".repeat(40),
  "←  ☒ Scope  ☐ Extras  ✔ Submit  →",
  "",
  "│ Which related fixes should this effort include? Both were planned, and neither",
  "│ is needed for it to work. The other one matters too, and I found no fix for",
  "│ that in the code.",
  "",
  "❯ 1. [ ] Cleanup (Recommended)",
  "         Remove the unused fields, as the story decided. Small, but it changes the",
  "         working client and four test fakes.",
  "  2. [ ] Other fix",
  "         Normalize uploads first.",
  "  3. [ ] Type something",
  "     Next",
  "─".repeat(40),
  "  4. Chat about this",
  "",
  "Enter to select · Tab/Arrow keys to navigate · Esc to cancel",
].join("\n"));
check("Claude: a wrapped question stays one question", wrapped.question.length === 1 && wrapped.question[0].startsWith("Which related") && wrapped.question[0].endsWith("in the code."));
check("Claude: a wrapped description stays with its option", wrapped.options[0].desc.length === 2);
const perm = read(claudeCode, "claude-perm");
check("Claude: a permission prompt keeps details apart from its question", perm.question.at(-1) === "Do you want to proceed?" && perm.question.some(l => l.startsWith("touch")));

const piSingleCut = parsePrompt(pi, screen("pi-q1").replace(/\n[^\n]*Type something\.[^\n]*\n/, "\n↓\n"));
check("Pi: a cut-off single choice still offers its text row", piSingleCut.more && piSingleCut.options.at(-1).input === "text" && piSingleCut.options.at(-1).hidden && piSingleCut.options.at(-1).checked === undefined);

const piMulti = read(pi, "pi-q2-toggled");
check("Pi: multi-select with short descriptions", piMulti?.multi && labels(piMulti) === "Cheese,Olives,Basil,Type something.,Next" && piMulti.options[1].checked === true);
check("Pi: descriptions stay with their options", read(pi, "pi-q2").options[0].desc[0] === "Add cheese.");
check("Pi: step tabs", /Submit/.test(read(pi, "pi-q1").tabs ?? ""));
check("Pi: the review step", labels(read(pi, "pi-review")) === "Submit answers,Cancel");

const pv = read(claudeCode, "claude-preview");
check("preview: options parse off the lines they share with the box", labels(pv) === "Hybrid (Recommended),Pure alias,Keep native,Chat about this");
check("preview: the first is selected", pv.options[0].selected && pv.options.filter(o => o.selected).length === 1);
check("preview: the box's text and what it cut", pv.preview.text.join("|") === "connector:" && pv.preview.hidden === 19);
check("preview: the tabs and the whole question come through", pv.steps.map(s => s.label).join() === "Connector,Probe,Submit" && /^Should the `connector` route.*features\.$/.test(pv.question.at(-1)));
check("preview: no box or notes text leaks into the question or options", !JSON.stringify([pv.question, pv.options]).match(/[┌│├└✂]|Notes:|hidden/));
check("preview: Chat about this is a chat row, reached by arrows", pv.options.at(-1).input === "chat" && keysFor(claudeCode, pv, 3).join() === "down,down,down,enter");
const tall = read(claudeCode, "claude-preview-tall");
check("preview: a whole preview comes through, indented, nothing hidden", tall.preview.hidden === 0 && tall.preview.text.length === 20 && tall.preview.text[0] === "connector:" && tall.preview.text[1] === "  name: example-connector" && tall.preview.text[6] === "    retry:");
check("preview: its options parse the same", labels(tall) === labels(pv));
const pvWrapped = read(claudeCode, "claude-preview-wrapped");
check("preview: a label that wraps stays one option, and no description", pvWrapped.options[0].label === "Hybrid: /v1 calls, native lookup (Recommended)" && pvWrapped.options[0].desc.length === 0 && pvWrapped.options.length === 4);
check("preview: a lone question's header tab isn't part of the question", JSON.stringify(pvWrapped.question) === JSON.stringify(["How should the connector work?"]));
check("a description under an option still is one where there's no preview", read(claudeCode, "claude-q1").options[0].desc.length > 0);
const pv2 = read(claudeCode, "claude-preview-second");
check("preview: moving the cursor moves the selection, the question unchanged", pv2.options[1].selected && pv2.sig === pv.sig);
check("preview: an option is answered with arrows from where the cursor is", keysFor(claudeCode, pv2, 2).join() === "down,enter" && keysFor(claudeCode, pv2, 0).join() === "up,enter");
check("preview: a taller reading of the same option gives the whole text", fullPreview(claudeCode, screen("claude-preview-tall"), pv)?.length === 20);
check("preview: not for another option", fullPreview(claudeCode, screen("claude-preview-tall"), pv2) === null);
check("preview: not when it's still cut", fullPreview(claudeCode, screen("claude-preview"), pv) === null);
check("preview: not for another question", fullPreview(claudeCode, screen("claude-preview-tall"), pvWrapped) === null);
check("preview: each option has its own place", previewKey(pv) !== previewKey(pv2));
const pvc = read(claudeCode, "claude-preview-chat");
check("preview: on the chat row its mark wins over the option keeping the preview", pvc.options.at(-1).selected && pvc.options.filter(o => o.selected).length === 1);
const pvAll = parseChoices(["\u2190  \u2610 A  \u2714 Submit  \u2192", "Pick?", "\u276f 1. One          \u250c\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2510", "  2. Two          \u2502 a: 1  \u2502", "                  \u2502   b \u2502 c \u2502", "                  \u2514\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2518", "                  Notes: press n to add notes", rule, "  Chat about this", footer].join("\n"));
check("preview: nothing hidden, indentation and inner bars kept", pvAll.preview.hidden === 0 && pvAll.preview.text.join("|") === "a: 1|  b \u2502 c");
check("a question without a preview has none", read(claudeCode, "claude-q1").preview === null);
const oc = read(opencode, "opencode-q1");
check("OpenCode: a choice with no cursor mark", labels(oc) === "Red,Green,Blue,Type your own answer");
check("OpenCode: picks by number", keysFor(opencode, oc, 1).join() === "2");
const ocMulti = read(opencode, "opencode-q2-toggled");
check("OpenCode: multi-select gets a Next that tabs on", ocMulti?.multi && ocMulti.options.at(-1).next && keysFor(opencode, ocMulti, ocMulti.options.length - 1).join() === "tab");

const codexQ = read(codex, "codex-q2");
check("Codex: label and description in one row are split", labels(codexQ) === "Cheese,Olives,Basil,None of the above" && codexQ.options[0].desc[0] === "Add cheese.");
check("Codex: the step shows apart from the question", /^Question 2\/3/.test(codexQ.tabs) && codexQ.question[0].startsWith("Pick toppings"));
check("Codex: picks with arrows and Enter", keysFor(codex, read(codex, "codex-q1"), 2).join() === "down,down,enter");
check("Codex: typing goes into the notes", typedAnswer(codex, codexQ, 3).before.at(-1) === "tab" && codexQ.options[3].input === "text");
check("Codex: the step row is one step", codexQ.steps.length === 1 && /^Question 2\/3/.test(codexQ.steps[0].label));
const codexPerm = read(codex, "codex-perm");
check("Codex: a permission prompt keeps its command", codexPerm?.options.length === 3 && codexPerm.question.some(l => l.includes("touch perm-test.txt")));
check("a footer with unreadable choices still looks like a prompt", read(claudeCode, "claude-trust") === null && looksLikePrompt(screen("claude-trust")));
check("an agent's idle screen is no prompt", !looksLikePrompt("› Ask Codex to do anything\n\n  GPT · medium\n  ? for shortcuts"));

const wide = readFileSync(new URL("fixtures/prompts/omp-q3.txt", import.meta.url), "utf8");
check("OMP's ask form isn't read off its screen (it comes from the session's log), though the screen still looks like a prompt",
  parsePrompt(omp, promptText(wide)) === null && looksLikePrompt(promptText(wide)));
check("a wide terminal's padding doesn't push a long form's top past the 4000 characters judged",
  wide.trim().length > 4000 && !wide.trim().slice(-4000).includes("╭─ Ask ─") && promptText(wide).length <= 4000 && promptText(wide).includes("╭─ Ask ─"));
const pictured = readFileSync(new URL("fixtures/prompts/omp-picture.txt", import.meta.url), "utf8");
check("a picture's cells don't fill the characters judged: they read as one word a line", !/\u{10EEEE}/u.test(promptText(pictured)) && promptText(pictured).includes("[picture]"));

// OMP 19.2's dialogs, as `hc read` gave them: each in a box, with the keys it takes at its foot.
const shown = name => promptText(readFileSync(new URL(`fixtures/prompts/${name}.txt`, import.meta.url), "utf8"));
const approval = parsePrompt(omp, shown("omp19-approval"));
check("OMP: a tool approval is a question with its choices, the one under the cursor selected",
  labels(approval) === "Approve,Approve bash for this session,Deny" && approval.options.map(o => o.selected).join() === "true,false,false");
check("OMP: it asks with its title, the command above it", approval?.question.at(-1) === "Allow tool: bash" && approval.question[0] === 'Command: read -p "name? " x; echo "hi $x"');
check("OMP: a choice is reached with arrows from the cursor and Enter", keysFor(omp, approval, 2).join() === "down,down,enter");
check("OMP: an approval takes a typed message (it denies and steers)", approval?.takesText === true);
const confirm = parsePrompt(omp, shown("omp19-confirm"));
check("OMP: a confirmation is Yes and No under its title and what it says",
  labels(confirm) === "Yes,No" && confirm.options[0].selected && confirm.question.join("|") === "This exits plan mode without approving a plan.|Exit plan mode?");
check("OMP: Enter answers a confirmation, so a typed message isn't for it", confirm?.takesText === false);
const review = parsePrompt(omp, shown("omp19-plan-review"));
check("OMP: a plan's review, its top cut off by the screen's end, keeps its choices and not its model slider",
  labels(review) === "Approve and execute,Approve and compact context,Approve and keep context (~29k / 500k),Save" && review.question[0] === "Plan mode - next step" && review.takesText === false);
// OMP 19.4's prompt to spend a saved reset: an extension's list, each choice with a description under it.
const reset = parsePrompt(omp, shown("omp19-reset"));
check("OMP: a list whose choices have descriptions is a question, each description kept with its choice",
  labels(reset) === "Not now,Redeem once,Always redeem,Never redeem" && reset.options.map(o => o.selected).join() === "true,false,false,false"
  && reset.options[0].desc.join() === "Do not redeem; ask again next time." && reset.options[3].desc.join() === "Do not redeem, and set claudeResets.autoRedeemWeekly to no.");
check("OMP: it asks with its title, what it says above it, and a typed message isn't for it",
  reset?.question.at(-1) === "Spend a saved Claude rate-limit reset?" && reset.question[0].startsWith("dev@example.co.uk") && reset.question.length === 3 && reset.takesText === false);
check("OMP: a described choice is reached with arrows past the descriptions", keysFor(omp, reset, 2).join() === "down,down,enter");
const resetLower = parsePrompt(omp, shown("omp19-reset").replace("\uf054 Not now", "  Not now").replace("   Always redeem", " \uf054 Always redeem"));
check("OMP: with the cursor further down, the descriptions above it stay with their choices",
  labels(resetLower) === labels(reset) && resetLower.options[2].selected && resetLower.options[1].desc.join() === "Redeem now without changing settings."
  && keysFor(omp, resetLower, 0).join() === "up,up,enter");
// OMP 19.4's lists too long for its dialog: a window of the list, with a count under it.
const listTop = parsePrompt(omp, shown("omp19-list-top"));
check("OMP: the count under a list's window is no choice, and the list says it goes on below",
  listTop?.options.length === 15 && listTop.options.at(-1).label === "Option 15" && listTop.more === true && listTop.earlier === false);
const listEnd = parsePrompt(omp, shown("omp19-list-end"));
check("OMP: scrolled to its end, the list says it goes on above, its choices numbered by their place in the whole list",
  listEnd?.options[0].label === "Option 2" && listEnd.options[0].n === 2 && listEnd.options.at(-1).n === 16 && listEnd.options.at(-1).selected
  && listEnd.earlier === true && listEnd.more === false);
check("OMP: a choice in the window is reached with arrows from the cursor", keysFor(omp, listEnd, 0).join() === [...Array(14).fill("up"), "enter"].join());
check("OMP: scrolling a list doesn't change which question it is", listEnd.sig === listTop.sig && listEnd.sig !== reset.sig);
const listDescribed = parsePrompt(omp, shown("omp19-list-described"));
check("OMP: a list that shows only the description under its cursor keeps that one, and hides no choice",
  labels(listDescribed) === "Red,Orange,Yellow,Green,Blue,Indigo,Violet,Black,White,Grey,Brown" && listDescribed.options[8].selected
  && listDescribed.options[8].desc.join() === "The colour white, as the rainbow has it." && listDescribed.options.every((o, i) => i === 8 || !o.desc.length)
  && listDescribed.more === false && listDescribed.earlier === false);
// OMP 19.6: the side panel above the main editor, including a screen whose title was cut off.
const side = (title, body, keys) => [`╭─ ${title} ─────╮`, "│    │", ...body.map(l => `│ ${l}   │`), "│    │", `│ ${keys}   │`, "╰─────────────╯", "", "  󱊷 Running", "❯", " ⠙ 6s · GPT"].join("\n");
const pending = side("/btw Which region?", [" Waiting for response…"], "󱊷 to cancel");
const partial = pending.slice(pending.indexOf("\n"));
const sideAnswer = side("/btw Which region?", ["❯ First", "  Second"], "c to copy · f to follow up · 󱊷 to close");
const history = side("BTW history", [" History (2)   │   Details", " 17:47 Complete Which region?"], "󱊷 close · 󰌒/Ctrl+/ switch pane · f/󰌑 follow up");
check("OMP: a side question's cancel hint never asks for input, even without the title",
  [pending, partial].every(s => btwScreen(s)?.running && !looksLikePrompt(s, omp)) && btwScreen(pending).question === "Which region?");
check("OMP: an answer with a list is not a picker and its key hints aren't answer text",
  !parsePrompt(omp, sideAnswer) && !looksLikePrompt(sideAnswer, omp) && btwScreen(sideAnswer)?.preview === "❯ First\n  Second" && !btwScreen(sideAnswer).running);
const behind = "previous terminal history\n╰──────────╯\n";
const clipped = behind + sideAnswer.slice(sideAnswer.indexOf("│"));
check("OMP: a long answer that scrolls its title off the screen stays open through completion",
  btwScreen(clipped.replace("c to copy · f to follow up · 󱊷 to close", "󱊷 to cancel"), true)?.running && btwScreen(clipped)?.running === false);
check("OMP: side question history isn't a prompt, even with its own editor open",
  [history, side("BTW history", ["Topic: Which region?", "Follow up:"], "󰌑 send · 󱊷 cancel")].every(s => btwScreen(s)?.history && !looksLikePrompt(s, omp)));
check("OMP: a real confirmation or console after a side question keeps its keys",
  !btwScreen(`${pending}\n${shown("omp19-confirm")}`) && !btwScreen(shown("omp19-console")) && !btwScreen(side("Other", ["Waiting for response…"], "󱊷 to cancel")));
const console19 = shown("omp19-console");
check("OMP: a console waiting for input has no choices but is a prompt, which other agents' footers don't make it",
  parsePrompt(omp, console19) === null && looksLikePrompt(console19, omp) && !looksLikePrompt(console19));
const consoleLines = promptLines(omp, console19);
check("OMP: it shows as its box's lines, without the frame",
  consoleLines.length === 2 && consoleLines[0].includes('Console read -p "name? " x') && consoleLines[1].endsWith("force-kill · input forwarded to PTY") && !consoleLines.join("").includes("│"));
check("OMP: the clock ticking under a box doesn't make it another prompt",
  promptLines(omp, `${console19}\n ⠙ 6s · GPT`).join("\n") === promptLines(omp, `${console19}\n ⠹ 7s · GPT`).join("\n"));
const idle19 = shown("omp19-idle");
check("OMP: an idle screen that ends after a tool call's box is no prompt", parsePrompt(omp, idle19) === null && !looksLikePrompt(idle19, omp));
const picker = ["╭─ Switch Model ───────╮", "│  > search            │", "│                      │", "│ ❯ gpt-small      57  │", "│   opus-large     59  │", "│ ↑/↓ models · ⏎ use · ⎋ close │", "╰──────────────────────╯", "❯", " idle · model"].join("\n");
check("OMP: a picker a command opened looks like a prompt", looksLikePrompt(picker, omp));
check("a box means nothing for an agent that doesn't draw its prompts in one", parsePrompt(claudeCode, shown("omp19-confirm")) === null);

process.exit(failed ? 1 : 0);
