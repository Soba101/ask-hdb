// An asking price next to recent similar sales. The server picks and counts the sales; this file only shows them.
const money = (n) => "$" + Math.round(n).toLocaleString("en-SG");
const typeName = (t) => t.toLowerCase().replace(/(^|[ -])\w/g, (c) => c.toUpperCase());
const WHERE = { block: "in this block", street: "on this street", town: "in this town" };
const PLACE = { below_p25: "Lower than most similar sales", within_middle_half: "In the usual range of similar sales", above_p75: "Higher than most similar sales" };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}
function field(label, control) {
  const box = el("label", null, label);
  box.append(control);
  return box;
}
function numberBox(placeholder) {
  const input = el("input");
  input.type = "text"; input.inputMode = "numeric"; input.autocomplete = "off"; input.placeholder = placeholder;
  return input;
}

// The bar runs from the lowest to the highest sale, or to the asking price when that is outside. The text says the same.
function bar(data) {
  const low = Math.min(data.min, data.price), span = Math.max(data.max, data.price) - low || 1;
  const at = (n) => (n - low) / span * 100;
  const track = el("div", "check-bar"), middle = el("i", "check-middle"), mark = el("i", "check-mark");
  track.setAttribute("aria-hidden", "true");
  middle.style.left = at(data.p25) + "%"; middle.style.width = Math.max(1, at(data.p75) - at(data.p25)) + "%";
  mark.style.left = at(data.price) + "%";
  track.append(middle, mark);
  return track;
}

function answer(data) {
  if (!data.n_comparables) return [el("p", null, "No similar sales in the last 12 months, so there is nothing to compare with.")];
  const n = data.n_comparables, gap = data.diff_vs_median, few = n < 5;
  const against = gap === 0 ? "the same as" : `${money(Math.abs(gap))} (${Math.abs(data.pct_vs_median)}%) ${gap > 0 ? "above" : "below"}`;
  const list = el("ul");
  for (const sale of data.examples) {
    list.append(el("li", null, `${sale.sale_month}: ${money(sale.price)} · ${sale.label} · storey ${sale.storey_low}–${sale.storey_high} · ${sale.floor_area_sqm} sqm`));
  }
  const more = el("details"); more.append(el("summary", null, "Newest similar sales"), list);
  return [
    el("p", "check-verdict", few ? "Too few similar sales for a firm comparison" : PLACE[data.position]),
    el("p", null, `${money(data.price)} is ${against} the median of ${money(data.median)}.`),
    bar(data),
    el("p", null, `Middle half: ${money(data.p25)} to ${money(data.p75)}. All: ${money(data.min)} to ${money(data.max)}.`),
    el("p", "small", `From ${n} sale${n === 1 ? "" : "s"} ${WHERE[data.level]}, ${data.window.replace("..", " to ")}: ${data.alike.join(", ")}. Flat size and renovation are not compared.`),
    more,
    el("p", "small", "Not a valuation. HDB values a flat only after the seller grants the Option to Purchase. If the price is above that value, you pay the difference in cash. Source: " + data.source + "."),
  ];
}

export function renderPriceCheck(root, blockId, sales) {
  root.replaceChildren();
  const count = {};
  for (const sale of sales) count[sale[1]] = (count[sale[1]] || 0) + 1;
  const types = Object.keys(count).sort();
  if (!types.length) return; // no recorded flat type, nothing to compare
  const form = el("form", "check-form"), type = el("select"), price = numberBox("For example 650000"), storey = numberBox("Optional");
  for (const name of types) { const option = el("option", null, typeName(name)); option.value = name; type.append(option); }
  type.value = types.reduce((best, name) => (count[name] > count[best] ? name : best));
  const go = el("button", null, "Compare"), out = el("div", "check-out");
  go.type = "submit"; out.setAttribute("aria-live", "polite");
  form.append(field("Asking price", price), field("Flat type", type), field("Floor", storey), go);
  let request = 0;
  form.onsubmit = async (event) => {
    event.preventDefault();
    const mine = ++request, asked = Number(price.value.replace(/[$,\s]/g, "")), floor = storey.value.trim();
    if (!(Number.isInteger(asked) && asked >= 50000 && asked <= 5000000)) { out.textContent = "Type a price from $50,000 to $5,000,000."; return; }
    if (floor && !(Number.isInteger(Number(floor)) && floor >= 1 && floor <= 60)) { out.textContent = "Type a floor from 1 to 60, or leave it empty."; return; }
    out.textContent = "Comparing…";
    try {
      const query = new URLSearchParams({ flat_type: type.value, price: asked, ...(floor && { storey: Number(floor) }) });
      const response = await fetch("/price-check/block/" + encodeURIComponent(blockId) + "?" + query);
      if (!response.ok) throw new Error("no answer");
      const data = await response.json();
      if (mine === request) out.replaceChildren(...answer(data));
    } catch {
      if (mine === request) out.textContent = "The price could not be compared. Please try again.";
    }
  };
  root.append(el("h3", null, "Is the asking price fair?"), form, out);
}
