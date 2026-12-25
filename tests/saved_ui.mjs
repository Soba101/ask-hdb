// Saved blocks: storage validation, the four-block limit, the card toggle and the comparison table. No browser or network.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { root, all, get, folder, deferred, tick } from "./ui_dom.mjs";
const { initSaved } = await import(pathToFileURL(folder + "/saved.js"));

const dialog = get("saved");
dialog.showModal = () => { dialog.open = true; };
dialog.close = () => { dialog.open = false; };
let store = {}, blocked = false;
Object.defineProperty(globalThis, "localStorage", { configurable: true, get() {
  if (blocked) throw new Error("SecurityError");
  return { getItem: (key) => store[key] ?? null, setItem: (key, value) => { store[key] = value; } };
} });
const KEY = "ask-hdb.saved";
const block = (id, label = "Blk " + id) => ({ kind: "block", id, label, lat: 1.3, lng: 103.8 });
const card = (extra = {}) => ({ facts: ["Town: Bedok", "MOP (estimated, approximate): past MOP",
  "Nearest primary school: A School, 0.32 km", "Nearest MRT: Bedok Reservoir, 0.63 km"],
  more_info: { official: { completed: 1978, top_floor: 14 } }, ...extra });
let data = { window_months: 24, blocks: { a: [405000, 8, 53, 2, 4500, 418], b: [null, 1, 0, 2, null, null] } };
let unit = "sqm", metricsFail = false, opened = [], cards = {};
const start = () => initSaved({
  metrics: async () => { if (metricsFail) throw Error("down"); return { flat: "4 ROOM", data }; },
  getCard: (id) => cards[id] ?? Promise.resolve(card()),
  openPlace: (place) => { assert.equal(dialog.open, false, "dialog closes before the map opens"); opened.push(place); },
  areaUnit: () => unit,
});
const settle = async () => { await tick(); await tick(); };
const text = () => get("saved-body").textContent;
const rows = () => all(get("saved-body")).filter((e) => e.tagName === "tr");
const row = (title) => rows().find((e) => e.children[0].textContent.startsWith(title)).children.map((e) => e.textContent);
const byName = (name) => all(get("saved-body")).find((e) => e.getAttribute("aria-label") === name);
const ids = () => JSON.parse(store[KEY]).map((item) => item.id);

// Stored data is untrusted.
for (const bad of ["not json", "{}", "null", "7"]) { store[KEY] = bad; start(); assert.equal(get("saved-count").textContent, "", bad); }
store[KEY] = JSON.stringify([{ ...block("north"), lat: 999 }, { ...block("east"), lng: -181 }, null, 3, { id: "x" }, { id: "", label: "n", lat: 1, lng: 1 }, { id: "y", label: "n", lat: "1", lng: 1 },
  { id: 5, label: "n", lat: 1, lng: 1 }, { ...block("a"), evil: 1 }, block("a"), block("b"), block("c"), block("d"), block("e")]);
start(); assert.equal(get("saved-count").textContent, "4", "bad entries and duplicates ignored, four kept");

// Empty state.
store = {}; let saved = start();
get("saved-open").onclick(); assert.equal(dialog.open, true); assert.match(text(), /No blocks saved yet.*press Save/);
get("saved-close").onclick(); assert.equal(dialog.open, false);

// Toggle, blocks only.
saved.select(null); assert.equal(get("card-save").hidden, true);
saved.select({ ...block("m"), kind: "mrt" }); assert.equal(get("card-save").hidden, true);
saved.select({ ...block("a", "Blk <img src=x>"), extra: 1 }); assert.equal(get("card-save").hidden, false);
assert.equal(get("card-save").textContent, "Save"); assert.equal(get("card-save").getAttribute("aria-pressed"), "false");
get("card-save").onclick();
assert.equal(get("card-save").textContent, "Saved"); assert.equal(get("card-save").getAttribute("aria-pressed"), "true");
assert.deepEqual(JSON.parse(store[KEY]), [{ id: "a", label: "Blk <img src=x>", lat: 1.3, lng: 103.8 }]);
assert.equal(get("card-compare").hidden, false); assert.equal(get("card-compare").textContent, "Compare 1");
get("card-compare").onclick(); assert.equal(dialog.open, true); get("saved-close").onclick();
get("card-save").onclick(); assert.deepEqual(ids(), []); assert.equal(get("card-save").textContent, "Save");
assert.equal(get("card-compare").hidden, true, "nothing to compare");

// Limit: a fifth save drops nothing and says why.
for (const id of ["a", "b", "c", "d"]) { saved.select(block(id)); get("card-save").onclick(); }
saved.select(block("e")); get("card-save").onclick();
assert.deepEqual(ids(), ["a", "b", "c", "d"]); assert.equal(dialog.open, true);
assert.match(text(), /up to 4 blocks\. Remove one, then save Blk e again/);
assert.equal(document.activeElement.className, "saved-message", "the warning takes focus");
byName("Remove Blk d").onclick(); assert.doesNotMatch(text(), /up to 4/);
byName("Remove Blk c").onclick(); assert.equal(get("saved-count").textContent, "2");
assert.equal(document.activeElement.getAttribute("aria-label"), "Remove Blk b", "focus stays in the list");
dialog.close();

// Table content, missing data, one failed load.
cards = { b: Promise.reject(Error("500")) }; cards.b.catch(() => {});
get("saved-open").onclick(); assert.match(text(), /Loading…/); await settle();
assert.deepEqual(row("Fact"), ["Fact", "Blk a", "Blk b"]);
assert.deepEqual(row("Median price, 4 ROOM, last 24 months").slice(1), ["$405,000", "Too few sales"]);
assert.deepEqual(row("Sales counted").slice(1), ["8", "1"]);
assert.deepEqual(row("Median price per sqm").slice(1), ["$4,500", "Too few sales"]);
assert.deepEqual(row("Remaining lease").slice(1), ["About 53 years", "About 0 years"]);
assert.deepEqual(row("MOP").slice(1), ["past MOP", "Could not load"]);
assert.deepEqual(row("Nearest MRT").slice(1), ["Bedok Reservoir, 0.63 km", "Could not load"]);
assert.deepEqual(row("Nearest primary").slice(1), ["A School, 0.32 km", "Could not load"]);
assert.deepEqual(row("Completed").slice(1), ["1978", "Could not load"]);
assert.deepEqual(row("Top floor").slice(1), ["14", "Could not load"]);
assert.match(text(), /not a valuation.*straight-line.*only in this browser/);
assert.doesNotMatch(text(), /best|cheapest|winner/i);
unit = "sqft"; cards = { b: Promise.resolve({ facts: [], more_info: null }) }; data = { window_months: 24, blocks: { a: data.blocks.a } };
saved.refresh(); await settle();
assert.deepEqual(row("Median price per sq ft").slice(1), ["$418", "No data"]);
assert.deepEqual(row("Sales counted").slice(1), ["8", "No data"]);
assert.deepEqual(row("Completed").slice(1), ["1978", "No data"]);
assert.deepEqual(row("MOP").slice(1), ["past MOP", "No data"]);

// Late answers never overwrite a newer render.
const late = deferred(); cards = { a: late.promise }; saved.refresh(); await settle();
cards = {}; saved.refresh(); await settle();
late.resolve(card({ more_info: { official: { completed: 1900 } } })); await settle();
assert.equal(row("Completed")[1], "1978");

// Metrics down: the card facts still show.
metricsFail = true; saved.refresh(); await settle(); metricsFail = false;
assert.equal(row("Median price")[1], "Could not load"); assert.equal(row("Completed")[1], "1978");

// Open, and removing the block on the card updates its button.
saved.select(block("a")); assert.equal(get("card-save").textContent, "Saved");
byName("Remove Blk a").onclick(); assert.equal(get("card-save").textContent, "Save");
byName("Open Blk b").onclick(); assert.deepEqual(opened, [block("b")]); assert.equal(dialog.open, false);
saved.refresh(); assert.equal(dialog.open, false);

// Blocked storage: the list still works for this visit, and says it will not last.
blocked = true; saved = start(); saved.select(block("z")); get("card-save").onclick();
assert.equal(get("saved-count").textContent, "1");
get("saved-open").onclick(); await settle(); assert.match(text(), /blocking storage/);
assert.equal(all(root).filter((e) => e.tagName === "img").length, 0);
