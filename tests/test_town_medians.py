"""Check town summaries against sale-level pandas calculations, independently of block metrics."""

from pathlib import Path

import pandas as pd
import pytest

from ask_hdb.api import mapdata

ROOT = Path(__file__).resolve().parents[1]
FLAT_TYPES = ("3 ROOM", "4 ROOM", "5 ROOM", "EXECUTIVE")
# The sales and place tables are git-ignored, so CI has no copy: tests that read them skip there.
needs_data = pytest.mark.skipif(not Path("data/clean/resale.parquet").exists(), reason="needs the local data/clean tables")


@pytest.fixture(scope="module")
def real_tables():
    # Read clean files directly so cached or substituted loaders cannot change the oracle.
    return (pd.read_parquet(ROOT / "data/clean/resale.parquet"),
            pd.read_parquet(ROOT / "data/clean/blocks.parquet"))


def expected_town(rows, blocks, town):
    sales = rows.loc[rows.town.eq(town)]
    positions = blocks.loc[blocks.town.eq(town)].dropna(subset=["lat", "lng"])
    per_sqm = sales.resale_price.div(sales.floor_area_sqm).median()
    return {"town": town, "label": town.title(), "sales": len(sales),
            "total": int(sales.resale_price.median()), "sqm": round(float(per_sqm)),
            "sqft": round(float(per_sqm) / 10.7639104),
            "lat": round(float(positions.lat.median()), 5),
            "lng": round(float(positions.lng.median()), 5)}


@needs_data
@pytest.mark.parametrize("flat_type", FLAT_TYPES)
@pytest.mark.parametrize("town", ["BISHAN", "TAMPINES"])
def test_real_town_medians_match_pandas(real_tables, monkeypatch, flat_type, town):
    sales, blocks = real_tables
    latest_month = sales.sale_month.max().to_period("M")
    first_month = (latest_month - 23).to_timestamp()
    recent = sales.loc[sales.sale_month.ge(first_month) & sales.flat_type.eq(flat_type)]
    monkeypatch.setattr(mapdata, "load_blocks", lambda: blocks)
    actual = {row["town"]: row for row in mapdata._town_medians(recent)}
    assert actual[town] == expected_town(recent, blocks, town)


@pytest.mark.parametrize("count", range(5))
def test_towns_with_too_few_sales_are_omitted(monkeypatch, count):
    blocks = pd.DataFrame({"town": ["SMALL", "ENOUGH"], "lat": [1.3, 1.4], "lng": [103.8, 103.9]})
    recent = pd.DataFrame([
        *[{"town": "SMALL", "resale_price": 999999, "floor_area_sqm": 100} for _ in range(count)],
        *[{"town": "ENOUGH", "resale_price": 400000 + i, "floor_area_sqm": 100} for i in range(5)],
    ])
    monkeypatch.setattr(mapdata, "load_blocks", lambda: blocks)
    actual = mapdata._town_medians(recent)
    assert [row["town"] for row in actual] == ["ENOUGH"]
    assert actual[0] == expected_town(recent, blocks, "ENOUGH")


def test_sales_are_pooled_and_unit_prices_are_computed_before_the_median(monkeypatch):
    # Unequal block counts expose an incorrect median of block medians.
    recent = pd.DataFrame({"town": ["TEST"] * 7, "block_id": ["a"] * 5 + ["b"] * 2,
                           "resale_price": [100000, 200000, 300000, 400000, 500000, 900000, 950000],
                           "floor_area_sqm": [10, 20, 30, 200, 250, 300, 400]})
    blocks = pd.DataFrame({"town": ["TEST"] * 3, "lat": [1.3, 1.4, 1.8], "lng": [103.7, 103.8, 104.1]})
    monkeypatch.setattr(mapdata, "load_blocks", lambda: blocks)
    actual = mapdata._town_medians(recent)[0]
    assert actual == expected_town(recent, blocks, "TEST")
    assert actual["total"] != recent.groupby("block_id").resale_price.median().median()
    assert actual["sqm"] != round(recent.resale_price.median() / recent.floor_area_sqm.median())


def test_town_without_coordinates_and_empty_sales(monkeypatch):
    blocks = pd.DataFrame({"town": ["MISSING"], "lat": [float("nan")], "lng": [float("nan")]})
    recent = pd.DataFrame({"town": ["MISSING"] * 5, "resale_price": [400000] * 5, "floor_area_sqm": [100] * 5})
    monkeypatch.setattr(mapdata, "load_blocks", lambda: blocks)
    assert mapdata._town_medians(recent) == []
    assert mapdata._town_medians(recent.iloc[:0]) == []
