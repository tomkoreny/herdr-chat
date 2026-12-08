// A `show` call's card, read from its HTML with the tree and the blocks an ask form is read with (ask-html.js). OMP's extension offers the
// tool (omp/herdr-chat-live.ts) and the reader hands on each call's HTML. A card is its title, what stands under it, sections the person
// opens and closes, and buttons that send a message. The chat draws it as a run of rows, since a row of its list takes one click.
import { tree, all, textOf, closest, formOf, plain } from "./ask-html.js";

const DETAILS = new Set(["details"]), BUTTON = new Set(["button"]);
const SHOWN = new Set(["text", "list", "pre", "table"]);
const ROWS = new WeakMap();

// A button's text is typed into the agent's terminal as the person's own message, and the card is the agent's writing. So a button sends
// exactly the words it shows, and only words: a text that starts with anything but a letter or a digit could be one of the agent's own
// commands (OMP runs a line that starts with ! in the shell, unasked), and control or invisible characters could press keys or hide
// what is sent. A text longer than BUTTON_CHARS is no button either.
const BUTTON_CHARS = 200;
const WORDS = /^[\p{L}\p{N}]/u, UNSEEN = /[\p{Cc}\p{Cf}]/u;

function without(node, left, up = null) {
  // A copy of the tree under `node` without the elements `left` picks, each copy knowing its own parent.
  const copy = { ...node, up, kids: [] };
  for (const kid of node.kids) {
    if (typeof kid === "string") copy.kids.push(kid);
    else if (!left(kid)) copy.kids.push(without(kid, left, copy));
  }
  return copy;
}

function blocksOf(root) {
  // What a card shows of the content under `root`: its text, lists, preformatted text and tables, a fieldset's legend as a heading.
  return formOf(root).sections.flatMap(s => [...(s.title.length ? [{ kind: "text", spans: s.title, heading: true }] : []), ...s.blocks.filter(b => SHOWN.has(b.kind))]);
}

function oneLine(node) { return textOf(node).replace(/\s+/g, " ").trim(); }

export function parseCard(html) {
  // A card's HTML as { title, blocks, sections, buttons }: its first heading when it starts with one, the blocks outside its sections, each
  // outermost <details> with content as a section ({ title, open, blocks }: its <summary>, whether it starts open, what it holds) and what
  // each <button> that isn't disabled says, wherever it stands, when that may be sent (see WORDS): a button's `value` is never sent.
  const document = tree(String(html ?? ""));
  const sections = all(document, DETAILS).filter(d => !closest(d.up, "details")).map(d => {
    const summary = d.kids.find(k => typeof k !== "string" && k.tag === "summary");
    return { title: (summary && oneLine(summary)) || "Details", open: "open" in d.attrs, blocks: blocksOf(without(d, k => k === summary)) };
  }).filter(s => s.blocks.length);
  const blocks = blocksOf(without(document, k => k.tag === "details"));
  const title = blocks[0]?.heading ? plain(blocks.shift().spans) : "";
  const buttons = all(document, BUTTON).filter(b => !("disabled" in b.attrs)).map(oneLine)
    .filter(text => text.length <= BUTTON_CHARS && WORDS.test(text) && !UNSEEN.test(text));
  return { title, blocks, sections, buttons };
}

export function cardRows(m) {
  // The rows a card entry (the reader's: its call's `id`, its HTML as `text`) is drawn as, the same ones each time: its head (the title and
  // what stands under it), a row per section (opened, its body follows: sectionBody), a row per button, and its foot; none for a call
  // that shows nothing. Each names its `card` and has a `text` of its own, which its key is made of.
  let rows = ROWS.get(m);
  if (!rows) {
    const card = parseCard(m.text);
    const part = (name, n, more) => ({ kind: "card", part: name, card: m.id, text: `${name}${n}\n${m.id}\n${m.text}`, ...more });
    rows = !card.title && !card.blocks.length && !card.sections.length && !card.buttons.length ? [] : [
      part("head", 0, { title: card.title, blocks: card.blocks }),
      ...card.sections.map((s, n) => part("section", n, { title: s.title, opens: s.open, blocks: s.blocks })),
      ...card.buttons.map((label, n) => part("button", n, { label })),
      part("foot", 0, {}),
    ];
    ROWS.set(m, rows);
  }
  return rows;
}

export function sectionOpen(row, open) {
  // Whether a section's row shows its body: as its <details> said, until the person clicks it (`open`: the session's toggles, by row key).
  return Boolean(open[row.key]) !== row.opens;
}

export function sectionBody(row) {
  // An opened section's body, as a row of its own under the section's.
  return { kind: "card", part: "body", card: row.card, blocks: row.blocks, key: `${row.key}/body` };
}
