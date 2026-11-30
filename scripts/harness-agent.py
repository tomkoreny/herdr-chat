#!/usr/bin/env python3
"""A stand-in for OMP in the harness (scripts/harness.sh): no model, no cost.

It reports itself to herdr-core as omp, names a session log for the chat's reader as OMP does (its
terminal's crumb under ~/.omp/agent/terminal-sessions), and takes orders, one a line, on its input:

  user TEXT                 a message from the person is written to the log
  say TEXT                  a reply from the agent
  entry JSON                any log entry; its id and parentId are filled in
  state STATE [KIND] [MSG]  a status report: idle, working, done or blocked (kind permission or
                            question, with what it waits for)
  mark                      sets the terminal's herdr-chat.log label to the log's size, as OMP's
                            extension does when the log grew
  show FILE                 clears the screen and prints FILE (a captured dialog, say)
  clear                     clears the screen

Usage: harness-agent.py LOG"""
import base64, json, os, subprocess, sys, time

log = sys.argv[1]
home = os.environ["HOME"]


def entries():
    try:
        with open(log, encoding="utf-8") as f:
            return [json.loads(line) for line in f if line.strip()]
    except OSError:
        return []


def append(entry):
    """An entry at the end of the conversation's branch, compact as OMP writes them."""
    last = next((e["id"] for e in reversed(entries()) if e.get("id") and e.get("type") != "session"), None)
    entry = {**entry, "id": entry.get("id") or "%08x" % (time.time_ns() // 1000 % 0xFFFFFFFF), "parentId": entry.get("parentId", last),
             "timestamp": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime())}
    with open(log, "a", encoding="utf-8") as f:
        f.write(json.dumps(entry, separators=(",", ":"), ensure_ascii=False) + "\n")


def report(state, kind="", msg=""):
    fields = ["app=omp", "state=" + state] + (["kind=" + kind] if kind else []) + (["msg=" + base64.b64encode(msg.encode()).decode()] if msg else [])
    sys.stdout.write("\033]7501;" + ":".join(fields) + "\033\\")
    sys.stdout.flush()


def said(role, text):
    message = {"role": role, "content": [{"type": "text", "text": text}]}
    if role == "assistant": message.update(provider="stand-in", model="none", stopReason="stop")
    append({"type": "message", "message": message})


if not entries():
    os.makedirs(os.path.dirname(log), exist_ok=True)
    with open(log, "w", encoding="utf-8") as f:
        f.write(json.dumps({"type": "session", "version": 3, "id": "stand-in", "cwd": os.getcwd()}, separators=(",", ":")) + "\n")
    said("user", "Hello from the harness.")
    said("assistant", "Hello. I am a stand-in for OMP: `scripts/harness.sh tell` gives me orders.")

tty = os.ttyname(0)
crumb = os.path.join(home, ".omp", "agent", "terminal-sessions", "pts-" + tty[len("/dev/pts/"):] if tty.startswith("/dev/pts/") else os.path.basename(tty))
os.makedirs(os.path.dirname(crumb), exist_ok=True)
with open(crumb, "w", encoding="utf-8") as f:
    f.write(os.getcwd() + "\n" + log + "\n")
report("idle")
print("stand-in for OMP: %s" % log, flush=True)

for line in sys.stdin:
    order, _, rest = line.strip().partition(" ")
    try:
        if order in ("user", "say"): said("user" if order == "user" else "assistant", rest)
        elif order == "entry": append(json.loads(rest))
        elif order == "state":
            state, _, more = rest.partition(" ")
            kind, _, msg = more.partition(" ")
            report(state, kind, msg)
        elif order == "mark":
            subprocess.run(["hc", "label", os.environ["HC_TERMINAL_ID"], "herdr-chat.log=%d.0" % os.path.getsize(log)], stdout=subprocess.DEVNULL)
        elif order == "show":
            with open(rest, encoding="utf-8") as f:
                sys.stdout.write("\033[2J\033[H" + f.read())
        elif order == "clear": sys.stdout.write("\033[2J\033[H")
        elif order: print("no such order: " + order)
        sys.stdout.flush()
    except Exception as e:
        print("%s: %s" % (order, e), flush=True)
