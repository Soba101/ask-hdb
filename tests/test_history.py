"""Sales history of one block: the endpoint against an independent pandas count, and the panel in a fake DOM."""

import json
import shutil
import subprocess
from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from ask_hdb import api

BLOCK = "blk_101_bishan-st-12"
# The sales and place tables are git-ignored, so CI has no copy: tests that read them skip there.
needs_data = pytest.mark.skipif(not Path("data/clean/resale.parquet").exists(), reason="needs the local data/clean tables")
client = TestClient(api.create_app())  # no `with`: the model warm-up must not run


@needs_data
def test_history_matches_the_parquet_newest_first():
    raw = pd.read_parquet(Path(__file__).parents[1] / "data/clean/resale.parquet")
    mine = raw[raw.block_id == BLOCK]
    body = client.get(f"/history/block/{BLOCK}").json()
    assert body["block_id"] == BLOCK and body["source"] == "HDB resale data (data.gov.sg)" and body["limits"]
    assert body["as_of"] == f"{raw.sale_month.max():%Y-%m}"
    sales = body["sales"]
    assert len(sales) == len(mine) > 8
    assert sorted(s[4] for s in sales) == sorted(mine.resale_price)
    assert [s[0] for s in sales] == sorted((f"{m:%Y-%m}" for m in mine.sale_month), reverse=True)
    for month, flat_type, storey, area, price, lease in sales:
        low, high = map(int, storey.split("-"))
        assert len(storey) == 5
        assert ((mine.sale_month == month + "-01") & (mine.flat_type == flat_type) & (mine.storey_low == low)
                & (mine.storey_high == high) & (mine.floor_area_sqm == area) & (mine.resale_price == price)
                & (mine.lease_left_months == lease)).any()
    assert client.get(f"/history/block/{BLOCK}").json() == body


@needs_data
def test_history_unknown_block_is_404():
    assert client.get("/history/block/blk_nothing").status_code == 404
    assert client.get("/history/block/mrt_ew2").status_code == 404


def test_history_panel(tmp_path):
    node = shutil.which("node")
    if node is None:
        pytest.skip("node is not installed")
    source = Path("src/ask_hdb/api/static/history.js").read_text()
    assert "innerHTML" not in source
    (tmp_path / "package.json").write_text('{"type":"module"}')
    (tmp_path / "history.js").write_text(source)
    (tmp_path / "page.json").write_text(json.dumps({"tag": "document", "attrs": {}, "children": []}))
    done = subprocess.run([node, "tests/history_ui.mjs", str(tmp_path)], check=False, capture_output=True, text=True)
    assert done.returncode == 0, done.stdout + done.stderr
