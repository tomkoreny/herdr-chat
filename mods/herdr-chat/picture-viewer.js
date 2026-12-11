import { div, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { originalPicture } from "./images.js";
import { icon, keyButton } from "./ui/primitives.js";

const HEADER = 42, NAV = 36;
const stop = (_e, cx) => cx.stop_propagation();

export class PictureViewer {
  constructor(onClose) {
    this.onClose = onClose;
  }

  open(spec, cx) {
    this.focus ??= cx.focus_handle();
    this.focus.focus();
    this.show(Array.isArray(spec) ? spec : [spec], 0, cx);
  }

  show(items, index, cx) {
    const view = this.current = { items, index, loading: true, actual: false };
    cx.notify();
    cx.spawn(async cx => {
      // A slow remote copy may finish after closing or moving to the next picture.
      const display = (picture, loading) => {
        if (this.current !== view) return;
        view.picture = picture;
        view.loading = loading;
        cx.notify();
      };
      display(await originalPicture(items[index], preview => display(preview, true)), false);
    });
  }

  close(cx) {
    if (!this.current) return false;
    this.current = null;
    if (cx) { this.onClose?.(); cx.notify(); }
    return true;
  }

  render(t, width, height) {
    const view = this.current;
    if (!view) return null;
    const { items, index, picture, loading, actual } = view, many = items.length > 1;
    const label = items[index].label || "Picture";
    const move = (delta, cx) => this.show(items, (index + delta + items.length) % items.length, cx);
    const toggle = (_e, cx) => { cx.stop_propagation(); view.actual = !view.actual; cx.notify(); };
    const header = h_flex().w_full().h(HEADER).flex_none().px(10).gap(8).items_center().border_b(1).border_color(t.border)
      .child(div().id("viewer-title").flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).tooltip(label).child(label))
      .when(picture && (loading || picture.previewOnly || width > 380), el => el.child(div().flex_none().text_size(12).text_color(t.muted)
        .child(loading ? "Loading original…" : picture.previewOnly ? "Preview only" : `${picture.width} × ${picture.height}`)))
      .when(picture && !loading, el => el.child(keyButton(t, "viewer-scale", actual ? "Fit" : "Actual size", toggle).flex_none()))
      .child(div().id("viewer-close").size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
        .tooltip("Close (Esc)").hover(s => s.bg(t.hover)).on_click((_e, cx) => { cx.stop_propagation(); this.close(cx); })
        .child(icon("close", 16, t.foreground)));

    let body;
    if (picture) {
      const room = Math.max(1, height - HEADER - (many ? NAV : 0) - 24);
      const scale = actual ? 1 : Math.min(Math.max(1, width - 24) / picture.width, room / picture.height);
      const w = Math.max(1, Math.floor(picture.width * scale)), h = Math.max(1, Math.floor(picture.height * scale));
      // Center inside a canvas at least as large as the viewport. Centering the overflowing image itself would cut off its top left.
      body = div().id(`viewer-${index}-${actual}`).w_full().flex_1().min_h(0).when(actual, el => el.overflow_scrollbar())
        .child(div().flex_none().w(w).h(h).min_w_full().min_h_full().flex().items_center().justify_center()
          .child(div().id("viewer-image").flex_none().w(w).h(h).when(!loading, el => el.cursor_pointer().on_click(toggle))
            .child(image(picture.rel).size_full())));
    } else {
      body = div().flex_1().flex().items_center().justify_center().text_color(t.muted).text_size(13)
        .child(loading ? "Loading image…" : "This image is no longer available.");
    }

    return v_flex().id("picture-viewer").absolute().top(0).bottom(0).left(0).right(0).rounded(10).overflow_hidden().bg(t.background)
      .track_focus(this.focus).on_key_down((e, cx) => {
        if (e.keystroke === "escape") this.close(cx);
        else if (many && (e.keystroke === "left" || e.keystroke === "right")) move(e.keystroke === "left" ? -1 : 1, cx);
        else return;
        cx.stop_propagation();
      })
      .on_mouse_down("left", stop).on_mouse_up("left", stop).on_click(stop).on_scroll_wheel(stop)
      .child(header).child(body)
      .when(many, el => el.child(h_flex().w_full().h(NAV).flex_none().gap(10).items_center().justify_center()
        .child(keyButton(t, "viewer-previous", "←", (_e, cx) => move(-1, cx)).tooltip("Previous image"))
        .child(div().text_size(12).text_color(t.muted).child(`${index + 1} of ${items.length}`))
        .child(keyButton(t, "viewer-next", "→", (_e, cx) => move(1, cx)).tooltip("Next image"))));
  }
}
