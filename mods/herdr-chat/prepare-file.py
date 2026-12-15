"""Snapshot a selected file for a draft. Only this copy may be removed or sent."""
import json
import os
import shutil
import stat
import sys
import tempfile
from urllib.parse import quote


def encode(name):
    # hc put rewrites '%' and other unsafe characters to '_'. Escape '_' as well
    # so a literal _20 in the original name is distinguishable from a space.
    return quote(name).replace("_", "%5F").replace("~", "%7E").replace("%", "_")


def snapshot(source, folder):
    info = os.stat(source)
    if not stat.S_ISREG(info.st_mode):
        raise ValueError("choose a regular file, not a folder or device")
    name = os.path.basename(source)
    # hc put keeps the basename. A reader on either machine can show the file's
    # name and size from the log alone, without opening paths found in messages.
    suffix = encode(name)
    if len(suffix) > 200:
        # Keep the extension and cut only at a character boundary.
        stem, ext = os.path.splitext(name)
        if len(encode(ext)) > 48:
            stem, ext = name, ""
        while len(encode(stem + ext)) > 200:
            stem = stem[:-1]
        suffix = encode(stem + ext)
    os.makedirs(folder, exist_ok=True)
    with open(source, "rb") as src, tempfile.NamedTemporaryFile(
            dir=folder, prefix="hcf-%d-" % info.st_size, suffix="-" + suffix, delete=False) as dst:
        try:
            shutil.copyfileobj(src, dst)
            if dst.tell() != info.st_size:
                raise ValueError("file changed while attaching it")
        except (OSError, ValueError):
            dst.close()
            os.unlink(dst.name)
            raise
    return {"name": name, "size": info.st_size, "file": dst.name}


if __name__ == "__main__":
    try:
        print(json.dumps(snapshot(*sys.argv[1:])))
    except (OSError, ValueError) as error:
        sys.exit(str(error))
