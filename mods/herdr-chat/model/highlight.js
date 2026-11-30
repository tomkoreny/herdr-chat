const hex = c => c.slice(0, 7).toLowerCase();
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

export function dimmedHighlight(app, component) {
  // The component theme's colours with its accent and selection as a dimmed accent of the app's theme: selected text, in the chat and in herdr's
  // text boxes, and the bar the chat's markdown draws behind inline code (in the undimmed accent it covers the text). Null when there is
  // nothing to set: they are dimmed already, or `component` isn't the theme `app` shows. Herdr sets its component theme when it next draws,
  // so after the system switches light and dark behind a hidden window `component` is still the other look's while `app` is the new one.
  // Written back then, it stays (Herdr sets its own only on a change), and replies and message bubbles keep the other look's text colour.
  if (hex(component.colors.background) !== hex(app.background) || hex(component.colors.foreground) !== hex(app.foreground)) return null;
  const a = rgb(app.accent), b = rgb(app.surface), k = component.is_dark ? 0.32 : 0.28;
  const accent = "#" + a.map((v, i) => Math.round(v * k + b[i] * (1 - k)).toString(16).padStart(2, "0")).join("");
  const selection = `${app.accent.slice(0, 7)}${component.is_dark ? "47" : "40"}`;
  if (hex(component.colors.accent) === accent && hex(component.colors.selection) === hex(selection)) return null;
  return { ...component.colors, accent, selection };
}
