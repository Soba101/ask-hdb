"""The price check on the block card: the endpoint against an independent pandas count, and the form in a fake DOM."""

import json
import shutil
import subprocess
from pathlib import Path

import pandas as pd
import pytest
from fastapi.testclient import TestClient

from ask_hdb import api

needs_data = pytest.mark.skipif(not Path("data/clean/resale.parquet").exists(), reason="needs the local data/clean tables")
client = TestClient(api.create_app())  # no `with`: the model warm-up must not run


@needs_data
def test_a_busy_block_is_compared_with_its_own_similar_sales():
    raw = pd.read_parquet("data/clean/resale.parquet")
    latest = raw.sale_month.max()
    recent = raw[(raw.sale_month > latest - pd.DateOffset(months=12)) & (raw.flat_type == "4 ROOM")]
    block = recent.groupby("block_id").size().idxmax()
    storey = int(recent[recent.block_id == block].storey_mid.median())
    got = client.get(f"/price-check/block/{block}", params={"flat_type": "4 ROOM", "price": 700_000, "storey": storey}).json()
    mine = recent[(recent.block_id == block) & recent.storey_mid.between(storey - 3, storey + 3)]
    assert got["level"] == "block" and got["n_comparables"] == len(mine) >= 5
    assert got["median"] == round(mine.resale_price.median()) and got["diff_vs_median"] == 700_000 - got["median"]
    assert len(got["examples"]) == 5 and all(row["label"].startswith("Blk ") for row in got["examples"])
    assert "Comparison of past sales, not a valuation" in got["notes"]


@needs_data
def test_bad_input_is_refused():
    url = "/price-check/block/blk_101_bishan-st-12"
    sold = client.get("/history/block/blk_101_bishan-st-12").json()["sales"][0][1]
    assert client.get(url, params={"flat_type": sold, "price": 700_000}).status_code == 200
    assert client.get(url, params={"flat_type": "9 ROOM", "price": 700_000}).status_code == 404
    assert client.get("/price-check/block/nope", params={"flat_type": sold, "price": 700_000}).status_code == 404
    for extra in ({"price": 5}, {"price": 10**9}, {"price": "x"}, {"price": 700_000, "storey": 99}):
        assert client.get(url, params={"flat_type": sold, **extra}).status_code == 422


def test_price_check_form(tmp_path):
    node = shutil.which("node")
    if node is None:
        pytest.skip("node is not installed")
    (tmp_path / "package.json").write_text('{"type":"module"}')
    for name in ("price-check.js", "history.js"):
        source = Path("src/ask_hdb/api/static", name).read_text()
        assert "innerHTML" not in source
        (tmp_path / name).write_text(source)
    (tmp_path / "page.json").write_text(json.dumps({"tag": "document", "attrs": {}, "children": []}))
    done = subprocess.run([node, "tests/price_check_ui.mjs", str(tmp_path)], check=False, capture_output=True, text=True)
    assert done.returncode == 0, done.stdout + done.stderr
