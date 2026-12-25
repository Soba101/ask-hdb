// The sales history panel with fake data: edge cases, the table, the unit switch and the tooltip.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { all, folder, fire } from "./ui_dom.mjs";

const make = document.createElement;
document.createElementNS = (ns, tag) => make(tag);
const { renderHistory } = await import(pathToFileURL(folder + "/history.js"));
const sale = (month, price, type = "4 ROOM", storey = "04-06") => [month, type, storey, 90, price, 800];
const panel = (sales, unit = () => "sqm") => {
  const root = make("div");
  root.append("old content");
  const handle = renderHistory(root, { as_of: "2026-10", source: "HDB <img>", limits: ["Not a valuation."], sales }, { areaUnit: unit });
  return { root, handle };
};
const tagged = (root, tag) => all(root).filter((n) => n.tagName === tag);
const one = (root, name) => all(root).find((n) => n.className.split(" ").includes(name));
const rows = (root) => tagged(tagged(root, "tbody")[0], "tr");
const finite = (root) => {
  for (const node of all(root)) assert.doesNotMatch(JSON.stringify(node.attrs) + node.textContent, /NaN|Infinity|undefined/);
};

{ const { root, handle } = panel([]);
  assert.equal(root.textContent, "No resale recorded for this block since 2017.");
  handle.refresh(); }

{ const { root } = panel([sale("2019-03", 400000)]);
  finite(root);
  assert.equal(tagged(root, "circle").length, 1);
  assert.equal(tagged(root, "button").length, 0, "one type and one sale need no control");
  assert.equal(tagged(root, "polyline").length, 0);
  assert.match(one(root, "hist-summary").textContent, /^1 sale, Mar 2019 · latest \$400,000/);
  assert.equal(tagged(root, "svg")[0].getAttribute("role"), "img");
  assert.match(tagged(root, "svg")[0].getAttribute("aria-label"), /1 sale of 4 Room flats/); }

// Same price everywhere, including a same-month pair, near a million.
for (const price of [500000, 1000000]) {
  const { root } = panel([sale("2020-05", price), sale("2020-05", price), sale("2020-01", price)]);
  finite(root);
  const labels = tagged(root, "text").map((n) => n.textContent).filter((t) => t.startsWith("$"));
  assert.equal(new Set(labels).size, labels.length, "no repeated price labels: " + labels);
  assert.ok(labels.length >= 2 && labels.length <= 5);
}

// Near-equal prices above a million, and a range that crosses it.
for (const pair of [[1250000, 1250888], [980000, 1050000]]) {
  const labels = tagged(panel(pair.map((price) => sale("2020-05", price))).root, "text").map((n) => n.textContent).filter((t) => t.startsWith("$"));
  assert.equal(new Set(labels).size, labels.length, "no repeated price labels: " + labels);
}

assert.equal(tagged(panel([sale("2020-05", 1), sale("2020-01", 2)]).root, "polyline").length, 0, "two sales make no median");
assert.equal(tagged(panel([sale("2020-05", 3e5), sale("2020-02", 4e5), sale("2020-01", 5e5)]).root, "polyline").length, 1);

{ let unit = "sqm";
  const many = Array.from({ length: 11 }, (_, i) => sale(`2025-${String(11 - i).padStart(2, "0")}`, 450000 + i * 1000));
  const few = [sale("2024-01", 700000, "5 ROOM", "10-12"), sale("2018-01", 600000, "5 ROOM")];
  const { root, handle } = panel([...many, ...few], () => unit);
  const [four, five, more] = tagged(root, "button");
  assert.deepEqual([four.textContent, five.textContent], ["4 Room", "5 Room"]);
  assert.equal(four.getAttribute("aria-pressed"), "true", "the type with most sales is the default");
  assert.equal(rows(root).length, 8);
  assert.equal(more.textContent, "Show all 11 sales");
  fire(more, "click");
  assert.equal(rows(root).length, 11);
  assert.equal(more.getAttribute("aria-expanded"), "true");
  assert.ok(tagged(root, "button").includes(more), "the button stays, so focus stays");

  fire(five, "click");
  assert.equal(five.getAttribute("aria-pressed"), "true");
  assert.equal(rows(root).length, 2);
  assert.match(one(root, "hist-summary").textContent, /2 sales, Jan 2018 to Jan 2024 · lowest \$600,000, highest \$700,000 · latest \$700,000, Jan 2024, storey 10–12/);
  assert.match(rows(root)[0].textContent, /90 sqm\$700,000\$7,778$/);
  unit = "sqft"; handle.refresh();
  assert.equal(five.getAttribute("aria-pressed"), "true", "refresh keeps the chosen type");
  assert.match(tagged(root, "thead")[0].textContent, /\$\/sq ft/);
  assert.match(rows(root)[0].textContent, /969 sq ft\$700,000\$723$/);
  finite(root);

  const svg = tagged(root, "svg")[0], tip = one(root, "hist-tip"), dot = tagged(root, "circle")[0];
  svg.rect = { left: 0, top: 0, width: 320, height: 180 };
  fire(svg, "click", { clientX: Number(dot.getAttribute("cx")) + 2, clientY: Number(dot.getAttribute("cy")) });
  assert.equal(tip.hidden, false);
  assert.equal(tip.textContent, "Jan 2024 · storey 10–12 · $700,000");
  fire(svg, "pointerleave", { pointerType: "touch" });
  assert.equal(tip.hidden, false, "lifting a finger keeps the tooltip");
  fire(svg, "pointerleave", { pointerType: "mouse" });
  assert.equal(tip.hidden, true);
  assert.equal(dot.getAttribute("class"), "hist-dot");
  assert.match(one(root, "hist-note").textContent, /Source: HDB <img>, sales to Oct 2026\. Not a valuation\./);
}
