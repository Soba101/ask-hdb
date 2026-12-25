// The shareable address: a link is the whole state, a plain address keeps the reader's own layer. No browser or network.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { folder } from "./ui_dom.mjs";
const app = await readFile(folder + "/app.js", "utf8");
const code = app.slice(app.indexOf("let linkReady = false;"), app.indexOf("function openPlace("));
assert.ok(code.includes("function readLink("));
const FEATURES = [{ properties: { kind: "block", id: "a", label: "Blk a" }, geometry: { coordinates: [103.8, 1.3] } }];
function page(hash, { layer = "price", selected = null, ready = false } = {}) {
  return new Function("location", "window", "FEATURES", "hash", "start", `
    let layerMode = start.layer, selected = start.selected;
    const applyLayer = () => writeLink(), setSelected = (p) => { selected = p; writeLink(); }, openPlace = setSelected;
    ${code}
    linkReady = start.ready;
    location.hash = hash; readLink(FEATURES);
    return { layer: layerMode, place: selected?.id ?? null, hash: location.hash };`)(
    { hash: "", pathname: "/", search: "" }, { history: { replaceState() {} } }, FEATURES, hash, { layer, selected, ready });
}
const state = ({ layer, place }) => [layer, place];
assert.deepEqual(state(page("")), ["price", null], "a plain address keeps the saved layer");
assert.deepEqual(state(page("#place=block%3Aa")), ["type", "a"], "a link made in Type opens in Type");
assert.deepEqual(state(page("#place=block%3Aa&layer=lease")), ["lease", "a"]);
assert.deepEqual(state(page("#place=block%3Agone&layer=nonsense")), ["type", null], "unknown values are ignored");
const open = { selected: { id: "a" }, ready: true };
assert.deepEqual(state(page("", open)), ["type", null], "clearing the address clears the selection");
assert.deepEqual(state(page("#place=block%3Agone", open)), ["type", null]);
console.log("Share links passed.");
