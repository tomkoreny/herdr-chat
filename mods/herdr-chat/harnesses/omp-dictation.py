"""One local OMP capture. Only control flags cross the filesystem; the draft returns on stdout."""

import json
import os
import select
import shutil
import signal
import subprocess
import sys
import time
import uuid
from pathlib import Path


# Herdr's exec returns only on exit. The view renews this lease while it owns
# the capture, including during startup. A reload or a lost view stops the mic.
LEASE_SECONDS = 5
RECORD_SECONDS = 120


def capture(rpc, folder, capture_id):
    lease = folder / 'lease'
    stamp = lease.stat().st_mtime_ns
    renewed = time.monotonic()
    # The first use of a local speech model may need to download its weights.
    deadline = renewed + 300
    phase = 'starting'
    (folder / 'state').write_text(phase)
    pending = b''
    started = False
    while True:
        now = time.monotonic()
        if (folder / 'cancel').stat().st_size:
            return {}
        current = lease.stat()
        if current.st_mtime_ns != stamp:
            stamp, renewed = current.st_mtime_ns, now
        if now - renewed >= LEASE_SECONDS:
            return {'error': 'Dictation lost contact with the chat.'}
        if now >= deadline:
            if phase == 'recording':
                return {'error': 'Recording cancelled at the two-minute limit.'}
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
                phase, deadline = 'recording', time.monotonic() + RECORD_SECONDS
                (folder / 'state').write_text(phase)
            elif frame['type'] == 'dictation_end':
                if frame.get('error'):
                    return {'error': frame['error']}
                if phase != 'transcribing':
                    return {'error': 'Recording ended unexpectedly.'}
                return {'text': frame['text']}


def run(capture_id):
    folder = Path('/tmp') / f'herdr-chat-{uuid.UUID(capture_id)}'
    folder.mkdir(mode=0o700)
    try:
        for name in ('lease', 'stop', 'cancel'):
            (folder / name).touch()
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
    finally:
        shutil.rmtree(folder)


if __name__ == '__main__':
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
    try:
        result = run(sys.argv[1])
    except (OSError, ValueError) as error:
        result = {'error': str(error)}
    print(json.dumps(result))
