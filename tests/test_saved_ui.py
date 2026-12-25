"""Run the saved-blocks controller in Node against a fake DOM holding only the nodes it needs."""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

STATIC = Path("src/ask_hdb/api/static")


def _node(tag, node_id, *children):
    return {"tag": tag, "attrs": {"id": node_id}, "children": list(children)}


def test_saved_blocks_offline(tmp_path):
    node = shutil.which("node")
    if node is None:
        pytest.skip("node is not installed")
    source = (STATIC / "saved.js").read_text()
    assert "innerHTML" not in source
    (tmp_path / "package.json").write_text('{"type":"module"}')
    (tmp_path / "saved.js").write_text(source)
    page = _node("document", "page", _node("button", "saved-open", _node("span", "saved-count")), _node("button", "card-save"), _node("button", "card-compare"),
                 _node("dialog", "saved", _node("div", "saved-body"), _node("button", "saved-close")))
    (tmp_path / "page.json").write_text(json.dumps(page))
    done = subprocess.run([node, "tests/saved_ui.mjs", str(tmp_path)], check=False, capture_output=True, text=True)
    assert done.returncode == 0, done.stdout + done.stderr
