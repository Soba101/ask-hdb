// Real map labels, with local event dispatch that respects capture and immediate stops.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { folder, get } from "./ui_dom.mjs";
const { words, buildIndex, find, initSearch } = await import(pathToFileURL(folder + "/search.js"));
const { features, tokens } = JSON.parse(await readFile(folder + "/search.json", "utf8"));
const index = buildIndex(features), snapshot = JSON.stringify(features);
assert.deepEqual(words(" Blk (101), BISHAN. Street 12 "), ["101", "bishan", "st", "12"]);
assert.deepEqual(words("block"), []);
assert.deepEqual(words("constructor __proto__ toString"), ["constructor", "__proto__", "tostring"]);
assert.equal(find(index, "101 bishan")[0].label, "Blk 101 Bishan St 12");
assert.deepEqual(find(index, "what does a 4-room flat cost near Bishan MRT"), []);
for (const query of ["", "b", "constructor", "__proto__", "[.*+?^${}()|]\\", "x".repeat(100000), "bishan ".repeat(20000)]) {
  assert.ok(find(index, query).length <= 7);
}
// This inventory includes every shortened street word found in the real labels.
const expanded = { st: "street", ave: "avenue", rd: "road", nth: "north", sth: "south", dr: "drive",
  cres: "crescent", cl: "close", pl: "place", jln: "jalan", bt: "bukit", lor: "lorong", ctrl: "central",
  ter: "terrace", hts: "heights", gdns: "gardens", pk: "park", upp: "upper", kg: "kampong",
  tg: "tanjong", "c'wealth": "commonwealth", mkt: "market", amk: "ang mo kio" };
for (const [short, full] of Object.entries(expanded)) {
  assert.ok(tokens.includes(short), "abbreviation occurs in real labels: " + short);
  assert.deepEqual(words(full), words(short), short + " expands correctly");
  const feature = features.find((f) => words(f.properties.label).join(" ").includes(words(short).join(" "))
    && f.properties.label.toLowerCase().split(/\s+/).includes(short));
  assert.ok(feature, "real example for " + short);
  const query = feature.properties.label.toLowerCase().split(/\s+/).map((w) => w === short ? full : w).join(" ");
  assert.equal(find(buildIndex([feature]), query)[0]?.id, feature.properties.id, query);
}
assert.deepEqual(words("Saint Andrew's"), words("St. Andrew's"));
// Official initialisms remain searchable by their published names.
for (const token of ["mrt", "lrt", "chij"]) assert.ok(tokens.includes(token));
for (const [query, kind] of [["bishan", "town"], ["bishan mrt", "mrt"],
  ["catholic high", "primary_school"], ["oak ville", "bto"]]) {
  assert.ok(find(index, query).some((item) => item.kind === kind), query);
}
const town = index.find((item) => item.kind === "town" && item.id === "BISHAN");
const coords = features.filter((f) => f.properties.kind === "block" && f.properties.town === "BISHAN")
  .map((f) => f.geometry.coordinates);
assert.deepEqual(town.bbox, [Math.min(...coords.map((p) => p[0])), Math.min(...coords.map((p) => p[1])),
  Math.max(...coords.map((p) => p[0])), Math.max(...coords.map((p) => p[1]))]);
assert.equal(JSON.stringify(features), snapshot);
assert.deepEqual(buildIndex([]), []);

function send(target, type, fields = {}) {
  const event = { type, target, defaultPrevented: false, stopped: false, immediate: false,
    preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.stopped = true; },
    stopImmediatePropagation() { this.stopped = this.immediate = true; }, ...fields };
  const path = []; for (let el = target; el; el = el.parentNode) path.push(el);
  for (const capture of [true, false]) {
    for (const el of capture ? [...path].reverse() : path) {
      for (const item of el.listeners[type] || []) {
        if (Boolean(item.capture) === capture) item.listener(event);
        if (event.immediate) break;
      }
      if (event.stopped) return event;
    }
  }
  return event;
}
const box = get("question"), list = get("suggest"), status = get("suggest-status"), picked = [];
box.dispatchEvent = (event) => !send(box, event.type).defaultPrevented;
// Register chat first: capture must still intercept a selected place.
let chats = 0;
box.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.isComposing && event.keyCode !== 229) chats++;
});
const search = initSearch({ onPick: (item) => picked.push(item) });
search.setFeatures(features);
const input = (value) => { box.value = value; send(box, "input"); };
const key = (value, fields) => send(box, "keydown", { key: value, ...fields });
input("bishan");
assert.equal(list.hidden, false); assert.ok(status.textContent.includes("arrow keys"));
assert.equal(list.children[0].getAttribute("role"), "option");
assert.equal(box.getAttribute("aria-activedescendant"), undefined);
assert.equal(key("Enter").defaultPrevented, false);
assert.equal(chats, 1); assert.equal(picked.length, 0); assert.equal(list.hidden, true);
input("101 bishan");
assert.equal(key("ArrowDown").defaultPrevented, true);
assert.equal(box.getAttribute("aria-activedescendant"), "suggest-0");
assert.equal(list.children[0].getAttribute("aria-selected"), "true");
assert.equal(key("Enter").defaultPrevented, true);
assert.equal(picked[0].id, "blk_101_bishan-st-12"); assert.equal(chats, 1);
assert.equal(box.value, ""); assert.equal(list.hidden, true); assert.equal(status.textContent, "");
input("bishan");
key("ArrowUp"); assert.equal(box.getAttribute("aria-activedescendant"), "suggest-" + (list.children.length - 1));
key("ArrowDown"); assert.equal(box.getAttribute("aria-activedescendant"), "suggest-0");
assert.equal(key("Escape").defaultPrevented, true);
assert.equal(list.hidden, true); assert.equal(box.value, "bishan");
assert.equal(box.getAttribute("aria-activedescendant"), undefined);
input("bishan"); key("ArrowDown");
for (const fields of [{ isComposing: true }, { keyCode: 229, isComposing: true }, { keyCode: 229 }]) {
  assert.equal(key("Enter", fields).defaultPrevented, false);
  assert.equal(key("ArrowDown", fields).defaultPrevented, false);
  assert.equal(box.getAttribute("aria-activedescendant"), "suggest-0");
  assert.equal(list.hidden, false); assert.equal(picked.length, 1);
}
assert.equal(chats, 1);
send(box, "blur"); assert.equal(list.hidden, true);
input("101 bishan");
assert.equal(send(list.children[0], "pointerdown").defaultPrevented, true);
send(list.children[0], "click"); assert.equal(picked.length, 2);
input("what does a 4-room flat cost near Bishan MRT");
assert.equal(key("Enter").defaultPrevented, false); assert.equal(chats, 2);
const hostile = structuredClone(features[0]); hostile.properties.label = "<img src=x> <script>alert(1)</script>";
search.setFeatures([hostile]); input("<img");
assert.equal(list.children[0].children[0].textContent, hostile.properties.label);
assert.equal(list.querySelectorAll("img").length, 0);
assert.equal(list.querySelectorAll("script").length, 0);
console.log("search: real labels, abbreviation inventory, ranking, keyboard, IME, chat Enter and text safety passed");
