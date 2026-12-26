// The asking price form with fake answers: input checks, the wording, thin samples, errors and late answers.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { all, deferred, folder, response } from "./ui_dom.mjs";
const { renderPriceCheck } = await import(pathToFileURL(folder + "/price-check.js"));
const root = document.createElement("div"), sale = (type) => ["2026-10", type, "04-06", 90, 500000, 800];
const find = (name) => all(root).filter((n) => n.tagName === name || n.className.split(" ").includes(name));
const data = { price: 700000, n_comparables: 12, level: "street", window: "2026-01..2026-12", median: 650000, p25: 630000, p75: 680000, min: 600000, max: 690000,
  diff_vs_median: 50000, pct_vs_median: 7.7, position: "above_p75", alike: ["same flat type"], source: "HDB",
  examples: [{ sale_month: "2026-11", price: 640000, label: "Blk <img src=x>", storey_low: 4, storey_high: 6, floor_area_sqm: 90 }] };
const calls = []; let reply = async () => response(data);
globalThis.fetch = (url) => { calls.push(url); return reply(); };
const submit = () => find("form")[0].onsubmit({ preventDefault() {} });

renderPriceCheck(root, "blk_a", []);
assert.equal(root.children.length, 0, "no recorded type, no form");
renderPriceCheck(root, "blk a", [sale("5 ROOM"), sale("4 ROOM"), sale("4 ROOM")]);
const [price, storey] = find("input"), out = find("check-out")[0];
assert.equal(find("select")[0].value, "4 ROOM", "the type with most sales is the default");

for (const bad of ["", "abc", "10", "9999999", "650000.5"]) { price.value = bad; await submit(); assert.match(out.textContent, /Type a price/); }
price.value = "$700,000"; storey.value = "0"; await submit(); assert.match(out.textContent, /Type a floor/);
assert.equal(calls.length, 0, "wrong input never reaches the server");

storey.value = "8"; await submit();
assert.equal(calls[0], "/price-check/block/blk%20a?flat_type=4+ROOM&price=700000&storey=8");
for (const text of [/Higher than most similar sales/, /\$700,000 is \$50,000 \(7\.7%\) above the median of \$650,000/, /12 sales on this street/, /Not a valuation/, /Blk <img src=x>/]) assert.match(out.textContent, text);
assert.equal(find("img").length, 0);
assert.equal(find("check-mark")[0].style.left, "100%", "a price above every sale sits at the end of the bar");

reply = async () => response({ ...data, n_comparables: 2, level: "town" }); await submit();
assert.match(out.textContent, /Too few similar sales/); assert.doesNotMatch(out.textContent, /Higher than most/);
reply = async () => response({ n_comparables: 0 }); await submit(); assert.match(out.textContent, /nothing to compare/);
reply = async () => response({}, false); await submit(); assert.match(out.textContent, /could not be compared/);

const late = deferred(); reply = () => late.promise; const first = submit();
reply = async () => response({ ...data, median: 111111 }); await submit();
late.resolve(response(data)); await first;
assert.match(out.textContent, /\$111,111/, "an older answer never replaces a newer one");
