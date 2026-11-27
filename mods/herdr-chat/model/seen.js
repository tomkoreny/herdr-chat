export function chatOnScreen(layout) {
  // Whether the shown layout has the chat in view: its chat-view stack is on the chat panel (not on the terminal, and not another layout).
  const stack = n => !n || typeof n !== "object" ? null : n.id === "chat-view" ? n : (n.children ?? []).map(stack).find(Boolean) ?? null;
  return stack(layout)?.active === "chat-panel";
}

const RETRY_MS = 5000;

export class SeenTurns {
  constructor() {
    // Which turn of the agent in view the core has been told a person saw. Herdr calls a finished agent "done" until someone looks at it, and reads that
    // from the terminal's `herdr.seen` label: the app writes it for terminals on screen, and the chat, which shows the agent in the terminal's place, for
    // its own. The label's rules: only raise it (or add it when missing), and once a turn while the agent stays in view, so "mark unread" elsewhere holds.
    this.address = ""; this.turn = null; this.waitUntil = 0;
  }

  turnToTell(agent, now = Date.now()) {
    // The turn to write as seen for `agent` ({ address, turn, seenTurn }: the one a person is looking at, null when none is), or null when there's nothing to write.
    if (!agent) { this.address = ""; this.turn = null; return null; }
    if (agent.address !== this.address) { this.address = agent.address; this.turn = null; this.waitUntil = 0; }
    const turn = Number(agent.turn);
    if (agent.turn == null || !Number.isInteger(turn) || turn === this.turn || now < this.waitUntil) return null;
    this.turn = turn;
    const seen = agent.seenTurn == null || agent.seenTurn === "" ? null : Number(agent.seenTurn);
    return seen != null && seen >= turn ? null : turn;
  }

  failed(now = Date.now()) {
    // The write didn't reach the core: the turn is tried again, after a pause.
    this.turn = null; this.waitUntil = now + RETRY_MS;
  }
}
