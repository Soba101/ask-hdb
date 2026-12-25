// Saved blocks and their side-by-side table. The list lives in this browser only; every figure is a recorded fact from the server.
const KEY = "ask-hdb.saved", MAX = 4;
const LOADING = "Loading…", NONE = "No data", FEW = "Too few sales", FAILED = "Could not load";
const $ = (id) => document.getElementById(id);

// Stored data is untrusted: anyone or anything on this origin may have written it.
const valid = (item) => !!item && typeof item.id === "string" && item.id.length > 0 && item.id.length <= 100
  && typeof item.label === "string" && item.label.length > 0 && item.label.length <= 200
  && Number.isFinite(item.lat) && Math.abs(item.lat) <= 90 && Number.isFinite(item.lng) && Math.abs(item.lng) <= 180; // the map throws outside these
const pick = ({ id, label, lat, lng }) => ({ id, label, lat, lng });
function load() {
  try {
    const items = JSON.parse(localStorage.getItem(KEY));
    const byId = new Map((Array.isArray(items) ? items : []).filter(valid).map((item) => [item.id, pick(item)]));
    return [...byId.values()].slice(0, MAX);
  } catch { return []; }
}
const money = (n) => "$" + Math.round(n).toLocaleString("en-SG");
function el(tag, text, attrs = {}) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}
function button(text, label, onclick) {
  const node = el("button", text, { type: "button", "aria-label": label });
  node.onclick = onclick;
  return node;
}
// The card states these as sentences; the table keeps the server's wording after the prefix.
function cardValues(card) {
  const fact = (prefix) => card.facts.find((text) => text.startsWith(prefix))?.slice(prefix.length) || NONE;
  const official = card.more_info?.official;
  return { mop: fact("MOP (estimated, approximate): "), mrt: fact("Nearest MRT: "), school: fact("Nearest primary school: "),
    completed: String(official?.completed ?? NONE), floor: String(official?.top_floor ?? NONE) };
}
function metricValues(data, id, unit) {
  const row = Object.hasOwn(data.blocks, id) ? data.blocks[id] : null;
  if (!row) return { price: NONE, sales: NONE, area: NONE, lease: NONE };
  const per = row[unit === "sqft" ? 5 : 4];
  return { price: row[0] == null ? FEW : money(row[0]), sales: String(row[1] ?? NONE),
    area: row[0] == null ? FEW : per == null ? NONE : money(per),
    lease: row[2] == null || row[2] < 0 ? NONE : "About " + row[2] + " years" };
}

export function initSaved({ metrics, openPlace, getCard, areaUnit }) {
  // The in-memory list is the truth, so saving still works for this visit when storage is blocked.
  // shortcut: two open tabs overwrite each other's list; listen for "storage" events if that matters.
  let saved = load(), current = null, request = 0, message = "", blocked = false;

  function update() {
    $("saved-count").textContent = saved.length ? String(saved.length) : "";
    const on = !!current && saved.some((item) => item.id === current.id);
    $("card-save").hidden = !current;
    $("card-compare").hidden = !saved.length;
    $("card-compare").textContent = "Compare " + saved.length;
    $("card-save").textContent = on ? "Saved" : "Save";
    $("card-save").setAttribute("aria-pressed", String(on));
  }
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(saved)); blocked = false; } catch { blocked = true; }
    update();
  }
  function remove(id) {
    saved = saved.filter((item) => item.id !== id);
    message = "";
    persist();
  }
  function open() {
    render();
    if (!$("saved").open) $("saved").showModal();
    // Focus the warning, so it is read out: showModal would otherwise start at the first button.
    $("saved-body").querySelector(".saved-message")?.focus();
  }

  function render() {
    const mine = ++request, body = $("saved-body"), unit = areaUnit() === "sqft" ? "sqft" : "sqm";
    body.replaceChildren();
    if (message) body.append(el("p", message, { class: "saved-message", role: "alert", tabindex: "-1" }));
    if (blocked) body.append(el("p", "This browser is blocking storage, so the list lasts only until you close the page.", { class: "saved-message" }));
    if (!saved.length) {
      body.append(el("p", "No blocks saved yet. Select a block on the map, then press Save on its card.", { class: "saved-empty" }));
      return;
    }
    const wrap = el("div", "", { class: "saved-scroll", role: "region", tabindex: "0", "aria-label": "Comparison of saved blocks" });
    const table = el("table", "", { class: "saved-table" });
    const head = el("tr"), actions = el("tr"), thead = el("thead"), tbody = el("tbody");
    head.append(el("th", "Fact", { scope: "col" }));
    actions.append(el("th", "Actions", { scope: "row" }));
    saved.forEach((item, column) => {
      head.append(el("th", item.label, { scope: "col" }));
      const cell = el("td"), group = el("div", "", { class: "saved-actions" });
      group.append(button("Open", "Open " + item.label, () => {
        $("saved").close(); // before the map moves, so the card is not behind a modal
        openPlace({ kind: "block", ...item });
      }), button("Remove", "Remove " + item.label, () => {
        remove(item.id);
        render();
        const rest = $("saved-body").querySelectorAll(".saved-remove");
        (rest[Math.min(column, rest.length - 1)] || $("saved-close")).focus();
      }));
      group.children[1].className = "saved-remove";
      cell.append(group); actions.append(cell);
    });
    thead.append(head); tbody.append(actions);
    const rows = {};
    for (const [key, label] of [["price", "Median price"], ["sales", "Sales counted"], ["area", "Median price per " + (unit === "sqft" ? "sq ft" : "sqm")],
      ["lease", "Remaining lease"], ["mop", "MOP status (estimated)"], ["mrt", "Nearest MRT"], ["school", "Nearest primary school"],
      ["completed", "Completed"], ["floor", "Top floor"]]) {
      const row = el("tr"), title = el("th", label, { scope: "row" }), cells = saved.map(() => el("td", LOADING));
      row.append(title, ...cells); tbody.append(row);
      rows[key] = { title, cells };
    }
    table.append(el("caption", "Saved blocks compared"), thead, tbody);
    wrap.append(table);
    body.append(wrap, el("p", "Recorded resale medians, not a valuation. Distances are straight-line. Saved only in this browser.", { class: "saved-note" }));

    // Cells fill as answers arrive, so one slow or failed request does not hold back the rest or move focus.
    const fill = (column, values) => {
      for (const [key, value] of Object.entries(values)) rows[key].cells[column].textContent = value;
    };
    const items = [...saved];
    Promise.resolve().then(metrics).then(({ flat, data }) => {
      if (mine !== request) return;
      rows.price.title.textContent = "Median price, " + flat + ", last " + data.window_months + " months";
      rows.sales.title.textContent = "Sales counted, " + flat;
      rows.area.title.textContent += ", " + flat;
      items.forEach((item, column) => fill(column, metricValues(data, item.id, unit)));
    }).catch(() => {
      if (mine === request) items.forEach((item, column) => fill(column, { price: FAILED, sales: FAILED, area: FAILED, lease: FAILED }));
    });
    items.forEach((item, column) => Promise.resolve().then(() => getCard(item.id)).then((card) => {
      if (mine === request) fill(column, cardValues(card));
    }).catch(() => {
      if (mine === request) fill(column, { mop: FAILED, mrt: FAILED, school: FAILED, completed: FAILED, floor: FAILED });
    }));
  }

  $("card-save").onclick = () => {
    if (!current) return;
    if (saved.some((item) => item.id === current.id)) remove(current.id);
    else if (saved.length >= MAX) {
      message = "You can compare up to " + MAX + " blocks. Remove one, then save " + current.label + " again.";
      open();
    } else {
      saved = [...saved, pick(current)];
      persist();
    }
  };
  // The page heading, with its Saved button, is hidden while a card is open, so the card has its own way in.
  $("saved-open").onclick = $("card-compare").onclick = () => { message = ""; open(); };
  $("saved-close").onclick = () => $("saved").close();
  update();
  return {
    select(point) { current = point?.kind === "block" && valid(point) ? point : null; update(); },
    refresh() { update(); if ($("saved").open) render(); },
  };
}
