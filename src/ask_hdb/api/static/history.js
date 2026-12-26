// Recorded sales of one block: a dot chart and a table. Facts from the server only; nothing is estimated.
const SVG = "http://www.w3.org/2000/svg";
const SQFT_PER_SQM = 10.7639104, FIRST_YEAR = 2017, NEWEST = 8, MIN_FOR_LINE = 3;
const W = 320, H = 180, LEFT = 54, RIGHT = 8, TOP = 8, BOTTOM = 22;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const monthName = (ym) => MONTHS[Number(ym.slice(5)) - 1] + " " + ym.slice(0, 4);
const monthIndex = (ym) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5)) - 1;
export const money = (n) => "$" + Math.round(n).toLocaleString("en-SG");
const storeys = (s) => s.replace("-", "–");
export const typeName = (t) => t.toLowerCase().replace(/(^|[ -])\w/g, (c) => c.toUpperCase());
const count = (n) => n + (n === 1 ? " sale" : " sales");

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}
// SVG elements need their namespace, and className is read-only on them.
function shape(parent, tag, attrs, text) {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text != null) node.textContent = text;
  parent.append(node);
  return node;
}

// A few round price ticks around the data. The floor on the range avoids a zero division,
// and stops near-equal prices from looking far apart.
function priceTicks(low, high) {
  const range = (high === low ? high * 0.1 : Math.max(high - low, high * 0.02)) || 1;
  const base = 10 ** Math.floor(Math.log10(range / 3));
  const step = base * [1, 2, 2.5, 5, 10].find((m) => m * base >= range / 3);
  let from = Math.floor(low / step) * step, to = Math.ceil(high / step) * step;
  if (from === to) { from -= step; to += step; }
  const ticks = [];
  for (let value = from; value <= to + step / 2; value += step) ticks.push(value);
  // Enough decimals that two ticks never print the same label.
  const unit = to >= 1e6 ? 1e6 : 1e3;
  const decimals = [0, 1, 2, 3].find((d) => Number.isInteger(Math.round(step / unit * 10 ** d * 1e6) / 1e6)) ?? 3;
  return { from, to, ticks, label: (v) => "$" + (v / unit).toFixed(decimals) + (unit === 1e6 ? "m" : "k") };
}

// Median price of each year that has enough sales, split into runs of neighbouring years so no line crosses a gap.
function medianRuns(sales) {
  const years = new Map();
  for (const sale of sales) {
    const year = Number(sale[0].slice(0, 4));
    if (!years.has(year)) years.set(year, []);
    years.get(year).push(sale[4]);
  }
  const runs = [];
  for (const [year, prices] of [...years].sort((a, b) => a[0] - b[0])) {
    if (prices.length < MIN_FOR_LINE) continue;
    prices.sort((a, b) => a - b);
    const middle = prices.length >> 1;
    const median = prices.length % 2 ? prices[middle] : (prices[middle - 1] + prices[middle]) / 2;
    const last = runs.at(-1);
    if (last && last.at(-1).year === year - 1) last.push({ year, median });
    else runs.push([{ year, median }]);
  }
  return runs;
}

function chart(sales, asOf, type) {
  const wrap = el("div", "hist-chart");
  const prices = sales.map((s) => s[4]), low = Math.min(...prices), high = Math.max(...prices);
  const y = priceTicks(low, high), lastYear = Number(asOf.slice(0, 4));
  const start = FIRST_YEAR * 12, span = (lastYear + 1) * 12 - start;
  const px = (month) => LEFT + (month - start) / span * (W - LEFT - RIGHT);
  const py = (price) => TOP + (y.to - price) / (y.to - y.from) * (H - TOP - BOTTOM);
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.setAttribute("class", "hist-svg");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", `Dot chart of ${count(sales.length)} of ${typeName(type)} flats by month, ${FIRST_YEAR} to ${monthName(asOf)}, `
    + `from ${money(low)} to ${money(high)}. The table below lists the sales.`);
  for (const tick of y.ticks) {
    shape(svg, "line", { class: "hist-grid", x1: LEFT, x2: W - RIGHT, y1: py(tick), y2: py(tick) });
    shape(svg, "text", { class: "hist-tick", x: LEFT - 6, y: py(tick) + 3.5, "text-anchor": "end" }, y.label(tick));
  }
  // A line each January, so a year label clearly names the band between two lines.
  for (let year = FIRST_YEAR; year <= lastYear + 1; year++) {
    shape(svg, "line", { class: "hist-grid", x1: px(year * 12), x2: px(year * 12), y1: TOP, y2: H - BOTTOM });
  }
  const every = Math.ceil((lastYear - FIRST_YEAR + 1) / 5);
  for (let year = FIRST_YEAR; year <= lastYear; year += every) {
    shape(svg, "text", { class: "hist-tick", x: px(year * 12 + 6), y: H - 6, "text-anchor": "middle" }, String(year));
  }
  const runs = medianRuns(sales);
  for (const run of runs) {
    // One year on its own is drawn as a short level mark.
    const points = run.length > 1 ? run.map((p) => [px(p.year * 12 + 6), py(p.median)])
      : [3, 9].map((m) => [px(run[0].year * 12 + m), py(run[0].median)]);
    shape(svg, "polyline", { class: "hist-median", points: points.map((p) => p.join(",")).join(" ") });
  }
  const dots = sales.map((sale) => {
    const x = px(monthIndex(sale[0])), cy = py(sale[4]);
    return { sale, x, y: cy, node: shape(svg, "circle", { class: "hist-dot", cx: x, cy, r: 3.5 }) };
  });
  const tip = el("div", "hist-tip");
  tip.hidden = true;
  let picked = null;
  const hide = () => { tip.hidden = true; picked?.node.setAttribute("class", "hist-dot"); picked = null; };
  // The nearest dot wins, so a finger does not have to hit a 7px circle.
  const pick = (event) => {
    const box = svg.getBoundingClientRect();
    const atX = (event.clientX - box.left) * W / box.width, atY = (event.clientY - box.top) * H / box.height;
    let best = null, distance = 24;
    for (const dot of dots) {
      const d = Math.hypot(dot.x - atX, dot.y - atY);
      if (d < distance) { best = dot; distance = d; }
    }
    if (best === picked) return;
    hide();
    if (!best) return;
    picked = best;
    best.node.setAttribute("class", "hist-dot hist-dot-on");
    const [month, , storey, , price] = best.sale;
    tip.textContent = `${monthName(month)} · storey ${storeys(storey)} · ${money(price)}`;
    const across = best.x / W * 100;
    // Shifting by the same share as the position keeps the box inside the chart at both edges.
    tip.style.left = across + "%";
    tip.style.top = best.y / H * 100 + "%";
    tip.style.transform = `translate(${-across}%, ${best.y < H / 2 ? "10px" : "calc(-100% - 10px)"})`;
    tip.hidden = false;
  };
  svg.addEventListener("pointermove", pick);
  svg.addEventListener("click", pick);
  // A finger "leaves" as soon as it lifts, so only a mouse leaving closes the tooltip.
  svg.addEventListener("pointerleave", (event) => { if (event.pointerType === "mouse") hide(); });
  wrap.append(svg, tip);
  if (runs.length) wrap.append(el("p", "hist-key", `Dots are sales. The line shows the yearly median, for years with ${MIN_FOR_LINE} or more sales.`));
  return wrap;
}

function table(sales, unit, open, onToggle) {
  const box = el("div", "hist-table-wrap"), grid = el("table", "hist-table");
  const caption = el("caption", "hist-caption");
  const perUnit = unit === "sqft" ? "$/sq ft" : "$/sqm";
  const head = el("thead"), headRow = el("tr"), body = el("tbody");
  for (const title of ["Month", "Storey", "Size", "Price", perUnit]) {
    const th = el("th", null, title);
    th.setAttribute("scope", "col");
    headRow.append(th);
  }
  head.append(headRow);
  grid.append(caption, head, body);
  box.append(grid);
  const fill = () => {
    const shown = open ? sales : sales.slice(0, NEWEST);
    caption.textContent = open || sales.length <= NEWEST ? "All sales, newest first" : `Newest ${NEWEST} sales`;
    body.replaceChildren(...shown.map(([month, , storey, sqm, price]) => {
      const area = unit === "sqft" ? sqm * SQFT_PER_SQM : sqm;
      const row = el("tr");
      row.append(...[monthName(month), storeys(storey), Math.round(area).toLocaleString("en-SG") + (unit === "sqft" ? " sq ft" : " sqm"),
        money(price), money(price / area)].map((text) => el("td", null, text)));
      return row;
    }));
  };
  fill();
  if (sales.length > NEWEST) {
    const more = el("button", "hist-more");
    const label = () => {
      more.textContent = open ? "Show fewer sales" : `Show all ${sales.length} sales`;
      more.setAttribute("aria-expanded", String(open));
    };
    more.type = "button";
    label();
    // Only the rows change, so the button keeps keyboard focus.
    more.onclick = () => { open = !open; onToggle(open); fill(); label(); };
    box.append(more);
  }
  return box;
}

export function renderHistory(root, data, { areaUnit }) {
  const types = new Map();
  for (const sale of data.sales) {
    if (!types.has(sale[1])) types.set(sale[1], []);
    types.get(sale[1]).push(sale); // the server's order (newest first) is kept
  }
  root.replaceChildren();
  if (!types.size) {
    root.append(el("p", "hist-empty", "No resale recorded for this block since 2017."));
    return { refresh() {} };
  }
  const names = [...types.keys()].sort();
  let type = names.reduce((best, name) => (types.get(name).length > types.get(best).length ? name : best));
  let open = false;
  const body = el("div", "hist-body"), summary = el("p", "hist-summary"), buttons = [];
  summary.setAttribute("aria-live", "polite"); // it stays in the page, so a new type is read out
  const draw = () => {
    const sales = types.get(type), prices = sales.map((s) => s[4]), [month, , storey, , price] = sales[0];
    const period = sales.length > 1 && sales.at(-1)[0] !== month ? `${monthName(sales.at(-1)[0])} to ${monthName(month)}` : monthName(month);
    const range = sales.length > 1 ? ` · lowest ${money(Math.min(...prices))}, highest ${money(Math.max(...prices))}` : "";
    summary.textContent = `${count(sales.length)}, ${period}${range} · latest ${money(price)}, ${monthName(month)}, storey ${storeys(storey)}`;
    body.replaceChildren(chart(sales, data.as_of, type), table(sales, areaUnit(), open, (value) => { open = value; }));
    for (const [name, button] of buttons) button.setAttribute("aria-pressed", String(name === type));
  };
  if (names.length > 1) {
    const control = el("div", "hist-seg");
    control.setAttribute("role", "group");
    control.setAttribute("aria-label", "Flat type");
    for (const name of names) {
      const button = el("button", null, typeName(name));
      button.type = "button";
      button.onclick = () => { if (name !== type) { type = name; open = false; draw(); } };
      buttons.push([name, button]);
      control.append(button);
    }
    root.append(control);
  }
  const note = el("p", "hist-note", `Source: ${data.source}, sales to ${monthName(data.as_of)}. ${data.limits.join(" ")}`);
  root.append(summary, body, note);
  draw();
  return { refresh: draw };
}
