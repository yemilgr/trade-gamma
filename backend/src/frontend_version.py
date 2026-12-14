"""The version of the frontend's code, sent with what one page keeps for the
others: a page that runs an older one (its hot reload dead) would save the
kept state back without what it doesn't know of, so it reloads instead."""

import hashlib
from pathlib import Path

# The repo's, which Vite serves while developing
SOURCE = Path(__file__).resolve().parents[2] / "frontend"


def frontend_version(folder: Path) -> str:
    """A short mark of the code in folder, the built frontend or the repo's
    one (its index.html and src): it changes when a file of it does. Read from
    the files' sizes and times, so it's cheap enough to ask on each write."""
    if (folder / "src").is_dir():
        files = [folder / "index.html", *(folder / "src").rglob("*")]
    else:
        files = folder.rglob("*")
    mark = hashlib.sha1()
    for file in sorted(files):
        if ".test." in file.name or not file.is_file():
            continue
        stat = file.stat()
        mark.update(f"{file.relative_to(folder)}:{stat.st_size}:{stat.st_mtime_ns};".encode())
    return mark.hexdigest()[:12]
