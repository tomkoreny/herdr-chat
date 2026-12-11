import { div } from "gpui-kit";
import { h_flex, Input, InputState } from "gpui-base";
import { icon } from "./ui/primitives.js";

// One hit per displayed message or code block. Copy rows repeat whole answers;
// tool steps can contain the very same text as the replies that quote them.
export function matches(rows, query) {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const hits = [];
  for (const m of rows) {
    if (m.kind !== "message" && m.kind !== "code" && m.kind !== "diagram") continue;
    const at = m.text.toLowerCase().indexOf(needle);
    if (at >= 0) hits.push({ key: m.key, excerpt: (at > 28 ? "…" : "") + m.text.slice(Math.max(0, at - 28), at + needle.length + 60).replace(/\s+/g, " ") });
  }
  return hits;
}

export const prompt = m => m?.kind === "message" && m.role === "user";

export class Navigation {
  constructor(cx, jump, focusReply) {
    this.jump = jump;
    this.focusReply = focusReply;
    this.input = InputState.new({ placeholder: "Find in conversation…" });
    this.input.on("change", (_e, cx) => { if (this.searching) this.find(cx); });
    this.input.on("submit", (e, cx) => this.move(e.shift ? -1 : 1, cx));
    if (!globalThis.herdrChatFindKeys) globalThis.herdrChatFindKeys = cx.bind_keys([
      { keystroke: "escape", action: "herdr_chat::CloseFind", context: "HerdrChatFind > Input" },
    ]);
    this.reset();
  }

  reset() {
    this.rows = []; this.hits = []; this.selected = null; this.searching = false;
  }

  update(rows) {
    if (rows === this.rows) return;
    this.rows = rows;
    if (this.searching) {
      this.hits = matches(rows, this.input.value());
      this.selected = this.hits.find(h => h.key === this.selected)?.key ?? this.hits[0]?.key;
    } else if (this.selected && !rows.some(r => r.key === this.selected)) this.selected = null;
  }

  open(cx) {
    if (!this.searching) {
      this.input.set_value("");
      this.searching = true; this.selected = null; this.hits = [];
    }
    this.input.focus(); cx.notify();
  }

  close(cx) {
    this.searching = false; this.selected = null; this.hits = [];
    this.focusReply(); cx.notify();
  }

  find(cx) {
    this.hits = matches(this.rows, this.input.value());
    this.selected = this.hits[0]?.key;
    if (this.selected) this.jump(this.selected);
    cx.notify();
  }

  move(delta, cx, start = 0) {
    if (this.searching) this.input.focus();
    else this.focusReply();
    const items = this.searching ? this.hits : this.rows;
    if (!items.length) return;
    let i = items.findIndex(r => r.key === this.selected);
    if (this.searching) i = (i + delta + items.length) % items.length;
    else {
      if (i < 0) i = start;
      do { i += delta; } while (items[i] && !prompt(items[i]));
      if (!items[i]) return;
    }
    this.selected = items[i].key;
    this.jump(this.selected); cx.notify();
  }

  buttons(t, act) {
    const button = (cmd, glyph, tip) => div().id(`nav-${cmd}`).size(26).rounded(5).flex_none().flex().items_center().justify_center()
      .cursor_pointer().tooltip(tip).hover(s => s.bg(t.hover))
      .on_click((_e, cx) => act(cmd, cx)).child(icon(glyph, 14, t.muted));
    const controls = [];
    if (this.searching) {
      const i = this.hits.findIndex(h => h.key === this.selected);
      controls.push(div().id("find-input").key_context("HerdrChatFind").flex_1().min_w(0).rounded(6).px(8).py(4).bg(t.surface)
        .border_1().border_color(t.accent).on_action("herdr_chat::CloseFind", (_e, cx) => this.close(cx))
        .child(Input.new(this.input).w_full().text_size(14)),
        div().flex_none().px(5).text_size(12).text_color(t.muted).child(`${i + 1} of ${this.hits.length}`));
    } else controls.push(button("find", "search", "Find in conversation"));
    controls.push(button("previous", "chevron-up", this.searching ? "Previous match" : "Previous prompt (Alt+Up)"),
      button("next", "chevron-down", this.searching ? "Next match" : "Next prompt (Alt+Down)"));
    if (this.selected && this.rows.some(m => m.key === this.selected && prompt(m))) {
      controls.push(div().id("edit-prompt").flex_none().px(6).py(4).text_size(12).text_color(t.accent).cursor_pointer()
        .tooltip("Edit a copy in the reply box").on_click((_e, cx) => act("edit", cx)).child("Edit as new"));
    }
    if (this.searching) controls.push(button("close", "close", "Close search (Esc)"));
    return h_flex().when(this.searching, el => el.flex_1().min_w(0)).items_center().gap(2).children(controls);
  }

  excerpt(t) {
    const hit = this.hits.find(h => h.key === this.selected);
    return hit ? div().w_full().px(16).pb(5).text_size(12).text_color(t.muted).truncate().child(hit.excerpt) : null;
  }
}
