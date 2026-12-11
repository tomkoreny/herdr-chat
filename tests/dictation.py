"""Exercise the recorder's RPC loop with elapsed time, without opening a microphone."""
import importlib.util
import io
import json
import os
import tempfile
from pathlib import Path
from types import SimpleNamespace

path = Path(__file__).resolve().parents[1] / 'mods/herdr-chat/harnesses/omp-dictation.py'
spec = importlib.util.spec_from_file_location('dictation', path)
dictation = importlib.util.module_from_spec(spec)
spec.loader.exec_module(dictation)


def session(folder, connected):
    for name in ('lease', 'stop', 'cancel'):
        (folder / name).touch()
    lease = folder / 'lease'
    lease.write_text('1')
    reader, writer = os.pipe()
    with os.fdopen(reader, 'rb') as events, os.fdopen(writer, 'wb', buffering=0) as frames:
        rpc = SimpleNamespace(stdin=io.BytesIO(), stdout=events)
        frames.write(b'{"type":"dictation_state","captureId":"a","state":"recording"}\n')

        def clock():
            state = folder / 'state'
            if not state.exists() or not state.read_text().startswith('recording'):
                return 0
            # Jump past both the old two-minute limit and Herdr's ten-minute exec cap.
            if connected:
                os.utime(lease, (100, 100))
                (folder / 'stop').write_text('1')
            frames.write(b'{"type":"dictation_end","captureId":"a","text":"whole draft"}\n')
            return 3600

        dictation.time = SimpleNamespace(monotonic=clock)
        result = dictation.capture(rpc, folder, 'a')
        return result, [json.loads(line)['type'] for line in rpc.stdin.getvalue().splitlines()]


with tempfile.TemporaryDirectory() as tmp:
    result, commands = session(Path(tmp), True)
    assert result == {'text': 'whole draft'}, result
    assert commands == ['dictation_start', 'dictation_stop'], commands
    print('PASS stopping after an hour returns the transcript')
with tempfile.TemporaryDirectory() as tmp:
    result, commands = session(Path(tmp), False)
    assert not result.get('text') and commands == ['dictation_start'], (result, commands)
    print('PASS a lost view ends the capture without submitting its transcript')
