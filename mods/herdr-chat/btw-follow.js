import { target, readScreen, sendMessage, pressKeys } from "./terminal.js";
import { readBtw } from "./components/session-reader.js";
import { followScreen, historyCommand, matchesTopic } from "./model/btw-follow.js";

export async function followBtw(t, history, text, cx, current) {
  function guard() {
    if (!current()) throw new Error("The active BTW session changed.");
    if (t.status === "blocked" || target()?.status === "blocked") throw new Error("Answer OMP’s prompt before following up.");
  }
  async function act(input) {
    guard();
    const r = await (Array.isArray(input) ? pressKeys(t, input) : sendMessage(t, input, false));
    if (r.code !== 0) throw new Error(r.stderr?.trim() || "Could not reach OMP’s BTW history.");
  }
  async function look() {
    const screen = await readScreen(t, 0);
    if (screen == null) throw new Error("Could not read the OMP terminal.");
    return followScreen(screen);
  }
  async function waitFor(kind, error, requireCount = false) {
    for (const ms of [0, 40, 80, 160, 320, 500, 800]) {
      if (ms) await cx.sleep(ms);
      if (!current()) throw new Error("The active BTW session changed.");
      const view = await look();
      if (view.kind === kind && (!requireCount || view.count != null)) return view;
    }
    throw new Error(error);
  }

  const changed = "BTW history changed. Refresh it and try again.";
  async function fresh() {
    const result = await readBtw(t, history.id);
    if (!result.path || result.path !== history.path) throw new Error(changed);
    if (result.topics.some(topic => topic.status === "running")) throw new Error("Wait for the current BTW answer to finish.");
    return result.topics;
  }

  guard();
  if (!text.trim()) throw new Error("Enter a follow-up question.");
  const topics = await fresh();
  const index = topics.findIndex(topic => topic.id === history.id);
  if (index < 0) throw new Error(changed);
  let view = await look();
  if (view.editor) {
    // hc send waits five seconds for a new main turn that opening history never starts.
    await act(["/", "b", "t", "w"]);
    let command;
    for (const ms of [0, 80, 200, 500]) {
      if (ms) await cx.sleep(ms);
      command = historyCommand(await readScreen(t, 0) ?? "", view.editor);
      if (command) break;
    }
    if (command === "undo") await act(Array(4).fill("backspace"));
    if (command !== "submit") throw new Error("Couldn’t open /btw without touching a draft. Check OMP’s editor first.");
    await act(["enter"]);
  } else if (view.kind === "composer") {
    // Even an empty native composer might be for a different topic with the same title.
    await act(["esc"]);
  } else if (view.kind === "draft") throw new Error("Finish or clear the follow-up in the OMP terminal first.");
  if (view.editor || view.kind === "composer") view = await waitFor("history", "OMP did not open BTW history.");
  if (view.kind !== "history") throw new Error("Open BTW history or return to an empty OMP prompt first.");
  if (view.count == null && topics.length > 1) {
    await act(["left"]);
    view = await waitFor("history", changed, true);
  }
  if (view.count != null && view.count !== topics.length) throw new Error(changed);

  // Home and the current creation order disambiguate duplicate or clipped titles.
  await act(["left", "home", ...Array(index).fill("down"), "f"]);
  await waitFor("composer", "OMP did not open a blank BTW follow-up. Check the terminal.");
  const latest = await fresh();
  if (latest.length !== topics.length || latest[index]?.id !== history.id) throw new Error(changed);
  view = await look();
  if (view.kind !== "composer" || (view.count != null && view.count !== latest.length) || !matchesTopic(view.title, latest[index].title))
    throw new Error("Could not confirm the selected BTW topic and blank draft. Nothing sent.");
  await act(text);
  await waitFor("history", "Could not confirm the follow-up. Check OMP before retrying.");
}
