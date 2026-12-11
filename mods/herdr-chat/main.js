import { View, div, image } from "gpui-kit";
import { set_theme, v_flex, h_flex } from "gpui-base";
import { panes, focused, props, hc, theme, shared, checking, layout, window as appWindow } from "herdr";
import * as app from "herdr";
import { switchTo, showView, preferredView, sessionOf, chatKey } from "./common.js";
import { target, inputBox, interruptAgent, tellSeen } from "./terminal.js";
import { SeenTurns, chatOnScreen } from "./model/seen.js";
import { keyRows, splitCode, splitPictures, withCopyRows, stepRows, stepText, withoutRetracted, viewedPictures } from "./model/transcript.js";
import { hash } from "./model/hash.js";
import { Said } from "./model/said.js";
import { dimmedHighlight } from "./model/highlight.js";
import { pictureFor, picturesChanged, previewFile, SENT_DIR } from "./images.js";
import { PictureViewer } from "./picture-viewer.js";
import { Navigation, prompt } from "./navigation.js";
import { row } from "./ui/rows.js";
import { hud } from "./ui/hud.js";
import { COLUMN, programIcon, paneButtons, statusBadge, viewToggle, clock } from "./ui/primitives.js";
import { todoView, agentsView } from "./model/hud.js";
import { liveView } from "./model/live.js";
import { liveTail, liveJobs } from "./ui/live.js";
import { diagramFor, renderQueuedDiagrams, hasQueuedDiagrams, splitDiagrams } from "./diagrams.js";
import { canMirror } from "./harnesses/index.js";
import { isHeader, terminalHeader } from "./header.js";
import { designPx, zoomProbe } from "./measure.js";
import { ChatList } from "./components/chat-list.js";
import { QuestionCard } from "./components/question-card.js";
import { Composer } from "./components/composer.js";
import { SessionReader } from "./components/session-reader.js";

function inputHighlight(cx) {
  // Sets the component theme's accent and selection to a dimmed accent (model/highlight.js says when, and to what). set_theme restarts
  // every mod copy, so only when there is something to set.
  const th = cx.theme(), colors = dimmedHighlight(theme(), th);
  if (colors) set_theme({ appearance: th.appearance, tokens: { colors, spacing: th.spacing, radius: th.radius } });
}

const SPARK = ["·", "✢", "✶", "✻", "✽", "✻", "✶", "✢"];
const SHORTCUTS = {
  find: ["ctrl-f", "cmd-f"], previous: ["alt-up"], next: ["alt-down"],
  copy: ["ctrl-shift-c", "cmd-shift-c"],
};

export default class HerdrChat extends View {
  init(_props, cx) {
    try { this.initInner(cx); }
    catch (e) { this.initError = String(e?.stack ?? e); }
  }

  initInner(cx) {
    // Commands from the palette and from keys (mod.json's `palette`, keys.json's `herdr-chat:<command>`) reach the copy that is shown.
    if (!checking() && typeof app.nextCommand === "function") cx.spawn(async cx => {
      try { for (;;) this.command(await app.nextCommand(), cx); } catch {}
    });
    if (isHeader(props())) { this.asHeader = true; this.hovered = false; return; }
    this.list = new ChatList();
    this.reader = new SessionReader(this);
    this.card = new QuestionCard(this);
    this.composer = new Composer(this, cx);
    this.viewer = new PictureViewer(() => this.composer.focus());
    this.nav = new Navigation(cx, key => this.list.jump(this.nav.rows.findIndex(m => m.key === key)), () => this.composer.focus());
    if (!globalThis.herdrChatShortcuts) globalThis.herdrChatShortcuts = cx.bind_keys(
      Object.entries(SHORTCUTS).flatMap(([name, keys]) => keys.map(keystroke =>
        ({ keystroke, action: `herdr_chat::${name}`, context: "HerdrChat" }))));
    this.width = 900; this.height = 800; this.zoom = 1; this.rootPx = 0; this.rootHeightPx = 0; this.hudFolded = false;
    this.visit = shared("herdr-chat.visit");
    this.seen = new SeenTurns();
    this.said = new Said();
    // `herdr-app check` (the Nix build runs it) loads the mod for real: no reads, timers or theme changes then.
    if (checking()) return;
    this.refresh(cx);
    cx.timer.every(1500, cx => { if (this.watched()) inputHighlight(cx); });
    cx.timer.every(100, cx => {
      // Nothing is read, typed or drawn for a window nobody sees: what changed meanwhile is caught up with when it's back.
      if (!this.watched()) { this.composer.dictation.cancel(cx); return; }
      this.reader.catchUp(cx);
      this.applyView();
      const t = target();
      if (chatKey(t) !== this.key || this.reader.needsFirstRead) this.refresh(cx);
      if (shared("herdr-chat.mode") !== "chat") this.composer.dictation.cancel(cx);
      this.composer.mirrorOnSwitch(cx);
      this.reader.noticeAgents(cx);
      this.composer.previewsFor(t, this.reader.session.messages, cx);
      this.composer.menu.warm(t, this.reader.session.path, cx);
      this.card.notice(cx, t, this.reader.session.status);
      if (t) this.card.showPreview(cx, t);
      this.noticeVisit();
      this.noticeSeen(t);
      const said = this.said.shown(this.key);
      if (said !== this.saidShown) { this.saidShown = said; cx.notify(); }
      const cue = this.reader.readCue();
      if (cue !== this.shownCue) { this.shownCue = cue; cx.notify(); }
      if (picturesChanged() !== this.picturesSeen) { this.picturesSeen = picturesChanged(); cx.notify(); }
      // The running times of the jobs an agent waits on move with the clock, not only when OMP reports news of them.
      const jobTimes = this.reader.session.live?.jobs ? liveView(this.reader.session.live).jobs.items.map(j => j.time).join() : "";
      if (jobTimes !== this.jobTimes) { this.jobTimes = jobTimes; cx.notify(); }
      if (shared("herdr-chat.mode") !== "chat") return;
      if (hasQueuedDiagrams() && !this.drawingDiagram) {
        this.drawingDiagram = true;
        cx.spawn(async cx => { try { if (await renderQueuedDiagrams()) cx.notify(); } finally { this.drawingDiagram = false; } });
      }
      this.list.tick(cx);
    });
  }

  get key() { return this.reader?.key ?? ""; }
  // The reader's word on the conversation (opening, waiting, slow to answer). What's set here is said to the person about what they
  // did, and stays for a while whatever is read meanwhile (model/said.js).
  get note() { return this.reader?.session.note ?? ""; }
  set note(text) {
    this.said?.say(this.key, text);
    if (text && this.list?.following) this.list.follow();
  }

  watched() {
    // Whether the app's window is on screen, as Herdr says (0.1.18 and newer; before that it's taken to be).
    return appWindow()?.visible !== false;
  }

  command(name, cx) {
    // "chat" and "terminal" show that view of the agent in front; "reply" puts the keyboard in the reply box, "quote" what was last
    // copied at its top, as a quote; "stop" stops the agent.
    const t = target(), own = name === "reply" || name === "quote";
    if (name === "chat" || name === "terminal" || (own && this.asHeader)) { if (t) switchTo(name === "terminal" ? "terminal" : "chat", sessionOf(t)); }
    else if (this.asHeader) return;
    else if (name === "reply") this.composer.focus();
    else if (name === "quote") this.composer.quoteCopied(cx);
    else if (name === "stop") this.stop(cx);
    else this.navigate(name, cx);
    cx.notify();
  }

  copy(m, cx) {
    if (!m) { this.note = "No completed answer to copy yet."; cx.notify(); return; }
    cx.write_to_clipboard(m.text);
    this.copied = m.key; cx.notify();
    cx.timer.after(1500, cx => { if (this.copied === m.key) { this.copied = null; cx.notify(); } });
  }

  navigate(name, cx) {
    const t = target();
    if (!t || chatKey(t) !== this.key || this.viewer.current) return;
    if (name === "find") this.nav.open(cx);
    else if (name === "close") this.nav.close(cx);
    else if (name === "previous" || name === "next") this.nav.move(name === "previous" ? -1 : 1, cx, this.list.firstVisible());
    else if (name === "copy") this.copy(this.nav.rows.findLast(m => m.kind === "copy"), cx);
    else if (name === "edit") {
      const m = this.nav.rows.find(r => r.key === this.nav.selected && prompt(r)) ?? this.nav.rows.findLast(prompt);
      if (m) { this.nav.close(cx); this.composer.reuse(m, t, cx); }
    }
  }

  openImages(m, t, cx) {
    if (m.kind === "picture") {
      const picture = pictureFor(m.src, t.cwd, t.machine, m.owner);
      if (picture.state === "ready") this.viewer.open({ rel: picture.rel, label: m.alt || m.src.split(/[\\/]/).pop(),
        src: m.src, owner: m.owner, cwd: t.cwd, machine: t.machine }, cx);
    } else if (prompt(m) && m.images?.length) {
      const images = [];
      for (const src of m.images) {
        const name = previewFile(this.composer.sent, src, t.machine);
        if (name) images.push({ rel: `${SENT_DIR}/${name}`, label: src.split(/[\\/]/).pop(), src, machine: t.machine });
      }
      if (images.length) this.viewer.open(images, cx);
    }
  }

  refresh(cx) {
    // Switches to the selected agent's session and reads it, and its screen for a question.
    const t = target();
    const key = chatKey(t);
    if (key !== this.key) { this.switchSession(t, key, cx); cx.notify(); }
    const switched = this.reader.needsFirstRead;
    this.reader.needsFirstRead = false;
    if (!t) return;
    if (switched) { this.reader.read(cx); this.card.read(cx, t); }
  }

  switchSession(t, key, cx) {
    const from = this.key;
    this.composer.dictation.cancel(cx);
    this.viewer.close();
    this.nav.reset();
    this.reader.switchTo(t, key);
    this.composer.swapDraft(key, from);
    this.list.reset(key);
    this.card.clear();
  }

  applyView() {
    const f = focused(), t = target();
    const focus = `${f?.space ?? ""}:${f?.tab ?? ""}:${t ? sessionOf(t) : "-"}`;
    if (focus === this.viewFocus) return;
    this.viewFocus = focus;
    showView(t ? preferredView(sessionOf(t)) : "terminal");
  }

  noticeVisit() {
    // Only resume following in conversations that were at the bottom.
    const visit = shared("herdr-chat.visit");
    if (visit === this.visit) return;
    this.visit = visit;
    this.list.revisit();
  }

  noticeSeen(t) {
    // While the chat shows an agent in the active window, tells the core a person saw its turn, as the app does for a terminal on screen: a "done" agent
    // becomes "idle" in the chat too, where its terminal is hidden and the app counts nobody as looking.
    const turn = this.seen.turnToTell(t && appWindow().active && chatOnScreen(layout()) ? t : null);
    if (turn == null) return;
    tellSeen(t, turn).then(r => { if (r.code !== 0) this.seen.failed(); }, () => this.seen.failed());
  }


  stop(cx) {
    // Stops the working agent (its own stop key, through hc interrupt).
    const t = target();
    if (!t || t.status !== "working" || this.stopping) return;
    this.stopping = true; cx.notify();
    cx.spawn(async cx => {
      try {
        const r = await interruptAgent(t);
        if (r.outcome === "failed") throw new Error(r.error || `Couldn't stop ${t.label}.`);
        await cx.sleep(600);
        if (canMirror(t.harness)) {
          const box = (await inputBox("read", t)).box;
          const last = [...this.reader.session.messages].reverse().find(m => m.kind === "message");
          if (box && last?.role === "user" && box.trim() === last.text.trim()) this.retracted = { key: this.key, text: last.text };
          if (this.composer.blank()) this.composer.pullDraft(t, sessionOf(t), cx);
        }
      } catch (e) { this.note = String(e?.message ?? e); }
      finally { this.stopping = false; cx.notify(); }
    });
  }



  fresh(active) {
    // Whether the agent's conversation hasn't started: no log yet, rather than loading or failing.
    return Boolean(active) && !this.reader.session.path && !this.reader.readError && /hasn't written|Waiting for this/.test(this.note || "");
  }

  welcome(t, active) {
    // The empty chat for a conversation that hasn't started: the agent's logo and an invitation to write.
    const logo = programIcon(active.program, 44, t.foreground) ?? image("frame/welcome/herdr.png").size(44).rounded(10).flex_none();
    return v_flex().flex_1().min_h(0).items_center().justify_center().gap(12).px(24)
      .child(logo)
      .child(div().text_center().text_size(17).font_semibold().text_color(t.foreground).child("What would you like to build today?"))
      .child(div().max_w(420).text_center().text_size(13).text_color(t.muted).child(`Send a message to start this conversation with ${active.label}.`));
  }

  header(t, active) {
    const glyph = programIcon(active?.program, 15, t.muted), badge = statusBadge(t, active?.status);
    const pane = active?.pane, zoomed = Boolean(pane && panes().find(p => p.pane === pane)?.zoomed);
    return h_flex().id("chat-header").h(42).px(14).gap(9).items_center().flex_none()
      .on_hover((hovered, cx) => { if (this.headerHovered !== hovered) { this.headerHovered = hovered; cx.notify(); } })
      .when(!this.nav.searching, el => el
        .when(Boolean(glyph), el => el.child(glyph))
        .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(t.muted).child(active?.title || active?.label || ""))
        .when(Boolean(this.headerHovered && pane), el => el.children(paneButtons(t, pane, zoomed, "chat")))
        .when(Boolean(badge), el => el.child(badge)))
      .when(Boolean(active), el => el.child(this.nav.buttons(t, (name, cx) => this.navigate(name, cx))))
      .when(!this.nav.searching, el => el.child(viewToggle(t, "chat", "view", () => {}, () => switchTo("terminal", active ? sessionOf(active) : ""))));
  }

  status(t, active) {
    const card = this.card.render(t, active);
    if (card) return card;
    const cue = this.reader.readCue();
    if (cue === "silent") {
      const who = active?.machine ? `${active.machine} isn't answering` : "Couldn't read new messages";
      return h_flex().w_full().max_w(COLUMN).h(26).gap(8).items_center()
        .child(div().size(8).mx(3).rounded(4).flex_none().bg(t.blocked ?? t.muted))
        .child(div().flex_1().min_w(0).truncate().text_size(13.5).text_color(t.muted)
          .child(this.reader.session.readAt ? `${who} · messages as of ${clock(this.reader.session.readAt)}` : who))
        .child(div().id("read-retry").px(10).h(24).flex().items_center().rounded(12).cursor_pointer()
          .border_1().border_color(t.border).text_size(12.5).text_color(t.foreground).hover(s => s.bg(t.hover))
          .on_click((_e, cx) => this.reader.retry(cx)).child("Retry"));
    }
    if (active?.status === "working") {
      const live = liveView(this.reader.session.live);
      const said = live ? `${live.title}…` : active.activity ? `${active.activity}…`.replace(/……$/, "…") : "Working…";
      const spark = h_flex().w_full().max_w(COLUMN).h(26).gap(8).items_center()
        .child(div().w(14).text_size(15).text_color(t.accent).frames(SPARK, 120).child(SPARK[0]))
        .child(div().flex_1().min_w(0).truncate().text_size(13.5).text_color(t.muted)
          .loop("opacity", { from: 0.55, to: 1, period: 1600 })
          .child(said + (cue === "checking" ? " · checking for new messages" : "")));
      const below = live?.jobs ? liveJobs(t, live.jobs) : live?.lines.length ? liveTail(t, live) : null;
      return below ? v_flex().w_full().max_w(COLUMN).gap(4).child(spark).child(below) : spark;
    }
    if (cue === "checking") return h_flex().w_full().max_w(COLUMN).h(26).gap(8).items_center()
      .child(div().size(8).mx(3).rounded(4).flex_none().bg(t.accent).loop("opacity", { from: 0.25, to: 1, period: 900 }))
      .child(div().flex_1().min_w(0).truncate().text_size(13.5).text_color(t.muted)
        .loop("opacity", { from: 0.55, to: 1, period: 1600 }).child("Checking for new messages…"));
    return null;
  }

  placeholder(t) {
    // Grey stand-ins for a conversation being read for the first time, in the shape of one.
    const line = (w, op) => div().h(12).w(w).rounded(6).bg(t.raised).opacity(op);
    return v_flex().flex_1().min_h(0).justify_end().items_center().px(24).pb(8)
      .loop("opacity", { from: 0.45, to: 1, period: 1400 })
      .child(v_flex().w_full().max_w(COLUMN).gap(22)
        .child(h_flex().w_full().justify_end().child(div().h(44).w(260).rounded(18).bg(t.raised)))
        .child(v_flex().w_full().gap(10).child(line(520, 1)).child(line(460, 1)).child(line(300, 1)))
        .child(h_flex().w_full().justify_end().child(div().h(44).w(180).rounded(18).bg(t.raised)))
        .child(v_flex().w_full().gap(10).child(line(480, 1)).child(line(380, 1))));
  }


  render(cx) {
    if (this.initError) return div().p(20).text_color(theme().blocked).child(`herdr-chat init error: ${this.initError}`);
    try { return this.renderInner(cx); }
    catch (e) { return div().p(20).text_color(theme().blocked).child(`herdr-chat render error: ${e?.stack ?? e}`); }
  }

  conversation(active) {
    // Typing and progress ticks redraw the view, not the conversation. applyRead
    // replaces messages on a log change, including late tool output.
    const { messages, open } = this.reader.session, working = active?.status === "working";
    const said = this.said.shown(this.key), note = this.note, cached = this.transcript;
    if (cached?.messages === messages && cached.working === working && cached.retracted === this.retracted &&
        cached.said === said && cached.note === note) return cached.rows;
    const shown = withoutRetracted(messages, this.retracted?.key === this.key ? this.retracted.text : null);
    if (!shown.retracted && this.retracted?.key === this.key) this.retracted = null;
    const rows = withCopyRows(shown.rows, working).flatMap(m => {
      if (m.kind === "tools") return [m, ...viewedPictures(m)];
      const parts = m.kind === "message" && m.role !== "user" && m.text?.includes("```mermaid") ? splitDiagrams(m.text) : null;
      const pieces = parts ? parts.map(p => p.kind === "diagram" ? { kind: "diagram", text: p.text } : { ...m, text: p.text }) : [m];
      return pieces.flatMap(r => {
        const code = r.kind === "message" && r.role !== "user" && r.text?.includes("```") ? splitCode(r.text) : null;
        return code ? code.map(c => c.kind === "code" ? c : { ...r, text: c.text }) : [r];
      }).flatMap(r => {
        // A picture the reply shows, as a row of its own. Its `owner` is the reply up to the picture: written once, it stays the same as the
        // reply goes on, and a later reply showing the same file gets a fresh copy of it.
        const pics = r.kind === "message" && r.role !== "user" && /<img\b|!\[/i.test(r.text ?? "") ? splitPictures(r.text) : null;
        if (!pics) return [r];
        const base = Math.max(0, m.text.indexOf(r.text));
        return pics.map(p => p.kind === "picture" ? { ...p, owner: hash(m.text.slice(0, base + p.end)) } : { ...r, text: p.text });
      });
    });
    if (said) rows.push({ kind: "note", text: said, warn: true });
    else if (note) rows.push({ kind: "note", text: note });
    keyRows(rows);
    const expanded = rows.flatMap(r => r.kind === "tools" && open[r.key] ? [r, ...stepRows(r)] : r);
    this.transcript = { messages, working, retracted: this.retracted, said, note, rows: expanded };
    return expanded;
  }

  renderInner(cx) {
    if (this.asHeader) return terminalHeader(this);
    const t = theme(), active = target();
    // A switch needs a native scroll handle and a draft swap, both forbidden in render.
    if (chatKey(active) !== this.key) return div().size_full().bg(t.background);
    const rows = this.conversation(active);
    this.nav.update(rows);
    const empty = rows.length === 0 || (rows.length === 1 && rows[0].kind === "note" && !this.reader.session.messages.length);
    const inner = Math.min(COLUMN, Math.max(280, Math.floor(this.width) - 50));
    const { body, measure } = this.list.render(cx, {
      rows, empty, t, inner, zoom: this.zoom, beforeScroll: () => this.noticeVisit(),
      selected: this.nav.selected,
      heightKey: m => `${m.key}${this.reader.session.open[m.key] ? ":open" : ""}${m.kind === "diagram" ? `:${diagramFor(m.text, t).state}` : ""}${m.kind === "picture" ? `:${pictureFor(m.src, active?.cwd, active?.machine, m.owner).state}` : ""}${m.images?.length ? `:${this.composer.sent.size}` : ""}`,
      waitsFor: m => (m.kind === "diagram" && diagramFor(m.text, t).state === "queued") || (m.kind === "picture" && pictureFor(m.src, active?.cwd, active?.machine, m.owner).state === "fetching"),
      row: m => row(m, { t, open: this.reader.session.open, width: this.width, sent: this.composer.sent, machine: active?.machine, cwd: active?.cwd, copied: this.copied }),
      onItemClick: (key, cx) => {
        const row = rows.find(r => r.key === key);
        if (!row || chatKey(active) !== this.key) return;
        if (row.kind === "code" || row.kind === "copy") { this.copy(row, cx); return; }
        if (row.kind === "picture" || row.images?.length) { this.openImages(row, active, cx); return; }
        const opens = row.kind === "tools" || (row.kind === "step" && (this.reader.session.open[key] || stepText(row.call, false).more));
        if (opens) {
          this.reader.session.open[key] = !this.reader.session.open[key];
          if (row.kind === "tools") this.transcript = null;
          cx.notify();
        }
      },
      onSecondary: (key, _e, cx) => {
        const m = rows.find(r => r.key === key);
        if (prompt(m) && chatKey(active) === this.key) { this.nav.close(cx); this.composer.reuse(m, active, cx); }
      },
      canJump: !this.card.showing && active?.status !== "blocked",
    });
    const status = this.status(t, active);
    const s = this.reader.session.status;
    const panel = hud(t, {
      todo: todoView(s), agents: agentsView(s, Date.now()), working: active?.status === "working",
      folded: this.hudFolded || this.card.showing, onToggle: cx => { this.hudFolded = !this.hudFolded; cx.notify(); },
    });
    const viewer = this.viewer.render(t, this.width, this.height), excerpt = this.nav.excerpt(t);
    const root = v_flex().id("herdr-chat-root").key_context("HerdrChat");
    for (const name of Object.keys(SHORTCUTS)) root.on_action(`herdr_chat::${name}`, (_e, cx) => this.navigate(name, cx));
    return root.relative().size_full().min_h(0).rounded(10).border_1().border_color(t.border)
      .bg(t.background).text_color(t.foreground)
      .on_size_change((size, cx) => {
        this.rootPx = size.width; this.rootHeightPx = size.height;
        const w = designPx(size.width, this.zoom), h = designPx(size.height, this.zoom);
        if ((w >= 200 && Math.abs(w - this.width) > 8) || Math.abs(h - this.height) > 8) { if (w >= 200) this.width = w; this.height = h; cx.notify(); }
      })
      .child(zoomProbe((zoom, cx) => {
        if (Math.abs(zoom - this.zoom) < 0.001) return;
        this.zoom = zoom;
        if (this.rootPx) { this.width = designPx(this.rootPx, zoom); this.height = designPx(this.rootHeightPx, zoom); }
        cx.notify();
      }))
      .on_drop((e, cx) => this.composer.dropFiles(e.paths ?? [], cx))
      .child(this.header(t, active))
      .when(Boolean(excerpt), el => el.child(excerpt))
      .when(empty && /^Opening/.test(this.note || ""), el => el.child(this.placeholder(t)))
      .when(empty && this.fresh(active), el => el.child(this.welcome(t, active)))
      .when(empty && !/^Opening/.test(this.note || "") && !this.fresh(active), el => el.child(v_flex().flex_1().min_h(0).items_center().justify_center().gap(14).px(24)
        .child(image("frame/welcome/herdr.png").size(64).rounded(14).flex_none()
          .when(/^(Opening|Finding)/.test(this.note || ""), el => el.loop("opacity", { from: 0.4, to: 1, period: 1600 })))
        .child(div().max_w(420).text_center().text_size(14).text_color(t.muted).child(this.note))))
      .when(!empty, el => el.child(body))
      .when(Boolean(measure), el => el.child(measure))
      .child(v_flex().w_full().flex_none().items_center().px(24).pt(12).pb(14).gap(12)
        .when(Boolean(panel), el => el.child(panel))
        .when(Boolean(status), el => el.child(status))
        .child(this.composer.render(t, active, this.reader.session.status)))
      .when(Boolean(viewer), el => el.child(viewer));
  }
}


