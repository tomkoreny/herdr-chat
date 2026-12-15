# OMP for herdr-chat's session reader. Joined after pi.py (see
# readers/manifest.json), whose words_of and shown_on it reuses.

def omp_call(name, inp):
    inp = inp if isinstance(inp, dict) else {}
    intent = short(inp.get("i"), 80)
    if name == "bash": return {"k": "shell", "d": short(inp.get("command"), 400)}
    if name == "read":
        p = str(inp.get("path", ""))
        return {"k": "image" if re.search(r"\.(png|jpe?g|gif|webp)$", p, re.I) else "read", "d": leaf(p.split(":")[0]) or intent}
    if name in ("edit", "write"): return {"k": "edit", "d": leaf(inp.get("path")) or intent or name, "n": 1}
    if name in ("grep", "glob"): return {"k": "search", "d": short(inp.get("pattern") or inp.get("path"), 200) or intent}
    if name == "todo":
        ops = inp.get("ops") if isinstance(inp.get("ops"), list) else [inp]
        said = [": ".join(s for s in (str(o.get("op") or ""), short(o.get("task") or o.get("phase"), 120)) if s) for o in ops if isinstance(o, dict)]
        return {"k": "todo", "d": "; ".join(s for s in said if s) or intent}
    if name == "task":
        tasks = [t for t in (inp.get("tasks") if isinstance(inp.get("tasks"), list) else [inp]) if isinstance(t, dict)]
        names = [str(t.get("name") or t.get("id") or t.get("agent") or "") for t in tasks]
        return {"k": "agent", "d": short(", ".join(n for n in names if n), 200) or intent, "n": max(1, len(tasks))}
    return {"k": "other", "d": (name + ": " + intent) if intent else name}

def omp_tty(pid):
    """The terminal a process reads from, named as OMP names its crumb: pts-3 on Linux, ttys012 on macOS."""
    if os.path.isdir("/proc"):
        try: tty = os.readlink("/proc/%d/fd/0" % pid)
        except OSError: return None
        return "pts-" + tty[len("/dev/pts/"):] if tty.startswith("/dev/pts/") else None
    try:
        import subprocess
        tty = subprocess.run(["ps", "-o", "tty=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
    except Exception: return None
    return tty if tty.startswith("ttys") else None

def omp_crumb(since=None):
    """The session OMP itself recorded for this terminal, even before its first journal write.

    OMP writes ~/.omp/agent/terminal-sessions/<pty> whenever a session starts or
    changes: the folder on the first line, the session file on the second. A
    file older than the terminal belongs to an earlier owner of that pty."""
    if since is None: since = A.created / 1000 - 10
    for pid in terminal_pids():
        name = omp_tty(pid)
        if not name: continue
        crumb = os.path.join(HOME, ".omp", "agent", "terminal-sessions", name)
        try:
            if os.path.getmtime(crumb) < since: return None
            with open(crumb, encoding="utf-8", errors="replace") as f: lines = f.read().split("\n")
        except OSError: return None
        return lines[1] if len(lines) > 1 else None

def omp_folders(cwd):
    """Where OMP keeps a folder's sessions: named after the folder, relative to home when inside it."""
    names = []
    if cwd == HOME or cwd.startswith(HOME + os.sep):
        names.append("-" + re.sub(r"[\\/:]", "-", cwd[len(HOME):].lstrip("\\/")))
    names.append("-" + re.sub(r"[\\/:]", "-", cwd.lstrip("\\/")))
    return [os.path.join(HOME, ".omp", "agent", "sessions", n) for n in names]

def find_omp():
    path = omp_crumb()
    if path: return path if os.path.isfile(path) else None
    # No crumb to go by (Windows, an OMP that keeps no session): the newest log of the terminal's folders.
    since = A.created / 1000 - 10
    files = set()
    for cwd in candidate_cwds():
        for folder in omp_folders(cwd):
            files.update((os.path.getmtime(fp), fp) for fp in glob.glob(os.path.join(folder, "*.jsonl")))
    files = [f for f in files if f[0] >= since]
    if not files: return None
    newest = max(files)
    if A.known and newest[1] == A.known: return A.known
    if A.screen:
        screen = words_of(A.screen)
        hits = [f for f in files if shown_on(f[1], screen)]
        return max(hits)[1] if hits else None
    if len(files) > 1 or A.peers:
        state["need"] = "screen"
        return None
    return newest[1]

def omp_btw_file(path):
    """Like OMP's store, don't follow links, and preserve title whitespace."""
    if os.path.islink(path) or not os.path.isfile(path): return None
    try:
        with open(path, encoding="utf-8", newline="") as f: return f.read()
    except (OSError, UnicodeError): return None

def omp_btw_label(record):
    """btwQuestionText: OMP shows attached images as numbered chips (Herdr's Nerd Font preset)."""
    images = record.get("images")
    if not images: return record["question"]
    def chip(m):
        n = m[1] or m[2]
        return "\uf03e #" + n if len(n) <= 16 and int(n) <= len(images) else m[0]
    return re.sub(r'\[Image #([1-9][0-9]*)(?:,[^\]\n]*)?\](?: attachment://\1)?|<IMG\s+id="([1-9][0-9]*)"[^>]*/>', chip, record["question"])

def omp_btw_turn(turn, since):
    """Only the text fields go over the wire, never an image or its data."""
    if not isinstance(turn, dict) or not isinstance(turn.get("question"), str) or not isinstance(turn.get("answer"), str): return None
    created, status = turn.get("createdAt"), turn.get("status")
    if type(created) not in (int, float) or not 0 <= created <= 8640000000000000: return None
    if status not in ("running", "complete", "cancelled", "error", "interrupted"): return None
    if status == "running" and created < since: status = "interrupted"
    result = {"question": turn["question"], "answer": turn["answer"], "status": status, "createdAt": created}
    if isinstance(turn.get("error"), str): result["error"] = turn["error"]
    return result

def omp_btw(wanted):
    """History belongs to this terminal alone. Never guess from the cwd or a previously read log."""
    topics = []
    result = {"path": "", "topics": topics, "turns": []}
    if A.app != "omp" or not A.pid: return result
    # ps reports elapsed time in whole seconds. A previous OMP's unfinished turns are not live.
    since = max(A.created / 1000, omp_started() or 0) - 1
    path = omp_crumb(since)
    if not path or not os.path.isabs(path) or not path.endswith(".jsonl"): return result
    result["path"] = path
    root = path[:-len(".jsonl")]
    folder = os.path.join(root, "btw-history")
    if os.path.islink(root) or os.path.islink(folder): return result
    try: names = os.listdir(folder)
    except OSError: return result
    titles = {n for n in names if n.endswith(".title")}
    since_ms = since * 1000
    selected = None
    for name in names:
        match = re.fullmatch(r"entry-([a-zA-Z0-9][a-zA-Z0-9_-]{0,127})\.json", name)
        if not match: continue
        topic = match[1]
        record = loads(omp_btw_file(os.path.join(folder, name)) or "")
        if not isinstance(record, dict) or record.get("id") != topic: continue
        follow = record.get("followUps", [])
        if not isinstance(follow, list) or not isinstance(record.get("images", []), list): continue
        thread = [omp_btw_turn(record, since_ms)]
        thread.extend(omp_btw_turn(t, since_ms) for t in follow)
        if None in thread: continue
        sidecar = "entry-" + topic + ".title"
        title = omp_btw_file(os.path.join(folder, sidecar)) if sidecar in titles else None
        topics.append({"id": topic, "title": title if title is not None else omp_btw_label(record),
                       "question": record["question"], "status": thread[-1]["status"],
                       "createdAt": record["createdAt"], "count": len(thread)})
        key = (-record["createdAt"], topic)
        if topic == wanted or (not wanted and (selected is None or key < selected)):
            selected, result["turns"] = key, thread
    topics.sort(key=lambda t: (-t["createdAt"], t["id"]))
    return result

def omp_entry(o):
    m = o.get("message") or {}
    role = m.get("role")
    content = m.get("content") or []
    if role == "user":
        said = re.sub(r'(?s)<skill name="([^"]+)"[^>]*>.*?</skill>\s*', r"/skill:\1 ", content_text(content))
        add_message("user", "", *placed_images(said))
    elif role == "assistant":
        for c in content if isinstance(content, list) else []:
            if not isinstance(c, dict): continue
            if c.get("type") == "text": add_message("assistant", "final", c.get("text"))
            elif c.get("type") == "thinking": add_reasoning(c.get("thinking"))
            elif c.get("type") == "toolCall": add_call(omp_call(str(c.get("name", "")), c.get("arguments")), str(c.get("id", "")))
    elif role == "toolResult":
        text = "\n".join(str(c.get("text", "")) for c in content if isinstance(c, dict) and c.get("type") == "text")
        set_output(str(m.get("toolCallId", "")), text, omp_pictures(m))

def omp_pictures(m):
    """The pictures a tool's result carries (a picture it read, a screenshot), as files on this machine: for each, the copy OMP keeps of what
    the model saw, which the log names (blob:sha256:<digest>, in ~/.omp/agent/blobs) and which a later change to the file read doesn't
    touch; for a result with one picture whose copy is gone, the file it was read from while that is still there."""
    blocks = [c for c in m.get("content") or [] if isinstance(c, dict) and c.get("type") == "image"]
    details = m.get("details") if isinstance(m.get("details"), dict) else {}
    media = details.get("mediaPath") if len(blocks) == 1 else None
    found = []
    for c in blocks:
        ref = re.fullmatch(r"blob:sha256:([0-9a-f]{64})", str(c.get("data", "")))
        blob = os.path.join(HOME, ".omp", "agent", "blobs", ref.group(1)) if ref else ""
        if blob and os.path.isfile(blob): found.append(blob)
        elif isinstance(media, str) and os.path.isfile(media): found.append(media)
    return found

def parse_omp(path):
    """An OMP log is a tree: each entry names its parent, and the conversation is
    the branch that ends at the newest entry. Entries carrying `activeLeafId`
    are side records (model usage) that name that end without moving it.
    Entries read since the last pass must continue the branch; when one starts
    another (/tree, a rewind), the whole log is read again."""
    nodes = []
    for line in read_tail(path):
        if '"id":"' not in line: continue
        o = loads(line)
        if isinstance(o, dict) and o.get("id") and o.get("type") != "session": nodes.append(o)
    if state["fresh"]:
        by = {o["id"]: o for o in nodes}
        tip = (nodes[-1].get("activeLeafId") or nodes[-1]["id"]) if nodes else ""
        live, x = set(), by.get(tip)
        while x and x["id"] not in live:
            live.add(x["id"])
            x = by.get(x.get("parentId"))
        branch = [o for o in nodes if o["id"] in live]
    else:
        tip, branch = A.leaf, []
        for o in nodes:
            end = o.get("activeLeafId")
            if not tip or (end or o.get("parentId")) != tip:
                A.offset = 0
                return parse_omp(path)
            if not end:
                tip = o["id"]
                branch.append(o)
    state["chain"] = tip
    for o in branch:
        omp_status(o, path)
        if o.get("type") == "message": omp_entry(o)
    agents = omp_agents(path)
    if agents is not None: state["status"] = dict(state["status"] or {}, agents=agents)

def omp_context(usage):
    """The tokens a reply's context held, counted as OMP counts them (calculateContextTokens): the
    provider's own context count where it gives one, else every token less the provider's orchestration."""
    if usage.get("contextTokens") is not None: return max(0, int(usage["contextTokens"]))
    side = usage.get("orchestration") or {}
    every = int(usage.get("totalTokens") or 0) or sum(int(usage.get(k) or 0) for k in ("input", "output", "cacheRead", "cacheWrite"))
    return max(0, every - sum(int(side.get(k) or 0) for k in ("input", "output", "cacheRead")))

# How much of a plan's text (characters) is passed on for its review, and of a call that waits for leave.
PLAN_CHARS = 20000
APPROVAL_CHARS = 4000
# What the calls begun in this pass were given, by call id: OMP logs a call's start right before it asks leave for it.
OMP_ARGS = {}

def omp_status(o, log=""):
    """What an entry tells about the session, into state["status"], as OMP rebuilds it: the model of the
    default role (`model`; until one is logged, the latest reply's as `inferredModel`), a model for this
    session only that replaces it until the default role changes again (`localModel`: /switch, the TUI's
    model cycling, plan and prewalk hand-offs, a retry's fallback; "" once a default change clears it),
    the thinking level chosen (`effort`, such as auto) and the one in force (`level`), the tokens the
    context held after the latest reply or compaction (`context`, None when unknown), what the replies
    read here cost (`cost`, which the chat adds to what earlier reads found), the to-do list (`todo`: the
    entry that set it, and its phases), whether OMP's TUI hid it (`todoHud`: the entry it judged, and
    `dismissed` or `revealed`), the ask call that waits for an answer (`ask`, see omp_ask; None once its
    result, the person's message or a later reply ends the wait), the tool call that waits for the
    person's leave (`approval`: its id, its `tool` and `what` it would run, a bash call's command or
    else the call's arguments; None once OMP logs how it was resolved, or at the next reply or message
    of the person, since an OMP that died asking logs no resolution) and the plan put up for review
    (`plan`, see omp_plan; None once the person writes or plan mode ends). `log` is the session's log."""
    m, kind, seen = o.get("message") or {}, o.get("type"), {}
    if kind == "model_change" and o.get("model"):
        role = o.get("role") or "default"
        if role == "default": seen.update(model=str(o["model"]), localModel="")
        elif role in ("temporary", "prewalk", "fallback"): seen["localModel"] = str(o["model"])
    elif kind == "thinking_level_change":
        seen["level"] = str(o.get("thinkingLevel") or "off")
        seen["effort"] = str(o.get("configured") or seen["level"])
    elif kind == "compaction": seen["context"] = int(o["tokensAfter"]) if o.get("tokensAfter") else None
    elif kind == "message" and m.get("role") == "assistant":
        usage = m.get("usage") or {}
        if m.get("provider") and m.get("model"): seen["inferredModel"] = "%s/%s" % (m["provider"], m["model"])
        used = omp_context(usage) if m.get("stopReason") not in ("aborted", "error") else 0
        if used: seen["context"] = used
        cost = float((usage.get("cost") or {}).get("total") or 0)
        if cost: seen["cost"] = (state["status"] or {}).get("cost", 0) + cost
    elif kind == "custom" and o.get("customType") == "todo_hud_state":
        d = o.get("data") or {}
        seen["todoHud"] = {"id": str(d.get("sourceEntryId") or ""), "visibility": str(d.get("visibility") or "")}
    elif kind == "custom" and o.get("customType") in ("tool_execution_start", "tool_approval_requested", "tool_approval_resolved"):
        d = o.get("data") or {}
        call, tool = str(d.get("toolCallId") or ""), str(d.get("toolName") or "")
        if o["customType"] == "tool_execution_start": OMP_ARGS[call] = d.get("args")
        elif o["customType"] == "tool_approval_requested":
            args = OMP_ARGS.get(call)
            what = str(args.get("command") or "") if tool == "bash" and isinstance(args, dict) else json.dumps(args, ensure_ascii=False) if args else ""
            seen["approval"] = {"id": call, "tool": tool, "what": what[:APPROVAL_CHARS]}
        else: seen["approval"] = None
    elif kind == "mode_change" and o.get("mode") != "plan": seen["plan"] = None
    if kind == "message":
        calls = [c for c in m.get("content") or [] if isinstance(c, dict) and c.get("type") == "toolCall" and c.get("name") == "ask"] if m.get("role") == "assistant" else []
        if calls: seen["ask"] = omp_ask(calls[-1])
        elif m.get("role") in ("assistant", "user") or m.get("toolName") == "ask": seen["ask"] = None
        if m.get("role") in ("assistant", "user"): seen["approval"] = None
        if m.get("role") == "user": seen["plan"] = None
        elif m.get("role") == "toolResult":
            plan = omp_plan(m, log)
            if plan: seen["plan"] = dict(plan, id=str(o["id"]))
    phases = omp_todo(o)
    if phases is not None: seen["todo"] = {"id": str(o["id"]), "phases": phases}
    if seen: state["status"] = dict(state["status"] or {}, **seen)

def omp_ask(call):
    """An ask call as the chat draws and answers it (model/ask-html.js): its id with its `html`, a bare string
    counted, or with the older `questions` list OMP still takes; None for a call with neither."""
    asked = call.get("arguments")
    html = asked if isinstance(asked, str) else asked.get("html") if isinstance(asked, dict) else None
    if isinstance(html, str): return {"id": str(call.get("id") or ""), "html": html}
    questions = asked.get("questions") if isinstance(asked, dict) else None
    return {"id": str(call.get("id") or ""), "questions": questions} if isinstance(questions, list) and questions else None

def omp_plan(m, log):
    """The plan a tool result puts up for review: a `propose` call's, or a bash call's that ran OMP's
    `propose` command. Its `title` and the `text` of its file, PLAN_CHARS of it at most (`more`, whether
    the file goes on); None for any other result. OMP keeps a `local://` file in the folder named after
    the session's `log`."""
    d = m.get("details") if isinstance(m.get("details"), dict) else {}
    ran = [d] if m.get("toolName") == "propose" else [c.get("inner") for c in d.get("toolCommands") or [] if isinstance(c, dict) and c.get("tool") == "propose"]
    for p in ran:
        path = str(p.get("planFilePath") or "") if isinstance(p, dict) else ""
        if not path: continue
        if path.startswith("local://"): path = os.path.join(os.path.splitext(log)[0], "local", path[len("local://"):])
        try:
            with open(path, encoding="utf-8", errors="replace") as f: text = f.read(PLAN_CHARS + 1)
        except OSError: text = ""
        return {"title": str(p.get("title") or ""), "text": text[:PLAN_CHARS], "more": len(text) > PLAN_CHARS}
    return None

def omp_todo(o):
    """The to-do list an entry sets, as OMP rebuilds it (canonicalTodoPhases): a todo call's result (not a
    view) or the person's own edit, each phase with its tasks' content and status ("blocked" counts as
    pending); None when the entry sets none."""
    m = o.get("message") or {}
    if o.get("type") == "custom" and o.get("customType") == "user_todo_edit": phases = (o.get("data") or {}).get("phases")
    elif (o.get("type") == "message" and m.get("role") == "toolResult" and m.get("toolName") == "todo" and not m.get("isError")
          and (m.get("details") or {}).get("op") != "view"): phases = (m.get("details") or {}).get("phases")
    else: return None
    if not isinstance(phases, list): return None
    return [{"name": str(p.get("name") or ""),
             "tasks": [{"content": str(t.get("content") or ""), "status": "pending" if t.get("status") == "blocked" else str(t.get("status") or "pending")}
                       for t in p.get("tasks") or [] if isinstance(t, dict)]}
            for p in phases if isinstance(p, dict)]

def omp_started():
    """When the OMP in this terminal started, in seconds since the epoch, from /proc or ps (its workers left
    out); None when it can't be told."""
    import time
    def ours(argv): return any(os.path.basename(a) in ("omp", ".omp-wrapped") for a in argv[:2]) and not any(a.startswith("__omp_") for a in argv[1:2])
    if os.path.isdir("/proc"):
        try:
            with open("/proc/stat") as f: boot = next(int(l.split()[1]) for l in f if l.startswith("btime "))
        except (OSError, StopIteration, ValueError, IndexError): return None
        for pid in terminal_pids():
            try:
                with open("/proc/%d/cmdline" % pid, "rb") as f: argv = f.read().decode("utf-8", "replace").split("\0")
                if not ours(argv): continue
                with open("/proc/%d/stat" % pid) as f: ticks = int(f.read().rsplit(")", 1)[1].split()[19])
                return boot + ticks / os.sysconf("SC_CLK_TCK")
            except (OSError, ValueError, IndexError): continue
        return None
    if os.name == "nt": return None
    try:
        import subprocess
        rows = [r.split(None, 2) for r in subprocess.run(["ps", "-A", "-o", "pid=,etime=,args="], capture_output=True, text=True).stdout.splitlines()]
        running = {int(r[0]): (r[1], r[2].split()) for r in rows if len(r) == 3 and r[0].isdigit()}
        for pid in terminal_pids():
            if pid not in running or not ours(running[pid][1]): continue
            days, _, clock = running[pid][0].rpartition("-")
            secs = 0
            for part in clock.split(":"): secs = secs * 60 + int(part)
            return time.time() - secs - int(days or 0) * 86400
    except Exception: pass
    return None

def omp_agents(path):
    """The subagents at work in this session, oldest first; None when the session keeps no folder. Each one
    writes a log of its own in the folder named after the session's (<session>/<id>.jsonl; OMP's side logs,
    such as the advisor's, start with "__"), and is at work until its reply ends a turn without calling a
    tool (OMP closes the log with session_exit only minutes later), unless an earlier OMP than the one
    running here started it: that one was cut off."""
    import time
    folder = path[:-len(".jsonl")] if path.endswith(".jsonl") else ""
    try: names = sorted(n for n in os.listdir(folder) if n.endswith(".jsonl") and not n.startswith("__"))
    except OSError: return None
    started = omp_started() if names else None
    # ps tells the start only to the second, so both checks allow a few seconds before it.
    since = started - 5 if started is not None else time.time() - 3600
    agents = []
    for n in names:
        fp = os.path.join(folder, n)
        try:
            if os.path.getmtime(fp) < since: continue
            a = omp_agent(fp, n[:-len(".jsonl")])
        except OSError: continue
        if a and (started is None or a["started"] >= since * 1000): agents.append(a)
    return sorted(agents, key=lambda a: a["started"])

def omp_agent(fp, name):
    """A subagent as the chat lists it: its id, its kind ("task", "reviewer", …), when it started (ms), and
    what it does now (the intent of the tool it ran last, and the tool); None once it is done: its latest
    message is a reply that ended its turn (or was stopped, or failed), or its log is closed."""
    with open(fp, "rb") as f:
        head = f.read(131072)
        f.seek(0, os.SEEK_END)
        size = f.tell()
        f.seek(max(0, size - 262144))
        tail = f.read()
    lines = [l for l in tail.split(b"\n")[1 if size > 262144 else 0:] if l.strip()]
    for line in reversed(lines):
        if b'"session_exit"' not in line and b'"type":"message"' not in line and b'"type":"custom_message"' not in line: continue
        o = loads(line)
        if not isinstance(o, dict): continue
        if o.get("type") == "custom" and o.get("customType") == "session_exit": return None
        m = o.get("message") or {}
        if o.get("type") == "message" and m.get("role") == "assistant" and m.get("stopReason") in ("stop", "aborted", "error"): return None
        if o.get("type") in ("message", "custom_message"): break
    agent, started, intent, tool = "", 0, "", ""
    for line in head.split(b"\n")[:8]:
        o = loads(line) if line.startswith(b'{"type":"session') else None
        if not isinstance(o, dict): continue
        if o.get("type") == "session": started = iso_ms(str(o.get("timestamp") or "")) or 0
        elif o.get("type") == "session_init": agent = str(o.get("agent") or "")
    for line in reversed(lines):
        if b'"tool_execution_start"' not in line and b'"toolCall"' not in line: continue
        o = loads(line)
        if not isinstance(o, dict): continue
        if o.get("type") == "custom" and o.get("customType") == "tool_execution_start":
            d = o.get("data") or {}
            intent, tool = str(d.get("intent") or ""), str(d.get("toolName") or "")
            break
        calls = [c for c in (o.get("message") or {}).get("content") or [] if isinstance(c, dict) and c.get("type") == "toolCall"] if o.get("type") == "message" else []
        if calls:
            args = calls[-1].get("arguments") if isinstance(calls[-1].get("arguments"), dict) else {}
            intent, tool = str(calls[-1].get("intent") or args.get("i") or ""), str(calls[-1].get("name") or "")
            break
    return {"id": name, "agent": agent, "started": int(started), "intent": short(intent, 160), "tool": tool}

def omp_rpc(*requests):
    """OMP's answers to `requests`, from its RPC mode run briefly in the terminal's folder: one per
    request, None where it failed (all of them when OMP can't be run here)."""
    import subprocess
    cwd = next((c for c in candidate_cwds() if os.path.isdir(c)), HOME)
    lines = "".join(json.dumps(dict(r, id=str(i))) + "\n" for i, r in enumerate(requests))
    try: r = subprocess.run(["omp", "--mode", "rpc", "--no-session"], input=lines, capture_output=True, text=True, encoding="utf-8", errors="replace", cwd=cwd, timeout=30)
    except (OSError, subprocess.SubprocessError): return [None] * len(requests)
    answers = {}
    for line in r.stdout.splitlines():
        o = loads(line)
        if isinstance(o, dict) and o.get("type") == "response" and o.get("success"): answers[str(o.get("id"))] = o.get("data") or {}
    return [answers.get(str(i)) for i in range(len(requests))]

def tokens_short(n):
    """A token count in a few characters: 1M, 272k, 900."""
    n = int(n or 0)
    return "%gM" % round(n / 1e6, 1) if n >= 1e6 else "%dk" % round(n / 1e3) if n >= 1e3 else str(n)

def omp_commands(spec):
    """OMP's slash commands as it lists them, each with the choices that can follow it: its subcommands,
    or for /switch the models OMP can use (with their context windows, which the status line reads).
    When OMP can't be asked, the skills in its folders, as the /skill: commands they are, with a note saying so."""
    listed, models = omp_rpc({"type": "get_available_commands"}, {"type": "get_available_models"})
    if not listed:
        emit("NOTE|" + esc("OMP didn't list its commands here, so only its skills are offered"))
        return [("skill:" + n, d, s, []) for n, d, s in scan_skills(spec)]
    usable = [{"name": "%s/%s" % (m["provider"], m["id"]), "title": str(m.get("name") or m["id"]), "window": int(m.get("contextWindow") or 0),
               "description": "%s · %s context" % (m.get("name") or m["id"], tokens_short(m.get("contextWindow"))) if m.get("contextWindow") else str(m.get("name") or m["id"])}
              for m in (models or {}).get("models") or [] if m.get("provider") and m.get("id")]
    out = []
    for c in listed.get("commands") or []:
        if not c.get("name"): continue
        choices = usable if c["name"] == "switch" else [{"name": str(s["name"]), "description": str(s.get("description") or "")} for s in c.get("subcommands") or [] if s.get("name")]
        out.append((str(c["name"]), str(c.get("description") or ""), str(c.get("source") or ""), choices))
    return out

READERS["omp"] = (find_omp, parse_omp)
COMMANDS["omp"] = omp_commands
