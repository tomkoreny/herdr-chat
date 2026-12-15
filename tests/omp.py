import json, os, subprocess, sys, tempfile, urllib.parse
from reader_bundle import bundle

reader = bundle()
failed = 0

def check(name, got, want):
    global failed
    ok = got == want
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else ": got %r" % (got,)))
    if not ok: failed += 1

def tagged(out):
    return [(l.split("|")[0], [urllib.parse.unquote(x) for x in l.split("|")[1:]]) for l in out.splitlines() if l]

def status(out):
    """The STATUS the reader reported, or None."""
    return next((json.loads(f[0]) for tag, f in out if tag == "STATUS"), None)

home = tempfile.mkdtemp()
work = os.path.join(home, "work")
os.makedirs(work)
folder = os.path.join(home, ".omp", "agent", "sessions", "-work")
os.makedirs(folder)
log = os.path.join(folder, "2026-11-11T10-00-00-000Z_s1.jsonl")

def write(entries, mode="w"):
    """Entries into the session log, compact as OMP writes them."""
    with open(log, mode) as f:
        for e in entries: f.write(json.dumps(e, separators=(",", ":"), ensure_ascii=False) + "\n")

def read(offset=0, leaf="", pid=0):
    """The reader's tagged output for an OMP terminal in `work`, from `offset` on; `pid`, the terminal's process."""
    args = [sys.executable, "-I", str(reader), "--app", "omp", "--label", "omp", "--cwd", work, "--known", log, "--offset", str(offset)]
    if leaf: args += ["--leaf", leaf]
    if pid: args += ["--pid", str(pid)]
    return tagged(subprocess.run(args, capture_output=True, text=True, env={**os.environ, "HOME": home}).stdout)

said = lambda text: [{"type": "text", "text": text}]
write([
    {"type": "session", "version": 3, "id": "s1", "cwd": work},
    {"type": "model_change", "id": "a1", "parentId": None, "model": "anthropic/claude-opus-5-5"},
    {"type": "thinking_level_change", "id": "a2", "parentId": "a1", "thinkingLevel": "high", "configured": "auto"},
    {"type": "model_change", "id": "a3", "parentId": "a2", "model": "openai-codex/gpt-5.5", "role": "advisor"},
    {"type": "message", "id": "a4", "parentId": "a3", "message": {"role": "user", "content": said("hi")}},
    {"type": "message", "id": "a5", "parentId": "a4", "message": {"role": "assistant", "provider": "anthropic", "model": "claude-opus-5-5", "content": said("hello"),
     "usage": {"input": 10, "output": 50, "cacheRead": 900, "cacheWrite": 90, "totalTokens": 1050, "orchestration": {"input": 20, "output": 5, "cacheRead": 25}, "cost": {"total": 0.25}}}},
    {"type": "message", "id": "a6", "parentId": "a5", "message": {"role": "assistant", "provider": "anthropic", "model": "claude-opus-5-5", "content": said("hel"), "stopReason": "aborted",
     "usage": {"input": 4000, "output": 3, "totalTokens": 4003, "cost": {"total": 0.125}}}},
    {"type": "model_usage", "id": "u1", "parentId": "a6", "activeLeafId": "a6", "usage": {"cost": {"total": 9}}},
])
first = read()
check("a fresh read reports the default role's model (not the advisor's), the level chosen and the one in force, the context as OMP counts it "
      "(less the provider's orchestration, not from an aborted reply), and what the replies cost (not side work like titles)",
      status(first), {"model": "anthropic/claude-opus-5-5", "localModel": "", "level": "high", "effort": "auto", "inferredModel": "anthropic/claude-opus-5-5", "context": 1000, "cost": 0.375, "ask": None, "approval": None, "plan": None})
check("and starts the chat over", ("RESET", []) in first, True)
offset = next(int(f[0]) for tag, f in first if tag == "OFFSET")
leaf = next(f[0] for tag, f in first if tag == "LEAF")

write([
    {"type": "model_change", "id": "b1", "parentId": "a6", "model": "openai-codex/gpt-5.5"},
    {"type": "message", "id": "b2", "parentId": "b1", "message": {"role": "user", "content": said("again")}},
    {"type": "message", "id": "b3", "parentId": "b2", "message": {"role": "assistant", "provider": "openai-codex", "model": "gpt-5.5", "content": said("ok"),
     "usage": {"contextTokens": 2100, "input": 3000, "output": 100, "cost": {"total": 0.5}}}},
], "a")
more = read(offset, leaf)
check("a later read reports only what it saw: the switch, the context the provider counted, and its own cost",
      status(more), {"model": "openai-codex/gpt-5.5", "localModel": "", "inferredModel": "openai-codex/gpt-5.5", "context": 2100, "cost": 0.5, "ask": None, "approval": None, "plan": None})
check("without starting over", ("RESET", []) in more, False)
offset = next(int(f[0]) for tag, f in more if tag == "OFFSET")
check("a read with nothing new reports no status", status(read(offset, "b3")), None)

write([{"type": "compaction", "id": "c1", "parentId": "b3", "firstKeptEntryId": "b2", "tokensBefore": 2100, "tokensAfter": 400}], "a")
compacted = read(offset, "b3")
check("a compaction resets the context to what it kept", status(compacted), {"context": 400})
offset = next(int(f[0]) for tag, f in compacted if tag == "OFFSET")
write([{"type": "compaction", "id": "c2", "parentId": "c1", "firstKeptEntryId": "b2", "tokensBefore": 400}], "a")
check("or to unknown when it doesn't say", status(read(offset, "c1")), {"context": None})

models = []
for entry in [{"type": "model_change", "id": "m1", "parentId": "c2", "model": "anthropic/claude-fable-5-2", "role": "temporary"},
              {"type": "model_change", "id": "m2", "parentId": "m1", "model": "openai-codex/gpt-6.1-sol", "role": "smol"},
              {"type": "model_change", "id": "m3", "parentId": "m2", "model": "anthropic/claude-opus-5-5", "role": "default"}]:
    write([entry], "a")
    s = status(read())
    models.append((s["model"], s["localModel"]))
check("a model chosen for this session only (/switch, the TUI's cycling) is reported until the default role changes again, "
      "and another role's model (smol) changes neither",
      models, [("openai-codex/gpt-5.5", "anthropic/claude-fable-5-2"), ("openai-codex/gpt-5.5", "anthropic/claude-fable-5-2"), ("anthropic/claude-opus-5-5", "")])

def todo_result(id, parent, op, phases, error=False):
    return {"type": "message", "id": id, "parentId": parent, "message": {"role": "toolResult", "toolCallId": "t" + id, "toolName": "todo",
            "isError": error, "content": said("ok"), "details": {"op": op, "phases": phases}}}
phase = lambda name, *tasks: {"name": name, "tasks": [{"content": c, "status": s} for c, s in tasks]}
write([
    {"type": "message", "id": "d1", "parentId": "m3", "message": {"role": "assistant", "content": [
        {"type": "toolCall", "id": "td1", "name": "todo", "arguments": {"i": "Tracking", "op": "done", "task": "Map the code"}},
        {"type": "toolCall", "id": "tk1", "name": "task", "arguments": {"i": "Spawning", "context": "x", "tasks": [{"name": "Audit", "task": "a"}, {"name": "Review", "agent": "reviewer", "task": "b"}]}}]}},
    todo_result("d2", "d1", "init", [phase("Find", ("Map the code", "completed"), ("Read the tests", "blocked")), phase("Ship", ("Push", "pending"))]),
], "a")
fresh = read()
check("a todo call names its operation and task, and a task call its agents, counting them", [json.loads(f[1]) for tag, f in fresh if tag == "C"][-2:],
      [{"k": "todo", "d": "done: Map the code"}, {"k": "agent", "d": "Audit, Review", "n": 2}])
check("the to-do list is the latest todo result's, a blocked task counted as pending", status(fresh)["todo"], {"id": "d2", "phases": [
    {"name": "Find", "tasks": [{"content": "Map the code", "status": "completed"}, {"content": "Read the tests", "status": "pending"}]},
    {"name": "Ship", "tasks": [{"content": "Push", "status": "pending"}]}]})
write([
    todo_result("d3", "d2", "view", [phase("Viewed", ("x", "pending"))]),
    todo_result("d4", "d3", "done", [phase("Failed", ("x", "pending"))], error=True),
    {"type": "custom", "customType": "todo_hud_state", "id": "d5", "parentId": "d4", "data": {"sourceEntryId": "d2", "fingerprint": "f", "visibility": "dismissed"}},
], "a")
hidden = status(read())
check("a view or a failed call leaves the list as it was, and OMP's TUI hiding it is reported with the entry it hid",
      (hidden["todo"]["id"], hidden["todoHud"]), ("d2", {"id": "d2", "visibility": "dismissed"}))
write([{"type": "custom", "customType": "user_todo_edit", "id": "d6", "parentId": "d5", "data": {"phases": [phase("Mine", ("Edit by hand", "in_progress"))]}}], "a")
check("the person's own edit replaces the list", status(read())["todo"], {"id": "d6", "phases": [{"name": "Mine", "tasks": [{"content": "Edit by hand", "status": "in_progress"}]}]})

def asking(id, parent, call, arguments):
    return {"type": "message", "id": id, "parentId": parent, "message": {"role": "assistant", "content": [
        {"type": "toolCall", "id": call, "name": "ask", "arguments": arguments}]}}
ship = '<form><label><input type="radio" name="go" value="yes" checked> Yes</label><label><input type="radio" name="go" value="no"> No</label></form>'
write([asking("q1", "d6", "ask1", {"i": "Asking", "html": ship})], "a")
waits = read()
check("a reply that calls ask reports the call that waits for an answer: its id and its form's HTML", status(waits)["ask"], {"id": "ask1", "html": ship})
offset = next(int(f[0]) for tag, f in waits if tag == "OFFSET")
write([{"type": "message", "id": "q2", "parentId": "q1", "message": {"role": "toolResult", "toolCallId": "ask1", "toolName": "ask", "content": said("User answers")}}], "a")
answered = read(offset, "q1")
check("the call's result ends the wait", status(answered), {"ask": None})
offset = next(int(f[0]) for tag, f in answered if tag == "OFFSET")
write([asking("q3", "q2", "ask2", ship), {"type": "message", "id": "q4", "parentId": "q3", "message": {"role": "user", "content": said("never mind")}}], "a")
skipped = read(offset, "q2")
check("as does a message the person sends instead of answering", status(skipped), {"ask": None, "approval": None, "plan": None})
offset = next(int(f[0]) for tag, f in skipped if tag == "OFFSET")
questions = [{"id": "db", "question": "Which?", "options": [{"label": "SQLite"}]}]
write([asking("q5", "q4", "ask3", {"i": "Asking", "questions": questions})], "a")
older = read(offset, "q4")
check("a call in the older shape is passed on with its questions", status(older)["ask"], {"id": "ask3", "questions": questions})
offset = next(int(f[0]) for tag, f in older if tag == "OFFSET")
write([asking("q6", "q5", "ask4", {"i": "Asking"})], "a")
check("a call with nothing to ask waits on nothing", status(read(offset, "q5")), {"ask": None, "approval": None})

def custom(id, parent, kind, data):
    return {"type": "custom", "customType": kind, "id": id, "parentId": parent, "data": data}
write([{"type": "message", "id": "p1", "parentId": "q6", "message": {"role": "assistant", "content": [{"type": "toolCall", "id": "run1", "name": "bash", "arguments": {"command": "rm -rf build"}}]}},
       custom("p2", "p1", "tool_execution_start", {"toolCallId": "run1", "toolName": "bash", "args": {"command": "rm -rf build"}}),
       custom("p3", "p2", "tool_approval_requested", {"toolCallId": "run1", "toolName": "bash", "approvalMode": "always-ask"})], "a")
asks = read()
check("a call OMP asks leave for is reported with its tool and what it would run", status(asks)["approval"], {"id": "run1", "tool": "bash", "what": "rm -rf build"})
offset = next(int(f[0]) for tag, f in asks if tag == "OFFSET")
write([custom("p4", "p3", "tool_approval_resolved", {"toolCallId": "run1", "toolName": "bash", "approved": False})], "a")
check("until OMP logs how it was resolved", status(read(offset, "p3")), {"approval": None})

folder = log[:-len(".jsonl")]
os.makedirs(os.path.join(folder, "local"))
with open(os.path.join(folder, "local", "tidy-plan.md"), "w") as f: f.write("# Tidy\n\n- Remove build\n")
proposed = lambda id, parent, details: {"type": "message", "id": id, "parentId": parent, "message": {"role": "toolResult", "toolCallId": "run2", "toolName": "bash", "content": said("ok"), "details": details}}
inner = {"planFilePath": "local://tidy-plan.md", "title": "tidy", "planExists": True}
write([proposed("p5", "p4", {"toolCommands": [{"tool": "propose", "exitCode": 0, "args": {"title": "tidy"}, "inner": inner}]}),
       {"type": "mode_change", "id": "p6", "parentId": "p5", "mode": "plan", "data": {"planFilePath": "local://tidy-plan.md"}}], "a")
check("a plan proposed from a bash call is reported for review with its title and its file's text, through plan mode's own entries",
      status(read())["plan"], {"title": "tidy", "text": "# Tidy\n\n- Remove build\n", "more": False, "id": "p5"})
write([{"type": "mode_change", "id": "p7", "parentId": "p6", "mode": "none", "data": {"approvedPlanFilePath": "local://tidy-plan.md"}}], "a")
check("until plan mode ends", status(read())["plan"], None)
write([proposed("p8", "p7", {"wallTimeMs": 3})], "a")
check("a result that proposes nothing puts up no plan", status(read())["plan"], None)
write([custom("p9", "p8", "tool_approval_requested", {"toolCallId": "run3", "toolName": "bash", "approvalMode": "always-ask"}),
       {"type": "message", "id": "p10", "parentId": "p9", "message": {"role": "user", "content": said("carry on")}}], "a")
check("a call an OMP that died was asking about, which no entry resolves, stops waiting at the person's next message", status(read())["approval"], None)

# Pictures a tool's result carries, as OMP 19.4 logs them: each image as a blob of what the model saw, and for a picture read, the file.
blobs = os.path.join(home, ".omp", "agent", "blobs")
os.makedirs(blobs)
first, second, lost = "ab" * 32, "ef" * 32, "cd" * 32
for digest in (first, second):
    with open(os.path.join(blobs, digest), "wb") as f: f.write(b"RIFF\0\0\0\0WEBP")
shot = os.path.join(work, "shot.png")
with open(shot, "wb") as f: f.write(b"\x89PNG\r\n\x1a\n")
viewed = lambda id, parent, call, digest, details: {"type": "message", "id": id, "parentId": parent, "message": {"role": "toolResult",
    "toolCallId": call, "toolName": "read", "content": said("Read image file [image/png]") + [{"type": "image", "data": "blob:sha256:" + digest,
    "mimeType": "image/webp"}], "details": details}}
write([viewed("v1", "p10", "look1", first, {"mediaPath": shot}), viewed("v2", "v1", "look2", second, {"mediaPath": shot}),
       viewed("v3", "v2", "look3", first, {}), viewed("v4", "v3", "look4", lost, {"mediaPath": shot}),
       viewed("v5", "v4", "look5", lost, {"mediaPath": os.path.join(work, "gone.png")})], "a")
outs = {f[0]: f[2:] for tag, f in read() if tag == "O" and f[0].startswith("look")}
check("a picture a tool read is passed on as the copy OMP kept of what the model saw, so a file read again after it changed shows each time "
      "as it was; as the file itself only when that copy is gone, and not at all when neither is left",
      [json.loads(outs[k][0]) if outs[k] else None for k in ("look1", "look2", "look3", "look4", "look5")],
      [[os.path.join(blobs, first)], [os.path.join(blobs, second)], [os.path.join(blobs, first)], [shot], None])

import time
from datetime import datetime, timezone
iso = lambda t: datetime.fromtimestamp(t, timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
def agent_log(name, started, tail, agent="task"):
    """A subagent's log beside the session's, as OMP starts it (title, session, session_init), then `tail`."""
    with open(os.path.join(folder, name + ".jsonl"), "w") as f:
        for e in [{"type": "title", "v": 1, "title": "", "pad": "    "}, {"type": "session", "version": 3, "id": "s" + name, "timestamp": started, "cwd": work},
                  {"type": "session_init", "id": "i1", "parentId": None, "task": "do it", "systemPrompt": ["long"], "agent": agent}] + tail:
            f.write(json.dumps(e, separators=(",", ":")) + "\n")
call = {"type": "message", "id": "a1", "parentId": "i1", "message": {"role": "assistant", "stopReason": "toolUse", "content": [
    {"type": "toolCall", "id": "c1", "name": "read", "arguments": {"i": "Reading the plan", "path": "x"}, "intent": "Reading the plan"}]}}
result = {"type": "message", "id": "a2", "parentId": "a1", "message": {"role": "toolResult", "toolCallId": "c1", "toolName": "read", "content": said("plan")}}
began = {"type": "custom", "customType": "tool_execution_start", "id": "s1", "parentId": "a2", "data": {"toolCallId": "c2", "toolName": "bash", "intent": "Running the tests"}}
answered = {"type": "message", "id": "a3", "parentId": "a2", "message": {"role": "assistant", "stopReason": "stop", "content": said("Done: the plan holds.")}}
usage = {"type": "model_usage", "id": "u1", "parentId": "a3", "activeLeafId": "a3", "usage": {}}
asked = {"type": "message", "id": "a4", "parentId": "a3", "message": {"role": "user", "content": said("One more thing")}}
closed = {"type": "custom", "customType": "session_exit", "id": "e1", "parentId": "a1", "data": {"reason": "dispose"}}
earlier = iso(time.time() - 60)
agent_log("Audit", earlier, [call, result, began])
agent_log("Review", earlier, [call, result], agent="reviewer")
agent_log("Finished", earlier, [call, result, answered, usage])
agent_log("Revived", earlier, [call, result, answered, asked])
agent_log("Closed", earlier, [call, closed])
agent_log("__advisor", earlier, [call])
at = int(datetime.fromisoformat(earlier.replace("Z", "+00:00")).timestamp() * 1000)
check("subagents are at work, with their kind and the tool they ran last (its intent), until a reply ends their turn (one given more to do "
      "is again); a closed log and OMP's side logs are not listed",
      [(a["id"], a["agent"], a["intent"], a["tool"], a["started"]) for a in status(read())["agents"]],
      [("Audit", "task", "Running the tests", "bash", at), ("Review", "reviewer", "Reading the plan", "read", at), ("Revived", "task", "Reading the plan", "read", at)])
standin = os.path.join(home, "standin", "omp")
os.makedirs(os.path.dirname(standin))
with open(standin, "w") as f: f.write("#!%s\nimport time\ntime.sleep(60)\n" % sys.executable)
os.chmod(standin, 0o755)
running = subprocess.Popen([standin], cwd=work, stdin=subprocess.DEVNULL)
try:
    time.sleep(0.3)
    agent_log("Fresh", iso(time.time() + 1), [call])
    check("once OMP was started again, the subagents an earlier one left open are not at work", [a["id"] for a in status(read(pid=running.pid))["agents"]], ["Fresh"])
finally: running.kill()

# OMP names the session it runs in a crumb called after its terminal (pts-3 on Linux, ttys012 on macOS),
# the session file on its second line: how a terminal started in another folder finds its session. The
# stand-in runs as OMP does in a terminal, the pty its controlling terminal, and says which pty that is.
import pty, signal
elsewhere = os.path.join(home, "elsewhere")
os.makedirs(elsewhere)
said_tty = os.path.join(home, "tty")
held = os.path.join(home, "standin", "held")
with open(held, "w") as f: f.write("#!%s\nimport os, sys, time\nopen(sys.argv[1], 'w').write(os.ttyname(0))\ntime.sleep(60)\n" % sys.executable)
os.chmod(held, 0o755)
pid, main = pty.fork()
if pid == 0:
    os.chdir(elsewhere)
    os.execv(held, [held, said_tty])
try:
    for _ in range(100):
        if os.path.exists(said_tty) and os.path.getsize(said_tty): break
        time.sleep(0.05)
    with open(said_tty) as f: tty = f.read()
    crumbs = os.path.join(home, ".omp", "agent", "terminal-sessions")
    os.makedirs(crumbs)
    crumb = os.path.join(crumbs, "pts-" + tty[len("/dev/pts/"):] if tty.startswith("/dev/pts/") else os.path.basename(tty))
    with open(crumb, "w") as f:
        f.write(work + "\n" + log + "\n")
    args = [sys.executable, "-I", str(reader), "--app", "omp", "--label", "omp", "--cwd", elsewhere,
            "--pid", str(pid), "--created", str(int(time.time() * 1000))]
    out = tagged(subprocess.run(args, capture_output=True, text=True, env={**os.environ, "HOME": home}).stdout)
    check("a terminal started in another folder shows the session OMP named for its terminal", next(f[0] for tag, f in out if tag == "PATH"), log)

    def btw(topic="", command=args):
        r = subprocess.run([*command, "--btw=" + topic], capture_output=True, text=True, check=True, env={**os.environ, "HOME": home})
        return json.loads(r.stdout)
    check("a new session has no side questions", btw(), {"path": log, "topics": [], "turns": []})
    history = os.path.join(folder, "btw-history")
    os.makedirs(history)
    now = int(time.time() * 1000)
    def turn(q, a, stamp, status="complete", **extra):
        return dict(question=q, answer=a, createdAt=stamp, status=status, **extra)
    def topic(name, first, *follow):
        with open(os.path.join(history, "entry-" + name + ".json"), "w") as f:
            json.dump(dict(first, id=name, leafId=None, updatedAt=first["createdAt"],
                           followUps=[dict(t, updatedAt=t["createdAt"]) for t in follow]), f)
    image = {"type": "image", "mimeType": "image/png", "data": "DO NOT SEND"}
    original = turn("What changed?", "A" * 13000, now - 60000)
    follow = turn("Details?", "Partial\nanswer", now + 1, "error", error="Stopped")
    topic("old", dict(original, images=[image]), dict(follow, images=[image]))
    with open(os.path.join(history, "entry-old.title"), "w") as f: f.write("Status | today\n")
    recent = turn('See <IMG id="1" path="a"/>', "So far", now, "running")
    topic("new", dict(recent, images=[image]))
    with open(os.path.join(history, "entry-broken.json"), "w") as f: f.write('{"id":')
    with open(os.path.join(history, "entry-wrong.json"), "w") as f: json.dump(dict(recent, id="new"), f)
    topics = [{"id": "new", "title": "See \uf03e #1", "question": recent["question"], "status": "running", "createdAt": now, "count": 1},
              {"id": "old", "title": "Status | today\n", "question": "What changed?", "status": "error", "createdAt": now - 60000, "count": 2}]
    check("BTW sorts by creation, not the latest follow-up, and sends only the newest thread without images",
          btw(), {"path": log, "topics": topics, "turns": [recent]})
    check("a selected older topic keeps its full text and its follow-up error without image data", btw("old")["turns"], [original, follow])
    check("a vanished topic never substitutes the newest answer", btw("gone")["turns"], [])
    topic("lost", turn("Stopped?", "Half", now - 60000, "running"))
    lost = btw("lost")
    check("a running turn from before the terminal started is interrupted in both views",
          (lost["turns"][0]["status"], lost["topics"][1]["status"]), ("interrupted", "interrupted"))
    os.utime(crumb, (1, 1))
    check("a terminal's previous owner cannot supply its BTW history", btw(), {"path": "", "topics": [], "turns": []})
    os.unlink(crumb)
    check("without a terminal crumb even a known journal in the right folder is not used for BTW",
          btw(command=args + ["--cwd", work, "--known", log]), {"path": "", "topics": [], "turns": []})
finally:
    os.kill(pid, signal.SIGKILL)
    os.waitpid(pid, 0)
    os.close(main)

bin_dir = os.path.join(home, "bin")
os.makedirs(bin_dir)
fake = os.path.join(bin_dir, "omp")
with open(fake, "w") as f:
    f.write("#!%s\n" % sys.executable + r'''import json, os, sys
if sys.argv[1:] != ["--mode", "rpc", "--no-session"] or os.environ.get("OMP_BROKEN"): sys.exit(1)
answers = {
    "get_available_commands": {"commands": [
        {"name": "switch", "description": "Switch model for this session only", "source": "builtin"},
        {"name": "effort", "description": "Set or show reasoning effort", "source": "builtin",
         "subcommands": [{"name": "low", "description": "Light"}, {"name": "high", "description": "Deep"}]},
        {"name": "skill:tidy", "description": "Tidy up", "source": "skill"}]},
    "get_available_models": {"models": [
        {"provider": "anthropic", "id": "claude-opus-5-5", "name": "Claude Opus 5.5", "contextWindow": 1000000},
        {"provider": "openai-codex", "id": "gpt-5.5", "name": "GPT-5.5", "contextWindow": 272000}]},
}
for line in sys.stdin:
    r = json.loads(line)
    print(json.dumps({"type": "response", "id": r["id"], "command": r["type"], "success": True, "data": answers[r["type"]]}))
''')
os.chmod(fake, 0o755)
skills = os.path.join(home, ".omp", "agent", "skills", "tidy")
os.makedirs(skills)
with open(os.path.join(skills, "SKILL.md"), "w") as f: f.write("---\nname: tidy\ndescription: Tidy up\n---\n")
spec = json.dumps({"commands": True, "user": ["~/.omp/agent/skills"], "project": [".omp/skills"], "skip": []})

def commands(path, **env):
    """The commands the reader lists for an OMP terminal in `work` (name -> (description, source, choices)), and its note, if any."""
    out = tagged(subprocess.run([sys.executable, "-I", str(reader), "--app", "omp", "--cwd", work, "--skills", spec],
                                capture_output=True, text=True, env={**os.environ, "HOME": home, "PATH": path, **env}).stdout)
    return {f[0]: (f[1], f[2], json.loads(f[3]) if len(f) > 3 else []) for tag, f in out if tag == "S"}, next((f[0] for tag, f in out if tag == "NOTE"), None)

py = os.path.dirname(sys.executable)
listed, note = commands(bin_dir + os.pathsep + py)
check("OMP's own list is offered, in its order, with no note", (list(listed), note), (["switch", "effort", "skill:tidy"], None))
check("/switch offers the models, each with its window", listed["switch"][2], [
    {"name": "anthropic/claude-opus-5-5", "title": "Claude Opus 5.5", "window": 1000000, "description": "Claude Opus 5.5 · 1M context"},
    {"name": "openai-codex/gpt-5.5", "title": "GPT-5.5", "window": 272000, "description": "GPT-5.5 · 272k context"}])
check("a command's subcommands are its choices", listed["effort"][2], [{"name": "low", "description": "Light"}, {"name": "high", "description": "Deep"}])
fallback = ({"skill:tidy": ("Tidy up", "personal", [])}, "OMP didn't list its commands here, so only its skills are offered")
check("without OMP to ask, the skills in its folders, as /skill: commands, saying so", commands(py), fallback)
check("and when OMP fails", commands(bin_dir + os.pathsep + py, OMP_BROKEN="1"), fallback)

sys.exit(1 if failed else 0)
