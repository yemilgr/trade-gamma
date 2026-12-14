"""The version of the frontend's code, by which a page tells it runs an older one."""

import os

from src.frontend_version import frontend_version


def write(path, text, mtime):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)
    os.utime(path, (mtime, mtime))


def test_it_holds_while_the_files_do(tmp_path):
    write(tmp_path / "index.html", "<html>", 1000)
    write(tmp_path / "src" / "app.ts", "a", 1000)

    assert frontend_version(tmp_path) == frontend_version(tmp_path)


def test_it_changes_with_a_file_edited_or_added(tmp_path):
    write(tmp_path / "src" / "app.ts", "a", 1000)
    first = frontend_version(tmp_path)

    write(tmp_path / "src" / "app.ts", "b", 2000)
    edited = frontend_version(tmp_path)
    write(tmp_path / "src" / "chart" / "new.ts", "c", 1000)

    assert len({first, edited, frontend_version(tmp_path)}) == 3


def test_tests_and_packages_are_not_part_of_it(tmp_path):
    write(tmp_path / "src" / "app.ts", "a", 1000)
    first = frontend_version(tmp_path)

    write(tmp_path / "src" / "app.test.ts", "t", 1000)
    write(tmp_path / "node_modules" / "x" / "index.js", "n", 1000)

    assert frontend_version(tmp_path) == first
