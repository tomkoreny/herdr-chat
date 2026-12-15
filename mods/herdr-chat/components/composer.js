import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, Textarea, TextareaState } from "gpui-base";
import { shared, hc, exec, checking } from "herdr";
import * as app from "herdr";
import { ICONS, chatKey, sessionOf } from "../common.js";
import { onWindows, modFile, python, removeFiles, pruneOld } from "../platform.js";
import { target, sendMessage, pressKeys, inputBox } from "../terminal.js";
import { canMirror, attachmentPlan, textOfBox, readBack } from "../harnesses/index.js";
import { savedDraft, storeDraft, keptFiles, recoverDraft, draftLabel } from "../draft.js";
import { IMAGE_FILE, attachDir, attachName, ATTACH_DIR, keepSent, sentNames, fetchSent, previewName, previewFile, staleSent, dropSent, PREVIEW_RETRY } from "../images.js";
import { Dictation } from "../dictation.js";
import { lineMove } from "../model/caret.js";
import { COLUMN, fileChip, icon } from "../ui/primitives.js";
import { SkillMenu } from "./skill-menu.js";
import { skillToken } from "../model/skills.js";
import { statusParts } from "../model/status.js";

const DRAFT_PAUSE = 400;
const SENT_PRUNE_EVERY = 3600000;

function signature(text, attachments) {
  return `${text}\u0000${attachments.map(a => a.file ?? a.path).join("|")}`;
}

export class Composer {
  constructor(host, cx) {
    // The reply box owns the current and recoverable drafts. `host` supplies the
    // session key, sending lock, notices (`note` and `said`), list, card and stop controls.
    this.host = host;
    this.input = TextareaState.new({ placeholder: "Reply…", rows: 1 });
    this.input.set_soft_wrap(true);
    this.input.set_auto_grow(1, 4);
    this.input.on("submit", (e, cx) => {
      if (e.shift) return;
      // Textarea inserts a newline before reporting submit, even when the
      // cursor is in the middle of an edited prompt. Undo just that insertion.
      const at = this.input.selected_range().end;
      if (this.input.value()[at - 1] === "\n") {
        this.input.set_selected_range({ start: at - 1, end: at });
        this.input.replace("");
      }
      if (!this.dictation.owner && !this.menu.accept(target(), cx)) this.send(cx);
    });
    this.input.on("change", (_e, cx) => {
      this.menu.edited(cx);
      this.keepDraft(cx);
      cx.notify();
    });
    this.input.on("paste_other", (_e, cx) => { if (Date.now() - (this.imagePasteAt ?? 0) > 800) this.pasteImage(cx); });
    if (!globalThis.herdrChatLineKeys) {
      globalThis.herdrChatLineKeys = cx.bind_keys([
        { keystroke: "up", action: "herdr_chat::LineUp", context: "HerdrChatReply > Input" },
        { keystroke: "down", action: "herdr_chat::LineDown", context: "HerdrChatReply > Input" },
      ]);
    }
    if (!globalThis.herdrChatStopKey) {
      globalThis.herdrChatStopKey = cx.bind_keys([{ keystroke: "escape", action: "herdr_chat::Stop", context: "HerdrChatReply > Input" }]);
    }
    this.menu = new SkillMenu(this, cx);
    this.attachments = []; this.saved = [];
    this.preparing = new Map();
    this.dictation = new Dictation({
      focus: () => this.focus(),
      insert: (text, owner, cx) => {
        if (owner !== this.host.key || !text.trim()) return;
        const current = this.input.value(), at = this.input.selected_range().end;
        const before = current.slice(0, at), after = current.slice(at);
        const insert = (/\S$/.test(before) ? " " : "") + text.trim() + (/^\S/.test(after) ? " " : "");
        this.input.set_value(before + insert + after);
        this.caret(at + insert.length);
        this.focus(); this.keepDraft(cx); cx.notify();
      },
      note: (text, owner, cx) => { if (owner === this.host.key) { this.host.note = text; cx.notify(); } },
    });
    this.mirror = null; this.mirrorChain = Promise.resolve();
    this.lastMode = shared("herdr-chat.mode"); this.lastModeSession = "";
    this.sent = new Set(); this.fetching = new Set(); this.failedPreviews = new Map();
    if (checking()) return;
    this.pruneCache();
    cx.spawn(async cx => { for (const n of await sentNames()) this.sent.add(n); this.sentReady = true; await this.pruneSent(); cx.notify(); });
    cx.timer.every(SENT_PRUNE_EVERY, () => { this.pruneSent(); });
  }

  blank() {
    // Whether the box holds nothing to send.
    return !this.input.value().trim() && !this.attachments.length;
  }

  mirrorOnSwitch(cx) {
    // The chat box and the agent's own input box hold the same draft.
    const mode = shared("herdr-chat.mode"), t = target();
    const session = t ? sessionOf(t) : "";
    const was = this.lastMode, wasSession = this.lastModeSession;
    this.lastMode = mode; this.lastModeSession = session;
    // The keyboard goes to the reply box whenever the chat comes to show an agent: as the mod starts, on a switch to Chat, and on a
    // switch to another space, tab or agent, which leaves the box without it. It isn't taken back after that: a click in the
    // conversation, to select and copy, keeps it.
    const shown = mode === "chat" ? session : "";
    if (shown && shown !== this.shownTo) this.input.focus();
    this.shownTo = shown;
    if (mode === was || !t || session !== wasSession || !canMirror(t.harness) || this.host.sending || this.host.card.choices) return;
    if (was === "chat" && mode === "terminal") this.pushDraft(t, session, cx);
    else if (was === "terminal" && mode === "chat") this.pullDraft(t, session, cx);
  }

  queueMirror(cx, step) {
    // One mirror step at a time: a quick switch back waits for the push before reading the box.
    this.mirrorChain = this.mirrorChain.then(() => new Promise(done => cx.spawn(async cx => {
      try { await step(cx); } catch {} finally { done(); }
    })));
  }

  pushDraft(t, session, cx) {
    const text = this.input.value(), attachments = this.attachments.slice();
    const sig = signature(text, attachments);
    if (this.mirror?.session === session && this.mirror.sig === sig) return;
    this.queueMirror(cx, async () => {
      const paths = await this.placeAttachments(t, attachments);
      const { pictures: pastes, text: pasted } = attachmentPlan(t.harness, attachments, paths, text);
      if (pasted) pastes.push(pasted);
      const r = await inputBox("set", t, JSON.stringify(pastes));
      if (!r.ok) return;
      const box = r.box ?? "";
      const textBox = textOfBox(t.harness, box);
      this.mirror = { session, sig, attachments, paths, pasted, textBox, box, foreign: false };
    });
  }

  pullDraft(t, session, cx) {
    // The agent's box back into the chat.
    this.queueMirror(cx, async cx => {
      const r = await inputBox("read", t);
      if (!r.ok) return;
      const box = r.box;
      if (box == null || target()?.address !== t.address || shared("herdr-chat.mode") !== "chat") return;
      const m = this.mirror?.session === session ? this.mirror : null;
      if (m && box === m.box) return;
      const { text, kept, foreign } = readBack(t.harness, box, m);
      if (foreign) {
        this.mirror = { ...(m ?? { session, sig: "", attachments: [], paths: [], pasted: "", textBox: "" }), box, foreign: true };
        this.host.note = `${t.label}'s input box has an image that was pasted into the terminal itself, and ${t.label} keeps that image where the chat can't read it. Send that draft from the Terminal view, or remove the image there.`;
        cx.notify();
        return;
      }
      const dropped = this.attachments.filter(a => m?.attachments.includes(a) && !kept.includes(a));
      this.forget(dropped);
      this.attachments = [...kept, ...this.attachments.filter(a => !m?.attachments.includes(a))];
      if (text !== this.input.value()) this.input.set_value(text);
      const sig = signature(text, this.attachments);
      this.mirror = { ...(m ?? { session, attachments: [], paths: [], pasted: "", textBox: "" }), session, sig, box, foreign: false };
      this.keepDraft(cx);
      cx.notify();
    });
  }

  keepDraft(cx) {
    // Save text and attachments once typing pauses, so a reload of the chat keeps them.
    const key = this.host.key, token = this.draftToken = (this.draftToken ?? 0) + 1;
    if (!key) return;
    cx.spawn(async cx => {
      await cx.sleep(DRAFT_PAUSE);
      if (token !== this.draftToken || key !== this.host.key) return;
      storeDraft(key, this.draft());
    });
  }

  draft() {
    return { text: this.input.value(), attachments: this.attachments, saved: this.saved };
  }

  caret(at) {
    this.input.set_selected_range({ start: at, end: at });
  }

  loadDraft(draft) {
    const text = draft?.text ?? "";
    this.attachments = draft?.attachments ?? [];
    this.saved = draft?.saved ?? [];
    this.input.set_value(text);
    this.caret(text.length);
    this.mirror = null;
  }

  swapDraft(key, from) {
    // Don't lose a final edit (or resurrect a sent draft) on a switch during the save delay.
    if (from) storeDraft(from, this.draft());
    this.loadDraft(key ? savedDraft(key) : null);
  }

  restoreSaved(cx) {
    const [next, ...saved] = this.saved, { text, attachments } = this.draft();
    if (text || attachments.length) saved.push({ text, attachments });
    this.loadDraft({ ...next, saved });
    storeDraft(this.host.key, this.draft());
    this.focus(); cx.notify();
  }

  reuse(m, t, cx) {
    // The old prompt is a fresh draft, not an edit to the history. Give its images
    // independent files: removing or sending the draft mustn't delete a sent preview.
    const files = (m.images ?? []).map(path => previewFile(this.sent, path, t.machine));
    if (files.some(f => !f)) { this.host.note = "Wait for the prompt’s images to load before editing it."; cx.notify(); return; }
    const owner = this.host.key;
    const load = (images, cx) => {
      const { text, attachments } = this.draft(), saved = this.saved.slice();
      if (text || attachments.length) saved.unshift({ text, attachments });
      // Documents already live beside this terminal. Reuse their references, never a local path from a log.
      this.loadDraft({ text: m.text, attachments: [...images, ...(m.files ?? [])], saved });
      storeDraft(owner, this.draft());
      this.focus(); cx.notify();
    };
    if (!files.length) { load([], cx); return; }
    cx.spawn(async cx => {
      const images = [];
      for (const f of files) {
        const image = await this.prepareFile(`${attachDir()}/sent/${f}`);
        if (image) images.push(image);
        if (!image || this.host.key !== owner) {
          this.forget(images);
          cx.notify(); return;
        }
      }
      load(images, cx);
    });
  }

  async placeAttachments(t, attached) {
    // Put each local snapshot beside this terminal, even when it runs on another machine.
    const placed = [];
    const where = sessionOf(t);
    for (const a of attached) {
      if (a.path) { placed.push(a.path); continue; }
      if (a.placed?.[where]) { placed.push(a.placed[where]); continue; }
      const r = await hc(["put", "--json", t.address, a.file]);
      let path = null;
      try { path = r.code === 0 ? JSON.parse(r.stdout).path : null; } catch {}
      if (!path) throw new Error(`Couldn't send ${a.name}${t.machine ? ` to ${t.machine}` : ""}: ${(r.stderr || r.stdout || "hc put failed").trim()}`);
      (a.placed ??= {})[where] = path;
      placed.push(path);
    }
    return placed;
  }

  async prepare(args, label) {
    // Runs a prepare script; resolves with the preview copy's path, or null with the reason in the note.
    const r = onWindows()
      ? await exec("powershell.exe", ["-NoProfile", "-NonInteractive", "-STA", "-ExecutionPolicy", "Bypass", "-File", modFile("prepare-image.ps1"), ...args.windows]).catch(e => ({ code: 1, stderr: String(e) }))
      : await exec("sh", args.unix).catch(e => ({ code: 1, stderr: String(e) }));
    const file = (r.stdout ?? "").trim().split(/\r?\n/).pop();
    if ((r.code === 0 || r.code === 5) && file) {
      if (r.code === 5) this.host.note = `${label} is over 250 KB and nothing here can shrink it (install ImageMagick), so the agent may not attach it.`;
      return file;
    }
    if (r.code === 3) return null;
    this.host.note = r.code === 4
      ? "Pasting images needs wl-paste (Wayland), xclip (X11) or pngpaste (macOS). Drop the file instead."
      : `Couldn't attach ${label}: ${(r.stderr || "it couldn't be read").trim()}`;
    return null;
  }

  attach(a, cx, owner) {
    // Keep an attachment in the session that requested it, even after a tab switch.
    if (owner === this.host.key) { this.attachments.push(a); this.keepDraft(cx); }
    else {
      const d = savedDraft(owner) ?? { text: "", attachments: [] };
      storeDraft(owner, { ...d, attachments: [...d.attachments, a] });
    }
    cx.notify();
  }

  forget(attachments) {
    // Only local draft copies are ours to remove; paths from the transcript never are.
    removeFiles(attachments.map(a => a.file).filter(Boolean));
  }

  keepSent(attached, placed, t, cx) {
    if (!attached.length) return;
    const previews = [], paths = [], files = [];
    attached.forEach((a, i) => {
      if (a.rel) { previews.push(a.file); paths.push(placed[i]); }
      else files.push(a);
    });
    this.forget(files);
    if (!previews.length) return;
    cx.spawn(async cx => {
      for (const n of await keepSent(previews, paths, t.machine)) this.sent.add(n);
      cx.notify();
    });
  }

  previewsFor(t, messages, cx) {
    // Fetches, once each, the images in `messages` that have no preview in sent/ yet, from the agent's machine.
    if (!t || !this.sentReady || messages === this.scanned) return;
    this.scanned = messages;
    for (const m of messages) for (const path of m.images ?? []) {
      const name = previewName(path, t.machine);
      if (previewFile(this.sent, path, t.machine) || this.fetching.has(name)) continue;
      this.fetching.add(name);
      cx.spawn(async cx => {
        const file = await fetchSent(path, t.machine);
        if (file) {
          this.sent.add(file); this.fetching.delete(name); this.failedPreviews.delete(name);
          cx.notify();
        } else {
          const tries = this.failedPreviews.get(name) ?? 0;
          if (!t.remote || tries >= PREVIEW_RETRY.length) return;
          this.failedPreviews.set(name, tries + 1);
          cx.timer.after(PREVIEW_RETRY[tries], () => { this.fetching.delete(name); this.scanned = null; });
        }
      });
    }
  }

  async pruneSent() {
    // Drops the previews of terminals that are gone.
    const r = await hc(["ls", "--all", "--json"]).catch(() => null);
    let listing = null;
    try { listing = r?.code === 0 ? JSON.parse(r.stdout) : null; } catch {}
    const stale = staleSent([...this.sent], listing);
    await dropSent(stale);
    for (const n of stale) this.sent.delete(n);
  }

  pruneCache() {
    // Discard abandoned draft copies after a day, but never a saved attachment.
    pruneOld(attachDir(), keptFiles().map(f => f.split(/[\\/]/).pop()), ["sent"]);
  }

  async prepareFile(source, label = source.split(/[\\/]/).pop()) {
    if (!IMAGE_FILE.test(source)) {
      const r = await python(["-I", modFile("prepare-file.py"), source, attachDir()]);
      if (r?.code !== 0) throw new Error(r?.stderr?.trim() || "couldn't copy this file");
      return JSON.parse(r.stdout);
    }
    const name = attachName(source);
    const file = await this.prepare({
      unix: [modFile("prepare-image.sh"), source, attachDir(), name],
      windows: ["-Source", source, "-Folder", attachDir(), "-Name", name],
    }, label);
    return file && { name: label, file, rel: `${ATTACH_DIR}/${file.split(/[\\/]/).pop()}` };
  }

  dropFiles(paths, cx, owner = this.host.key) {
    if (!owner || !paths.length) return;
    // Don't send a partial selection while the remaining files are still being copied.
    this.preparing.set(owner, (this.preparing.get(owner) ?? 0) + 1);
    cx.notify();
    cx.spawn(async cx => {
      try {
        for (const source of paths) {
          try {
            const attachment = await this.prepareFile(source);
            if (attachment) this.attach(attachment, cx, owner);
          } catch (e) {
            this.host.said.say(owner, `Couldn't attach ${source.split(/[\\/]/).pop()}: ${e.message}`);
          }
        }
      } finally {
        const left = this.preparing.get(owner) - 1;
        if (left) this.preparing.set(owner, left); else this.preparing.delete(owner);
        cx.notify();
      }
    });
  }

  pasteImage(cx) {
    // Ctrl+V with an image (and no text) on the clipboard: attached like a dropped file.
    const owner = this.host.key;
    cx.spawn(async cx => {
      const name = attachName("pasted");
      const file = await this.prepare({
        unix: [modFile("prepare-image.sh"), "--clipboard", attachDir(), name],
        windows: ["-Clipboard", "-Folder", attachDir(), "-Name", name],
      }, "the pasted image");
      if (file) this.attach({ name: "Pasted image", file, rel: `${ATTACH_DIR}/${file.split(/[\\/]/).pop()}` }, cx, owner);
      else cx.notify();
    });
  }

  pickFiles(cx) {
    const owner = this.host.key;
    cx.spawn(async cx => {
      let paths;
      try { paths = await app.pickFiles({ prompt: "Attach files", multiple: true }); }
      catch { this.host.note = "The file picker didn't open: drop the files instead."; cx.notify(); return; }
      if (paths?.length) this.dropFiles(paths, cx, owner);
    });
  }

  quote(text, cx) {
    // Puts `text` at the top of the reply as a quote, the draft after it, and the keyboard in the box.
    const quoted = text.trim().split("\n").map(line => `> ${line}`).join("\n");
    this.input.set_value(`${quoted}\n\n${this.input.value()}`);
    this.input.focus();
    this.keepDraft(cx);
    cx.notify();
  }

  quoteCopied(cx) {
    // What was last copied, as a quote: for answering one passage of a reply (select it, copy, then Ctrl+Shift+V in the box, or the
    // palette's command). The clipboard carries it because Herdr tells of no selection inside a virtual list, which the conversation is.
    const text = cx.read_from_clipboard();
    if (typeof text !== "string" || !text.trim()) { this.host.note = "Nothing copied to quote: select text in a reply and copy it first."; cx.notify(); return; }
    this.quote(text, cx);
  }

  focus() {
    // The keyboard in the reply box.
    this.input.focus();
  }

  attachmentStrip(t) {
    return h_flex().w_full().flex_wrap().gap(8).pt(2).pb(4)
      .children(this.attachments.map((a, i) => (a.rel
        ? div().size(64).flex_none().rounded(10).overflow_hidden().border_1().border_color(t.border).bg(t.raised).child(image(a.rel).size_full())
        : fileChip(t, a, true)).id(`attachment-${i}`).relative().tooltip(a.name)
        .child(div().id(`attachment-remove-${i}`).absolute().top(3).right(3).size(18).flex().items_center().justify_center()
          .rounded(9).bg(t.background).border_1().border_color(t.border).text_color(t.muted).cursor_pointer()
          .hover(s => s.text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); this.forget(this.attachments.splice(i, 1)); this.keepDraft(cx); cx.notify(); })
          .child(icon("close", 10, t.muted)))));
  }

  lineKey(dir, cx) {
    // ↑ (dir -1) or ↓ (+1) in the reply box: the skill menu's selection while it's open.
    if (this.menu.move(target(), dir, cx)) return;
    const range = this.input.selected_range(), start = Math.min(range.start, range.end), end = Math.max(range.start, range.end);
    const from = dir < 0 ? start : end;
    const goal = this.lineGoal && this.lineGoal.at === from ? this.lineGoal.column : null;
    const { at, column } = lineMove(this.input.value(), from, dir, goal);
    this.input.set_selected_range({ start: at, end: at });
    this.lineGoal = { at, column };
  }

  send(cx) {
    const t = target(), raw = this.input.value(), typed = raw.trim(), attached = this.attachments;
    if (!t || chatKey(t) !== this.host.key || (!typed && !attached.length) || this.host.sending || this.preparing.has(this.host.key) || this.dictation.owner) return;
    this.host.sending = true;
    // What the send before this one was told goes: this one gets its own word, or none.
    this.host.note = "";
    this.input.set_value("");
    this.attachments = [];
    const owner = this.host.key;
    storeDraft(owner, this.draft());
    cx.notify();
    if (typed === "/btw" && t.harness.id === "omp" && !attached.length) {
      this.host.sending = false;
      this.host.card.history(cx, t);
      return;
    }
    cx.spawn(async cx => {
      try {
        // A message typed into a list of choices would pick the row under its cursor: it isn't sent.
        const why = this.host.card.blocksMessage(t);
        if (why) throw new Error(why);
        // With an ask form waiting, the message is sent in place of an answer, not typed into the form.
        if (t.status === "blocked" && !(await this.host.card.stepAside(t, cx)) && !(await this.host.card.stillCurrent(t)))
          throw new Error("The prompt changed. Review it again before answering.");
        if (canMirror(t.harness) && t.status !== "blocked") {
          await this.mirrorChain;
          if (this.mirror?.session === sessionOf(t) && this.mirror.foreign)
            throw new Error(`${t.label}'s input box has an image pasted in the terminal. Send that draft from the terminal, or clear it there, first.`);
          if ((await inputBox("set", t, "[]")).ok) this.mirror = null;
        }
        const placed = await this.placeAttachments(t, attached);
        const plan = attachmentPlan(t.harness, attached, placed, typed);
        for (const path of plan.pictures) {
          const p = await inputBox("paste", t, path);
          if (!p.ok) throw new Error(`Couldn't paste the image into ${t.label}: ${p.error}`);
        }
        // hc send waits for the main turn to change. Side questions don't start one, so watch for them right away.
        const side = t.harness.id === "omp" && /^(?:\/btw|\?)\s/.test(typed);
        if (side) this.host.card.lookAgain(cx, t, true);
        const r = plan.text ? await sendMessage(t, plan.text, t.status === "blocked") : await pressKeys(t, ["enter"]);
        if (r.code !== 0) throw new Error(r.stderr || "Send failed");
        if (t.harness.skills?.enterTwice && skillToken(typed, [t.harness.skills.invoke[0]])) { await cx.sleep(400); await pressKeys(t, ["enter"]); }
        this.keepSent(attached, placed, t, cx);
        if (owner !== this.host.key) return;
        this.mirror = { session: sessionOf(t), sig: "\u0000", attachments: [], paths: [], pasted: "", textBox: "", box: "", foreign: false };
        this.host.list.follow();
        if (typed.startsWith("/") || side) this.host.card.lookAgain(cx, t, true);
      } catch (e) {
        const here = this.host.key === owner;
        const current = here ? this.draft() : savedDraft(owner) ?? { text: "", attachments: [] };
        const recovered = recoverDraft(current, { text: raw, attachments: attached });
        storeDraft(owner, recovered);
        if (here && !current.text && !current.attachments.length) this.loadDraft(recovered);
        else if (here) this.saved = recovered.saved;
        this.host.said.say(owner, String(e?.message ?? e));
      }
      finally { this.host.sending = false; cx.notify(); }
    });
  }

  sendCommand(text, cx) {
    // Runs one of the agent's commands (picked in the status line) in its terminal, leaving the draft alone. Never while the agent waits on a question or has a picker open: the keys would answer it.
    const t = target();
    if (!t || this.host.sending) return;
    if (t.status === "blocked") { this.host.note = `${t.label} is waiting on a question: answer it before running ${text}`; cx.notify(); return; }
    const why = this.host.card.blocksMessage(t);
    if (why) { this.host.note = why; cx.notify(); return; }
    this.host.sending = true;
    cx.notify();
    cx.spawn(async cx => {
      try {
        const r = await sendMessage(t, text, false);
        if (r.code !== 0) throw new Error(r.stderr || "Send failed");
        this.host.list.follow();
        this.host.card.lookAgain(cx, t, true);
      } catch (e) { this.host.note = `Couldn't run ${text}: ${e}`; }
      finally { this.host.sending = false; cx.notify(); }
    });
  }

  statusLine(t, active, status) {
    // The line under the box: the agent's model, thinking level, context and cost where its reader tells them (`status`; the model and the level open their choices), then where replies go.
    const hint = div().w_full().text_center().text_size(11.5).text_color(t.dim);
    if (!active) return hint.child("");
    const switches = active.harness.status ?? {};
    const parts = statusParts(status, this.menu.command(active, switches.model)?.choices);
    // While an ask form waits, a message isn't an answer to it; while a list of choices or a picker shows, none is sent.
    const instead = this.host.card.blocksMessage(active) || (this.host.card.formWaits(active) ? "A message here is sent in place of the form's answers" : "");
    const help = this.preparing.has(this.host.key) ? "Preparing attachments…" : instead || `Sends to the live ${active.label} terminal · drop files or paste images`;
    if (!parts) return hint.child(help);
    const chip = (id, label, command, current) => {
      const can = Boolean(command && this.menu.command(active, command)?.choices?.length) && active.status !== "blocked";
      return h_flex().id(id).flex_none().h(22).px(7).gap(3).items_center().rounded(6).text_color(t.muted)
        .when(can, el => el.cursor_pointer().hover(s => s.bg(t.raised).text_color(t.foreground))
          .on_click((_e, cx) => { cx.stop_propagation(); this.menu.pick(active, command, current, cx); }))
        .child(label)
        .when(can, el => el.child(icon("chevron-down", 11, t.dim)));
    };
    const facts = [parts.context, parts.cost].filter(Boolean).join(" · ");
    return h_flex().w_full().h(22).gap(2).items_center().text_size(11.5).text_color(t.dim)
      .when(Boolean(parts.model), el => el.child(chip("status-model", parts.model, switches.model, parts.modelId)))
      .when(Boolean(parts.effort), el => el.child(chip("status-effort", parts.effort, switches.effort, parts.effortId)))
      .when(Boolean(facts), el => el.child(div().flex_none().px(7).child(facts)))
      .child(div().flex_1().min_w(0).truncate().text_right().child(help));
  }

  render(t, active, status) {
    // The reply box: attachments, the text, the send or stop button, and the status line under it (`status`, the shown session's).
    const ready = !this.blank() && !this.host.sending && !this.preparing.has(this.host.key) && !this.dictation.owner && Boolean(active);
    const stopping = active?.status === "working" && this.blank();
    const menu = this.menu.render(t, active), voice = this.dictation.status(t);
    const saved = this.saved[0];
    return v_flex().w_full().max_w(COLUMN).gap(6).relative()
      .when(Boolean(menu), el => el.child(menu))
      .when(Boolean(saved), el => el.child(h_flex().id("restore-draft").w_full().gap(8).items_center().text_size(12.5)
        .cursor_pointer().tooltip("Swap drafts without sending either one").on_click((_e, cx) => this.restoreSaved(cx))
        .child(div().flex_none().text_color(t.accent).child(this.saved.length > 1 ? `Restore draft (${this.saved.length})` : "Restore draft"))
        .child(div().flex_1().min_w(0).truncate().text_color(t.muted).child(draftLabel(saved)))))
      .when(Boolean(voice), el => el.child(voice))
      .child(h_flex().id("composer-box").w_full().pl(16).pr(8).py(8).gap(8).items_end().rounded(18).border_1().border_color(t.input).bg(t.surface)
        .child(v_flex().flex_1().min_w(0)
          .when(this.attachments.length > 0, el => el.child(this.attachmentStrip(t)))
          .child(div().id("composer-input").w_full().min_w(0).py(4).key_context("HerdrChatReply")
          .on_action("herdr_chat::LineUp", (_e, cx) => this.lineKey(-1, cx))
          .on_action("herdr_chat::LineDown", (_e, cx) => this.lineKey(1, cx))
          .on_action("herdr_chat::Stop", (_e, cx) => { if (!this.dictation.cancel(cx) && !this.menu.dismiss(target(), cx)) this.host.stop(cx); })
          .on_key_down((e, cx) => {
            const paste = e.key === "v" && (e.modifiers.control || e.modifiers.platform) && !e.modifiers.alt;
            if (paste && e.modifiers.shift) { cx.stop_propagation(); this.quoteCopied(cx); return; }
            if (paste && cx.read_from_clipboard() === undefined) { cx.stop_propagation(); this.imagePasteAt = Date.now(); this.pasteImage(cx); return; }
            if (e.key === "tab" && !e.modifiers.shift && this.menu.accept(target(), cx)) { cx.stop_propagation(); return; }
          })
          .child(Textarea.new(this.input).w_full().text_size(15).text_color(t.foreground))))
        .when(typeof app.pickFiles === "function", el => el.child(div().id("attach").size(32).flex_none().flex().items_center().justify_center().rounded(16)
          .text_color(t.muted).cursor_pointer().tooltip("Attach files").hover(s => s.bg(t.raised).text_color(t.foreground))
          .on_click((_e, cx) => this.pickFiles(cx)).child(svg(`${ICONS}/paperclip.svg`).size(17))))
        .child(this.dictation.button(t, active))
        .child(stopping
          ? div().id("stop").size(32).flex_none().flex().items_center().justify_center().rounded(16)
            .bg(t.foreground).text_color(t.background).tooltip("Stop (Esc)")
            .when(!this.host.stopping, el => el.cursor_pointer().hover(s => s.opacity(0.85)).on_click((_e, cx) => this.host.stop(cx)))
            .child(svg(`${ICONS}/stop.svg`).size(14))
          : div().id("send").size(32).flex_none().flex().items_center().justify_center().rounded(16)
            .bg(ready ? t.accent : t.raised).text_color(ready ? t.accent_foreground : t.dim)
            .when(ready, el => el.cursor_pointer().hover(s => s.opacity(0.88)).on_click((_e, cx) => this.send(cx)))
            .child(svg(`${ICONS}/arrow-up.svg`).size(16))))
      .child(this.statusLine(t, active, status));
  }
}
