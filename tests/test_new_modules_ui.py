"""Run the new modules against local labels and plain tool results, without a model."""

import json
import re
import shutil
import subprocess
from dataclasses import asdict
from pathlib import Path

import pytest
from test_buildings_ui import PageTree

from ask_hdb import calc, compare, sales
from ask_hdb.api import mapdata
from ask_hdb.bto import queries
from ask_hdb.geo.filters import nearest_places
from ask_hdb.rules import BuyerProfile, Flat, grants, loan
from ask_hdb.tools import load_sales

STATIC = Path("src/ask_hdb/api/static")
# The sales and place tables are git-ignored, so CI has no copy: tests that read them skip there.
needs_data = pytest.mark.skipif(not Path("data/clean/resale.parquet").exists(), reason="needs the local data/clean tables")


def search_sample():
    """Keep each shortened street word, other place kinds, and Bishan blocks for ranking."""
    # Other tests replace the loaders; do not reuse their cached feature collection.
    mapdata.features.cache_clear()
    features = mapdata.features()["features"]
    selected, seen = {}, set()
    shortened = {"st", "ave", "rd", "nth", "sth", "dr", "cres", "cl", "pl", "jln", "bt", "lor",
                 "ctrl", "ter", "hts", "gdns", "pk", "upp", "kg", "tg", "c'wealth", "mkt", "amk"}
    for feature in features:
        props = feature["properties"]
        tokens = set(re.findall(r"[^\s().,]+", props["label"].lower()))
        if tokens & shortened - seen or props.get("town") == "BISHAN" or props["kind"] != "block":
            selected[props["id"]] = feature
        seen.update(tokens)
    return {"features": list(selected.values()), "tokens": sorted(seen)}


def evidence_sample():
    """Use the functions registered in tools.py, without the tool or model wrapper."""
    frame = load_sales()
    profile = BuyerProfile(scheme="family", citizenships=["SC", "SC"], ages=[35, 35],
                           monthly_household_income=4400, family_timers="both_first")
    flat = Flat(room=4, lease_left_months=960, price=600000)
    sale = sales.find_sales(frame, town="BISHAN", flat_type="4 ROOM", limit=1)[0]
    comparison = compare.compare_price(frame, sale["block_id"], price=1, flat_type="4 ROOM")
    grant = asdict(grants.cpf_housing_grant(profile, flat))
    no_grant = asdict(grants.phg_amount(profile, flat, relation=None))
    lending = asdict(loan.max_loan(profile, flat))
    projects = queries.list_bto_projects(limit=1)
    history = queries.bto_history("PUNGGOL", "4 ROOM")["rows"]
    return {
        "stats": sales.price_stats(frame, town="BISHAN", flat_type="4 ROOM"),
        "sale": sale, "comparison": comparison, "grant": grant, "no_grant": no_grant,
        "loan": lending, "loan_detail": lending["detail"],
        "calculation": calc.calculate("1 / 7"),
        "nearby": nearest_places(sale["block_id"], "mrt", within_km=2),
        "projects": projects, "flat": projects["projects"][0]["flats"][0],
        "history": history[0],
    }


@pytest.mark.parametrize("module", [pytest.param("search", marks=needs_data), pytest.param("evidence", marks=needs_data), "town-prices"])
def test_new_module_offline(tmp_path, module):
    node = shutil.which("node")
    if node is None:
        pytest.skip("node is not installed")
    (tmp_path / "package.json").write_text('{"type":"module"}')
    source = (STATIC / f"{module}.js").read_text()
    assert "innerHTML" not in source
    assert "<style" not in source
    (tmp_path / f"{module}.js").write_text(source)
    page = PageTree()
    page.feed((STATIC / "index.html").read_text())
    assert len(page.stack) == 1
    (tmp_path / "page.json").write_text(json.dumps(page.root))
    if module == "search":
        (tmp_path / "search.json").write_text(json.dumps(search_sample(), allow_nan=False))
    if module == "evidence":
        (tmp_path / "evidence.json").write_text(json.dumps(evidence_sample(), allow_nan=False))
    script = module.replace("-", "_") + "_ui.mjs"
    done = subprocess.run([node, "tests/" + script, str(tmp_path)], check=False,
                          capture_output=True, text=True, timeout=30)
    assert done.returncode == 0, done.stdout + done.stderr
    print(done.stdout.strip())
