// Plain JS, no build step. The chat history lives only in this page's memory and is sent with each question.
// The map is the main view: click a block, school, station or BTO site to select it; the chat then knows what
// "this block" means. Map highlights come from the server, built by code from tool results, never from model text.
import { initBuildings } from "./buildings.js";
import { initCard } from "./card.js";
import { initSheet } from "./sheet.js";
import { displayAreaUnits } from "./area-units.js";
import { initPreferences, matches } from "./preferences.js";
import { factList, stepName } from "./evidence.js";
import { initSaved } from "./saved.js";
import { initSearch } from "./search.js";
import { initTownPrices } from "./town-prices.js";
const $ = (id) => document.getElementById(id);
const sheet = initSheet({ chat: () => tab("chat") });
const log = $("log"), form = $("form"), box = $("question"), send = $("send");
const tools = $("tools"), sources = $("sources"), empty = $("empty");
const history = [];
const MAX_TURNS = 12;
let selected = null; // {kind, id, label, lat, lng}
const preferences = initPreferences((unit) => {
  log.querySelectorAll(".msg.bot").forEach((answer) => displayAreaUnits(answer, unit));
  card.refreshAreas();
  saved.refresh();
});

// ---------- chat ----------
// Text nodes only, never HTML: model output and tool results are untrusted. **bold** becomes <strong>, *italic* stays plain.
function inline(el, text) {
  // [label](https://...) and bare https:// links become anchors; any other scheme stays plain text.
  const link = /\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)|https:\/\/[^\s<>()[\]]*[^\s<>()[\].,;:!?'"]/g;
  let last = 0;
  for (const m of text.matchAll(link)) {
    styled(el, text.slice(last, m.index));
    const a = document.createElement("a");
    a.href = m[2] || m[0];
    a.textContent = m[1] || m[0];
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    el.appendChild(a);
    last = m.index + m[0].length;
  }
  styled(el, text.slice(last));
}

function styled(el, text) {
  text.split("**").forEach((part, i) => {
    if (i % 2) { const strong = document.createElement("strong"); strong.textContent = part; el.appendChild(strong); }
    else el.append(part.replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:]|$)/g, "$1$2"));
  });
}

// Light Markdown for answers: headings, lists, rules and pipe tables. Real elements, so screen readers can jump between them.
const isRow = (line) => /^\|.*\|$/.test(line.trim());
const cellsOf = (line) => line.trim().slice(1, -1).split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, "|").trim()); // "\|" is a literal pipe
const isRule = (line) => isRow(line) && cellsOf(line).every((c) => /^:?-{3,}:?$/.test(c));

function render(div, text) {
  const lines = text.split("\n");
  let list = null; // the open <ul> for a run of list lines
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i], line = raw.trim();
    let m = line.match(/^([*-]|\d+[.)])\s+(.*)$/);
    if (!m) list = null;
    if (m) {
      if (!list) { list = document.createElement("ul"); list.className = "md-list"; div.appendChild(list); }
      const item = document.createElement("li");
      item.className = "md-d" + Math.min(3, Math.floor((raw.length - raw.trimStart().length) / 2)); // 2 spaces per level
      inline(item, (/\d/.test(m[1]) ? m[1] : "•") + " " + m[2]);
      list.appendChild(item);
    } else if (isRow(line) && i + 1 < lines.length && isRule(lines[i + 1])) { // a table needs its |---| line
      const table = document.createElement("table"), head = cellsOf(line);
      for (; i < lines.length && isRow(lines[i]); i++) {
        if (isRule(lines[i])) continue;
        const cells = cellsOf(lines[i]).concat(Array(head.length).fill("")).slice(0, head.length); // keep cells under their header
        const row = table.insertRow(), tag = table.rows.length === 1 ? "th" : "td";
        // U+2011 is a hyphen that never breaks, so "2026-09" and "7-9" stay on one line in a narrow column.
        for (const c of cells) { const cell = document.createElement(tag); inline(cell, c.replace(/(\d) ?- ?(\d)/g, "$1\u2011$2")); row.appendChild(cell); }
      }
      i--;
      const wrap = document.createElement("div"); wrap.className = "md-table"; wrap.appendChild(table); div.appendChild(wrap);
    } else if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      div.appendChild(document.createElement("hr"));
    } else if ((m = line.match(/^#{1,6}\s+(.*?)\s*#*$/))) {
      const heading = document.createElement("h4"); heading.className = "md-h"; inline(heading, m[1].replace(/\*\*/g, "")); div.appendChild(heading);
    } else {
      const block = document.createElement("p"); inline(block, raw); div.appendChild(block);
    }
  }
}

function add(kind, text) {
  const div = document.createElement("div");
  div.className = "msg " + kind;
  if (kind === "bot") {
    render(div, text);
    displayAreaUnits(div, preferences.areaUnit());
  } else inline(div, text);
  log.appendChild(div);
  log.scrollTop = log.scrollHeight;
  div.scrollIntoView?.({ block: "nearest" }); // on a phone the log sits inside the scrolling sheet
  return div;
}

function summary(args) {
  return Object.entries(args).filter(([, v]) => v !== null && v !== "").map(([k, v]) => k + ": " + v).join(", ");
}

function addTool(event) {
  empty.hidden = true;
  const card = document.createElement("div");
  card.className = "tool";
  const name = document.createElement("b");
  name.textContent = stepName(event.name);
  name.title = event.name; // the exact tool name, for anyone who checks the code
  const args = document.createElement("div");
  args.className = "args";
  args.textContent = summary(event.args || {});
  card.append(name, args);
  tools.appendChild(card);
  $("evidence-count").textContent = "(" + tools.children.length + ")";
  return card;
}

function addResult(card, event) {
  if (event.name === "policy_explain") {
    // Only page names and links may leave policy context on the server.
    (event.result.sources || []).forEach((source) => addSource(source.url, null, source.title));
    if (event.result.error) {
      const note = document.createElement("p"); note.textContent = event.result.error; card.appendChild(note);
    }
    return;
  }
  const details = document.createElement("details");
  const label = document.createElement("summary");
  label.textContent = "Full result";
  const pre = document.createElement("pre");
  const text = JSON.stringify(event.result, null, 2);
  pre.textContent = text.length > 4000 ? text.slice(0, 4000) + "\n… (cut)" : text;
  details.append(label, pre);
  card.append(factList(event.result), details);
  collectSources(event.result);
}

const seen = new Set();
function collectSources(node) {
  if (Array.isArray(node)) return node.forEach(collectSources);
  if (node && typeof node === "object") {
    if (typeof node.source === "string" && /^https:\/\//.test(node.source)) addSource(node.source, node.as_of);
    Object.values(node).forEach(collectSources);
  }
}

function addSource(url, asOf, title) {
  if (seen.has(url)) {
    // A rules tool may have linked the same page first. Keep its readable policy title.
    if (title) sources.querySelectorAll("a").forEach((a) => { if (a.href === url) a.textContent = title; });
    return;
  }
  seen.add(url);
  if (!sources.firstChild) {
    const title = document.createElement("h2");
    title.className = "section";
    title.textContent = "Sources";
    sources.append(title, document.createElement("ul"));
  }
  const li = document.createElement("li");
  const a = document.createElement("a");
  a.href = url;
  a.textContent = title || url.replace(/^https:\/\//, "");
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  li.appendChild(a);
  if (asOf) li.append(" (as of " + asOf + ")");
  sources.querySelector("ul").appendChild(li);
}

function clearEvidence() {
  tools.replaceChildren();
  sources.replaceChildren();
  $("points").replaceChildren();
  $("evidence-count").textContent = "";
  seen.clear();
  empty.hidden = false;
  mapLayer.highlight([]);
}

async function* events(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    let cut;
    while ((cut = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      if (block.startsWith("data: ")) yield JSON.parse(block.slice(6));
    }
  }
}

async function ask(question) {
  if (send.disabled) return; // one question at a time
  document.querySelectorAll(".choices.confirm").forEach((c) => c.remove()); // an old "Yes" must not answer a newer turn
  document.querySelectorAll(".proof").forEach((p) => p.remove()); // the Evidence tab holds the newest answer only
  $("starters").hidden = true;
  const bubble = add("user", question);
  clearEvidence();
  send.disabled = true;
  const status = document.createElement("div"); // the ticking timer is hidden from screen readers; one polite note says what is happening
  status.className = "msg status";
  const tick = document.createElement("span"), cancel = document.createElement("button");
  let step = "Working on it";
  tick.textContent = step + "… 0s"; tick.setAttribute("aria-hidden", "true");
  const announce = document.createElement("span");
  announce.className = "sr"; announce.setAttribute("role", "status");
  setTimeout(() => { announce.textContent = "Working on your answer. This can take up to a minute."; }, 100); // a live region speaks text added after it exists
  cancel.type = "button"; cancel.className = "secondary"; cancel.textContent = "Cancel";
  status.append(tick, " ", cancel, announce);
  log.after(status);
  const abort = new AbortController();
  cancel.onclick = () => abort.abort();
  const started = Date.now();
  const timer = setInterval(() => { tick.textContent = step + "… " + Math.round((Date.now() - started) / 1000) + "s"; }, 1000);
  const cards = [];
  let answered = false;
  pendingChoices = null;
  try {
    const context = selected ? { selected: { kind: selected.kind, id: selected.id } } : {};
    const response = await fetch("/chat", {
      method: "POST", headers: { "content-type": "application/json" }, signal: abort.signal,
      body: JSON.stringify({ question, history: history.slice(-MAX_TURNS), context }),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(typeof body.detail === "string" ? body.detail : "The request was refused (" + response.status + ").");
    }
    for await (const event of events(response)) {
      if (event.type === "tool_call") {
        cards.push(addTool(event));
        step = stepName(event.name); // the wait shows what is being looked up, not only a clock
        announce.textContent = step;
      }
      else if (event.type === "tool_result") addResult(cards[cards.length - 1] || addTool(event), event);
      else if (event.type === "map") runMapActions(event.actions);
      else if (event.type === "choices") pendingChoices = event.candidates;
      else if (event.type === "error") throw new Error(event.message);
      else if (event.type === "answer") { answered = true; show(question, event); }
    }
    if (!answered) throw new Error("The answer was cut off. Please try again.");
  } catch (error) {
    // A failed or stopped question comes back into the box, so nothing has to be typed again.
    if (!answered && !box.value) { box.value = question; grow(); }
    if (error.name === "AbortError") { bubble.remove(); add("status", "Cancelled. Your question is back in the box."); }
    else add("error", /Load failed|Failed to fetch|NetworkError/i.test(error.message) ? "Could not reach the server. Check your connection and try again."
      : error.message);
  } finally {
    clearInterval(timer);
    status.remove();
    send.disabled = false;
    box.focus();
  }
}

let pendingChoices = null;

function showChoices(question, candidates) {
  const div = add("bot", "Which one do you mean?");
  const choices = document.createElement("div");
  choices.className = "choices";
  for (const c of candidates) {
    const button = document.createElement("button");
    button.className = "secondary";
    button.textContent = c.label;
    button.onclick = () => {
      if (send.disabled) return; // a question is running; keep the chips so the choice is not lost
      choices.remove();
      setSelected({ kind: c.kind, id: c.id, label: c.label, lat: c.lat, lng: c.lng });
      mapLayer.fly([c.lng, c.lat, c.lng, c.lat]);
      ask(question); // ask the same question again, now about the chosen place
    };
    choices.appendChild(button);
  }
  div.appendChild(choices);
}

function show(question, event) {
  const div = add("bot", event.answer);
  sheet.answer();
  const lookups = tools.children.length;
  if (lookups) {
    const proof = document.createElement("button");
    proof.type = "button"; proof.className = "proof";
    proof.textContent = "See the evidence: " + lookups + (lookups === 1 ? " data lookup" : " data lookups");
    proof.onclick = () => { tab("evidence"); $("tab-evidence").focus(); };
    div.appendChild(proof);
  }
  if (pendingChoices) { showChoices(question, pendingChoices); pendingChoices = null; }
  // The server accepts at most 2000 characters per earlier turn; cut here so a long answer cannot block later questions.
  history.push({ role: "user", content: question.slice(0, 1000) }, { role: "assistant", content: event.answer.slice(0, 2000) });
  if (event.needs_confirmation) {
    const choices = document.createElement("div");
    choices.className = "choices confirm";
    const yes = document.createElement("button");
    yes.textContent = "Yes, that's right";
    yes.onclick = () => { choices.remove(); ask("yes"); };
    const change = document.createElement("button");
    change.textContent = "Change something";
    change.className = "secondary";
    change.onclick = () => { choices.remove(); box.placeholder = "Tell me what to change"; box.focus(); };
    choices.append(yes, change);
    div.appendChild(choices);
  }
}

// The question box grows to three lines, so a long question stays readable.
function grow() {
  // An empty box measures its wrapped placeholder, so it would stay tall after a send: use the CSS height.
  if (!box.value) { box.style.height = ""; return; }
  box.style.height = "auto"; box.style.height = Math.min(box.scrollHeight, 88) + "px";
}
box.addEventListener("input", grow);
form.addEventListener("submit", (e) => {
  e.preventDefault();
  const question = box.value.trim();
  if (!question || send.disabled) return;
  box.value = "";
  grow();
  box.placeholder = "Ask, or find a block";
  ask(question);
});
box.addEventListener("keydown", (e) => {
  // Enter belongs to the IME while the user is choosing a character. Safari reports that Enter as keyCode 229 with isComposing false.
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); form.requestSubmit(); }
});

// ---------- tabs ----------
function tab(which) {
  const chat = which === "chat";
  $("chat").hidden = !chat;
  $("evidence").hidden = chat;
  $("tab-chat").classList.toggle("on", chat);
  $("tab-evidence").classList.toggle("on", !chat);
  $("tab-chat").setAttribute("aria-pressed", String(chat));
  $("tab-evidence").setAttribute("aria-pressed", String(!chat));
}
$("tab-chat").onclick = () => tab("chat");
$("tab-evidence").onclick = () => tab("evidence");

// ---------- selection and info card ----------
function setSelected(point) {
  selected = point;
  $("selected").hidden = !point;
  if (point) $("selected-label").textContent = point.label;
  mapLayer.select(point);
  card.select(point);
  saved.select(point);
  writeLink();
}

// ---------- shareable address ----------
// The address names only a public place id and a layer, never a question or a budget.
let linkReady = false; // the first load must read the address before anything writes it
function writeLink() {
  if (!linkReady) return;
  const link = new URLSearchParams();
  if (selected) link.set("place", selected.kind + ":" + selected.id);
  if (layerMode !== "type") link.set("layer", layerMode);
  window.history.replaceState(null, "", link.size ? "#" + link : location.pathname + location.search);
}
function readLink(features) {
  const link = new URLSearchParams(location.hash.slice(1)), [kind, id] = (link.get("place") || "").split(/:(.*)/s);
  if (!linkReady && !link.size) return; // a plain address on the first load keeps the reader's own saved layer
  // The address is the whole state: no layer in it means Type, and no known place means nothing is selected.
  const layer = ["price", "lease", "mop"].includes(link.get("layer")) ? link.get("layer") : "type";
  if (layer !== layerMode) { layerMode = layer; applyLayer(); }
  const f = id && features.find((f) => f.properties.kind === kind && f.properties.id === id);
  if (f) openPlace({ kind, id, label: f.properties.label, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] });
  else if (selected) setSelected(null);
}
function openPlace(point) {
  setSelected(point);
  mapLayer.fly([point.lng, point.lat, point.lng, point.lat]);
}
$("card-share").onclick = async () => {
  writeLink();
  const note = $("card-share-note");
  try {
    // A plain http address has no clipboard, so the note then points at the address bar.
    if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ title: selected.label, url: location.href });
    else { await navigator.clipboard.writeText(location.href); note.textContent = "Link copied"; }
  } catch (error) {
    if (error.name !== "AbortError") note.textContent = "Copy the link from the address bar";
  }
  setTimeout(() => { note.textContent = ""; }, 4000);
};
$("selected-clear").onclick = () => setSelected(null);

// ---------- price and lease layers ----------
let layerMode = "type";
const metricsCache = {};
let layerRequest = 0;
// Which number of a metrics row colours the price layer: 0 total price, 4 per sqm, 5 per sq ft (the budget always compares the total).
let shadeColumn = 0;
let minLease = 0; // price layer: blocks with fewer years left are grey
const ANY_WALK = 999; // also stands for a walk we do not know
let maxWalk = ANY_WALK; // price layer: blocks with a longer walk to an MRT exit are grey
const UNITS = { total: [0, ""], sqm: [4, " / sqm"], sqft: [5, " / sq ft"] };

function fmtMoney(n) { return "$" + Math.round(n).toLocaleString("en-SG"); }

async function applyLayer() {
  const mine = ++layerRequest;
  card.refreshMetrics(); // A different flat type must not retain the previous type's headline.
  document.querySelectorAll(".seg [data-mode]").forEach((b) => {
    const on = b.dataset.mode === layerMode;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
  });
  $("app").dataset.layer = layerMode; // the legend shows how blocks are coloured now
  writeLink();
  $("price-controls").hidden = layerMode !== "price";
  $("lease-controls").hidden = layerMode !== "lease";
  $("mop-controls").hidden = layerMode !== "mop";
  $("layer-note").textContent = "";
  if (layerMode === "type") { mapLayer.layer("type", null, 0); return; }
  const flat = layerMode === "price" ? $("flat-type").value : "4 ROOM"; // lease does not depend on the flat type
  try {
    if (!metricsCache[flat]) {
      const response = await fetch("/map/metrics?flat_type=" + encodeURIComponent(flat));
      if (!response.ok) throw new Error("no metrics");
      metricsCache[flat] = await response.json();
    }
  } catch (error) {
    if (mine !== layerRequest) return;
    $("layer-note").textContent = "Layer data could not be loaded.";
    $("price-summary").textContent = "Prices could not be loaded. Choose Price again to retry.";
    return;
  }
  if (mine !== layerRequest) return; // an older response must not overwrite the current colour mode
  card.refreshMetrics();
  const data = metricsCache[flat];
  const prices = Object.values(data.blocks).map((r) => r[0]).filter(Boolean).sort((a, b) => a - b);
  const [column, suffix] = UNITS[$("price-unit").value];
  shadeColumn = column;
  const shades = Object.values(data.blocks).map((r) => r[column]).filter(Boolean).sort((a, b) => a - b);
  const slider = $("budget");
  if (layerMode === "price" && prices.length) {
    if (slider.dataset.flat !== flat) { // a new flat type resets the budget to the top of its range
      slider.min = String(Math.floor(prices[0] / 10000) * 10000);
      slider.max = String(Math.ceil(prices[prices.length - 1] / 10000) * 10000);
      slider.value = slider.max;
      slider.dataset.flat = flat;
      slider.disabled = false;
    }
    $("budget-label").textContent = fmtMoney(Number(slider.value));
    slider.setAttribute("aria-valuetext", fmtMoney(Number(slider.value)));
    const at = (q) => shades[Math.min(shades.length - 1, Math.floor(shades.length * q))];
    $("ramp-low").textContent = fmtMoney(at(0.1)) + suffix;
    $("ramp-high").textContent = fmtMoney(at(0.9)) + suffix;
    const match = Object.values(data.blocks).filter((r) => r[0] && r[0] <= Number(slider.value) && r[2] >= minLease && (r[6] ?? ANY_WALK) <= maxWalk).length;
    $("price-summary").textContent = $("flat-type").selectedOptions[0].textContent + " up to " + fmtMoney(Number(slider.value)) +
      (minLease ? ", " + minLease + "+ years left" : "") + (maxWalk < ANY_WALK ? ", " + maxWalk + " min to MRT" : "") + ": " + match.toLocaleString("en-SG") + " blocks";
  }
  mapLayer.layer(layerMode, data, Number(slider.value || 0));
  const year = data.as_of.slice(0, 4);
  $("mop-end-label").textContent = "MOP ends around " + year;
  $("layer-note").textContent = layerMode === "price"
    ? "Grey: fewer than " + data.min_sales + " sales, above your budget (a total price), less lease left than you chose, or a longer walk to an MRT exit. " + data.limits.join(" ")
    : layerMode === "mop"
    ? "Amber: within MOP. Light amber: MOP ends around " + year + ". Blue: past MOP. Grey: no data. " + data.mop_limits
    : data.limits[3] + " Based on the lease start year of each block.";
}
const LAYER = "ask-hdb.layer", PRICE_UNIT = "ask-hdb.priceUnit";
const remember = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
document.querySelectorAll(".seg [data-mode]").forEach((b) => { b.onclick = () => { layerMode = b.dataset.mode; remember(LAYER, layerMode); applyLayer(); }; });
$("flat-type").onchange = () => { applyLayer(); saved.refresh(); };
$("min-lease").onchange = () => { minLease = Number($("min-lease").value); applyLayer(); };
$("max-walk").onchange = () => { maxWalk = Number($("max-walk").value); applyLayer(); };
$("price-unit").onchange = () => { remember(PRICE_UNIT, $("price-unit").value); applyLayer(); };
$("budget").oninput = () => { $("budget-label").textContent = fmtMoney(Number($("budget").value)); $("budget").setAttribute("aria-valuetext", fmtMoney(Number($("budget").value))); if (metricsCache[$("flat-type").value]) applyLayer(); };

// ---------- map ----------
// Until the map has loaded, calls are remembered and applied when it is ready, so an early answer is not lost.
const todo = { highlight: [], select: null, fly: null, ring: null, layer: null, amenities: [], route: null };
const mapLayer = {
  ring(rings, fit) { todo.ring = rings.length ? { rings, fit } : null; },
  layer(mode, data, budget) { todo.layer = { mode, data, budget }; },
  highlight(points) { todo.highlight = points; },
  select(point) { todo.select = point; },
  fly(bbox) { todo.fly = bbox; },
  amenities(items) { todo.amenities = items; },
  route(line) { todo.route = line; },
};
const getCard = async (id) => {
  const response = await fetch("/card/block/" + encodeURIComponent(id));
  if (!response.ok) throw new Error("no card");
  return response.json();
};
async function loadMetrics() {
  const flat = $("flat-type").value;
  if (!metricsCache[flat]) {
    const response = await fetch("/map/metrics?flat_type=" + encodeURIComponent(flat));
    if (!response.ok) throw new Error("no metrics");
    metricsCache[flat] = await response.json();
  }
  return { flat, data: metricsCache[flat] };
}
const saved = initSaved({ metrics: loadMetrics, openPlace, getCard, areaUnit: preferences.areaUnit });
const search = initSearch({ onPick: (item) => {
  if (item.kind === "town") { setSelected(null); mapLayer.fly(item.bbox); } else openPlace(item);
} });
const card = initCard({
  areaUnit: preferences.areaUnit,
  onSelect: sheet.select, onSection: sheet.section, onRoute: sheet.route,
  mapLayer,
  metrics: () => ({ flat: $("flat-type").value, data: metricsCache[$("flat-type").value] }),
  ask: (question) => { tab("chat"); ask(question); },
});
$("card-close").addEventListener("click", () => setSelected(null)); // closing the card also clears the "Asking about" chip
// The last colour mode and price basis come back on reload; the map queue applies the layer once the map is ready.
try {
  if (["price", "lease", "mop"].includes(localStorage.getItem(LAYER))) layerMode = localStorage.getItem(LAYER);
  if (["total", "sqm", "sqft"].includes(localStorage.getItem(PRICE_UNIT))) $("price-unit").value = localStorage.getItem(PRICE_UNIT);
} catch {}
if (layerMode !== "type") applyLayer();
let maplibregl = null;
const COLORS = ["match", ["get", "kind"], "block", "#0066cc", "mrt", "#d62d2d", "lrt", "#d62d2d",
  "primary_school", "#1f9d55", "bto", "#e08a00", "#888888"];
const EMPTY = { type: "FeatureCollection", features: [] };

function runMapActions(actions) {
  for (const action of actions) {
    if (action.op === "highlight") {
      card.chatHighlight();
      mapLayer.highlight(action.points);
      const list = $("points");
      list.replaceChildren();
      for (const p of action.points) {
        const li = document.createElement("li");
        li.textContent = (p.role === "origin" ? "Asked about: " : "") + p.label + (p.note ? " (" + p.note + ")" : "");
        list.appendChild(li);
      }
    } else if (action.op === "fly_to") mapLayer.fly(action.bbox);
  }
}

function asFeatures(points) {
  return { type: "FeatureCollection", features: points.map((p) => ({
    type: "Feature", geometry: { type: "Point", coordinates: [p.lng, p.lat] },
    properties: { kind: p.kind, id: p.id, role: p.role, label: p.label, note: p.note || "", band: p.band || "" } })) };
}

async function startMap() {
  const note = $("mapnote");
  try {
    const lib = await import("./vendor/maplibre/maplibre-gl.mjs");
    maplibregl = lib.default || lib;
    // Dark mode only softens the colours of the OpenStreetMap tiles; it does not dim them, so the map stays easy to read.
    const tint = (dark) => ({ "raster-brightness-max": 1, "raster-saturation": layerMode === "type" ? (dark ? -0.2 : 0) : -0.55 }); // quieter colours, same brightness, while the blocks carry a colour scale
    const dark = matchMedia("(prefers-color-scheme: dark)"), isDark = () => matches("(prefers-color-scheme: dark)");
    const map = new maplibregl.Map({
      container: "map", bounds: [[103.68, 1.24], [103.98, 1.46]], fitBoundsOptions: { padding: 12 }, attributionControl: { compact: false },
      style: { version: 8, sources: { osm: { type: "raster", tileSize: 256, maxzoom: 19,
        tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], attribution: "© OpenStreetMap contributors" } },
        layers: [{ id: "osm", type: "raster", source: "osm", paint: tint(isDark()) }] },
      // shortcut: MapLibre reads reduceMotion only here, so a changed Motion choice reaches map moves after a reload.
      reduceMotion: matches("(prefers-reduced-motion: reduce)") || undefined,
    });
    const retint = () => { for (const [name, value] of Object.entries(tint(isDark()))) map.setPaintProperty("osm", name, value); };
    dark.addEventListener("change", retint); window.addEventListener("preferences", retint);
    sheet.setMap(map);
    map.fitBounds([[103.68, 1.24], [103.98, 1.46]], { padding: 12, animate: false }); // again, now clear of the panel
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
    // The browser asks for location permission only when the visitor presses this button, never on page load.
    if (window.isSecureContext) map.addControl(new maplibregl.GeolocateControl({ trackUserLocation: true, fitBoundsOptions: { maxZoom: 16 } }), "top-right");
    // Ask for the places now: "load" waits for the map tiles, and the two can arrive side by side.
    const featuresRequest = fetch("/map/features"); featuresRequest.catch(() => {}); // a failure is reported below
    map.on("load", async () => {
      let data;
      try {
        const response = await featuresRequest;
        if (!response.ok) throw new Error("no features");
        data = await response.json();
      } catch (error) {
        note.hidden = false;
        note.textContent = "The map data could not be loaded. You can still use the chat.";
        return;
      }
      const blocks = { type: "FeatureCollection", features: data.features.filter((f) => f.properties.kind === "block") };
      const places = { type: "FeatureCollection", features: data.features.filter((f) => f.properties.kind !== "block") };
      const blockFeatures = blocks.features;
      map.addSource("blocks", { type: "geojson", data: blocks });
      map.addSource("places", { type: "geojson", data: places });
      map.addSource("highlight", { type: "geojson", data: EMPTY });
      map.addSource("selected", { type: "geojson", data: EMPTY });
      map.addSource("radius", { type: "geojson", data: EMPTY });
      map.addSource("amenities", { type: "geojson", data: EMPTY });
      map.addSource("route", { type: "geojson", data: EMPTY });
      map.addLayer({ id: "radius-fill", type: "fill", source: "radius", paint: { "fill-color": "#0066cc", "fill-opacity": 0.1 } });
      map.addLayer({ id: "radius-line", type: "line", source: "radius", filter: ["==", ["get", "dash"], true],
        paint: { "line-color": "#0066cc", "line-width": 2, "line-dasharray": [2, 2] } });
      map.addLayer({ id: "radius-line-solid", type: "line", source: "radius", filter: ["==", ["get", "dash"], false],
        paint: { "line-color": "#0066cc", "line-width": 2.5 } });
      map.addLayer({ id: "blocks", type: "circle", source: "blocks", paint: { "circle-color": COLORS, "circle-opacity": 0.6,
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 1.5, 14, 4, 17, 8] } });
      // An upcoming BTO is a hollow orange ring: it is not on sale yet and its site is HDB's indicative point.
      const UPCOMING = ["==", ["get", "status"], "upcoming"];
      map.addLayer({ id: "places", type: "circle", source: "places", paint: { "circle-color": ["case", UPCOMING, "#ffffff", COLORS],
        "circle-stroke-color": ["case", UPCOMING, "#e08a00", "#ffffff"], "circle-stroke-width": ["case", UPCOMING, 2.5, 1.5],
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 3.5, 14, 6, 17, 9] } });
      map.addLayer({ id: "highlight", type: "circle", source: "highlight", paint: { "circle-color": COLORS,
        "circle-stroke-color": ["match", ["get", "band"], "within 1 km", "#00a152", "1 to 2 km", "#ffb000", "borderline", "#9aa3b5", "#ffb000"],
        "circle-stroke-width": 3,
        "circle-radius": ["case", ["==", ["get", "role"], "origin"], 11, 8] } });
      // The walking route sits under the place markers; the nearest three places sit above them.
      map.addLayer({ id: "route-casing", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#ffffff", "line-width": 11 } }, "places");
      map.addLayer({ id: "route", type: "line", source: "route", layout: { "line-cap": "round", "line-join": "round" },
        paint: { "line-color": "#0066cc", "line-width": 6 } }, "places");
      map.addLayer({ id: "amenities", type: "circle", source: "amenities", paint: { "circle-color": "#8e44ad",
        "circle-stroke-color": "#ffffff", "circle-stroke-width": 2, "circle-radius": 9 } });
      map.addLayer({ id: "selected", type: "circle", source: "selected", paint: { "circle-color": "rgba(0,0,0,0)",
        "circle-stroke-color": "#111111", "circle-stroke-width": 3, "circle-radius": 13 } });
      const buildings = initBuildings(map);
      const townPrices = initTownPrices(map, maplibregl.Marker);
      // The legend doubles as the filter. Schools wait for a closer zoom: across the island they hide the blocks.
      const hiddenKinds = new Set();
      const KEY_OF = ["case", UPCOMING, "bto-up", ["match", ["get", "kind"], "primary_school", "school", ["mrt", "lrt"], "mrt", ["get", "kind"]]];
      const showKinds = () => {
        const wanted = ["!", ["in", KEY_OF, ["literal", [...hiddenKinds]]]];
        map.setFilter("places", ["all", wanted, ["any", ["!=", ["get", "kind"], "primary_school"], [">=", ["zoom"], 12]]]);
        map.setFilter("bto-sites", ["all", ["==", ["get", "kind"], "bto"], wanted]);
        map.setLayoutProperty("blocks", "visibility", hiddenKinds.has("block") ? "none" : "visible");
        buildings.showBlocks(!hiddenKinds.has("block"));
      };
      document.querySelectorAll(".legend-item").forEach((item) => {
        item.onclick = () => {
          const on = item.getAttribute("aria-pressed") !== "true";
          item.setAttribute("aria-pressed", String(on));
          if (on) hiddenKinds.delete(item.dataset.kind); else hiddenKinds.add(item.dataset.kind);
          showKinds();
        };
      });
      const zoomNote = () => { $("app").dataset.far = String(map.getZoom() < 12); };
      map.on("zoom", zoomNote); zoomNote(); showKinds();
      const blockIndex = new Map(blockFeatures.map((f) => [f.properties.id, f]));
      for (const layer of ["places", "bto-sites", "blocks", "highlight"]) {
        map.on("mouseenter", layer, () => { map.getCanvas().style.cursor = "pointer"; });
        map.on("mouseleave", layer, () => { map.getCanvas().style.cursor = ""; });
      }
      // A tap selects at once, with no wait. A double-tap zooms, so its first tap's selection is undone.
      let lastTap = 0, before = null;
      map.on("click", (e) => {
        const now = performance.now();
        if (now - lastTap > 400) before = selected;
        lastTap = now;
        pick(e);
      });
      map.on("dblclick", () => { if (selected !== before) setSelected(before); });
      const pick = (e) => {
        const reach = matchMedia("(pointer: coarse)").matches ? 22 : 7; // a fingertip is wider than a dot
        const box = [[e.point.x - reach, e.point.y - reach], [e.point.x + reach, e.point.y + reach]];
        const layers = ["places", "bto-sites", "highlight", "blocks"];
        if (map.getLayer("buildings")) layers.push("buildings");
        const hits = map.queryRenderedFeatures(box, { layers });
        if (!hits.length) return;
        const hit = hits[0]; // places are drawn above blocks, so they come first
        const f = hit.layer.id === "buildings" ? blockIndex.get(hit.properties.block_id) : hit;
        if (!f) return;
        const [lng, lat] = f.geometry.coordinates;
        setSelected({ kind: f.properties.kind, id: f.properties.id, label: f.properties.label, lat, lng });
      };
      mapLayer.ring = (rings, fit) => {
        map.getSource("radius").setData({ type: "FeatureCollection", features: rings.map((r) => ({
          type: "Feature", geometry: { type: "Polygon", coordinates: [r.ring] }, properties: { km: r.km, dash: r.dash } })) });
        if (rings.length && fit) {
          const bounds = new maplibregl.LngLatBounds();
          rings.forEach((r) => r.ring.forEach((c) => bounds.extend(c)));
          map.fitBounds(bounds, { padding: sheet.padding(60), duration: 500, essential: false });
        }
      };
      let lastMetrics = null, lastMode = null;
      mapLayer.layer = (mode, metricsData, budget) => {
        // Price and lease colouring of the blocks: values come from /map/metrics (computed by code from the sales data).
        const rows = metricsData ? metricsData.blocks : {};
        for (const f of blockFeatures) {
          const row = rows[f.properties.id];
          f.properties.price = row && row[0] ? row[0] : 0; // the budget compares this
          f.properties.shade = row && row[shadeColumn] ? row[shadeColumn] : 0; // the colour ramp reads this
          f.properties.lease = row ? row[2] : -1; // -1: no lease known, drawn grey
          f.properties.mop = row?.[3] ?? -1;
          f.properties.walk = row?.[6] ?? ANY_WALK;
        }
        if (lastMetrics !== metricsData || lastMode !== mode) { // a slider move only changes the colour expression
          map.getSource("blocks").setData({ type: "FeatureCollection", features: blockFeatures });
          lastMetrics = metricsData; lastMode = mode;
        }
        let color = COLORS, opacity = 0.6;
        if (mode === "price" && metricsData) {
          const shades = Object.values(rows).map((r) => r[shadeColumn]).filter(Boolean).sort((a, b) => a - b);
          const at = (q) => shades[Math.min(shades.length - 1, Math.floor(shades.length * q))] || 1;
          color = ["case", ["==", ["get", "shade"], 0], "#b8bdc9", [">", ["get", "price"], budget], "#b8bdc9", ["<", ["get", "lease"], minLease || -1], "#b8bdc9", [">", ["get", "walk"], maxWalk], "#b8bdc9",
            ["interpolate", ["linear"], ["get", "shade"], at(0.1), "#fde725", at(0.5), "#21908d", at(0.9), "#440154"]];
          opacity = 0.9;
        } else if (mode === "lease" && metricsData) {
          color = ["case", ["<", ["get", "lease"], 0], "#b8bdc9", ["step", ["get", "lease"], "#440154", 60, "#3b528b", 75, "#21908d", 90, "#fde725"]];
          opacity = 0.9;
        } else if (mode === "mop" && metricsData) {
          color = ["match", ["get", "mop"], 0, "#d98200", 1, "#f7c873", 2, "#0066cc", "#b8bdc9"];
          opacity = 0.9;
        }
        map.setPaintProperty("blocks", "circle-color", color);
        townPrices(mode === "price" ? metricsData : null, $("price-unit").value);
        retint();
        buildings.setMetrics(mode, rows, color, shadeColumn);
        map.setPaintProperty("blocks", "circle-opacity", opacity);
        // In a price or lease view the blocks carry the meaning, so draw them larger and the places quieter.
        const coloured = mode !== "type";
        map.setPaintProperty("blocks", "circle-radius", ["interpolate", ["linear"], ["zoom"], 10, coloured ? 2.2 : 1.5,
          14, coloured ? 5 : 4, 17, coloured ? 9 : 8]);
        map.setPaintProperty("places", "circle-opacity", coloured ? 0.5 : 1);
        map.setPaintProperty("places", "circle-stroke-opacity", coloured ? 0.5 : 1);
        map.setPaintProperty("places", "circle-radius", ["interpolate", ["linear"], ["zoom"], 10, coloured ? 2.5 : 3.5,
          14, coloured ? 4 : 6, 17, coloured ? 7 : 9]);
      };
      mapLayer.amenities = (items) => map.getSource("amenities").setData({ type: "FeatureCollection", features: items.map((i) => ({
        type: "Feature", geometry: { type: "Point", coordinates: [i.lng, i.lat] }, properties: { id: i.id, name: i.name } })) });
      mapLayer.route = (line) => {
        map.getSource("route").setData(line ? { type: "Feature", geometry: { type: "LineString", coordinates: line }, properties: {} } : EMPTY);
        if (!line) return;
        const bounds = new maplibregl.LngLatBounds();
        line.forEach((c) => bounds.extend(c));
        const gap = sheet.padding(60), card = $("card");
        // On desktop the info card floats over the map's left side, so frame the route to its right.
        const room = map.getContainer().clientWidth - 2 * gap - 40; // a narrow desktop map cannot spare the card's full width
        const left = !card.hidden && getComputedStyle(card).position === "absolute" ? Math.min(card.offsetWidth + 36, Math.max(gap, room)) : gap;
        map.fitBounds(bounds, { padding: { top: gap, right: gap, bottom: gap, left }, maxZoom: 17, duration: 500, essential: false });
      };
      mapLayer.highlight = (points) => map.getSource("highlight").setData(asFeatures(points));
      mapLayer.select = (p) => map.getSource("selected").setData(p ? asFeatures([p]) : EMPTY);
      mapLayer.fly = (bbox) => {
        if (bbox[0] === bbox[2] && bbox[1] === bbox[3]) map.flyTo({ center: [bbox[0], bbox[1]], zoom: 15, essential: false });
        else map.fitBounds([[bbox[0], bbox[1]], [bbox[2], bbox[3]]], { padding: sheet.padding(60), maxZoom: 16, duration: 600, essential: false });
      };
      if (todo.layer) mapLayer.layer(todo.layer.mode, todo.layer.data, todo.layer.budget);
      if (todo.ring) mapLayer.ring(todo.ring.rings, todo.ring.fit);
      mapLayer.highlight(todo.highlight);
      mapLayer.amenities(todo.amenities);
      if (todo.route) mapLayer.route(todo.route);
      if (todo.select) mapLayer.select(todo.select);
      if (todo.fly) mapLayer.fly(todo.fly);
      search.setFeatures(data.features);
      readLink(data.features);
      linkReady = true;
      window.addEventListener("hashchange", () => readLink(data.features));
    });
  } catch (error) {
    note.hidden = false;
    note.textContent = "The map could not load in this browser. You can still use the chat.";
  }
}

// When each part of the data was built, so a reader can judge how current an answer is.
fetch("/about").then((r) => (r.ok ? r.json() : null)).then((about) => {
  for (const item of about?.data || []) {
    const li = document.createElement("li");
    li.textContent = item.label + ": " + item.as_of + " (" + item.source + ")";
    $("freshness-list").appendChild(li);
  }
}).catch(() => {}); // the footer is an extra; the page works without it

add("bot", "Ask about HDB resale prices, grants, eligibility or BTO launches, or pick a place on the map. Every number comes from recorded data, and you can check it.");
if (window.DEMO) $("starters").hidden = true; // the public demo has no chat
else for (const question of ["What does a 4-room flat cost near Bishan MRT?", "Find 5-room flats under $700,000 in Punggol",
  "What grants can a first-timer couple get?", "Which BTO flats launched in Toa Payoh, and what do they cost?"]) {
  const button = document.createElement("button");
  button.type = "button"; button.className = "secondary"; button.textContent = question;
  button.onclick = () => ask(question);
  $("starters").appendChild(button);
}
if (matchMedia("(max-width: 800px)").matches) $("price-filters").open = false; // a phone keeps the map in view; the summary still says what is shown
startMap();
