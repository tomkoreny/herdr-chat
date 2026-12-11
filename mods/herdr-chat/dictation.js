import { randomUUID } from "crypto";
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { readTextFile, writeTextFile } from "herdr";
import { chatKey, ICONS } from "./common.js";
import { modFile, onWindows, python } from "./platform.js";

export class Dictation {
  constructor({ focus, insert, note }) {
    this.focus = focus;
    this.insert = insert;
    this.note = note;
    this.job = null;
  }

  get owner() { return this.job?.owner ?? ""; }

  start(owner, cx) {
    // The click blurs the reply box. Give it back the Escape binding during capture.
    this.focus();
    const id = randomUUID();
    const job = this.job = { id, owner, dir: `/tmp/herdr-chat-${id}`, phase: "starting" };
    cx.notify();
    cx.spawn(async cx => {
      let result;
      try {
        result = await this.capture(job, cx);
      } catch (e) { result = { error: String(e?.message ?? e) }; }
      if (this.job !== job) return;
      this.job = null;
      if (result.error) this.note(result.error, owner, cx);
      else if (result.text?.trim()) this.insert(result.text.trim(), owner, cx);
      else this.note("No speech detected.", owner, cx);
      cx.notify();
    });
  }

  async capture(job, cx) {
    // Always run locally, even for a remote terminal. The worker outlives
    // Herdr's short launch call, but never a lost lease from this view.
    const helper = modFile("harnesses/omp-dictation.py");
    const start = await python([helper, "start", job.id]);
    if (start.code !== 0) throw new Error("Couldn't start the dictation helper.");
    let lease = "", next = 0, lastState = "", changed = Date.now();
    while (this.job === job) {
      const state = await readTextFile(`${job.dir}/state`);
      if (this.job !== job) return;
      if (state === "done") {
        const result = await python([helper, "result", job.id]);
        if (result.code !== 0) throw new Error("Couldn't retrieve the dictation.");
        return JSON.parse(result.stdout);
      }
      const now = Date.now();
      if (state !== lastState) { lastState = state; changed = now; }
      if (now - changed >= 10000) throw new Error("Dictation lost contact with the recorder.");
      if (state && now >= next) {
        const value = String(now);
        await writeTextFile(`${job.dir}/lease`, value, lease);
        lease = value;
        next = now + 1000;
      }
      if (this.job !== job) return;
      if (job.phase === "starting" && state?.startsWith("recording")) {
        job.phase = "recording";
        job.since = now;
      }
      if (job.phase === "recording") cx.notify();
      await cx.sleep(job.phase === "recording" ? 1000 : 100);
    }
  }

  stop(cx) {
    const job = this.job;
    job.phase = "finishing";
    cx.notify();
    cx.spawn(async cx => {
      try { await writeTextFile(`${job.dir}/stop`, "1", ""); }
      catch {
        if (this.job !== job) return;
        this.cancel(cx);
        this.note("Couldn't stop recording. Dictation cancelled.", job.owner, cx);
      }
    });
  }

  cancel(cx) {
    const job = this.job;
    if (!job) return false;
    this.job = null;
    // Before the helper creates its files there can be no active mic.
    writeTextFile(`${job.dir}/cancel`, "1", "").catch(() => null);
    cx.notify();
    return true;
  }

  button(t, active) {
    if (!active || onWindows()) return div();
    const job = this.job, recording = job?.phase === "recording", finishing = job?.phase === "finishing";
    const hint = !job ? "Dictate into draft" : recording ? "Stop dictation" : finishing ? "Transcribing…" : "Cancel dictation";
    const glyph = svg(`${ICONS}/${recording ? "stop" : job ? "spinner" : "mic"}.svg`).size(recording ? 20 : 16);
    return div().id("dictation").size(32).flex_none().flex().items_center().justify_center().rounded(16)
      .text_color(recording ? t.blocked : t.muted).tooltip(hint)
      .when(recording, el => el.bg(t.blocked + "26"))
      .when(!finishing, el => el.cursor_pointer().hover(s => s.bg(t.raised).text_color(t.foreground))
        .on_click((_e, cx) => {
          cx.stop_propagation();
          if (this.job !== job) return;
          if (!job) this.start(chatKey(active), cx);
          else if (recording) this.stop(cx);
          else this.cancel(cx);
        }))
      .child(job && !recording ? glyph.spin(900) : glyph);
  }

  status(t) {
    const job = this.job;
    if (!job) return null;
    const recording = job.phase === "recording";
    const seconds = recording ? Math.floor((Date.now() - job.since) / 1000) : 0;
    const label = recording ? `Recording · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`
      : job.phase === "starting" ? "Starting microphone…" : "Transcribing…";
    return h_flex().h(22).gap(8).items_center().text_size(12).text_color(t.muted)
      .when(recording, el => el.child(div().size(7).rounded(4).bg(t.blocked)))
      .child(label)
      .child(div().id("dictation-cancel").px(6).rounded(5).cursor_pointer().tooltip("Cancel dictation (Esc)")
        .hover(s => s.bg(t.raised).text_color(t.foreground))
        .on_click((_e, cx) => { cx.stop_propagation(); if (this.job === job) this.cancel(cx); })
        .child("Cancel (Esc)"));
  }
}
