"""One local OMP capture. Only control flags go to disk; the draft travels over a private socket."""

import json
import os
import select
import shutil
import signal
import socket
import subprocess
import sys
import time
import uuid
from pathlib import Path


# The view renews this lease while it owns the capture, including during
# startup. A reload or a lost view stops the mic, not the length of the take.
LEASE_SECONDS = 5


def publish(folder, state):
    tmp = folder / 'state.tmp'
    tmp.write_text(state)
    tmp.replace(folder / 'state')


def capture(rpc, folder, capture_id):
    lease = folder / 'lease'
    stamp = lease.stat().st_mtime_ns
    renewed = time.monotonic()
    # The first use of a local speech model may need to download its weights.
    deadline = renewed + 300
    phase = 'starting'
    publish(folder, phase)
    pending = b''
    started = False
    while True:
        now = time.monotonic()
        if (folder / 'cancel').stat().st_size:
            return {}
        current = lease.stat()
        if current.st_mtime_ns != stamp:
            stamp, renewed = current.st_mtime_ns, now
            # Acknowledge the view so it can also detect a dead worker.
            publish(folder, f'{phase} {stamp}')
        if now - renewed >= LEASE_SECONDS:
            return {}
        if deadline is not None and now >= deadline:
            return {'error': 'Dictation timed out.'}

        # Never open the mic without an acknowledgement from the current view.
        if not started and current.st_size:
            rpc.stdin.write(json.dumps({'type': 'dictation_start', 'captureId': capture_id}).encode() + b'\n')
            started = True
        if phase == 'recording' and (folder / 'stop').stat().st_size:
            rpc.stdin.write(b'{"type":"dictation_stop"}\n')
            phase, deadline = 'transcribing', now + 120

        if not select.select([rpc.stdout], [], [], 0.1)[0]:
            continue
        data = os.read(rpc.stdout.fileno(), 65536)
        if not data:
            if phase == 'starting':
                return {'error': 'OMP could not start dictation. Check your OMP login and default model on this computer.'}
            return {'error': 'OMP exited before dictation finished.'}
        *lines, pending = (pending + data).split(b'\n')
        for line in lines:
            frame = json.loads(line)
            if frame['type'] == 'response' and not frame['success']:
                return {'error': frame['error']}
            if frame.get('captureId') != capture_id:
                continue
            if frame['type'] == 'dictation_state' and frame['state'] == 'recording':
                phase, deadline = 'recording', None
                publish(folder, phase)
            elif frame['type'] == 'dictation_end':
                if frame.get('error'):
                    return {'error': frame['error']}
                if phase != 'transcribing':
                    return {'error': 'Recording ended unexpectedly.'}
                return {'text': frame['text']}


def run(folder, capture_id):
    env = os.environ.copy()
    if sys.platform == 'linux':
        # The OMP wrapper normally tries the forwarded Mac socket first.
        runtime = env.get('XDG_RUNTIME_DIR') or f'/run/user/{os.getuid()}'
        env['PULSE_SERVER'] = f'unix:{runtime}/pulse/native'
    # STT defaults off in the terminal. Enable only this explicit capture;
    # use the user's normal dictation role, language and credentials.
    overlay = folder / 'config.yml'
    overlay.write_text('stt:\n  enabled: true\n')
    command = ['omp', '--mode', 'rpc', '--no-session', '--config', str(overlay)]
    with subprocess.Popen(command, cwd=folder, env=env, bufsize=0,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          start_new_session=True) as rpc:
        try:
            return capture(rpc, folder, capture_id)
        finally:
            # EOF disposes the native controller without transcribing a cancellation.
            rpc.stdin.close()
            try:
                rpc.wait(timeout=1)
            except subprocess.TimeoutExpired:
                os.killpg(rpc.pid, signal.SIGKILL)


def record(folder, capture_id):
    folder.mkdir(mode=0o700)
    try:
        for name in ('lease', 'stop', 'cancel'):
            (folder / name).touch()
        try:
            result = run(folder, capture_id)
        except (OSError, ValueError) as error:
            result = {'error': str(error)}
        if not result or (folder / 'cancel').stat().st_size:
            return
        # The mic is already closed. Give the view a short window to collect
        # the result, then clean up even if the view has gone away.
        with socket.socket(socket.AF_UNIX) as server:
            server.bind(str(folder / 'result'))
            server.listen(1)
            server.settimeout(10)
            publish(folder, 'done')
            conn, _ = server.accept()
            with conn:
                conn.settimeout(10)
                conn.sendall(json.dumps(result, ensure_ascii=False).encode())
    finally:
        shutil.rmtree(folder)


if __name__ == '__main__':
    action, capture_id = sys.argv[1:]
    folder = Path('/tmp') / f'herdr-chat-{uuid.UUID(capture_id)}'
    if action == 'start':
        # Herdr caps exec at ten minutes. Neither of the two exec calls owns
        # the recording, and the worker inherits none of Herdr's pipes.
        subprocess.Popen([sys.executable, __file__, 'record', capture_id], start_new_session=True,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    elif action == 'record':
        signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
        record(folder, capture_id)
    elif action == 'result':
        with socket.socket(socket.AF_UNIX) as client:
            client.connect(str(folder / 'result'))
            with client.makefile('rb') as stream:
                shutil.copyfileobj(stream, sys.stdout.buffer)
