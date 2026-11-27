import { SeenTurns, chatOnScreen } from "../mods/herdr-chat/model/seen.js";

let failed = 0;
const check = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)}`}`);
  if (!ok) failed++;
};

const layout = active => ({ id: "root", type: "row", children: [{ id: "side", type: "block" }, { id: "work", type: "column", children: [
  { id: "chat-view", type: "stack", active, children: [{ id: "chat-panel", type: "block" }, { id: "terminal-panel", type: "block" }] }] }] });
check("the chat is in view when its stack is on the chat panel", chatOnScreen(layout("chat-panel")), true);
check("not when the stack shows the terminal", chatOnScreen(layout("terminal-panel")), false);
check("nor in a layout without the chat", [chatOnScreen({ id: "root", type: "row", children: [{ id: "main", type: "block" }] }), chatOnScreen(null)], [false, false]);

const agent = (turn, seenTurn, address = "t1") => ({ address, turn, seenTurn });
let s = new SeenTurns();
check("an agent that finished a turn nobody saw is told seen once it's looked at in the chat", s.turnToTell(agent(3, "2"), 0), 3);
check("once a turn while it stays in view, so marking it unread elsewhere holds", [s.turnToTell(agent(3, "3"), 100), s.turnToTell(agent(3, "2"), 200)], [null, null]);
check("its next turn, finished in view, is told too", s.turnToTell(agent(4, "3"), 300), 4);
check("looking away and back tells it again", [s.turnToTell(null, 400), s.turnToTell(agent(4, "3"), 500)], [null, 4]);
check("another agent coming into view is told for itself", [s.turnToTell(agent(1, "0", "t2"), 600), s.turnToTell(agent(4, "3"), 700)], [1, 4]);

s = new SeenTurns();
check("a turn already seen is never lowered or rewritten", [s.turnToTell(agent(3, "3"), 0), s.turnToTell(agent(3, "5"), 100)], [null, null]);
check("a terminal started elsewhere, with no label yet, gets one", new SeenTurns().turnToTell(agent(0, null), 0), 0);
check("no turn from the core yet, nothing to tell", new SeenTurns().turnToTell(agent(null, null), 0), null);

s = new SeenTurns();
s.turnToTell(agent(3, "2"), 0);
s.failed(1000);
check("a write that failed waits before it's tried again", [s.turnToTell(agent(3, "2"), 2000), s.turnToTell(agent(3, "2"), 6000)], [null, 3]);

process.exit(failed ? 1 : 0);
