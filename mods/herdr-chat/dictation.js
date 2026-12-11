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
    const job = this.job = { owner, dir: `/tmp/herdr-chat-${id}`, phase: "starting" };
    cx.notify();
    cx.spawn(async cx => {
      let result;
      try {
        // Deliberately local, even when the target terminal is on another machine.
        // Leave the helper time to close OMP after its own startup, recording and flush limits.
        const r = await python([modFile("harnesses/omp-dictation.py"), id], { timeout: 555000 });
        result = r.code === 0 ? JSON.parse(r.stdout) : { error: "Couldn't run the dictation helper." };
      } catch (e) { result = { error: String(e?.message ?? e) }; }
      if (this.job !== job) return;
      this.job = null;
      if (result.error) this.note(result.error, owner, cx);
      else if (result.text?.trim()) this.insert(result.text.trim(), owner, cx);
      else this.note("No speech detected.", owner, cx);
      cx.notify();
    });
    cx.spawn(async cx => {
      // Acknowledge startup before recording. Keep the lease alive only for
      // this view: after a reload the old cx can no longer wake this loop.
      let lease = "", next = 0;
      while (this.job === job) {
        if (job.phase === "starting") {
          const state = await readTextFile(`${job.dir}/state`);
          if (this.job !== job) return;
          if (!state) { await cx.sleep(100); continue; }
          if (state === "recording") {
            job.phase = state;
            job.since = Date.now();
          }
        }
        if (Date.now() >= next) {
          const value = String(Date.now());
          // Cleanup can win the race with a final heartbeat. The helper
          // reports its own result, including a lost lease, on stdout.
          try { await writeTextFile(`${job.dir}/lease`, value, lease); }
          catch { return; }
          lease = value;
          next = Date.now() + 1000;
        }
        if (this.job !== job) return;
        if (job.phase === "recording") cx.notify();
        await cx.sleep(job.phase === "starting" ? 100 : 1000);
      }
    });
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
    const label = recording ? `Recording · ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")} / 2:00`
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
