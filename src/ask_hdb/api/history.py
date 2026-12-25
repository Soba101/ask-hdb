"""Every recorded resale of one block since 2017. Recorded facts only: no estimate and no valuation."""

from fastapi import APIRouter, HTTPException

from ask_hdb.api import mapdata
from ask_hdb.tools import load_sales

router = APIRouter()
SOURCE = "HDB resale data (data.gov.sg)"
LIMITS = ["These are recorded resales, not a valuation of any flat.", "The newest month may be incomplete."]


@router.get("/history/block/{key}")
def block_history(key: str):
    """Rows are [month, flat type, storey, area sqm, price, months of lease left], newest month first."""
    if mapdata.resolve({"kind": "block", "id": key}) is None:
        raise HTTPException(404, "Unknown place.")
    sales = load_sales()  # a shared cached frame: filter it, never change it
    # The extra keys give one fixed order inside a month.
    mine = sales[sales.block_id == key].sort_values(
        ["sale_month", "flat_type", "storey_low", "floor_area_sqm", "resale_price"],
        ascending=[False, True, True, True, True], kind="stable")
    rows = [[f"{r.sale_month:%Y-%m}", str(r.flat_type), f"{r.storey_low:02d}-{r.storey_high:02d}",
             float(r.floor_area_sqm), int(r.resale_price), int(r.lease_left_months)] for r in mine.itertuples()]
    return {"block_id": key, "as_of": f"{sales.sale_month.max():%Y-%m}", "source": SOURCE, "limits": LIMITS, "sales": rows}
