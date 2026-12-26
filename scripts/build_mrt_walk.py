"""Build data/clean/mrt_walk.parquet: the walk from every block to its nearest MRT exit, over our own OpenStreetMap paths.

Run after scripts/build_walk_graph.py and scripts/build_amenities.py:  uv run python scripts/build_mrt_walk.py
"""

import numpy as np
import pandas as pd
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import dijkstra

from ask_hdb.geo import walk
from ask_hdb.geo.loaders import ROOT, load_amenities, load_blocks, load_places


def nearest_exit(router, exits):
    """(metres, exit row) for each graph node: one search that starts at all exits together."""
    starts = {}
    for row in exits.itertuples():
        node = router.nearest(row.lat, row.lng)
        if node is not None:
            gap = walk.metres(row.lat, row.lng, router.lat[node], router.lng[node])  # from the path to the exit itself
            starts[int(node)] = min(starts.get(int(node), (gap, row)), (gap, row), key=lambda item: item[0])
    count = len(router.lat)
    graph = csr_matrix((router.cost, router.dst, router.start), shape=(count, count))
    cost, before, source = dijkstra(graph, indices=list(starts), min_only=True, return_predecessors=True)
    metres = np.full(count, np.inf)
    # The path is the cheapest one (as in Router.path), so its length is added up along that path, nearest node first.
    for node in np.argsort(cost):
        if not np.isfinite(cost[node]):
            break
        previous = before[node]
        metres[node] = starts[int(node)][0] if previous < 0 else metres[previous] + walk.metres(
            router.lat[previous], router.lng[previous], router.lat[node], router.lng[node])
    return metres, [starts[int(node)][1] if node >= 0 else None for node in source]


def build(router, blocks, exits):
    metres, exit_of = nearest_exit(router, exits)
    rows = []
    for block in blocks[blocks.lat.notna() & blocks.lng.notna()].itertuples():
        node = router.nearest(block.lat, block.lng)
        if node is None or not np.isfinite(metres[node]):
            continue
        goal = exit_of[node]
        total = metres[node] + walk.metres(block.lat, block.lng, router.lat[node], router.lng[node])
        # The same rule as amenities.osm_route: a far longer path is more likely a gap in the map than a real detour.
        if total <= 2 * walk.metres(block.lat, block.lng, goal.lat, goal.lng) + 100:
            rows.append((block.block_id, goal.place_id, round(total), int(np.ceil(total / walk.SPEED_MS / 60))))
    return pd.DataFrame(rows, columns=["block_id", "place_id", "metres", "minutes"])


if __name__ == "__main__":
    amenities, places = load_amenities(), load_places()
    exits = amenities[(amenities.kind == "mrt_exit") & amenities.place_id.isin(places[places.kind == "mrt"].place_id)]
    table = build(walk.Router(ROOT / "data/clean/walk_graph.npz"), load_blocks(), exits)
    table.to_parquet(ROOT / "data/clean/mrt_walk.parquet", index=False)
    print(len(table), "of", len(load_blocks()), "blocks;", {m: int((table.minutes <= m).sum()) for m in (5, 10, 15)}, "within that many minutes")
