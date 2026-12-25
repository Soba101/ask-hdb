// Each fixture comes from a plain function registered in tools.py.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { folder } from "./ui_dom.mjs";
const { facts, factList, stepName } = await import(pathToFileURL(folder + "/evidence.js"));
const results = JSON.parse(await readFile(folder + "/evidence.json", "utf8"));
const money = new Set(["median", "mean", "min", "max", "p25", "p75", "price", "resale_price", "amount",
  "diff_vs_median", "monthly_payment_cap", "price_low", "price_high", "launch_low", "launch_high",
  "resale_median", "resale_p25", "resale_p75"]);
const plain = new Set(["n_sales", "year", "storey_low", "storey_high", "storey_mid", "floor_area_sqm",
  "lease_commence_year", "lease_left_months", "n_comparables", "pct_vs_median", "tenure_years", "rate_pct",
  "result", "n_within", "within_km", "km", "n_projects", "wait_months", "units", "n_rows", "financial_year", "n_resales"]);
let numbers = 0;
function check(object) {
  if (!object || typeof object !== "object") return;
  if (Array.isArray(object)) { object.forEach(check); return; }
  for (const [key, value] of Object.entries(object)) {
    if (typeof value === "number") {
      assert.ok(money.has(key) || plain.has(key), "classify real numeric field: " + key);
      const rows = facts({ [key]: value });
      assert.equal(rows.length, 1, "keep numeric fact " + key);
      const shown = String(rows[0][1]);
      assert.equal(shown.startsWith("$"), money.has(key), key + " currency for " + value + ": " + shown);
      assert.equal(Number(shown.replace(/[$,]/g, "")), value, key + " must keep the tool value");
      numbers++;
    // Rule citations have mixed-unit 'value' fields; they remain in the raw result.
    } else if (key !== "rules" && value && typeof value === "object") check(value);
  }
}
Object.values(results).forEach(check);
assert.ok(numbers > 50);
assert.equal(facts(results.no_grant).find(([key]) => key === "Amount")[1], "$0");
assert.equal(facts(results.comparison).find(([key]) => key === "Price")[1], "$1");
assert.equal(facts(results.calculation).find(([key]) => key === "Result")[1], "0.142857");
assert.equal(facts(results.stats).find(([key]) => key === "N sales")[1].includes("$"), false);
// Currency must depend on the unit, including a negative price difference.
for (const [key, value, expected] of [["pct_vs_median", 1234.56789, "1,234.56789"],
  ["loan_years", 2026, "2026"], ["price_count", 2026, "2,026"],
  ["median_storey", 12, "12"], ["price", 999.123456, "$999.123456"],
  ["diff_vs_median", -1200.25, "$-1,200.25"]]) {
  assert.equal(facts({ [key]: value })[0][1], expected, key);
}
for (const value of [null, undefined, [], "a", 42]) assert.deepEqual(facts(value), []);
assert.deepEqual(facts({ source: "url", as_of: "date", scope: "town", status: "ok", block_id: "blk_a",
  missing: null, empty: "", too_long: "a".repeat(81), list: [], detail: {}, eligible: true, denied: false }),
[["Eligible", "Yes"], ["Denied", "No"]]);
assert.equal(facts(Object.fromEntries(Array.from({ length: 15 }, (_, i) => ["n_" + i, i]))).length, 10);
assert.equal(stepName("price_stats"), "Resale price summary");
assert.equal(stepName("unknown_tool"), "Unknown tool");
const label = "<img src=x><script>bad</script>", list = factList({ name: label, price: 1 });
assert.equal(list.tagName, "dl"); assert.equal(list.className, "facts");
assert.deepEqual(list.children.map((el) => el.tagName), ["dt", "dd", "dt", "dd"]);
assert.equal(list.children[1].textContent, label); assert.equal(list.children[3].textContent, "$1");
assert.equal(list.querySelectorAll("img").length, 0); assert.equal(list.querySelectorAll("script").length, 0);
console.log("evidence: " + numbers + " real numeric fields, currency, exact values and text safety passed");
