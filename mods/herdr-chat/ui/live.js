import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { COLUMN, mono, icon } from "./primitives.js";
import { spinner, slot } from "./hud.js";

const TAIL_HEIGHT = 64;

export function liveTail(t, view) {
  // The end of what the agent streams (from liveView), under the working spark: a box of fixed height that keeps its newest
  // lines at the bottom and lets the older ones slide out at the top, so the reply box below doesn't jump.
  return v_flex().id("live-tail").w_full().max_w(COLUMN).h(TAIL_HEIGHT).flex_none().overflow_hidden().justify_end()
    .ml(6).pl(16).border_l(1).border_color(t.border)
    .children(view.lines.map((line, i) => div().id(`live-${i}`).w_full().min_h(18).flex_none().text_color(t.muted)
      .when(view.mono, el => el.font_family(mono()).text_size(12).truncate())
      .when(!view.mono, el => el.text_size(12.5))
      .when(view.italic, el => el.italic())
      .child(line)));
}

function jobGlyph(t, status) {
  // A job's state: turning while it runs, ticked once done, crossed when it failed, a ring when it was cancelled.
  return slot(status === "running" ? spinner(t, 11)
    : status === "completed" ? icon("check", 12, t.done)
    : status === "failed" ? icon("close", 11, t.blocked)
    : div().size(9).rounded(5).border_1().border_color(t.dim));
}

function jobRow(t, row, key) {
  // A row of a job's widget (from jobsView): a meter as a bar filled to its fraction and a sparkline as its levels, each with its label
  // and figure; the rest as a line of text.
  if (row.kind === "text") return div().id(`live-job-row-${key}`).w_full().pl(20).truncate().text_size(12).text_color(t.muted).child(row.text);
  return h_flex().id(`live-job-row-${key}`).w_full().h(18).pl(20).gap(8).items_center()
    .child(div().w(120).flex_none().truncate().text_size(12).text_color(t.muted).child(row.label))
    .child(row.kind === "meter"
      ? div().flex_1().max_w(280).h(4).rounded(2).bg(t.border).overflow_hidden()
        .child(div().h_full().w(`${Math.round(row.value * 100)}%`).rounded(2).bg(row.done ? t.done : t.accent))
      : div().flex_1().max_w(280).min_w(0).truncate().font_family(mono()).text_size(12).text_color(t.accent).child(row.text))
    .child(div().flex_none().text_size(12).font_semibold().text_color(t.foreground).child(row.kind === "meter" ? row.text : row.last));
}

export function liveJobs(t, jobs) {
  // The background jobs OMP waits on (from liveView's `jobs`), under the working spark as its `wait` shows them: a heading, then each
  // job's state, kind, title and id, the figure it's at and how long it has run, with its widget's rows beneath.
  return v_flex().id("live-jobs").w_full().max_w(COLUMN).flex_none().ml(6).pl(10).border_l(1).border_color(t.border)
    .child(div().h(20).flex().items_center().text_size(12).text_color(t.muted).child(jobs.heading))
    .children(jobs.items.map((job, i) => v_flex().id(`live-job-${i}`).w_full()
      .child(h_flex().w_full().h(22).gap(6).items_center()
        .child(jobGlyph(t, job.status))
        .when(Boolean(job.type), el => el.child(div().flex_none().px(6).h(16).flex().items_center().rounded(4).bg(t.raised).text_size(10.5).text_color(t.muted).child(job.type)))
        .child(div().min_w(0).truncate().text_size(12.5).font_semibold().text_color(job.status === "running" ? t.foreground : t.muted).child(job.title))
        .when(Boolean(job.id), el => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(job.id)))
        .child(div().flex_1())
        .when(Boolean(job.glance?.label), el => el.child(div().flex_none().text_size(12).text_color(t.muted).child(job.glance.label)))
        .when(Boolean(job.glance), el => el.child(div().flex_none().text_size(12).font_semibold().text_color(t.foreground).child(job.glance.text)))
        .when(Boolean(job.time), el => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(job.time))))
      .children(job.rows.map((row, k) => jobRow(t, row, `${i}-${k}`)))))
    .when(jobs.more > 0, el => el.child(div().h(20).pl(20).flex().items_center().text_size(12).text_color(t.dim).child(`${jobs.more} more`)));
}
