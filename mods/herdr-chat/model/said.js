export const SAID_FOR = 30000;

export class Said {
  constructor() {
    // What the chat last told the person about something they did (a message that couldn't be sent, a key the prompt no longer took),
    // for the session they did it in. It stays through whatever the log's reads bring, until the next thing they do there succeeds or
    // for SAID_FOR ms.
    this.key = ""; this.text = ""; this.until = 0;
  }

  say(key, text, now = Date.now()) {
    // Says `text` in session `key`; "" takes back what was said.
    this.key = key; this.text = String(text ?? ""); this.until = now + SAID_FOR;
  }

  shown(key, now = Date.now()) {
    // What to show in session `key` now, or "".
    return key === this.key && now < this.until ? this.text : "";
  }
}
