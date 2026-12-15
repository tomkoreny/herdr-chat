import { div } from "gpui-kit";
import { v_flex, h_flex, Input, InputState, TextView } from "gpui-base";
import { chatKey, sessionOf, switchTo } from "../common.js";
import { target, readScreen, pressKeys } from "../terminal.js";
import { btwScreen } from "../model/prompts.js";
import { followBtw } from "../btw-follow.js";
import { designPx } from "../measure.js";
import { COLUMN, clock, icon, keyButton } from "../ui/primitives.js";
import { readBtw } from "./session-reader.js";

const STATUS = { running: "Answering…", cancelled: "Cancelled", interrupted: "Interrupted", error: "Failed" };

export class BtwPanel {
  constructor(host) {
    // OMP's inline answer leaves Reply usable. Only its full-screen history owns the keyboard.
    this.host = host;
    this.drafts = new Map();
    this.input = InputState.new({ placeholder: "Follow up on this question…" });
    this.input.on("submit", (_e, cx) => this.submit(cx));
    this.input.on("change", (_e, cx) => cx.notify());
  }

  get visible() { return Boolean(this.view); }
  get modal() { return this.view?.native?.history; }
  get tracking() { return Boolean(this.view?.native && !this.modal); }

  pollEvery(t) {
    // Neither streaming nor completing a side answer changes the main turn's status or log.
    if (!t || !this.view?.native || this.acting) return 0;
    return this.view.native.running ? (t.remote ? 900 : 400) : 1500;
  }

  clear() {
    const key = this.view?.draft;
    if (key) {
      this.drafts.delete(key);
      if (this.input.value()) this.drafts.set(key, this.input.value());
      if (this.drafts.size > 24) this.drafts.delete(this.drafts.keys().next().value);
    }
    this.view = null;
  }

  change(cx) {
    if (this.host.list.following) this.host.list.follow();
    cx.notify();
  }

  history(cx, t) {
    this.open(cx, t, this.view?.native, true);
  }

  open(cx, t, native, list, id = "") {
    this.clear();
    this.view = { native, list, id, folded: false };
    this.load(cx, t);
    this.change(cx);
  }

  load(cx, t) {
    // Read only on opening, selecting a topic or changing state, not for every screenful of streamed text.
    const v = this.view;
    const request = v.loading = {};
    cx.spawn(async cx => {
      try {
        const data = await readBtw(t, v.id);
        if (v !== this.view || request !== v.loading) return;
        const topic = v.id ? data.topics.find(x => x.id === v.id) : data.topics[0];
        if (v.list) { v.topics = data.topics; return; }
        if (!topic || !data.turns.length) {
          if (!v.native?.running) v.error = "This topic isn’t in the current session’s history.";
          return;
        }
        v.id = topic.id;
        v.data = { ...data, id: v.id };
        const key = `${chatKey(t)}:${data.path}:${v.id}`;
        if (key !== v.draft) this.input.set_value(this.drafts.get(key) ?? "");
        v.draft = key;
        v.error = "";
      } catch (e) {
        if (request === v.loading) v.error = String(e?.message ?? e);
      } finally {
        if (request === v.loading) { v.loading = null; cx.notify(); }
      }
    });
  }

  observe(cx, t, side) {
    // Only the active terminal's panel, never a line in the transcript. A topic opened from the GUI's history
    // stays selected while the underlying terminal still shows a different inline answer.
    if (this.acting) return;
    const v = this.view, before = v?.native;
    if (!side) {
      if (before) { this.clear(); this.change(cx); }
      return;
    }
    if (!before || side.history !== before.history || (side.question && side.question !== before.question) || (side.running && !before.running && !side.history)) {
      this.open(cx, t, side, side.history);
      return;
    }
    v.native = side;
    if (before.running !== side.running || (!v.loading && v.data?.turns.at(-1)?.status === "running" && !side.running)) this.load(cx, t);
    if (before.preview !== side.preview || before.running !== side.running || before.editing !== side.editing) cx.notify();
  }

  act(cx, work, dismiss = false) {
    const t = target(), v = this.view;
    // The main composer may still be waiting for hc send to acknowledge this very /btw.
    const locked = this.host.sending;
    if (!t || chatKey(t) !== this.host.key || this.acting || (locked && !dismiss) || !v) return;
    const current = () => v === this.view && chatKey(target()) === chatKey(t);
    this.acting = this.host.sending = true;
    v.error = ""; cx.notify();
    cx.spawn(async cx => {
      try { await work(cx, t, current); }
      catch (e) { if (current()) v.error = String(e?.message ?? e); }
      finally { this.acting = false; if (!locked) this.host.sending = false; this.change(cx); }
    });
  }

  dismiss(cx) {
    const v = this.view, shown = v.native;
    if (!shown) { this.clear(); this.change(cx); return; }
    this.act(cx, async (cx, t, current) => {
      // Esc without the panel could stop the main task or reject a real approval. Never send it blind.
      const now = btwScreen(await readScreen(t, 0) ?? "", this.tracking);
      if (!current()) return;
      if (!now || now.history !== shown.history || now.running !== shown.running || now.question !== shown.question || now.editing ||
          (!now.history && target()?.status === "blocked")) throw new Error("The terminal changed. Check it before closing this answer.");
      const r = await pressKeys(t, ["esc"]);
      if (r.code !== 0) throw new Error(r.stderr || "Couldn't reach OMP.");
      if (!current()) return;
      if (!shown.running) this.clear();
    }, true);
  }

  submit(cx) {
    const v = this.view, text = this.input.value().trim();
    if (!v?.data || !text || v.native?.running || v.native?.editing) return;
    this.act(cx, async (cx, t, current) => {
      try {
        await followBtw(t, v.data, text, cx, current);
        if (!current()) return;
        if (this.input.value().trim() === text) this.input.set_value("");
        this.drafts.delete(v.draft);
        v.earlier = false;
        this.load(cx, t);
      } finally {
        // A failed send can also leave the terminal inside history. Don't let a main reply land there.
        const screen = await readScreen(t, 0);
        if (current() && screen != null) v.native = btwScreen(screen);
      }
    });
  }

  render(t, active) {
    const v = this.view;
    if (!v || !active) return null;
    const turns = v.data?.turns, last = turns?.at(-1), running = v.native?.running, editing = v.native?.editing;
    const title = v.list ? "History" : v.earlier ? "Conversation" : last?.question || v.native?.question || "Side question";
    // The painted terminal preview has already wrapped the text and drawn any tables. Use the saved markdown instead.
    const answer = v.list || running ? "" : last ? last.answer : !v.id && !v.loading ? v.native?.preview : "";
    const room = Math.max(100, Math.min(330, this.host.height - 390));
    const action = (id, label, fn) => keyButton(t, `btw-${id}`, label, (_e, cx) => { if (!this.acting) fn(cx); });
    const head = h_flex().w_full().gap(6).items_center()
      .child(h_flex().id("btw-title").flex_1().min_w(0).gap(7).items_center().cursor_pointer()
        .on_click((_e, cx) => { v.folded = !v.folded; this.change(cx); })
        .child(icon(v.folded ? "chevron-right" : "chevron-down", 14, t.dim))
        .child(div().flex_none().font_semibold().text_color(t.accent).child("/btw"))
        .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).tooltip(title).child(title))
        .when(Boolean(running), el => el.child(div().flex_none().text_color(t.muted).child("Answering…"))))
      .when(!v.folded && !v.list && !running && !editing, el => el.child(action("history", "History", cx => this.history(cx, active))))
      .when(!v.folded && Boolean(answer) && !running, el => el.child(action("copy", v.copied ? "Copied" : "Copy", cx => {
        cx.write_to_clipboard(answer); v.copied = true; cx.notify();
        cx.timer.after(1500, cx => { v.copied = false; cx.notify(); });
      })))
      .child(editing ? action("terminal", "Open terminal", () => switchTo("terminal", sessionOf(active))) :
        action("close", running ? "Cancel" : "Close", cx => this.dismiss(cx)));
    const shell = v_flex().w_full().max_w(COLUMN).flex_none().gap(8).px(12).py(9).rounded(12).border_1().border_color(t.border).bg(t.surface).text_size(13).child(head);
    if (v.folded) return shell;
    if (v.list) {
      if (v.topics?.length) shell.child(v_flex().id("btw-topics").w_full().h(Math.min(room, 34 * v.topics.length)).overflow_y_scrollbar()
        .children(v.topics.map(o => h_flex().id(`btw-${o.id}`).flex_none().w_full().h(34).px(8).gap(10).items_center().rounded(6).cursor_pointer().hover(s => s.bg(t.hover))
          .on_click((_e, cx) => { if (!this.acting) this.open(cx, active, v.native, false, o.id); })
          .child(div().flex_none().text_size(11.5).text_color(t.dim).child(clock(o.createdAt)))
          .child(div().flex_1().min_w(0).truncate().tooltip(o.question).child(o.title))
          .child(div().text_size(11.5).text_color(t.muted).child(STATUS[o.status] || (o.count > 1 ? `${o.count} turns` : "")))
          .child(icon("chevron-right", 13, t.dim)))));
      else if (!v.error) shell.child(div().text_color(t.muted).child(v.loading ? "Reading history…" : "No side questions yet. Ask one with /btw <question>."));
    } else {
      const content = v_flex().w_full().flex_none().gap(8).pr(8).text_size(14)
        .on_size_change((size, cx) => { const h = Math.ceil(designPx(size.height, this.host.zoom)); if (v.tall !== h) { v.tall = h; cx.notify(); } });
      if (turns?.length > 1) {
        content.child(h_flex().child(action("previous", v.earlier ? "Hide earlier turns" : `Earlier turns (${turns.length - 1})`, cx => { v.earlier = !v.earlier; cx.notify(); })));
        if (v.earlier) for (const [i, turn] of turns.entries()) {
          content.child(div().w_full().flex_none().font_semibold().child(turn.question));
          if (turn !== last) content.child(TextView.markdown(`btw-${v.id}-${i}`, turn.answer || turn.error || STATUS[turn.status] || "No answer text.").selectable(true));
        }
      }
      if (answer) content.child(TextView.markdown(`btw-${v.id}-${turns?.length ?? 0}`, answer).selectable(true));
      if (!running && last && (last.status !== "complete" || !answer)) content.child(div().text_color(t.muted).child(last.error || STATUS[last.status] || "No answer text."));
      if (answer || (!running && last)) shell.child(div().id(`btw-answer-${v.id}`).w_full().h(Math.min(room, v.tall || 48)).overflow_y_scrollbar().child(content));
      if (v.data && !running && !editing && last?.status !== "running") shell.child(h_flex().w_full().gap(8).items_center()
        .child(Input.new(this.input).flex_1().min_w(0).h(32).px(10).rounded(8).border_1().border_color(t.border).bg(t.background).text_size(13))
        .child(action("send", this.acting ? "Sending…" : "Follow up", cx => this.submit(cx))));
    }
    if (editing) shell.child(div().text_color(t.muted).child("Finish the open follow-up in the terminal."));
    if (v.error) shell.child(div().text_color(t.blocked).child(v.error));
    return shell;
  }
}
