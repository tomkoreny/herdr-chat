# Herdr Chat

A coding agent's terminal, shown as a chat. A Chat / Terminal toggle in the
pane header swaps one for the other in place, and the agent keeps running in its terminal either
way. The chat reads the agent's own session log, so it works for agents on every machine herdr
reaches.

![Herdr Chat](preview.png)

## Install

Ask your Herdr agent to add this layout, or copy `mods/herdr-chat/` and `layouts/herdr-chat.json`
into `~/.config/herdr-app/` and switch to `herdr-chat` with `ctrl-shift-l`. Your own layout stays
as it was, one `ctrl-shift-l` away.

Each machine with agents needs Python 3: `python3`, or `py -3` / `python` on Windows.

For OMP's live activity under the working spark, and for a chat on another machine to hear of new
messages at once, copy `omp/herdr-chat-live.ts` into `~/.omp/agent/extensions/` on each machine
that runs OMP. OMP loads it when it starts, so sessions already running show it once restarted.
Without it the chat works as before.

**To add the chat to your own layout**, wrap its `{ "tab": "active" }` block in this stack and give
its pane look the mod as a header. The mod looks for these names:

```json
{ "id": "chat-view", "type": "stack", "active": "chat-panel", "children": [
  { "id": "chat-panel", "type": "block", "content": { "mod": "herdr-chat", "props": { "role": "chat" } } },
  { "id": "terminal-panel", "type": "block", "content": { "tab": "active", "pane": {
      "header": { "content": { "mod": "herdr-chat" }, "height": 42, "position": "top", "reveal": "always" } } } }
] }
```

## What you see

The layout is herdr's `main` (Spaces and Agents on the left, tab pills, Files and Changes panels,
status bar) with the chat and the terminal sharing the work area.

- **Header** (42 px, on both views): the program's icon, name and folder; on hover split right,
  split down, zoom and close; the agent's status (a spinner while working, "Needs you" while
  blocked, a dot when it finished while you were away); and the **Chat | Terminal** toggle at the
  far right.
- **Chat** (a centred column, 740 px wide):
  - your messages on the left beside a line in the theme's accent colour, with any images
    above the text as 120 px thumbnails; the agent's replies below as markdown, with code blocks;
  - tools and thinking folded into one grey line per run ("› Ran 3 commands, read 2 files"),
    opening to each step with its output;
  - Mermaid and static SVG blocks drawn in the reply, with the chat's colours. Click a diagram
    to copy its source. SVGs with scripts, embedded images or external references stay as code;
  - pictures a reply shows (OMP's `<img src>`, markdown's `![alt](src)`) drawn in it, copied from
    the agent's machine: a path is read from the session's folder, and only a regular PNG, JPEG,
    GIF or WebP file of at most 20 MB is copied, checked there first (three at a time). A `width`
    in pixels or percent of the column is kept, and a web address stays a link (the chat opens no
    connections);
  - the pictures a step looked at (a picture OMP read, a screenshot) under its group, no taller
    than 280 px: the copy OMP keeps of what the model saw (`~/.omp/agent/blobs`), so a file read
    again after it changed shows each time as it was, else the file it was read from while that is
    there, copied as a reply's pictures are;
  - while the agent works, an accent spark and its live status; on OMP with its extension (see
    Install), what it is doing right now under it: "Thinking…" with the end of the thought,
    "Writing…" with the end of the reply, or the tool and its intent with the last lines of its
    output, in a box of fixed height whose newest lines stay at the bottom; while OMP waits on
    background jobs (`wait`), the jobs as its terminal shows them: each one's state, kind, title and
    id, the figure it's at and how long it has run, with the first meter of the widget OMP keeps of
    its output drawn as a bar, its stats and the stage it's at;
  - OMP's to-do list and subagents in a card above the reply box, as OMP's TUI shows them above its
    prompt: the tasks closed of all with a bar, the active phase (Roman-numbered) with its tasks
    (ticked, turning while in progress, crossed out when abandoned) and the phases after it with
    their counts; then each subagent at work with its kind, how long it has run and the intent of
    the tool it ran last. Its title folds it to one line with the task at hand. The list goes when
    OMP's TUI dismisses it (by hand, or a while after the last task closed); a subagent goes when
    its reply ends its turn. The card folds while a question card shows;
  - a question card above the reply box when the agent asks something;
  - a reply box that grows to four lines, with a button that opens the system's file picker for
    files (Herdr 0.1.18 and newer), a round send button in the theme's accent (a Stop button
    while the agent works) and a line under it naming the terminal it sends to, led by the
    agent's status where its log tells it (OMP: model, thinking level, context, cost);
  - what the chat has to say about something you did (a message that couldn't be sent, a prompt
    that changed under your click) as a red line under the conversation, for 30 s or until your
    next message, whatever is read meanwhile;
  - a jump-to-bottom button when the newest message is off screen.
- **Empty chat:** herdr's logo with "Opening this … conversation…", "Waiting for this …
  conversation to start." or "No messages in this session yet."

Colours come from the active theme; icons are the mod's own SVGs in the theme's text colour.

## How it behaves

- **Agents:** a terminal gets the toggle when its program has an adapter in `harnesses/` (see
  Adding an agent below). Every other tab shows its terminal.
- **View:** a new agent session opens on Chat. Each session keeps the view it was left in, across
  restarts (the latest 200, shared key `herdr-chat.views`).
- **Sending:** Enter sends, Shift+Enter starts a new line, ↑ and ↓ move between lines. The text
  reaches the live terminal as plain typing (`hc send` from the agent's machine, without hc's
  `<hc from="…">` wrapper). A send that can't be delivered puts the text back in the box.
  If you've started another draft by then, **Restore draft** switches between the two, including
  their attachments. A switch of tabs saves the draft immediately.
- **Dictation:** on Linux and macOS, click the microphone beside Send. Wait for **Recording**,
  speak and click again to insert editable text at the cursor. It never sends. Cancel with Esc
  or **Cancel**. There is no recording time limit. Switching chats or hiding Chat cancels it.
  The microphone belongs to the computer showing Herdr, even in a remote conversation. It needs
  OMP with dictation support on that computer. The click enables speech recognition for this
  recording only, using OMP's language and model settings. A local model may download on first
  use. A cloud model sends audio to its provider.
- **Find:** Ctrl+F (Cmd+F on macOS) searches loaded prompts, replies and code, not tool logs.
  Enter goes to the next match. The arrows go in either direction and Esc closes search.
- **Prompts:** outside search, the header arrows or Alt+Up and Alt+Down jump between prompts.
  Right-click a prompt or choose **Edit as new** on a selected prompt to reuse it. This keeps
  the current draft and doesn't change history. Review it before sending.
- **Copy:** Ctrl+Shift+C (Cmd+Shift+C on macOS) copies the last completed answer.
- **Keyboard:** the reply box has the keyboard whenever the chat comes to show an agent: when the
  app starts, on a switch to Chat, and on a switch to another space, tab or agent. It isn't taken
  back after that: a click in the conversation, to select and copy, keeps it there.
- **Stop:** while the agent works, the send button stops it (also Esc). A message the agent hands
  back on Stop returns to the reply box.
- **Files:** use the paperclip or drop one or more files on the chat. Each document shows its name
  and size. The chat keeps a copy with the draft and sends it unchanged to the terminal's machine,
  giving the agent the path there. Removing a draft attachment never removes the original.
- **Images:** attach png, jpg, gif or webp files the same way, or paste one with Ctrl+V. Images over
  250 KB are shrunk, placed beside the agent's terminal with `hc put`, and attached the way each
  agent attaches images: Claude Code as an `@path` mention, Codex as a pasted path, Pi, OpenCode
  and OMP as the plain path. Images in the conversation show as thumbnails, fetched from the agent's
  machine. Click a thumbnail to open the image. Switch between Fit and Actual size, use the
  left and right arrows for a group of images and Esc to close. When the original is gone,
  the viewer identifies a cached preview. Remote previews retry after a broken connection.
- **Questions:** when an agent asks a question with choices, the card lists them: ↑↓ move, Enter
  or a click answers, multi-select questions tick rows, multi-step questions step through, and
  Claude Code's previews show beside the options. The card folds to one line. Each key is sent
  only while the screen still shows the same question. The screen is judged on its last 4000
  characters after each line's end padding is dropped and a picture's cells become one word. Other
  prompts show the screen's last lines with key buttons.
- **OMP's ask form:** the card shows the whole form as OMP wrote it: its text, lists, tables and
  pictures (copied from the agent's machine), and every field at once, radio buttons and checkboxes
  as rows with OMP's own "Other" answer, a `<select>` as rows too, inputs and textareas as text
  boxes. It's filled in in the card and sent with Submit, after the checks OMP makes on Submit; a
  form of one radio question is sent by picking its answer. A form half filled in is kept while
  another session is shown. The form comes from the session's log (`prompt.form: "log"`: the
  reader's `ask` is the waiting call's HTML, which `model/ask-html.js` reads as OMP's own parser
  does), not off the screen, so it's the same whichever OMP drew it. The answers go into the form
  in OMP's terminal, typed there through `hc attach` (`model/ask-form.js`): every field is set to
  what the card shows, whatever the terminal's form held, and Submit is pressed only once the
  form's cursor has reached it. Checkboxes can only be flipped, so each group's boxes are read off
  the screen first, with the cursor on the group's last stop (where OMP 19, which folds every
  field but the one in focus, shows it whole) and only from rows that carry the group's own
  labels. OMP redraws a waiting question some 30 times a second, so the screen never pauses: the
  keys go in as few writes as the form allows, each given a moment rather than a quiet screen,
  and what's read back is read again when it predates them. OMP 18.22, 19 and 19.4 take the same
  keys, but 19.4 ignores an arrow away from a row with an editor of its own (a text field, an
  Other row, a dropdown) in the write that brought the cursor there, so the writes are cut there,
  and it takes any change to a radio group's Other, even emptying it, for a pick of the Other: a
  group answered with an option leaves its Other as it is.
  A message sent from the reply box while a form waits is sent in place of an answer (Esc first,
  so it isn't typed into the form). On Windows the card shows the screen's last lines instead.
- **OMP side questions:** send `/btw <question>` or `? <question>` for a collapsible answer above
  Reply. Cancel stops the side question; Copy copies the answer. Open History or submit `/btw`
  alone to browse this session's topics. Pick one and use **Follow up** to continue it without
  putting the question in the main conversation. The main draft stays in Reply. While OMP has
  its history open in the terminal, close the panel before sending that draft.
- **OMP's other prompts:** OMP draws them in a box, and the card reads the box off the screen
  (`prompt.boxed`). While OMP says it waits on a choice (a tool approval, a confirmation, a plan's
  review, an extension's list such as its prompt to spend a saved rate-limit reset), the card lists
  the box's choices, each with the description OMP draws under it, under its title and what it says,
  and a click moves the cursor there and presses Enter. A list too long for its dialog shows as the
  window of it the dialog shows: the card says whether more choices lie above or below it and gives
  ↑ and ↓ to move it, and the count under the window ("(3/20)  Type to search") is no choice. A box
  without choices shows as its own lines, with key buttons: a text box; a console waiting for
  input (`bash` with `pty`), which OMP
  reports as working; and a picker a command run from the chat opened (`/settings`, `/resume`,
  `/tree`, `/model`), which OMP doesn't report at all, so an idle OMP's screen is read after such a
  command and for as long as the box stays. A message from the reply box isn't typed into a list
  of choices or a picker, where Enter picks the row under the cursor whatever was typed ("wait,
  not yet" answered a confirmation with Yes, on OMP 19.2): it stays in the reply box, and the line
  under the box says why. An approval takes it (OMP denies the call and reads the message), and so
  does a console, whose program gets it. A plan's review shows the plan itself above its choices,
  as markdown from the plan's file, which the log names (the dialog shows a screen's worth of it).
  An approval whose box can't be read as choices any more (OMP drew its dialog anew) is drawn from
  the log instead: the tool and what it would run, with Approve, which presses the key that
  approves wherever the dialog's cursor is (Ctrl+Q), and Deny (Esc); its other choices stay in the
  terminal. A login that waits for the browser shows nothing: OMP reports no wait for it.
- **Skills and commands:** typing `/` (also `$` on Codex, `@` on OpenCode) opens the agent's
  skills, a list that scrolls with the wheel or ↑↓: ↑↓ choose, Enter or Tab insert, Esc closes. OMP
  lists all its slash commands instead, as its RPC mode reports them (`omp --mode rpc --no-session`,
  run for a moment in the terminal's folder), and after a command and a space offers what can
  follow it: `/effort`'s levels, `/switch`'s models, other commands' subcommands. Without OMP to
  ask, its skills show as `/skill:` commands.
- **Status line (OMP):** the session's model, thinking level, how full its context is and what its
  replies cost, read from its log. The model is the one in use: one chosen for this session only
  (`/switch`, the TUI's model cycling, plan and prewalk hand-offs, a retry's fallback) until the
  default role changes again, as OMP itself restores it. Clicking the model or the level lists the
  choices, the current one selected; a list longer than eight rows (the models) has a search field
  that takes the keyboard and matches names and descriptions. Picking one sends `/switch <model>`
  or `/effort <level>` to the terminal and leaves the draft alone. Typing in the reply box, a
  second click or Esc closes the list. Not clickable while the agent waits on a question.
- **One draft:** on Linux and macOS, the reply box and the agent's own input box share one draft,
  images included, as you switch between Chat and Terminal.
- **Reading:** each session log is found once and remembered. The first read takes its last 24 MB
  (up to 400 entries), and later reads take what was added. An agent is read again whenever herdr
  reports a change in it (that agent alone, then a second and four seconds later, since its log
  trails the report), whenever the shown agent's log folder changes (the watch on the folder
  shown before is released, since herdr watches at most 64 folders for all mods), and the working
  agent on screen every 1.5 s. Another machine's folders can't be watched, so an idle agent there
  is read every 5 s while it's on screen: a model switched in its terminal changes nothing herdr
  reports. An agent that says itself when its logs grow isn't asked like that, nor for what herdr
  reports of it: OMP's extension keeps their size in a label on its terminal (`herdr-chat.log`),
  herdr hands a label on to every client at once, and the chat reads when it changes (at most
  once a second), and otherwise every 20 s, in case a change went unsaid. A read that brings new
  entries under an unchanged label shows the signal isn't working, and the agent is asked every
  few seconds again until the label changes. While the system isn't presenting the app's window
  (Herdr 0.1.18 and newer say: minimised, hidden, on another Space or fully covered on macOS,
  unmapped on X11, suspended by the compositor on Wayland), nothing is read or drawn, and what
  changed is caught up with when it's back. The 32 most recent conversations stay in memory, so
  switching back is instant.
- **Following:** the chat stays at the bottom while you're there. Scroll up and it keeps your
  reading position, including when you switch away and back to a recently viewed conversation.
- **Seen:** an agent that finished while nobody watched is "done" until someone looks at it. Herdr
  counts a terminal on screen as looked at, and the chat hides the terminal, so the chat does the
  same for the agent it shows: in the active window it writes that agent's turn to the terminal's
  `herdr.seen` label, once a turn while it stays in view, and "done" turns "idle" as it does in
  the terminal. An agent in another tab, or in a window that isn't in front, stays "done".
- **Highlight:** selected text, in the chat and in herdr's text boxes, and the bar behind inline
  code in replies use a dimmed accent.
- **Quoting:** Ctrl+Shift+V in the reply box (Cmd+Shift+V on macOS) puts what was last copied at
  the top of the reply as a quote, the draft after it: select a passage of a reply, copy it, quote
  it.
- **Commands:** the palette has the chat's commands, and keys.json takes them as
  `herdr-chat:<command>`: `chat` and `terminal` show that view of the agent in front, `reply` puts
  the keyboard in the reply box, `quote` does what Ctrl+Shift+V does, and `stop` stops the agent.
  `find`, `previous`, `next`, `copy` and `edit` are also available in Chat.

## Built from

**Layout** `layouts/herdr-chat.json`: `main` with its tab block inside the `chat-view` stack above.
The swap is `layout.select { stack: "chat-view", child: "chat-panel" | "terminal-panel" }`, since
the terminal itself belongs to the layout. The same mod runs twice: as the chat
(`props.role: "chat"`) and as the terminal's pane header (it gets `{ pane, terminal }`).

**Mod** `mods/herdr-chat/` (`mod.json` places it nowhere, `"place": "none"`, and names its palette
commands):

| Path | Role |
|---|---|
| `main.js` | the chat view: sessions, timers, header, list, card and composer, Stop |
| `header.js` | the terminal pane header with the toggle |
| `common.js` | session keys, each session's view, `layout.select` |
| `components/` | `chat-list.js` (rows, measuring, following), `question-card.js`, `ask-form.js` (OMP's ask form, filled in and sent), `composer.js` (reply box, drafts, images, sending, status line), `session-reader.js` (reading and keeping conversations), `skill-menu.js` (skills, commands and their choices) |
| `model/` | pure data, free of gpui and herdr imports: transcript folding, session state, status line, the to-do list and subagents card, the live activity, prompt parsing, OMP's ask form (its HTML read, and the keys that fill it in), the dimmed highlight, what the chat told the person, caret, hash |
| `ui/` | `primitives.js` (icons, buttons, badges, toggle), `rows.js` (each conversation row), `hud.js` (the to-do list and subagents card) and `live.js` (the live activity under the working spark) |
| `harnesses/` | one adapter per agent: label, image style, drafts, prompt options, input box, skills, reader. All agent-specific behaviour lives here |
| `readers/` | the session reader in Python 3.6+, one file per agent beside `common.py` and `main.py`, joined in `manifest.json` order |
| `terminal.js`, `platform.js` | the target agent and its screen; Windows and Unix differences |
| `images.js`, `prepare-image.sh` / `.ps1` | image previews: where they go, shrinking, the clipboard; pictures an agent shows in its replies and ask forms, copied into `cache/herdr-chat/pictures/` |
| `input-box.py`, `send.ps1` | the agent's own input box, and keys typed as a terminal sends them, through `hc attach` (Linux and macOS); sending on Windows |
| `diagrams.js`, `prepare-svg.py`, `vendor/pele/` | static SVG and Mermaid through [Pele](https://github.com/obsidianmd/pele), pinned in `package.json` and copied into `vendor/` |
| `icons/` | the mod's SVG icons |

**OMP extension** `omp/herdr-chat-live.ts`, outside the mod: run by OMP itself, it keeps what the
agent is doing right now in `<session>/__live.json` beside its log, and the size of the session's
logs in a label on OMP's terminal (see Adding an agent).

**Harness** `scripts/harness.sh` with `scripts/harness-agent.py`, outside the mod: a second Herdr
to try the mod in (see Notes for building it).

## Watch out

**What it accesses:**

- runs programs, on this computer and on other machines (`exec(…, { on })`): `python3` (`py -3`
  or `python` on Windows), `hc` (`send`, `keys`, `interrupt`, `put`, `get`, `ls`, `exec`, `read`,
  `attach`, including `attach --observe`), `sh`, `env`, `rm`, `find`, `powershell.exe`, the
  clipboard tools (`wl-paste`, `xclip`, `pngpaste`) and ImageMagick or `sips`, and `omp --mode rpc
  --no-session` for OMP's commands and models (no session is written). The reader travels
  with each run, so other machines need only Python 3 and `hc`;
- reads the agents' session logs (`~/.claude`, including `~/.claude/sessions`, `~/.codex/sessions`,
  `~/.pi/agent/sessions`, `~/.omp/agent/sessions` and OMP's `~/.omp/agent/terminal-sessions`,
  OpenCode's database), OMP's live file beside its log, their skill folders, terminal screens, and
  the process list, to find which session runs in each terminal;
- its OMP extension, where installed, writes only `<session>/__live.json` beside each OMP session's
  log (thinking and tool output included, readable by the user alone) and removes it when OMP
  closes the session; in a herdr-core terminal it also runs `hc label` on its own terminal, to keep
  the size of the session's logs in the label `herdr-chat.log` (two numbers, removed with the
  session), which every herdr client of that machine can read;
- types into terminals and stops a working agent with its own stop key; sets one label on the
  terminal of the agent in view (`herdr.seen`, through `hc label`);
- reads the plan file an OMP session's log names for a plan's review (20,000 characters of it),
  the clipboard's text when you quote it, and opens the system's file picker when you click the
  attach button;
- writes draft attachments, image copies and drawn diagrams under `cache/herdr-chat/` in the Herdr home, and deletes
  its own files there after a day (delete that folder along with the mod to remove everything);
- sets the app's `accent` and `selection` colours to a dimmed accent while it runs, so selected
  text stays visible in herdr's text boxes and inline code in replies stays readable (gpui's
  markdown draws a bar in the accent behind it). Theme files stay as they are;
- works entirely offline.

**Notes for building it:**

- **Windows command line:** the reader is longer than Windows' 32,767-character command line, so on
  Windows the mod loads it from `readers/` for local agents and sends it zlib-compressed to other
  machines. Elsewhere it's sent whole.
- **Windows processes:** the reader walks a terminal's processes through `kernel32` on Windows and
  `/proc` or `ps` elsewhere. Python on Windows ends lines with `\r\n`, so split batch output on
  either.
- **Binary files:** read a written image back to confirm its size before using it.
- **Thumbnails and pictures:** `image()` draws files inside the herdr home, so each preview is a
  copy in `cache/herdr-chat/sent/`, and each picture an agent shows one in
  `cache/herdr-chat/pictures/`. gpui's markdown view draws no images, not even from a file or
  a web address, so a reply is split around its pictures and each is drawn as a row of its own.
- **Diagrams:** write the theme's colours into Pele's SVG directly; herdr's SVG renderer draws
  inline colours.
- **List rows:** handle clicks with the virtual list's `on_item_click`.
- **↑ and ↓:** bind them in the textarea's `Input` context, and read the caret with
  `selected_range()` (Herdr 0.1.16 and newer).
- **Selections:** `on_selection_change` can't be set on text inside a virtual list's rows (Herdr
  0.1.18 refuses it there, and the row isn't drawn), so a quote comes from the clipboard.
- **A hidden window:** check `window()?.visible` (Herdr 0.1.18) from the timer and skip the work
  while it is false; before that version there is no such field, and the window counts as shown.
- **Trying it out:** `scripts/harness.sh up` starts a second Herdr that shares nothing with the one
  in use: its own home (a copy of this mod and layout), its own core and session, a second core
  as the machine `far` (added with `hc machine add --via`, so reads go the way they do to a real
  other machine), an X display of its own (Xvfb) and no session bus, so nothing it opens lands on
  your desktop. `agent` starts a stand-in that writes an OMP log, reports a status and marks its
  log on order (`tell <terminal> 'say …'`, `'state blocked permission …'`, `'mark'`, `'show
  <file>'` for a screen), `omp` the real OMP with this repository's extension and its memory off;
  `shot`, `click`, `type` and `key` (xdotool) drive the window, `hide` and `show` unmap it, and
  `log` is the app's log, where the mod says each read while `herdr-chat.debug` is set in
  shared.json (the harness sets it): `log | grep '\[herdr-chat\]'` counts them. It needs Xvfb,
  xdotool, jq and python3. `down` stops only the processes whose environment names the harness's
  folder: never stop a Herdr by name, the one in use has the same.
- **`herdr-app check`:** it runs `init()` for real, so the view starts no reads, timers or theme
  change while `checking()` says so, and the composer leaves the image cache alone.
- **Sizes:** measured sizes include the app's zoom and layout sizes take unzoomed px, so every
  measured size goes through `measure.js`.
- **Theme colours:** `set_theme` restarts every mod copy, so apply it from a timer and only when
  the colour changed. Herdr sets its own component theme when it next draws: after the system
  switches light and dark behind a hidden window (macOS does it at sunrise and sunset), `cx.theme()`
  is still the other look's while `theme()` is the new one. Written back then, it stays, and
  replies and prompts are drawn in the other look's text colour. So set it only while its
  background and foreground are the app's (`model/highlight.js`).
- **An attach's colours:** `hc attach` asks its terminal for its colours (OSC 10, 11, 12), and
  herdr-core takes the answers for the look of the terminal it shows. Leave them unanswered when
  typing through an attach of your own (`input-box.py`): answered white on black, every attach
  told the program in a light window that its terminal had turned dark, and light again at the
  detach. `attach --observe` reports nothing either way.
- **Sending:** send from the agent's machine without `HC_TERMINAL_ID` and `HC_SCOPE`, so the text
  arrives as plain typing.
- **The keyboard:** a switch of space, tab or agent leaves the reply box without the keyboard, and
  what is typed then reaches neither the box nor the terminal (Herdr 0.1.18); a new copy of the
  mod starts without it too. So the composer asks for it each time the session Chat shows changes.
- **Seen:** Herdr marks an agent seen only while its terminal is drawn (the tab block, an agent
  block, a peek); a mod showing the agent doesn't count. Write `herdr.seen=<turn>` yourself, by the
  label's rules: only to raise it or when it's missing, and once a turn per look, so a "mark
  unread" from another client holds. Herdr's "finished" sound and toast still follow its own
  count, so they play for an agent you watch in the chat.
- **Debug files:** write them outside the mod's folder, since any write inside reloads the mod.
- **Its name:** `mods/herdr-chat/` is written into its paths (`platform.js`, `common.js`,
  `terminal.js`, `components/session-reader.js`) and its shared keys start with `herdr-chat.`,
  so a renamed copy needs those changed too.
- **Agent logs:** Codex continues a resumed session in its older logs and splits long ones into
  parts, and writes its reviewer's logs beside them (read only the session's own). Claude Code logs
  messages sent mid-turn as `queued_command` attachments. A resumed Pi keeps writing to its first
  file. An OMP log is a tree whose conversation is the branch ending at the newest entry; side
  records (model usage) name that end in `activeLeafId` without moving it.
- **Adding an agent:** a `harnesses/<id>.js` adapter listed in `harnesses/index.js`, and a
  `readers/<id>.py` registering `READERS["<id>"]` listed in `readers/manifest.json` before
  `main.py`. `tests/harnesses.mjs` checks that agent names stay inside `harnesses/`. An adapter's
  `prompt` says how the agent's questions are read off its screen (`byNumber`, `columns`, `notes`),
  or that its form comes from its log (`form: "log"`) and its other prompts are dialogs in a box
  (`boxed`: a rounded frame, rules between its sections, its keys named at its foot). A reader can
  set `state["status"]` for the status line: `model` (or `inferredModel` until one is logged),
  `effort` with the `level` in force, `context` (None when unknown) and `cost`. The chat keeps the
  latest of each and adds up each read's `cost`. OMP's reader follows OMP's own rules: the default
  role's model, the context as `calculateContextTokens` counts it, reset by a compaction. For the
  card above the reply box it also sets `todo` (the entry that set the list, and its phases, rebuilt
  as `canonicalTodoPhases` does), `todoHud` (the entry OMP's TUI dismissed or revealed), `ask` (the
  ask call waiting for an answer: its id and its form's HTML; None once its result, the person's
  message or a later reply ends the wait), `approval` (the call OMP asks leave for, from its
  `tool_approval_requested` entry: its id, tool and what it would run; None at
  `tool_approval_resolved`, and at the next reply or message of the person, since an OMP that died
  asking logs no resolution; the adapter's `prompt.approve` is the key that approves it), `plan`
  (the plan a `propose` result puts up for review: its title and its file's text; None once the
  person writes or plan mode ends) and, on
  every read, `agents`: the subagents in their own logs (`<session>/<id>.jsonl`, not OMP's `__` side
  logs) whose latest message isn't a reply that ended their turn (OMP writes `session_exit` only
  minutes later) and that began after the OMP in the terminal started, since one an earlier OMP left
  open was cut off. An agent on another machine waiting on its subagents is read
  every 1.5 s. An agent that can list its commands registers `COMMANDS["<id>"]` and sets
  `skills.commands`; the adapter's `status` names the commands the status line's model and level
  run. An adapter's `live` names the file, in the folder named after the session's log, where the
  agent keeps what it is doing right now (`model/live.js` reads it: `kind` thinking, text, call,
  tool or idle, with `tool`, `intent` and `text`, and `jobs`, the background jobs a tool's update
  reports, as OMP's `wait` does); the chat reads it every 0.3 s while the agent
  works (1 s on another machine, 3 s while there is no file). OMP writes it through
  `omp/herdr-chat-live.ts`, since OMP logs a message only once it ends. An agent on another machine
  can also say when its logs grow, so the chat needn't ask: a label `herdr-chat.log` on its own
  terminal (`hc label $HC_TERMINAL_ID herdr-chat.log=<anything that changes with the logs>`, a
  millisecond's work), set at most twice a second and removed when the session ends. The chat
  reads it as `logMark` (`terminal.js`) and follows `LogSignal` (`model/session.js`).

**Platform notes:**

- The chat shows the last 24 MB of each session log.
- On Windows, the draft lives in the reply box, a question card shows long previews in part with a
  count of the remaining lines, a multi-select's own-answer row is typed in the terminal, OMP's ask
  form shows as the screen's last lines, and Codex receives a pasted image as its path.
- OpenCode is read from its `session_v2` tables.

## Done when

- `herdr-app check ~/.config/herdr-app/mods/herdr-chat` passes (Herdr 0.1.16 or newer) and
  `herdr-app status` shows no errors on the `herdr-chat` layout.
- `npm test` passes on Linux or macOS.
- A new tab for each supported agent opens on its chat, with the toggle in the header;
  Terminal brings the terminal back, and each session keeps its view after a restart.
- A message sent from the chat reaches the terminal as plain text, and the reply appears as it's
  written.
- An agent on another machine shows its conversation the same way.
- An OMP session on another machine, started with the extension, has `herdr-chat.log` among its
  terminal's labels (`hc get <t>`); a reply shows in the chat within a second of its log growing,
  and while nothing changes the log is read once in 20 s.
- A pasted screenshot shows as a thumbnail and reaches the agent as an image.
- A picture an agent looked at with a tool shows under the step's group, also once the file it
  read is gone.
- A question with choices shows as a card, and answering it in the chat answers it in the terminal.
- An OMP ask form shows whole in the card, and Submit there submits it in the terminal with the
  answers the card shows (OMP 18.22, 19 or 19.4).
- An OMP approval or confirmation shows as a card with its choices, a click there answers it in
  the terminal, and a message sent while a confirmation shows stays in the reply box.
- An OMP plan's review shows the plan's text above its choices, and a click on a choice answers
  the review in the terminal.
- OMP's prompt to spend a saved rate-limit reset shows as a card with its four choices and their
  descriptions, and a click on one answers it in the terminal.
- An OMP list longer than its dialog shows as a card with the choices in its window and says where
  the rest lie; the count under the window isn't one of the choices.
- While OMP waits on a background job, the job shows under the working spark with its widget's
  progress, as OMP's terminal shows it, and its running time moves on with the clock.
- In the harness (`scripts/harness.sh`), `log | grep '\[herdr-chat\]'` shows: one read for a reply
  an agent on `far` writes and marks, none for a status it reports once it has marked its log, a
  read of that agent alone when another one's status changes, and none at all while the window is
  hidden (`hide`), with the conversation caught up after `show`.
- A message refused while a confirmation shows leaves a red line under the conversation that is
  still there ten seconds later.
- `herdr-app do herdr-chat.terminal` shows the terminal and `herdr-app do herdr-chat.chat` the
  chat; Ctrl+Shift+V in the reply box quotes the copied text.
- After the app starts, and after a switch to another agent's chat (a click in the Agents list,
  `herdr-app do space.select`), what is typed lands in the reply box without a click.
- A mermaid block shows as a diagram in the theme's colours.
- A picture in an agent's reply shows in it, from this machine or another.
- On OMP, `/` lists its commands, `/effort ` offers its levels, and picking a model in the status
  line switches the session's model, which the line shows once OMP has logged it.
- Changing the theme changes the chat's colours, also when the system switches light and dark
  while the window is hidden.
