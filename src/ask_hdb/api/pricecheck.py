"""Compare an asking price with recent sales near one block: the chat's compare_price, for the block card."""

from typing import Annotated

from fastapi import APIRouter, HTTPException, Query

from ask_hdb.api import mapdata
from ask_hdb.compare import compare_price
from ask_hdb.geo.loaders import load_blocks
from ask_hdb.tools import load_sales

router = APIRouter()
STOREY_TOL, LEASE_TOL_YEARS, EXAMPLES = 3, 5, 5


@router.get("/price-check/block/{key}")
def price_check(key: str, flat_type: str, price: Annotated[int, Query(ge=50_000, le=5_000_000)],
                storey: Annotated[int | None, Query(ge=1, le=60)] = None):
    """The past 12 months of similar sales: this block, else its street, else its town (at least 5 sales)."""
    if mapdata.resolve({"kind": "block", "id": key}) is None:
        raise HTTPException(404, "Unknown place.")
    sales = load_sales()  # a shared cached frame: filter it, never change it
    mine = sales[sales.block_id == key]
    if flat_type not in set(mine.flat_type):
        raise HTTPException(404, "No recorded sales of this flat type in this block.")
    newest, latest = mine.sort_values("sale_month").iloc[-1], sales.sale_month.max()
    # The lease left now, so an old sale of this block does not make its lease look longer than it is.
    since = (latest.year - newest.sale_month.year) * 12 + latest.month - newest.sale_month.month
    found = compare_price(sales, key, price, flat_type=flat_type, storey_mid=storey, max_examples=EXAMPLES,
                          lease_left_months=int(newest.lease_left_months) - since, lease_tol_months=LEASE_TOL_YEARS * 12)
    blocks = load_blocks().set_index("block_id")
    found["examples"] = [{**row, "label": mapdata.block_label(blocks.loc[row["block_id"]])} for row in found["examples"]]
    alike = ["same flat type", f"lease within {LEASE_TOL_YEARS} years"] + ([f"within {STOREY_TOL} floors of yours"] if storey else [])
    return {**found, "flat_type": flat_type, "alike": alike, "source": "HDB resale data (data.gov.sg)"}
