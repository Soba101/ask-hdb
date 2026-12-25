// Instant place search over the map's own labels: no server call and no model. Enter still sends a question;
// a suggestion is taken only with a click, a tap or the arrow keys.
const $ = (id) => document.getElementById(id);
// HDB labels are abbreviated ("Bedok Nth Ave 4"), so both sides use the short form.
const SHORT = { street: "st", avenue: "ave", road: "rd", north: "nth", south: "sth", drive: "dr", crescent: "cres", close: "cl", place: "pl",
  jalan: "jln", bukit: "bt", lorong: "lor", central: "ctrl", terrace: "ter", heights: "hts", gardens: "gdns", park: "pk", upper: "upp",
  kampong: "kg", tanjong: "tg", saint: "st", commonwealth: "c'wealth", market: "mkt", amk: "ang mo kio" };
const SKIP = new Set(["blk", "block"]);
const KIND = { town: "Town", mrt: "MRT", lrt: "LRT", primary_school: "School", bto: "BTO", block: "Block" };
const RANK = { town: 0, mrt: 1, lrt: 1, primary_school: 3, bto: 2, block: 4 };
const MAX = 7;

export function words(text) {
  return text.toLowerCase().replace(/[().,]/g, " ").split(/\s+/).filter((w) => w && !SKIP.has(w))
    .flatMap((w) => (Object.hasOwn(SHORT, w) ? SHORT[w] : w).split(" "));
}

// One entry per place, plus one per town (its box is the extent of its blocks).
export function buildIndex(features) {
  const towns = new Map(), index = [];
  for (const f of features) {
    const p = f.properties, [lng, lat] = f.geometry.coordinates;
    index.push({ kind: p.kind, id: p.id, label: p.label, lat, lng, words: words(p.label) });
    if (p.kind !== "block" || !p.town) continue;
    const box = towns.get(p.town) || [lng, lat, lng, lat];
    towns.set(p.town, [Math.min(box[0], lng), Math.min(box[1], lat), Math.max(box[2], lng), Math.max(box[3], lat)]);
  }
  for (const [name, bbox] of towns) {
    const label = name.toLowerCase().replace(/(^|[\s/])\w/g, (c) => c.toUpperCase());
    index.push({ kind: "town", id: name, label, bbox, words: words(label) });
  }
  return index;
}

// Every typed word must start a word of the label, so an ordinary question matches nothing and stays a question.
export function find(index, text) {
  const typed = words(text);
  if (!typed.length || typed.join("").length < 2) return [];
  const score = (item) => {
    let exact = 0;
    for (const t of typed) {
      if (item.words.includes(t)) exact++;
      else if (!item.words.some((w) => w.startsWith(t))) return null;
    }
    // A number typed first is a block number: "101 bishan" lists Blk 101 before any other place.
    const block = /^\d/.test(typed[0]) && item.kind === "block" && item.words[0] === typed[0] ? 10 : 0;
    return exact + block + (item.words[0].startsWith(typed[0]) ? 1 : 0);
  };
  return index.map((item) => ({ item, s: score(item) })).filter((r) => r.s !== null)
    .sort((a, b) => b.s - a.s || RANK[a.item.kind] - RANK[b.item.kind] || a.item.label.localeCompare(b.item.label, "en", { numeric: true }))
    .slice(0, MAX).map((r) => r.item);
}

export function initSearch({ onPick }) {
  const box = $("question"), list = $("suggest"), status = $("suggest-status");
  let index = [], shown = [], active = -1;
  function close() {
    shown = []; active = -1; list.hidden = true; list.replaceChildren(); status.textContent = "";
    box.removeAttribute("aria-activedescendant");
  }
  function mark(next) {
    active = next;
    [...list.children].forEach((li, i) => li.setAttribute("aria-selected", String(i === active)));
    if (active < 0) box.removeAttribute("aria-activedescendant");
    else box.setAttribute("aria-activedescendant", "suggest-" + active);
  }
  function pick(item) { box.value = ""; close(); box.dispatchEvent(new Event("input")); onPick(item); }
  function update() {
    shown = find(index, box.value);
    if (!shown.length) return close();
    list.replaceChildren(...shown.map((item, i) => {
      const li = document.createElement("li"), name = document.createElement("span"), kind = document.createElement("small");
      li.id = "suggest-" + i; li.setAttribute("role", "option");
      name.textContent = item.label.replace(/ \((MRT|LRT|primary school)\)$/, ""); kind.textContent = KIND[item.kind];
      li.append(name, kind);
      li.addEventListener("pointerdown", (e) => e.preventDefault()); // the box keeps focus, so the tap is not lost to a blur
      li.addEventListener("click", () => pick(item));
      return li;
    }));
    list.hidden = false; mark(-1);
    status.textContent = shown.length + (shown.length === 1 ? " place matches." : " places match.") + " Use the arrow keys to choose, or press Enter to ask.";
  }
  list.addEventListener("click", (e) => e.stopPropagation()); // a tap on the search bar itself opens the chat sheet
  box.addEventListener("input", update);
  box.addEventListener("blur", close);
  // Capture phase: an open list takes the arrows, Escape and a chosen Enter before the chat and the sheet see them.
  box.addEventListener("keydown", (e) => {
    if (list.hidden || e.isComposing || e.keyCode === 229) return;
    if (e.key === "ArrowDown") mark((active + 1) % shown.length);
    else if (e.key === "ArrowUp") mark(active <= 0 ? shown.length - 1 : active - 1);
    else if (e.key === "Escape") close();
    else if (e.key === "Enter" && active >= 0) pick(shown[active]);
    else { if (e.key === "Enter") close(); return; }
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  return { setFeatures(features) { index = buildIndex(features); } };
}
