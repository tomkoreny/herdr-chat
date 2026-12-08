// What an ask form's card and a `show` call's card both draw of the blocks model/ask-html.js reads: styled text, lists and tables.
import { div } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { plain } from "../model/ask-html.js";

function spansHtml(spans) {
  // Styled spans as the HTML a TextView draws.
  const safe = s => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>");
  return spans.map(s => s.s === "code" ? `<code>${safe(s.t)}</code>` : s.s === "strong" ? `<strong>${safe(s.t)}</strong>` : s.s === "em" ? `<em>${safe(s.t)}</em>` : safe(s.t)).join("");
}

export function rich(id, spans) {
  // A label or a paragraph: plain text, or a TextView when it has code, emphasis or line breaks.
  return spans.some(s => s.s || s.t.includes("\n")) ? TextView.html(id, spansHtml(spans)).selectable(true) : div().child(plain(spans));
}

export function listBlock(t, id, b, size = 13) {
  // A list: each item behind its bullet or its number.
  return v_flex().w_full().flex_none().gap(3).children(b.items.map((item, i) => h_flex().w_full().gap(6).items_start()
    .child(div().flex_none().w(18).text_size(size).text_color(t.dim).child(b.ordered ? `${i + 1}.` : "•"))
    .child(rich(`${id}-${i}`, item).flex_1().min_w(0).text_size(size).text_color(t.foreground))));
}

export function tableBlock(t, id, b, size = 12.5) {
  // A table: its rows under one another in a frame, the header rows set apart.
  return v_flex().w_full().flex_none().rounded(7).border_1().border_color(t.border).overflow_hidden()
    .children(b.rows.map((cells, r) => h_flex().w_full().flex_none().px(9).py(5).gap(12).items_start()
      .when(r > 0, el => el.border_t(1).border_color(t.border))
      .when(r < b.headerRows, el => el.bg(t.background))
      .children(cells.map((cell, c) => rich(`${id}-${r}-${c}`, cell).flex_1().min_w(0).text_size(size)
        .text_color(r < b.headerRows ? t.foreground : t.muted).when(r < b.headerRows, el => el.font_semibold())))));
}
