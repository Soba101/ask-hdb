// Markers use real DOM elements and a small map substitute; no tiles are requested.
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { folder, fire } from "./ui_dom.mjs";
const { initTownPrices } = await import(pathToFileURL(folder + "/town-prices.js"));
const made = [], events = {}, flights = [];
let zoom = 11;
const map = { getZoom: () => zoom, project: ([lng, lat]) => ({ x: lng * 10000, y: lat * 10000 }),
  on: (name, handler) => { events[name] = handler; },
  flyTo: (options) => flights.push(options) };
class Marker {
  constructor({ element }) { this.element = element; this.removed = false; made.push(this); }
  getElement() { return this.element; }
  setLngLat(coords) { this.coords = coords; return this; }
  addTo(value) { assert.equal(value, map); return this; }
  remove() { this.removed = true; }
}
const setLayer = initTownPrices(map, Marker);
const town = { town: "BISHAN", label: "Bishan", total: 650000, sqm: 6789, sqft: 631,
  sales: 1200, lng: 103.84, lat: 1.35 };
const data = { towns: [town, { ...town, town: "TAMPINES", label: "Tampines", lng: 103.94, total: 1234567 }] };
const original = JSON.stringify(data);
setLayer(data, "total");
assert.equal(made.length, 2);
assert.deepEqual(made[0].coords, [town.lng, town.lat]);
const button = made[0].element;
assert.equal(button.tagName, "button"); assert.equal(button.type, "button");
assert.equal(button.className, "town-price"); assert.equal(button.textContent, "$650k");
assert.equal(made[1].element.textContent, "$1.23m");
assert.equal(button.title, "Bishan: median of 1,200 sales");
assert.ok(button.getAttribute("aria-label").includes("$650k. Zoom to this town."));
for (const [level, hidden] of [[12.299, false], [12.3, true], [15, true], [10, false]]) {
  zoom = level; events.zoom();
  assert.ok(made.every((marker) => marker.element.hidden === hidden), "visibility at " + level);
}
assert.equal(fire(button, "click").stopped, true);
assert.deepEqual(flights, [{ center: [town.lng, town.lat], zoom: 13.6, essential: false }]);
// MapLibre respects reduced motion for flyTo when essential is false.
zoom = 14;
setLayer({ towns: [town] }, "sqm");
assert.ok(made.slice(0, 2).every((marker) => marker.removed));
assert.equal(made[2].element.textContent, "$6,789"); assert.equal(made[2].element.hidden, true);
zoom = 11; events.zoom(); assert.equal(made[2].element.hidden, false);
setLayer({ towns: [town] }, "sqft");
assert.equal(made[2].removed, true); assert.equal(made[3].element.textContent, "$631");
setLayer(null, "total");
assert.ok(made.every((marker) => marker.removed));
assert.doesNotThrow(() => events.zoom()); assert.equal(made.length, 4);
setLayer({ towns: [] }, "total"); assert.equal(made.length, 4);
const hostile = "<img src=x><script>bad</script>";
setLayer({ towns: [{ ...town, label: hostile }] }, "total");
assert.ok(made[4].element.getAttribute("aria-label").includes(hostile));
assert.equal(made[4].element.querySelectorAll("script").length, 0);
assert.equal(JSON.stringify(data), original);
console.log("town-prices: zoom boundary, replacement, null clearing, units, accessible button and reduced motion passed");
