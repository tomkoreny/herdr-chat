const FOOTER = /enter to (select|confirm|submit)|↑\/↓|↑↓|to navigate|esc to cancel|esc (back|dismiss)/i;
const REVIEW = /ready to submit your answers\?/i;
const CHECKBOX = /^\[([ xX✓✔])\]\s*(.*)$/;
const NEXT_ROW = /^\s*(?:[❯›>▸➤]\s+)?Next$/;
const TEXT_ROW = /^(type something\.?|type your own answer|none of the above)$/i;
const CHAT_ROW = /^chat about this$/i;
const STEP_ROW = /\bsubmit\s*→?\s*$/i;
const CUT_STEP_ROW = /^\s*←\s.*[□☐■☑☒]/;
const REVIEW_TITLE = /^\s*review your answers\s*$/i;
// A harness that draws its prompts in a box (`prompt.boxed`): the box's frame, a tool call's box (which is no prompt), a key named with
// what it does, a row under the cursor, and how a choice's label starts.
const BOX_TOP = /^\s*╭─/;
const BOX_BOTTOM = /^\s*╰─+╯?$/;
const BOX_RULE = /^\s*├[─┬┴┼]+┤?$/;
const TOOL_BOX = /^\s*╭─{2,}\s/;
const KEY_HINT = /↑\/↓|(?:⏎|⎋|␣|\bEsc\b|\bEnter\b|[\uE000-\uF8FF]|[\u{F0000}-\u{FFFFD}])[:\s]\s*(?:to\s+)?(?:navigate|select|choose|confirm|cancel|close|deny|change|switch|submit|next|force-kill)\b/iu;
const CURSOR_ROW = /^(\s*)(?:[❯›>▸➤→]|[\uE000-\uF8FF]|[\u{F0000}-\u{FFFFD}])\s(\S.*)$/u;
const CHOICE = /^[\p{L}\p{N}"'`(\[]/u;
// The row under a list OMP shows a window of (a list too long for its dialog, or one that hides its descriptions): where the cursor is in
// the whole list and how long that is, "(3/20)  Type to search", or "(2/5 of 20)  Search: …" while it's filtered. It's no choice.
const LIST_COUNT = /^\s*\((\d+)\/(\d+)(?: of \d+)?\)\s+(?:Type to search|Search:)/;

export function promptText(screen) {
  // A screen's end as prompts are judged on: its lines with a picture's cells (kitty's placeholder characters, several to a cell) as one word, without the
  // padding a wide terminal puts at their end (or before a box's right border), then its last 4000 characters, so neither pushes a long prompt's top out.
  return screen.split("\n").map(l => l.replace(/(?:\u{10EEEE}\p{M}*)+/gu, "[picture]").replace(/\s+$/, "").replace(/\s{2,}([┃│])$/, " $1")).join("\n").trim().slice(-4000);
}

function screenLines(screen) {
  // The screen's lines without hc's notes, trailing space or the frame some harnesses draw around a prompt.
  return screen.replace(/\u00a0/g, " ").split("\n").filter(l => !l.startsWith("[hc]")).map(l => l.replace(/^\s*[┃│] ?/, "").replace(/\s*[┃│]?\s*$/, ""));
}

function pullPreview(screen) {
  // Takes a question's preview box off the lines it shares with the options: the screen without it, and what it showed (its text, how many lines it cut).
  const lines = screen.split("\n");
  let top = -1, bottom = -1;
  for (let y = lines.length - 1; y >= 0 && top < 0; y--) {
    if (bottom < 0 && /[└]─+[┘]\s*$/.test(lines[y])) bottom = y;
    else if (bottom >= 0 && /[┌]─+[┐]\s*$/.test(lines[y])) top = y;
  }
  if (top < 0) return { screen, preview: null };
  const text = [];
  let hidden = 0;
  for (let y = top; y <= bottom; y++) {
    const at = lines[y].search(/[┌│├└]/);
    if (at < 0) continue;
    const cell = lines[y].slice(at).trim();
    const cut = /(\d+) lines? hidden/.exec(cell);
    if (cut) hidden = Number(cut[1]);
    else if (cell[0] === "│") text.push(cell.slice(1).replace(/\s*│$/, "").replace(/^ /, ""));
    lines[y] = lines[y].slice(0, at).trimEnd();
  }
  for (let y = bottom + 1; y <= bottom + 3 && y < lines.length; y++) if (/^\s*Notes:/.test(lines[y])) lines[y] = "";
  return { screen: lines.join("\n"), preview: { text, hidden } };
}

function findFooter(lines, end) {
  // The line that closes a prompt, or -1. The review step has no footer, so its question closes it.
  for (let y = end; y >= Math.max(0, end - 6); y--) if (FOOTER.test(lines[y])) return y;
  for (let y = end; y >= Math.max(0, end - 6); y--) if (REVIEW.test(lines[y])) return lines.length;
  return -1;
}

function boxOf(screen, clipped = false) {
  // The dialog a boxed harness has open at the end of its screen: its title, its lines without the frame, in the sections its rules divide
  // them into, and the key hints at its foot ("" when it ends on none; `keyed` says whether any line names a key). Null when the screen
  // ends on no box, or on a tool call's. A box whose top the screen's end cut off is read without a title.
  const lines = screen.replace(/\u00a0/g, " ").split("\n").filter(l => !l.startsWith("[hc]")).map(l => l.replace(/\s+$/, ""));
  let bottom = lines.length - 1;
  for (let after = 0; bottom >= 0 && !BOX_BOTTOM.test(lines[bottom]); bottom--) if (lines[bottom] && ++after > 4) return null;
  if (bottom < 0) return null;
  let top = bottom - 1;
  while (top >= 0 && !BOX_TOP.test(lines[top]) && /^\s*[│├]/.test(lines[top])) top--;
  const titled = top >= 0 && BOX_TOP.test(lines[top]);
  if (titled ? TOOL_BOX.test(lines[top]) : top > 0 && !clipped) return null;
  const sections = [[]];
  for (const l of lines.slice(top + 1, bottom)) {
    if (BOX_RULE.test(l)) sections.push([]);
    else sections.at(-1).push(l.replace(/^\s*│ ?/, "").replace(/\s*│$/, ""));
  }
  const keyed = sections.some(s => s.some(l => KEY_HINT.test(l)));
  const foot = sections.at(-1);
  let last = foot.length - 1;
  while (last >= 0 && !foot[last].trim()) last--;
  const hints = last >= 0 && KEY_HINT.test(foot[last]) ? foot[last].trim() : "";
  if (hints) {
    foot.length = last;
    if (sections.length > 1 && !foot.some(l => l.trim())) sections.pop();
  }
  return { title: titled ? /^\s*╭─\s(.+?)\s─/.exec(lines[top])?.[1] ?? "" : "", sections, hints, keyed };
}

// OMP puts a side answer in the same frame as a picker. Its Esc hint belongs to the answer, not the main turn.
// A short terminal can cut the heading off: only the specific waiting line or follow-up footer identifies it then.
function sideBox(box) {
  if (!box) return false;
  if (box.title === "BTW history" || box.title.startsWith("/btw ")) return true;
  return !box.title && (/\bto follow up\b/.test(box.hints) ||
    (/\bto cancel\b/.test(box.hints) && box.sections.some(s => s.some(l => /^(?:\S+\s+)?Waiting for response…$/u.test(l.trim())))));
}

export function btwScreen(screen, tracking = false) {
  // A tall answer can lose its heading mid-stream. hc prepends unrelated scrollback above the cut,
  // so allow a partial box, but never identify one by a bare cancel hint unless already following it.
  if (!tracking && !/\/btw |BTW history|Waiting for response…|to follow up/.test(screen)) return null;
  const box = boxOf(screen, true);
  if (!sideBox(box) && !(tracking && box && !box.title && /\b(?:to cancel|(?:Cancelled|Error).*to close)\b/.test(box.hints))) return null;
  const history = box.title === "BTW history";
  const body = box.sections.flat().join("\n").trim();
  const editing = history && /(?:^|\n)\s*Follow up:/.test(body) && /\bsend\b/.test(box.hints);
  const running = !editing && /\bcancel\b/.test(box.hints);
  return { history, editing, running, question: history ? "" : box.title.slice(5).trim(),
    preview: history || running ? "" : body };
}

function parseBoxed(screen) {
  // A boxed harness's dialog as a question with its choices: the rows that end its last section, one of them under the cursor, each
  // label's row followed by its description's, indented two further (OMP's prompt to spend a saved reset, an extension's list). Null
  // for a box without key hints at its foot or without such rows (a console, a text box, a picker's table), and for the form the
  // harness logs (`Ask`), which the card draws from the log. `takesText`: whether the dialog takes what's typed (an approval, which a
  // message denies); in the others Enter picks the row under the cursor, whatever was typed. `more` and `earlier`: whether the list
  // goes on below or above the window the dialog shows of it, whose choices are numbered by their place in the whole list. Such a
  // list is told apart by its question and length, not by the choices in its window, which change as it scrolls.
  const box = boxOf(screen);
  if (!box?.hints || box.title === "Ask" || sideBox(box)) return null;
  const rows = box.sections.at(-1);
  for (let y = rows.length - 1; y >= 0; y--) {
    const cursor = CURSOR_ROW.exec(rows[y]);
    if (!cursor || !CHOICE.test(cursor[2])) continue;
    const indent = " ".repeat(cursor[1].length + 2);
    const choice = l => l.startsWith(indent) && CHOICE.test(l.slice(indent.length)) && !LIST_COUNT.test(l);
    const described = l => l.startsWith(`${indent}  `) && Boolean(l.trim());
    let from = y, to = y;
    while (from > 0 && (choice(rows[from - 1]) || described(rows[from - 1]))) from--;
    while (!choice(rows[from]) && from < y) from++;
    while (to < rows.length - 1 && (choice(rows[to + 1]) || described(rows[to + 1]))) to++;
    const options = [];
    for (let i = from; i <= to; i++) {
      if (i === y || choice(rows[i])) options.push({ n: options.length + 1, label: (i === y ? cursor[2] : rows[i]).trim(), desc: [], selected: i === y });
      else options.at(-1).desc.push(rows[i].trim());
    }
    if (options.length < 2) continue;
    const count = LIST_COUNT.exec(rows[to + 1] ?? "");
    const earlier = count ? Number(count[1]) - 1 - options.findIndex(o => o.selected) : 0;
    const later = count ? Number(count[2]) - earlier - options.length : 0;
    for (const o of options) o.n += earlier;
    const above = rows.slice(0, from).map(l => l.trim()).filter(Boolean).slice(-8);
    const question = [...above.slice(box.title ? 0 : 1), box.title || above[0] || ""];
    return { question, tabs: null, steps: [], review: null, options, multi: false, more: later > 0, earlier: earlier > 0, preview: null,
      takesText: /\btype to deny\b/i.test(box.hints), sig: JSON.stringify([question, count ? Number(count[2]) : options.map(o => o.label)]) };
  }
  return null;
}

export function promptLines(harness, screen) {
  // The lines a prompt that can't be read as choices is shown as, and compared by: its box's own, without the frame, where its harness
  // draws one (a clock ticking under the box changes nothing), else the screen's last ones.
  const box = harness?.prompt?.boxed ? boxOf(screen) : null;
  return (box ? [box.title, ...box.sections.flat(), box.hints] : screen.split("\n")).filter(l => l.trim()).slice(-12);
}

export function looksLikePrompt(screen, harness) {
  // Whether the screen ends like a prompt, even one whose choices can't be read: on a footer of key hints, or, for a harness that draws
  // its prompts in a box, on a box that names its keys (a console waiting for input, a picker a command opened).
  if (harness?.prompt?.boxed) {
    const box = boxOf(screen);
    if (sideBox(box)) return false;
    if (box?.keyed) return true;
  }
  const lines = screenLines(screen);
  let end = lines.length - 1;
  while (end >= 0 && !lines[end].trim()) end--;
  return findFooter(lines, end) >= 0;
}

export function previewKey(prompt) {
  // What a preview belongs to: this question and the option the cursor is on.
  return `${prompt.sig}\u0000${prompt.options.find(o => o.selected)?.label ?? ""}`;
}

export function fullPreview(harness, screen, shown) {
  // The whole preview from a taller reading of the screen, when it's still the same question and option; null otherwise.
  const seen = parsePrompt(harness, screen);
  return seen?.preview && !seen.preview.hidden && previewKey(seen) === previewKey(shown) ? seen.preview.text : null;
}

export function parsePrompt(harness, screen) {
  // The prompt on an agent's screen, read the way its harness draws it. A harness whose form comes from its log (OMP's ask, see
  // ask-form.js) has only its boxed dialogs read (an approval, a confirmation, a plan's review): what else it shows, shows as lines.
  const how = harness?.prompt ?? {};
  return how.form === "log" ? (how.boxed ? parseBoxed(screen) : null) : parseChoices(screen, how);
}

export function keysFor(harness, prompt, index) {
  // The keys that act on one option: its number where the harness takes one, else arrows from the selected one and Enter.
  const option = prompt.options[index];
  if (harness?.prompt?.byNumber) return option.next ? ["tab"] : [String(option.n)];
  if (option.next && option.hidden) return ["right"];
  return [...moves(prompt, index), "enter"];
}

function moves(prompt, index) {
  // The arrows from the selected option to one option.
  const from = prompt.options.findIndex(o => o.selected);
  return Array(Math.abs(index - from)).fill(index > from ? "down" : "up");
}

export function sameOption(a, b) {
  // Whether two readings of a prompt mean the same option, wherever a scrolled list puts it.
  return a.next ? Boolean(b.next) : a.input ? a.input === b.input : a.label === b.label;
}

export function typedAnswer(harness, prompt, index) {
  // The keys that put the cursor in a text row, ready for a typed answer.
  const option = prompt.options[index];
  const { byNumber, notes } = harness?.prompt ?? {};
  const to = byNumber ? [String(option.n)] : moves(prompt, index);
  if (option.input === "chat") return { before: [...to, "enter"] };
  return { before: notes ? [...to, "tab"] : to };
}

function reviewOf(lines, top, bottom) {
  // What a review page lists between two lines: its answers and any warning, or null on other pages.
  const from = lines.slice(top, bottom).findIndex(l => REVIEW_TITLE.test(l));
  if (from < 0 && !lines.slice(top, bottom + 1).some(l => REVIEW.test(l))) return null;
  const answers = [];
  let warning = "";
  for (const line of lines.slice(top, bottom)) {
    const asked = /^\s*●\s+(.+)$/.exec(line), given = /^\s*→\s+(.+)$/.exec(line), warned = /^\s*⚠\s*(.+)$/.exec(line);
    if (asked) answers.push({ question: asked[1].trim(), answer: "" });
    else if (given && answers.length) answers.at(-1).answer = given[1].trim();
    else if (warned) warning = warned[1].trim();
  }
  return { answers, warning };
}

function stepsOf(tabs) {
  // The steps in a prompt's tab row, each with whether it's answered.
  if (!tabs) return [];
  const bare = tabs.replace(/^←\s*/, "").replace(/\s*→$/, "").trim();
  return bare.split(/\s+(?=[□☐■☑☒✓✔])/).map(s => ({ label: s.replace(/^[□☐■☑☒✓✔]\s*/, ""), done: /^[■☑☒]/.test(s) }));
}

export function parseChoices(shown, { byNumber = false, columns = false } = {}) {
  const { screen, preview } = pullPreview(shown);
  const lines = screenLines(screen);
  const RULE = /^\s*[─━═]{8,}\s*$/;
  const SOFT_RULE = /^\s*[╌┄┈-]{8,}\s*$/;
  const CURSOR = /^(\s*)([❯›>▸➤])\s+(\S.*)$/;
  const NUMBERED = /^(\s*)(?:[❯›>▸➤]\s+)?(\d+)[.)]\s+(.+)$/;
  let end = lines.length - 1;
  while (end >= 0 && !lines[end].trim()) end--;
  const footer = findFooter(lines, end);
  if (footer < 0) return null;
  let y = footer - 1;
  let more = false;
  while (y >= 0 && (!lines[y].trim() || RULE.test(lines[y]) || /^\s*[↓↑]\s*$/.test(lines[y]))) { if (/↓/.test(lines[y])) more = true; y--; }
  const block = [];
  let numbered = null;
  for (; y >= 0 && footer - y < 40; y--) {
    const line = lines[y];
    const n = NUMBERED.exec(line), c = CURSOR.exec(line);
    if (numbered === null && preview && CHAT_ROW.test(line.replace(/^\s*[❯›>▸➤]?\s*/, ""))) { block.unshift({ y, line, chat: true }); continue; }
    if (numbered === null && preview && RULE.test(line)) continue;
    if (numbered !== false && NEXT_ROW.test(line)) { numbered = true; block.unshift({ y, line, next: true }); continue; }
    if (numbered !== false && n) { numbered = true; block.unshift({ y, line }); continue; }
    if (numbered === true && RULE.test(line)) continue;
    if (numbered === null && c) { numbered = false; block.unshift({ y, line }); continue; }
    if (numbered === false && block.length) {
      const col = CURSOR.exec(block.find(b => CURSOR.test(b.line))?.line ?? "")?.[1].length;
      const text = /^(\s*)(\S.*)$/.exec(line);
      if (c || (text && col != null && text[1].length === col + 2)) { block.unshift({ y, line }); continue; }
      break;
    }
    if (!line.trim() || /^\s{2,}\S/.test(line)) { block.unshift({ y, line, desc: true }); continue; }
    break;
  }
  while (block[0]?.desc) block.shift();
  const options = [];
  for (const b of block) {
    if (b.desc) {
      if (preview && options.length && /^\s{0,4}\S/.test(b.line)) options.at(-1).label += ` ${b.line.trim()}`;
      else if (options.length && b.line.trim()) options.at(-1).desc.push(b.line.trim());
      continue;
    }
    const n = NUMBERED.exec(b.line), c = CURSOR.exec(b.line);
    const selected = Boolean(c) || /^\s*[❯›>▸➤]/.test(b.line);
    if (b.next) { options.push({ n: null, label: "Next", desc: [], selected, next: true }); continue; }
    if (b.chat) { options.push({ n: null, label: b.line.replace(/^\s*[❯›>▸➤]?\s*/, "").trim(), desc: [], selected, input: "chat" }); continue; }
    const text = (n ? n[3] : c ? c[3] : b.line.trim()).trim();
    const box = CHECKBOX.exec(text);
    const [written, ...desc] = columns ? text.split(/\s{2,}/) : [box ? box[2] : text];
    const answered = /\s[✔✓]$/.test(written), label = written.replace(/\s[✔✓]$/, "");
    const input = TEXT_ROW.test(label) ? "text" : CHAT_ROW.test(label) ? "chat" : undefined;
    options.push({ n: n ? Number(n[2]) : options.length + 1, label, desc, selected, answered, ...(box ? { checked: box[1] !== " " } : {}), ...(input ? { input } : {}) });
  }
  if (options.at(-1)?.input === "chat" && options.at(-1).selected && preview) for (const o of options.slice(0, -1)) o.selected = false;
  const multi = options.some(o => o.checked !== undefined);
  if (more && !options.some(o => o.next || TEXT_ROW.test(o.label))) {
    options.push({ n: null, label: "Type something", desc: [], selected: false, input: "text", hidden: true, ...(multi ? { checked: false } : {}) });
    if (multi) options.push({ n: null, label: "Next", desc: [], selected: false, next: true, hidden: true });
  }
  const beforeNext = options[options.findIndex(o => o.next) - 1];
  if (beforeNext?.checked !== undefined && !beforeNext.hidden) {
    beforeNext.input = "text";
    beforeNext.typed = TEXT_ROW.test(beforeNext.label) ? "" : beforeNext.label;
  }
  if (byNumber && multi && !options.some(o => o.next)) options.push({ n: null, label: "Next", desc: [], selected: false, next: true });
  if (options.length < 2 || (!byNumber && options.filter(o => o.selected).length !== 1)) return null;
  const question = [];
  const asked = [];
  let tabs = null;
  for (let q = (block[0]?.y ?? footer) - 1, blanks = 0, whole = false; q >= 0 && question.length + asked.length < 16; q--) {
    const line = lines[q];
    if (RULE.test(line)) break;
    if (SOFT_RULE.test(line)) { whole = asked.length > 0; continue; }
    if (/^\s*[•●⎿⏺]/.test(line) || /^\s*[❯›]\s/.test(line)) break;
    if (!line.trim()) { whole = asked.length > 0; if (++blanks >= 2 && asked.length) break; continue; }
    blanks = 0;
    if (/^\s*Tip:/.test(line) || /^\s*[↑↓]\s*$/.test(line) || /^\s*[☐☒☑]\s+\S[^.?!]*$/.test(line)) continue;
    (whole ? question : asked).unshift(line.trim());
  }
  if (/^Question \d+\/\d+/.test(asked[0] ?? "")) tabs = asked.shift();
  question.push(asked.join(" "));
  let top = block[0].y;
  for (let q = block[0].y - 1; q >= 0 && block[0].y - q < 26; q--) {
    if ((STEP_ROW.test(lines[q]) && lines[q].trim().split(/\s{2,}/).length > 2) || CUT_STEP_ROW.test(lines[q])) { tabs = lines[q].trim(); top = q + 1; question.splice(0, question.indexOf(tabs) + 1); break; }
  }
  const review = reviewOf(lines, top, block[0].y);
  if (review) question.splice(0, question.length, "Review your answers");
  const sig = JSON.stringify([question, multi ? "multi" : options.map(o => o.input ? "" : o.label)]);
  return { question, tabs, steps: stepsOf(tabs), review, options, multi, more, preview, sig };
}
