import { dimmedHighlight } from "../mods/herdr-chat/model/highlight.js";

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}`}`);
  if (!ok) failed++;
};

// The app's theme and the component theme Herdr 0.1.18 sets from it, in each look (the component theme reads back without alpha).
const dark = { background: "#000000", foreground: "#eeeeef", surface: "#000000", accent: "#219fff" };
const light = { background: "#eff1f5", foreground: "#1b1b1e", surface: "#eff1f5", accent: "#176FB3" };
const darkSet = { is_dark: true, colors: { background: "#000000", foreground: "#eeeeef", muted: "#171717", accent: "#ffffff", selection: "#45475a" } };
const lightSet = { is_dark: false, colors: { background: "#eff1f5", foreground: "#1b1b1e", muted: "#e7e9ec", accent: "#000000", selection: "#acb0be" } };
const dimmed = (set, accent, selection) => ({ ...set, colors: { ...set.colors, accent, selection } });

check("a dark component theme gets its accent and selection dimmed from the app's accent, its other colours kept",
  dimmedHighlight(dark, darkSet), { background: "#000000", foreground: "#eeeeef", muted: "#171717", accent: "#0b3352", selection: "#219fff47" });
check("a light one too, fainter",
  dimmedHighlight(light, lightSet), { background: "#eff1f5", foreground: "#1b1b1e", muted: "#e7e9ec", accent: "#b3cde3", selection: "#176FB340" });
check("once dimmed there is nothing to set",
  [dimmedHighlight(dark, dimmed(darkSet, "#0b3352", "#219fff")), dimmedHighlight(light, dimmed(lightSet, "#b3cde3", "#176fb3"))], [null, null]);
check("the app's accent changed: dimmed again from the new one",
  dimmedHighlight({ ...dark, accent: "#ff8800" }, dimmed(darkSet, "#0b3352", "#219fff"))?.selection, "#ff880047");
check("the other look's component theme, left while the system switched behind a hidden window, isn't written back",
  [dimmedHighlight(light, dimmed(darkSet, "#0b3352", "#219fff")), dimmedHighlight(dark, dimmed(lightSet, "#b3cde3", "#176fb3")), dimmedHighlight(light, darkSet)], [null, null, null]);

process.exit(failed ? 1 : 0);
