// OMP's framed history takes the whole screen. Only read its controls from the
// footer: the answer itself can contain a pasted Topic: or Follow up: line.
const unknown = { kind: "unknown" };
const hint = /^❯ {2,}\S+(?: \S+)? to (?:change thinking effort|see \d+ running agents?)$/u;

export function followScreen(screen) {
  const rows = screen.trimEnd().split(/\r?\n/).filter(r => !r.startsWith("[hc]"));
  const top = rows.findIndex(r => r.trim());
  if (/^╭─ BTW history ─*╮$/.test(rows[top])) {
    if (!/^╰─+╯$/.test(rows.at(-1))) return unknown;
    const panes = /^│\s*(?:\S+ )?(?:History \((\d+)\)|Details)\s*│/.exec(rows[top + 1]);
    if (!panes) return unknown;
    const count = panes[1] ? Number(panes[1]) : null; // Narrow Details hides the list.
    const inner = i => rows.at(i)?.match(/^│ (.*) │$/)?.[1].trim() ?? "";
    // A wrapped composer ends with the same "Esc cancel" as a running answer.
    const i = /^\S+ (?:send\b|starting…)/u.test(inner(-3)) ? -3 : -2;
    if (/^\S+ (?:send\b|starting…)/u.test(inner(i))) {
      if (!/^\S+ send\b/u.test(inner(i)) || !/^Follow up:/.test(inner(i - 1))) return unknown;
      if (inner(i - 1) !== "Follow up:") return { kind: "draft" };
      const title = inner(i - 2).match(/^Topic: (.+)$/)?.[1];
      return title ? { kind: "composer", count, title } : unknown;
    }
    return [-2, -3].some(n => /^\S+ (?:close|cancel)\b/u.test(inner(n))) ? { kind: "history", count } : unknown;
  }

  // Approvals and pickers can leave the ordinary editor visible underneath.
  const editor = rows.at(-2);
  if (!editor?.startsWith("❯") || !/^ .+ · /.test(rows.at(-1))) return unknown;
  let end = rows.length - 3;
  while (end >= 0 && !rows[end].trim()) end--;
  if (/^╰─+╯$/.test(rows[end])) {
    while (end > 0 && /^[│├]/.test(rows[end - 1])) end--;
    if (!/^╭─(?: \/btw\b|─+ )/.test(rows[end - 1]) && !(end === 0 && /to follow up .*to close/.test(screen))) return unknown;
  }
  return { kind: editor.trimEnd() === "❯" || hint.test(editor.trimEnd()) ? "editor" : "draft", editor };
}

// hc read strips colours, so an empty editor showing a grey suggestion looks just like a draft.
// Only submit the command when OMP shows it alone with its own menu item selected. If it landed
// inside a draft, undo exactly our four letters, never an edit we can't account for.
export function historyCommand(screen, before) {
  const lines = screen.split(/\r?\n/);
  const at = lines.findLastIndex(l => l.startsWith("❯ "));
  if (at < 0) return null;
  let line = lines[at];
  const next = lines[at + 1] ?? "";
  if (line === "❯ /btw" && /^\S+\s+(?:\S+\s+)?btw\s+/.test(next)) return "submit";
  // A single-row draft can wrap when /btw is inserted. OMP indents the
  // continuation by two cells; hc trims spaces at the end of the first row.
  if (next.startsWith("  ") && /^ .+ · /.test(lines[at + 2] ?? "")) {
    const tail = next.slice(2);
    const gap = before.length + 4 - line.length - tail.length;
    if (gap < 0) return null;
    line += " ".repeat(gap) + tail;
  }
  for (let i = line.indexOf("/btw"); i >= 0; i = line.indexOf("/btw", i + 1)) {
    if (line.slice(0, i) + line.slice(i + 4) === before) return "undo";
  }
  return null;
}

export function matchesTopic(shown, title) {
  const label = title.trim().replace(/\s+/g, " ");
  const text = shown.replace(/\s+/g, " ");
  return text === label || (text.length > 1 && text.endsWith("…") && label.startsWith(text.slice(0, -1)));
}
